/**
 * Local leaderboard: entry shape, deterministic ordering, and a small
 * storage adapter. The game rules only depend on the `LeaderboardStorage`
 * interface, so localStorage can be swapped for another store later
 * without touching scoring or rendering.
 *
 * Ordering (the tie-break chain, tested in leaderboard.test.ts):
 *   1. score descending
 *   2. accuracy descending
 *   3. more correctly completed challenges descending
 *   4. best streak descending
 *   5. submitted earlier wins
 *   6. tag A-Z (final deterministic fallback)
 *
 * Median response time is stored and displayed as a performance
 * statistic, but it is deliberately NOT part of ordering: it is sampled
 * only over correct calls, so a tiny-sample lucky median must not create
 * a leaderboard advantage (audit S9).
 */
import type { RunSummary } from './run';

export const LEADERBOARD_KEY = 'intercept01.leaderboard.v1';
export const MAX_ENTRIES = 10;

export interface LeaderboardEntry {
  tag: string;
  score: number;
  accuracy: number;
  medianResponseMs: number | null;
  bestStreak: number;
  correct: number;
  attempts: number;
  /** ISO timestamp of the run end. */
  endedAt: string;
  runId: string;
}

export interface LeaderboardStorage {
  load(): LeaderboardEntry[];
  /**
   * Persist entries. Returns true only if the entries were actually
   * stored; false when storage is unavailable or the write failed
   * (quota, security/private-mode errors). Callers must not claim
   * success to the player when this returns false.
   */
  save(entries: readonly LeaderboardEntry[]): boolean;
  clear(): void;
}

/** Keep only A-Z / 0-9, uppercase, at most 3 characters. */
export function sanitizeTag(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 3);
}

/** A savable tag is exactly 3 sanitized characters. */
export function isValidTag(tag: string): boolean {
  return /^[A-Z0-9]{3}$/.test(tag);
}

/** Build a leaderboard entry from a finished run. Returns null if the tag is invalid. */
export function entryFromRun(
  summary: RunSummary,
  rawTag: string,
  endedAt: string,
): LeaderboardEntry | null {
  const tag = sanitizeTag(rawTag);
  if (!isValidTag(tag)) return null;
  return {
    tag,
    score: summary.score,
    accuracy: summary.accuracy,
    medianResponseMs: summary.medianResponseMs,
    bestStreak: summary.bestStreak,
    correct: summary.correct,
    attempts: summary.attempts,
    endedAt,
    runId: summary.runId,
  };
}

/** Total ordering for the board; negative means `a` ranks ahead of `b`. */
export function compareEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  if (a.score !== b.score) return b.score - a.score;
  if (a.accuracy !== b.accuracy) return b.accuracy - a.accuracy;
  if (a.correct !== b.correct) return b.correct - a.correct;
  if (a.bestStreak !== b.bestStreak) return b.bestStreak - a.bestStreak;
  if (a.endedAt !== b.endedAt) return a.endedAt < b.endedAt ? -1 : 1;
  if (a.tag !== b.tag) return a.tag < b.tag ? -1 : 1;
  if (a.runId !== b.runId) return a.runId < b.runId ? -1 : 1;
  return 0;
}

/** Sorted, truncated copy of `entries` — the input array is not mutated. */
export function sortEntries(
  entries: readonly LeaderboardEntry[],
  limit: number = MAX_ENTRIES,
): LeaderboardEntry[] {
  return [...entries].sort(compareEntries).slice(0, limit);
}

/** Pure insert: returns a new sorted/truncated list containing `entry`. */
export function insertEntry(
  entries: readonly LeaderboardEntry[],
  entry: LeaderboardEntry,
  limit: number = MAX_ENTRIES,
): LeaderboardEntry[] {
  return sortEntries([...entries, entry], limit);
}

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/** Validate an untrusted stored value; returns a clean entry or null. */
export function validateEntry(value: unknown): LeaderboardEntry | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const tag = typeof v.tag === 'string' ? sanitizeTag(v.tag) : '';
  if (!isValidTag(tag)) return null;
  if (!isFiniteNonNegative(v.score)) return null;
  if (!isFiniteNonNegative(v.accuracy) || (v.accuracy as number) > 1) return null;
  if (!isFiniteNonNegative(v.bestStreak)) return null;
  if (!isFiniteNonNegative(v.correct)) return null;
  if (!isFiniteNonNegative(v.attempts)) return null;
  const median =
    v.medianResponseMs === null || isFiniteNonNegative(v.medianResponseMs)
      ? (v.medianResponseMs as number | null)
      : undefined;
  if (median === undefined) return null;
  if (typeof v.endedAt !== 'string' || Number.isNaN(Date.parse(v.endedAt))) return null;
  if (typeof v.runId !== 'string' || v.runId.length === 0) return null;
  return {
    tag,
    score: Math.round(v.score as number),
    accuracy: v.accuracy as number,
    medianResponseMs: median === null ? null : Math.round(median),
    bestStreak: Math.floor(v.bestStreak as number),
    correct: Math.floor(v.correct as number),
    attempts: Math.floor(v.attempts as number),
    endedAt: v.endedAt,
    runId: v.runId,
  };
}

/** In-memory storage for tests and as a safe fallback when localStorage is unavailable. */
export class MemoryLeaderboardStorage implements LeaderboardStorage {
  private entries: LeaderboardEntry[] = [];

  load(): LeaderboardEntry[] {
    return this.entries.map((e) => ({ ...e }));
  }

  save(entries: readonly LeaderboardEntry[]): boolean {
    this.entries = entries.map((e) => ({ ...e }));
    return true;
  }

  clear(): void {
    this.entries = [];
  }
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** localStorage-backed store. Corrupt data loads as an empty board, never throws. */
export class LocalStorageLeaderboardStorage implements LeaderboardStorage {
  constructor(
    private readonly storage: StorageLike | null = defaultLocalStorage(),
    private readonly key: string = LEADERBOARD_KEY,
  ) {}

  load(): LeaderboardEntry[] {
    if (!this.storage) return [];
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const valid = parsed
        .map(validateEntry)
        .filter((e): e is LeaderboardEntry => e !== null);
      return sortEntries(valid);
    } catch {
      return [];
    }
  }

  save(entries: readonly LeaderboardEntry[]): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, JSON.stringify(sortEntries(entries)));
      return true;
    } catch {
      // QuotaExceededError / SecurityError (private mode, blocked
      // cookies/storage) — the game loop continues, but the caller is
      // told the write did NOT persist so the UI never falsely reports
      // a saved score.
      return false;
    }
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.key);
    } catch {
      // See save(): booth play continues regardless.
    }
  }
}

function defaultLocalStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Load the current board (validated + sorted) from a store. */
export function loadLeaderboard(storage: LeaderboardStorage): LeaderboardEntry[] {
  return sortEntries(storage.load());
}

export interface AddEntryResult {
  /** The board as computed in memory (sorted/truncated, entry included). */
  entries: LeaderboardEntry[];
  /** True only if the board was actually persisted to storage. */
  persisted: boolean;
}

/**
 * Add one entry and persist the result, reporting whether persistence
 * actually succeeded. When `persisted` is false the in-memory board is
 * still returned for display, but nothing was stored — callers must not
 * tell the player the score was saved.
 */
export function addEntryWithResult(
  storage: LeaderboardStorage,
  entry: LeaderboardEntry,
): AddEntryResult {
  const next = insertEntry(loadLeaderboard(storage), entry);
  const persisted = storage.save(next);
  return { entries: next, persisted };
}

/** Add one entry and persist the result. Returns the new board. */
export function addEntry(
  storage: LeaderboardStorage,
  entry: LeaderboardEntry,
): LeaderboardEntry[] {
  return addEntryWithResult(storage, entry).entries;
}

/** Wipe the board (admin action only — see the booth UI guard). */
export function clearLeaderboard(storage: LeaderboardStorage): void {
  storage.clear();
}

/** Best score on the board, or null when empty. */
export function bestScore(entries: readonly LeaderboardEntry[]): number | null {
  return entries.length > 0 ? (entries[0] as LeaderboardEntry).score : null;
}
