import { describe, expect, it } from 'vitest';
import {
  LocalStorageLeaderboardStorage,
  MemoryLeaderboardStorage,
  addEntry,
  addEntryWithResult,
  clearLeaderboard,
  compareEntries,
  entryFromRun,
  insertEntry,
  isValidTag,
  loadLeaderboard,
  sanitizeTag,
  sortEntries,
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

  it('insertEntry truncates to the top 10 and does not mutate its input', () => {
    const entries = Array.from({ length: 12 }, (_, i) =>
      entry({ score: 100 + i, runId: `r-${i}`, tag: `T${i}`.padStart(3, '0') }),
    );
    const before = [...entries];
    const next = insertEntry(entries, entry({ score: 9999, runId: 'r-new', tag: 'NEW' }));
    expect(entries).toEqual(before);
    expect(next).toHaveLength(10);
    expect(next[0]?.tag).toBe('NEW');
    expect(next.some((e) => e.runId === 'r-0')).toBe(false);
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
