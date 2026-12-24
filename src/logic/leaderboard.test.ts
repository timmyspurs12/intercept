import { describe, expect, it } from 'vitest';
import {
  LocalStorageLeaderboardStorage,
  MemoryLeaderboardStorage,
  addEntry,
  addEntryWithResult,
  clearLeaderboard,
  compareEntries,
  dedupeByTag,
  entryFromRun,
  insertEntry,
  isValidTag,
  loadLeaderboard,
  loadPlayerRecords,
  personalBestMessage,
  sanitizeTag,
  sortEntries,
  upsertPersonalBest,
  type LeaderboardEntry,
} from './leaderboard';
import type { RunSummary } from './run';

function entry(overrides: Partial<LeaderboardEntry>): LeaderboardEntry {
  return {
    tag: 'ACE',
    score: 1000,
    accuracy: 0.8,
    medianResponseMs: 800,
    bestStreak: 5,
    correct: 16,
    attempts: 20,
    endedAt: '2026-12-19T12:00:00.000Z',
    runId: 'run-base',
    ...overrides,
  };
}

function fakeSummary(overrides: Partial<RunSummary>): RunSummary {
  return {
    runId: 'run-1',
    score: 1234,
    correct: 10,
    wrong: 2,
    timeouts: 1,
    attempts: 13,
    accuracy: 10 / 13,
    medianResponseMs: 742,
    averageResponseMs: 800,
    bestStreak: 6,
    currentStreak: 0,
    integrity: 0,
    endReason: 'integrity',
    durationMs: 41_000,
    ...overrides,
  };
}

describe('sanitizeTag / isValidTag', () => {
  it('uppercases, strips symbols and truncates to 3', () => {
    expect(sanitizeTag('ace')).toBe('ACE');
    expect(sanitizeTag('a!c$e%')).toBe('ACE');
    expect(sanitizeTag('abcd')).toBe('ABC');
    expect(sanitizeTag(' 7x ')).toBe('7X');
  });

  it('requires exactly 3 characters', () => {
    expect(isValidTag('ACE')).toBe(true);
    expect(isValidTag('7X9')).toBe(true);
    expect(isValidTag('AC')).toBe(false);
    expect(isValidTag('')).toBe(false);
  });
});

describe('entryFromRun', () => {
  it('maps a run summary to an entry', () => {
    const e = entryFromRun(fakeSummary({}), 'ace', '2026-12-19T12:00:00.000Z');
    expect(e).toMatchObject({ tag: 'ACE', score: 1234, bestStreak: 6, runId: 'run-1' });
  });

  it('rejects invalid tags', () => {
    expect(entryFromRun(fakeSummary({}), 'ab', '2026-12-19T12:00:00.000Z')).toBeNull();
    expect(entryFromRun(fakeSummary({}), '!!!', '2026-12-19T12:00:00.000Z')).toBeNull();
  });
});

describe('leaderboard ordering and tie-breaks', () => {
  it('sorts by score descending first', () => {
    const board = sortEntries([entry({ score: 500 }), entry({ score: 1500 })]);
    expect(board.map((e) => e.score)).toEqual([1500, 500]);
  });

  it('breaks score ties by accuracy first (median is not an ordering key)', () => {
    const highAcc = entry({
      tag: 'HIA', accuracy: 0.9, correct: 9, attempts: 10,
      medianResponseMs: 5000, runId: 'r-hi',
    });
    const lowAcc = entry({
      tag: 'LOA', accuracy: 0.5, correct: 5, attempts: 10,
      medianResponseMs: 100, runId: 'r-lo',
    });
    expect(sortEntries([lowAcc, highAcc]).map((e) => e.tag)).toEqual(['HIA', 'LOA']);
  });

  it('then by number of correct challenges — before best streak and median (S9 fairness)', () => {
    const manyCorrect = entry({
      tag: 'MNY', correct: 16, attempts: 20, accuracy: 0.8,
      medianResponseMs: 1500, bestStreak: 1, runId: 'r-many',
    });
    const fewCorrect = entry({
      tag: 'FEW', correct: 8, attempts: 10, accuracy: 0.8,
      medianResponseMs: 250, bestStreak: 9, runId: 'r-few',
    });
    // Same score + accuracy: more correct answers wins, even with a slower
    // median and a shorter best streak.
    expect(sortEntries([fewCorrect, manyCorrect]).map((e) => e.tag)).toEqual(['MNY', 'FEW']);
  });

  it('a tiny-sample fast median gets no advantage (S9)', () => {
    const lucky = entry({
      tag: 'LKY', correct: 2, attempts: 2, accuracy: 1,
      medianResponseMs: 80, bestStreak: 2, runId: 'r-lucky',
    });
    const steady = entry({
      tag: 'STD', correct: 10, attempts: 10, accuracy: 1,
      medianResponseMs: 900, bestStreak: 4, runId: 'r-steady',
    });
    expect(sortEntries([lucky, steady]).map((e) => e.tag)).toEqual(['STD', 'LKY']);
  });

  it('breaks remaining ties by best streak, then earlier submission, then tag', () => {
    const a = entry({ tag: 'ZZZ', bestStreak: 9, runId: 'r-a' });
    const b = entry({ tag: 'AAA', bestStreak: 3, endedAt: '2026-12-19T11:00:00.000Z', runId: 'r-b' });
    const c = entry({ tag: 'BBB', bestStreak: 3, endedAt: '2026-12-19T13:00:00.000Z', runId: 'r-c' });
    const board = sortEntries([c, b, a]);
    expect(board.map((e) => e.tag)).toEqual(['ZZZ', 'AAA', 'BBB']);
    expect(compareEntries(a, a)).toBe(0);
  });

  it('insertEntry upserts the personal best, retains every player, and does not mutate its input (Round 18)', () => {
    const entries = Array.from({ length: 12 }, (_, i) =>
      entry({ score: 100 + i, runId: `r-${i}`, tag: `T${i}`.padStart(3, '0') }),
    );
    const before = [...entries];
    const next = insertEntry(entries, entry({ score: 9999, runId: 'r-new', tag: 'NEW' }));
    expect(entries).toEqual(before);
    // Round 18 superseded the old truncate-on-insert behaviour: the
    // full record set keeps all 13 players (r-0 included). Truncation
    // to the displayed top 10 is sortEntries'/loadLeaderboard's job.
    expect(next).toHaveLength(13);
    expect(next[0]?.tag).toBe('NEW');
    expect(next.some((e) => e.runId === 'r-0')).toBe(true);
    expect(sortEntries(next)).toHaveLength(10);
  });
});

describe('storage adapters', () => {
  it('memory storage round-trips and clears', () => {
    const storage = new MemoryLeaderboardStorage();
    addEntry(storage, entry({ score: 10 }));
    expect(loadLeaderboard(storage)).toHaveLength(1);
    clearLeaderboard(storage);
    expect(loadLeaderboard(storage)).toHaveLength(0);
  });

  function fakeLocalStorage(initial: Record<string, string> = {}) {
    const map = new Map(Object.entries(initial));
    return {
      map,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
  }

  it('localStorage persists across instances (survives refresh)', () => {
    const backing = fakeLocalStorage();
    const first = new LocalStorageLeaderboardStorage(backing, 'k');
    addEntry(first, entry({ tag: 'ACE', score: 777 }));
    const second = new LocalStorageLeaderboardStorage(backing, 'k');
    expect(loadLeaderboard(second).map((e) => e.tag)).toEqual(['ACE']);
  });

  it('corrupt stored data loads as an empty board instead of throwing', () => {
    const storage = new LocalStorageLeaderboardStorage(
      fakeLocalStorage({ 'intercept01.leaderboard.v1': '{not json' }),
    );
    expect(storage.load()).toEqual([]);
    const wrongShape = new LocalStorageLeaderboardStorage(
      fakeLocalStorage({ 'intercept01.leaderboard.v1': '{"a":1}' }),
    );
    expect(wrongShape.load()).toEqual([]);
  });

  it('drops malformed entries but keeps valid ones', () => {
    const raw = JSON.stringify([
      entry({ tag: 'OK1' }),
      { tag: 'BAD', score: 'lots' },
      { tag: 'X', score: 100 },
      null,
      42,
    ]);
    const storage = new LocalStorageLeaderboardStorage(
      fakeLocalStorage({ 'intercept01.leaderboard.v1': raw }),
    );
    expect(storage.load().map((e) => e.tag)).toEqual(['OK1']);
  });
});

describe('honest persistence reporting (S5)', () => {
  function throwingStorage(errorName: string) {
    return {
      getItem: (_k: string) => null,
      setItem: (_k: string, _v: string) => {
        const err = new Error(`simulated ${errorName}`);
        err.name = errorName;
        throw err;
      },
      removeItem: (_k: string) => undefined,
    };
  }

  it('reports persisted=false when setItem throws QuotaExceededError', () => {
    const storage = new LocalStorageLeaderboardStorage(throwingStorage('QuotaExceededError'), 'k');
    const result = addEntryWithResult(storage, entry({ tag: 'ACE', score: 777 }));
    expect(result.persisted).toBe(false);
    // The in-memory board still contains the entry for display...
    expect(result.entries.map((e) => e.tag)).toEqual(['ACE']);
    // ...but nothing was actually stored.
    expect(loadLeaderboard(storage)).toEqual([]);
    expect(storage.save([entry({})])).toBe(false);
  });

  it('reports persisted=false when setItem throws SecurityError (private mode)', () => {
    const storage = new LocalStorageLeaderboardStorage(throwingStorage('SecurityError'), 'k');
    expect(addEntryWithResult(storage, entry({})).persisted).toBe(false);
  });

  it('reports persisted=false when storage is unavailable entirely', () => {
    const storage = new LocalStorageLeaderboardStorage(null, 'k');
    expect(storage.save([entry({})])).toBe(false);
    expect(addEntryWithResult(storage, entry({})).persisted).toBe(false);
    expect(loadLeaderboard(storage)).toEqual([]);
  });

  it('reports persisted=true only on a real successful write', () => {
    const backing = new Map<string, string>();
    const storage = new LocalStorageLeaderboardStorage(
      {
        getItem: (k) => backing.get(k) ?? null,
        setItem: (k, v) => void backing.set(k, v),
        removeItem: (k) => void backing.delete(k),
      },
      'k',
    );
    const result = addEntryWithResult(storage, entry({ tag: 'ACE' }));
    expect(result.persisted).toBe(true);
    expect(loadLeaderboard(storage).map((e) => e.tag)).toEqual(['ACE']);
    // Memory storage always reports success.
    expect(new MemoryLeaderboardStorage().save([entry({})])).toBe(true);
  });
});

// ------------------------------------------------------- personal bests (Round 18)

describe('personal bests: one record per tag (Round 18)', () => {
  const T1 = '2026-12-19T12:00:00.000Z';
  const T2 = '2026-12-20T12:00:00.000Z';
  const T3 = '2026-12-21T12:00:00.000Z';

  function fakeLocalStorage(initial: Record<string, string> = {}) {
    const map = new Map(Object.entries(initial));
    return {
      map,
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => void map.set(k, v),
      removeItem: (k: string) => void map.delete(k),
    };
  }

  function storedJson(backing: ReturnType<typeof fakeLocalStorage>): LeaderboardEntry[] {
    return JSON.parse(backing.map.get('k') ?? '[]') as LeaderboardEntry[];
  }

  it('registers a new tag and persists its first personal best', () => {
    const backing = fakeLocalStorage();
    const storage = new LocalStorageLeaderboardStorage(backing, 'k');
    const first = entry({ tag: 'TIM', score: 4500, runId: 'r-1', endedAt: T1 });
    const result = addEntryWithResult(storage, first);
    expect(result.outcome).toBe('registered');
    expect(result.persisted).toBe(true);
    expect(result.previousEntry).toBeNull();
    expect(result.savedEntry).toEqual(first);
    expect(result.records).toEqual([first]);
    expect(loadPlayerRecords(storage)).toEqual([first]);
    expect(storedJson(backing)).toEqual([first]);
    expect(personalBestMessage(result.outcome, result.savedEntry)).toBe(
      'Player registered — personal best saved.',
    );
  });

  it('replaces the record only on a strictly higher score, with the complete new metrics', () => {
    const storage = new MemoryLeaderboardStorage();
    const first = entry({
      tag: 'TIM', score: 4500, accuracy: 0.5, bestStreak: 2, correct: 5,
      attempts: 10, medianResponseMs: 900, runId: 'r-1', endedAt: T1,
    });
    const better = entry({
      tag: 'TIM', score: 5200, accuracy: 0.9, bestStreak: 7, correct: 11,
      attempts: 12, medianResponseMs: 300, runId: 'r-2', endedAt: T2,
    });
    addEntryWithResult(storage, first);
    const result = addEntryWithResult(storage, better);
    expect(result.outcome).toBe('updated');
    expect(result.persisted).toBe(true);
    expect(result.previousEntry).toEqual(first);
    expect(result.savedEntry).toEqual(better);
    expect(loadPlayerRecords(storage)).toEqual([better]);
    expect(personalBestMessage(result.outcome, result.savedEntry)).toBe(
      'New personal best! Your record has been updated.',
    );
  });

  it('retains the entire previous record on a lower score (timestamp and run ID included)', () => {
    const storage = new MemoryLeaderboardStorage();
    const best = entry({
      tag: 'TIM', score: 5200, accuracy: 0.9, runId: 'r-best', endedAt: T1,
    });
    const worse = entry({
      tag: 'TIM', score: 3900, accuracy: 0.4, bestStreak: 1, runId: 'r-worse', endedAt: T2,
    });
    addEntryWithResult(storage, best);
    const result = addEntryWithResult(storage, worse);
    expect(result.outcome).toBe('retained');
    expect(result.savedEntry).toEqual(best);
    expect(loadPlayerRecords(storage)).toEqual([best]);
    expect(personalBestMessage(result.outcome, result.savedEntry)).toBe(
      'Personal best remains 5200. This run did not beat it.',
    );
  });

  it('retains the previous record on an equal score, even with otherwise better metrics', () => {
    const storage = new MemoryLeaderboardStorage();
    const best = entry({
      tag: 'TIM', score: 5200, accuracy: 0.5, bestStreak: 2, runId: 'r-best', endedAt: T1,
    });
    const equal = entry({
      tag: 'TIM', score: 5200, accuracy: 1, bestStreak: 9, correct: 20,
      attempts: 20, medianResponseMs: 100, runId: 'r-equal', endedAt: T2,
    });
    addEntryWithResult(storage, best);
    const result = addEntryWithResult(storage, equal);
    expect(result.outcome).toBe('retained');
    expect(result.savedEntry).toEqual(best);
    expect(loadPlayerRecords(storage)).toEqual([best]);
  });

  it('keeps different tags as separate players', () => {
    const storage = new MemoryLeaderboardStorage();
    addEntryWithResult(storage, entry({ tag: 'ACE', score: 1000, runId: 'r-a1', endedAt: T1 }));
    addEntryWithResult(storage, entry({ tag: 'BOB', score: 2000, runId: 'r-b1', endedAt: T1 }));
    const result = addEntryWithResult(
      storage,
      entry({ tag: 'ACE', score: 3000, runId: 'r-a2', endedAt: T2 }),
    );
    expect(result.outcome).toBe('updated');
    const records = loadPlayerRecords(storage);
    expect(records).toHaveLength(2);
    expect(records.map((e) => `${e.tag}:${e.score}`)).toEqual(['ACE:3000', 'BOB:2000']);
  });

  it('normalizes tags consistently across sessions', () => {
    const storage = new MemoryLeaderboardStorage();
    const first = addEntryWithResult(
      storage,
      entry({ tag: 'ace', score: 1000, runId: 'r-1', endedAt: T1 }),
    );
    expect(first.tag).toBe('ACE');
    expect(first.savedEntry.tag).toBe('ACE');
    const second = addEntryWithResult(
      storage,
      entry({ tag: 'AcE', score: 2000, runId: 'r-2', endedAt: T2 }),
    );
    expect(second.outcome).toBe('updated');
    const third = addEntryWithResult(
      storage,
      entry({ tag: 'a!c!e', score: 1500, runId: 'r-3', endedAt: T3 }),
    );
    expect(third.outcome).toBe('retained');
    const records = loadPlayerRecords(storage);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ tag: 'ACE', score: 2000, runId: 'r-2' });
  });

  it('deduplicates legacy repeated-tag v1 data, retaining the highest record', () => {
    const legacy = [
      entry({ tag: 'ACE', score: 1000, accuracy: 0.4, runId: 'ace-low', endedAt: T1 }),
      entry({ tag: 'ACE', score: 5000, accuracy: 0.8, runId: 'ace-best', endedAt: T2 }),
      entry({ tag: 'ACE', score: 3000, accuracy: 0.6, runId: 'ace-mid', endedAt: T3 }),
      entry({ tag: 'XYZ', score: 700, runId: 'xyz-1', endedAt: T1 }),
    ];
    const backing = fakeLocalStorage({ k: JSON.stringify(legacy) });
    const storage = new LocalStorageLeaderboardStorage(backing, 'k');

    const records = loadPlayerRecords(storage);
    expect(records).toHaveLength(2);
    expect(records[0]).toMatchObject({ tag: 'ACE', score: 5000, runId: 'ace-best' });
    expect(records[1]).toMatchObject({ tag: 'XYZ', score: 700, runId: 'xyz-1' });
    expect(loadLeaderboard(storage).map((e) => e.tag)).toEqual(['ACE', 'XYZ']);
    // dedupeByTag agrees on the raw legacy list.
    expect(dedupeByTag(legacy).map((e) => e.runId)).toEqual(['ace-best', 'xyz-1']);

    // A new attempt is compared against the deduped best (5000), and
    // the next save rewrites storage healed (one record per tag).
    const result = addEntryWithResult(
      storage,
      entry({ tag: 'ACE', score: 4000, runId: 'ace-new', endedAt: T3 }),
    );
    expect(result.outcome).toBe('retained');
    expect(result.previousEntry).toMatchObject({ score: 5000, runId: 'ace-best' });
    expect(storedJson(backing)).toHaveLength(2);
    expect(storedJson(backing)[0]).toMatchObject({ tag: 'ACE', runId: 'ace-best' });
  });

  function twelvePlayerStorage() {
    const backing = fakeLocalStorage();
    const storage = new LocalStorageLeaderboardStorage(backing, 'k');
    for (let i = 0; i < 12; i++) {
      addEntryWithResult(
        storage,
        entry({
          tag: `P${String(i).padStart(2, '0')}`,
          score: 1200 - i * 100,
          runId: `r-p${i}`,
          endedAt: T1,
        }),
      );
    }
    return { backing, storage };
  }

  it('retains players outside the displayed top 10 in persistent storage', () => {
    const { backing, storage } = twelvePlayerStorage();
    // Display: top 10 only (P00..P09); P10 and P11 are off-board...
    const display = loadLeaderboard(storage);
    expect(display).toHaveLength(10);
    expect(display.map((e) => e.tag)).not.toContain('P11');
    expect(display.map((e) => e.tag)).not.toContain('P10');
    // ...but nothing was evicted from persistent storage.
    expect(loadPlayerRecords(storage)).toHaveLength(12);
    expect(loadPlayerRecords(storage)[11]).toMatchObject({ tag: 'P11', score: 100 });
    expect(storedJson(backing)).toHaveLength(12);
  });

  it('still recognises and updates a player who was outside the top 10', () => {
    const { storage } = twelvePlayerStorage();
    const lower = addEntryWithResult(
      storage,
      entry({ tag: 'P11', score: 50, runId: 'r-p11-low', endedAt: T2 }),
    );
    expect(lower.outcome).toBe('retained');
    expect(lower.previousEntry).toMatchObject({ score: 100, runId: 'r-p11' });

    const higher = addEntryWithResult(
      storage,
      entry({ tag: 'P11', score: 2000, runId: 'r-p11-high', endedAt: T3 }),
    );
    expect(higher.outcome).toBe('updated');
    expect(loadPlayerRecords(storage)).toHaveLength(12);
    expect(loadPlayerRecords(storage)[0]).toMatchObject({
      tag: 'P11', score: 2000, runId: 'r-p11-high',
    });
    expect(loadLeaderboard(storage)[0]?.tag).toBe('P11');
  });

  it('preserves the personal best across a storage reload (new session)', () => {
    const backing = fakeLocalStorage();
    const firstSession = new LocalStorageLeaderboardStorage(backing, 'k');
    addEntryWithResult(
      firstSession,
      entry({ tag: 'TIM', score: 5200, runId: 'r-best', endedAt: T1 }),
    );
    const secondSession = new LocalStorageLeaderboardStorage(backing, 'k');
    expect(loadPlayerRecords(secondSession)).toMatchObject([
      { tag: 'TIM', score: 5200, runId: 'r-best' },
    ]);
    const result = addEntryWithResult(
      secondSession,
      entry({ tag: 'TIM', score: 3900, runId: 'r-later', endedAt: T2 }),
    );
    expect(result.outcome).toBe('retained');
    expect(loadPlayerRecords(secondSession)[0]).toMatchObject({
      score: 5200, runId: 'r-best',
    });
  });

  it('reports storage failure without claiming persistence, leaving stored data untouched', () => {
    const seeded = JSON.stringify([
      entry({ tag: 'ACE', score: 5000, runId: 'r-old', endedAt: T1 }),
    ]);
    const failing = {
      getItem: (_k: string) => seeded,
      setItem: (_k: string, _v: string): void => {
        const err = new Error('simulated QuotaExceededError');
        err.name = 'QuotaExceededError';
        throw err;
      },
      removeItem: (_k: string) => undefined,
    };
    const storage = new LocalStorageLeaderboardStorage(failing, 'k');
    const result = addEntryWithResult(
      storage,
      entry({ tag: 'ACE', score: 6000, runId: 'r-new', endedAt: T2 }),
    );
    // The outcome is computed in memory, but persisted=false is the
    // gate: callers must show failure, never the success message.
    expect(result.outcome).toBe('updated');
    expect(result.persisted).toBe(false);
    expect(result.savedEntry.score).toBe(6000);
    // Storage still holds the old record — nothing was persisted.
    expect(loadPlayerRecords(storage)).toMatchObject([
      { tag: 'ACE', score: 5000, runId: 'r-old' },
    ]);

    const unavailable = new LocalStorageLeaderboardStorage(null, 'k');
    const failed = addEntryWithResult(
      unavailable,
      entry({ tag: 'ACE', score: 100, runId: 'r-x', endedAt: T1 }),
    );
    expect(failed.outcome).toBe('registered');
    expect(failed.persisted).toBe(false);
    expect(loadPlayerRecords(unavailable)).toEqual([]);
  });

  it('keeps existing board ordering for personal-best records (score ties by accuracy)', () => {
    const storage = new MemoryLeaderboardStorage();
    addEntryWithResult(
      storage,
      entry({ tag: 'LOW', score: 2000, accuracy: 0.5, runId: 'r-low', endedAt: T1 }),
    );
    addEntryWithResult(
      storage,
      entry({ tag: 'HIG', score: 2000, accuracy: 0.9, runId: 'r-hig', endedAt: T2 }),
    );
    addEntryWithResult(
      storage,
      entry({ tag: 'TOP', score: 3000, accuracy: 0.1, runId: 'r-top', endedAt: T3 }),
    );
    expect(loadLeaderboard(storage).map((e) => e.tag)).toEqual(['TOP', 'HIG', 'LOW']);
  });

  it('rejects invalid tags in the pure upsert instead of storing them', () => {
    expect(() => upsertPersonalBest([], entry({ tag: '!!' }))).toThrow(TypeError);
    expect(() => upsertPersonalBest([], entry({ tag: 'AB' }))).toThrow(TypeError);
  });
});
