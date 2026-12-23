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
 *
 * Personal bests (Round 18): storage keeps ONE record per normalized
 * tag — that player's personal best — for every distinct tag ever seen
 * on this device. Records are never evicted for falling outside the
 * displayed top 10; `loadLeaderboard()` is only the top-10 display
 * view over the full persistent record set. A new run replaces its
 * tag's record only when its score is strictly higher; an equal or
 * lower score retains the previous record whole (timestamp and run ID
 * included). This is local browser identity only — no account, server
 * storage, or cross-device synchronisation.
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
  /**
   * Load ALL persistent player records (one personal best per tag),
   * never just the displayed top 10 — truncation for display is
   * `loadLeaderboard()`'s job. Adapters must not silently discard
   * lower-ranked players here.
   */
  load(): LeaderboardEntry[];
  /**
   * Persist entries (deduplicated to one record per tag). Returns
   * true only if the entries were actually stored; false when
   * storage is unavailable or the write failed (quota,
   * security/private-mode errors). Callers must not claim success
   * to the player when this returns false.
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

/** Normalized copy of an entry (sanitized tag), or null if the tag is invalid. */
function normalizedEntry(entry: LeaderboardEntry): LeaderboardEntry | null {
  const tag = sanitizeTag(entry.tag);
  return isValidTag(tag) ? { ...entry, tag } : null;
}

/**
 * Collapse records to one per normalized tag, retaining each tag's
 * highest-scoring record (score ties follow the board comparator, so
 * the survivor is deterministic). Returns every distinct player sorted
 * by the board ordering — NOT truncated; players outside the top 10
 * stay in persistent storage. Legacy v1 data with repeated tags is
 * healed by this on load/save without changing the storage key or
 * schema.
 */
export function dedupeByTag(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  const best = new Map<string, LeaderboardEntry>();
  for (const raw of entries) {
    const entry = normalizedEntry(raw);
    if (!entry) continue;
    const current = best.get(entry.tag);
    if (!current || compareEntries(entry, current) < 0) best.set(entry.tag, entry);
  }
  return [...best.values()].sort(compareEntries);
}

export type PersonalBestOutcome = 'registered' | 'updated' | 'retained';

export interface UpsertResult {
  /** All persistent records after the upsert (one per tag, sorted, untruncated). */
  records: LeaderboardEntry[];
  outcome: PersonalBestOutcome;
  tag: string;
  /** The tag's previous best record, or null for a newly registered player. */
  previousEntry: LeaderboardEntry | null;
  /**
   * The record now held for the tag: the new entry when registered or
   * updated, the untouched previous record when retained.
   */
  savedEntry: LeaderboardEntry;
}

/**
 * Pure personal-best upsert over the full record set. Existing
 * duplicates for the tag first collapse to their highest record
 * (legacy healing), then: no existing record → `registered`; strictly
 * higher score → the complete new record replaces the old (`updated`);
 * equal or lower score → the previous record is retained whole,
 * including its timestamp and run ID (`retained`). Throws TypeError
 * for a tag that is invalid after sanitization — callers build entries
 * via `entryFromRun()`, which already rejects those.
 */
export function upsertPersonalBest(
  entries: readonly LeaderboardEntry[],
  entry: LeaderboardEntry,
): UpsertResult {
  const incoming = normalizedEntry(entry);
  if (!incoming) {
    throw new TypeError(`Invalid leaderboard tag: ${JSON.stringify(entry.tag)}`);
  }
  const existing = dedupeByTag(entries);
  const previousEntry = existing.find((e) => e.tag === incoming.tag) ?? null;
  if (previousEntry === null) {
    return {
      records: dedupeByTag([...existing, incoming]),
      outcome: 'registered',
      tag: incoming.tag,
      previousEntry: null,
      savedEntry: incoming,
    };
  }
  if (incoming.score > previousEntry.score) {
    return {
      records: dedupeByTag([
        ...existing.filter((e) => e.tag !== incoming.tag),
        incoming,
      ]),
      outcome: 'updated',
      tag: incoming.tag,
      previousEntry,
      savedEntry: incoming,
    };
  }
  return {
    records: existing,
    outcome: 'retained',
    tag: incoming.tag,
    previousEntry,
    savedEntry: previousEntry,
  };
}

/**
 * Pure insert: upsert `entry` as its tag's personal best and return
 * ALL persistent records (sorted, one per tag, never truncated).
 * Display truncation to the top 10 is `sortEntries()` /
 * `loadLeaderboard()`'s job — persisting this result must never lose
 * players ranked below the display cut.
 */
export function insertEntry(
  entries: readonly LeaderboardEntry[],
  entry: LeaderboardEntry,
): LeaderboardEntry[] {
  return upsertPersonalBest(entries, entry).records;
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
    // Same invariant as the localStorage adapter: one record per tag,
    // every distinct player retained (no top-10 truncation).
    this.entries = dedupeByTag(entries);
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
      // All persistent records, legacy duplicates collapsed to each
      // tag's highest — deliberately NOT truncated to the top 10, so
      // players ranked below the display cut remain recognisable.
      return dedupeByTag(valid);
    } catch {
      return [];
    }
  }

  save(entries: readonly LeaderboardEntry[]): boolean {
    if (!this.storage) return false;
    try {
      // Persist every distinct player's record (deduplicated, sorted);
      // the top-10 limit applies only to display, never to storage.
      this.storage.setItem(this.key, JSON.stringify(dedupeByTag(entries)));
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

/**
 * Load ALL persistent player records from a store (one personal best
 * per tag, sorted, untruncated). This — not the displayed board — is
 * the source of truth recognised on a player's return.
 */
export function loadPlayerRecords(storage: LeaderboardStorage): LeaderboardEntry[] {
  return dedupeByTag(storage.load());
}

/** Load the displayed board: the top 10 persistent records, existing ordering. */
export function loadLeaderboard(storage: LeaderboardStorage): LeaderboardEntry[] {
  return sortEntries(loadPlayerRecords(storage), MAX_ENTRIES);
}

export interface AddEntryResult {
  /** The displayed board (top 10) as computed in memory. */
  entries: LeaderboardEntry[];
  /** Every persistent record as computed in memory (one per tag). */
  records: LeaderboardEntry[];
  /** True only if the record set was actually persisted to storage. */
  persisted: boolean;
  outcome: PersonalBestOutcome;
  tag: string;
  /** The tag's previous best, or null when newly registered. */
  previousEntry: LeaderboardEntry | null;
  /** The record now held for the tag (new record, or the retained previous one). */
  savedEntry: LeaderboardEntry;
}

/**
 * Player-facing outcome line for a save attempt. Only meaningful to
 * show as a success outcome when `persisted` is true — callers must
 * report storage failure instead when it is false.
 */
export function personalBestMessage(
  outcome: PersonalBestOutcome,
  savedEntry: LeaderboardEntry,
): string {
  switch (outcome) {
    case 'registered':
      return 'Player registered — personal best saved.';
    case 'updated':
      return 'New personal best! Your record has been updated.';
    case 'retained':
      return `Personal best remains ${savedEntry.score}. This run did not beat it.`;
  }
}

/**
 * Upsert one entry as its tag's personal best and persist the full
 * record set, reporting the outcome and whether persistence actually
 * succeeded. The comparison runs against ALL stored records (never
 * just the displayed top 10), so a player ranked below the display
 * cut is still recognised. When `persisted` is false the in-memory
 * result is still returned for display, but nothing was stored —
 * callers must not tell the player the score was saved.
 */
export function addEntryWithResult(
  storage: LeaderboardStorage,
  entry: LeaderboardEntry,
): AddEntryResult {
  const upsert = upsertPersonalBest(loadPlayerRecords(storage), entry);
  const persisted = storage.save(upsert.records);
  return {
    entries: sortEntries(upsert.records, MAX_ENTRIES),
    records: upsert.records,
    persisted,
    outcome: upsert.outcome,
    tag: upsert.tag,
    previousEntry: upsert.previousEntry,
    savedEntry: upsert.savedEntry,
  };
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
