/**
 * INTERCEPT//01 beginner tutorial — pure helpers (Round 17).
 *
 * Owns only (a) the versioned completion flag persistence, with a
 * safe in-memory fallback when localStorage is unavailable, and
 * (b) construction of the deterministic unscored practice example,
 * derived from the production bounce implementation
 * (`nextStepState` in challenge.ts) so the tutorial can never teach
 * rules the game does not use. DOM wiring lives in main.ts; no
 * scoring, leaderboard or run state is touched here.
 */
import { nextStepState, nodeIndex, type Velocity } from './challenge';

export const TUTORIAL_STORAGE_KEY = 'intercept01.tutorial.completed.v1';

export type TutorialStatus = 'completed' | 'skipped';

interface StoredTutorial {
  v: 1;
  status: TutorialStatus;
  at: number;
}

/** In-memory fallback used when localStorage is unavailable/blocked. */
let memoryStatus: TutorialStatus | null = null;

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function parseStored(raw: string | null): TutorialStatus | null {
  if (!raw) return null;
  if (raw === 'completed' || raw === 'skipped') return raw;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredTutorial>;
    if (parsed.status === 'completed' || parsed.status === 'skipped') {
      return parsed.status;
    }
  } catch {
    // fall through to null
  }
  return null;
}

/** Last recorded tutorial outcome, or null if never completed/skipped. */
export function loadTutorialStatus(): TutorialStatus | null {
  const storage = getStorage();
  if (storage) {
    try {
      const parsed = parseStored(storage.getItem(TUTORIAL_STORAGE_KEY));
      if (parsed) return parsed;
    } catch {
      // storage blocked — fall through to the in-memory copy
    }
  }
  return memoryStatus;
}

/** Record completed/skipped; never throws (safe fallback built in). */
export function recordTutorialOutcome(status: TutorialStatus): void {
  memoryStatus = status;
  const storage = getStorage();
  if (!storage) return;
  try {
    const payload: StoredTutorial = { v: 1, status, at: Date.now() };
    storage.setItem(TUTORIAL_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // In-memory fallback above still carries the outcome this session.
  }
}

// ------------------------------------------------------------ practice

export interface PracticeExample {
  /** Node indices of the shown cyan path, in visit order (incl. start). */
  shown: number[];
  /** The correct next node after the last shown node. */
  answer: number;
  /** Index into `shown` of the node landed on by the first reflected (bounce) step. */
  bounceAtShownIndex: number;
}

/**
 * Deterministic practice example with a wall bounce, derived step by
 * step with the production `nextStepState` (velocity carried forward
 * across reflections, exactly as the game walks its paths):
 *
 *   start node 6 (row 1, col 2), velocity (+1 col, +1 row)
 *   shown: 6 → 11 → 14 → 9     (the 11→14 step hits the right wall:
 *                               column velocity reverses, signal
 *                               reflects back inside to column 2)
 *   answer: 9 → 4              (one more stateful step)
 */
export function buildPracticeExample(): PracticeExample {
  const start = nodeIndex(1, 2);
  let velocity: Velocity = { x: 1, y: 1 };
  const shown: number[] = [start];
  let bounceAtShownIndex = -1;
  for (let i = 0; i < 3; i++) {
    const next = nextStepState(shown[shown.length - 1] as number, velocity);
    if (
      bounceAtShownIndex < 0 &&
      (next.velocity.x !== velocity.x || next.velocity.y !== velocity.y)
    ) {
      bounceAtShownIndex = shown.length;
    }
    velocity = next.velocity;
    shown.push(next.index);
  }
  const answer = nextStepState(shown[shown.length - 1] as number, velocity).index;
  if (bounceAtShownIndex < 0) {
    // Construction invariant: this fixed example always bounces.
    throw new Error('practice example lost its wall bounce');
  }
  return { shown, answer, bounceAtShownIndex };
}
