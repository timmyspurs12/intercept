/**
 * Deterministic scoring rules for INTERCEPT//01. Pure functions only —
 * the renderer reports what happened, this module decides what it is worth.
 */

export const BASE_POINTS = 100;
export const MAX_SPEED_BONUS = 50;
/** Streak length at which the multiplier reaches its cap. */
export const STREAK_MULTIPLIER_CAP_AT = 10;

/** Multiplier from the streak held *before* this call: x1.0 .. x2.0. */
export function streakMultiplier(streakBefore: number): number {
  const effective = Math.min(Math.max(0, Math.floor(streakBefore)), STREAK_MULTIPLIER_CAP_AT);
  return 1 + effective * 0.1;
}

export interface CorrectCallInput {
  /** Milliseconds between the signal hiding and the player's call. */
  responseMs: number;
  /** Milliseconds allowed for this call (the difficulty window). */
  windowMs: number;
  /** Consecutive correct calls immediately before this one. */
  streakBefore: number;
}

export interface CorrectCallScore {
  points: number;
  base: number;
  speedBonus: number;
  multiplier: number;
}

/**
 * Score a correct intercept: base points, plus a speed bonus that fades
 * linearly to zero at the end of the answer window, all scaled by the
 * streak multiplier and rounded to a whole number.
 */
export function scoreCorrectCall(input: CorrectCallInput): CorrectCallScore {
  const ratio =
    input.windowMs > 0
      ? Math.min(1, Math.max(0, input.responseMs / input.windowMs))
      : 1;
  const speedBonus = Math.round(MAX_SPEED_BONUS * (1 - ratio));
  const multiplier = streakMultiplier(input.streakBefore);
  const points = Math.round((BASE_POINTS + speedBonus) * multiplier);
  return { points, base: BASE_POINTS, speedBonus, multiplier };
}

/** Median of a list of response times; null when there are no samples. */
export function medianResponseMs(times: readonly number[]): number | null {
  if (times.length === 0) return null;
  const sorted = [...times].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] as number;
  return Math.round(((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

/** Mean of a list of response times; null when there are no samples. */
export function averageResponseMs(times: readonly number[]): number | null {
  if (times.length === 0) return null;
  const total = times.reduce((sum, t) => sum + t, 0);
  return Math.round(total / times.length);
}

/** Accuracy as a 0..1 fraction; 0 when nothing was attempted. */
export function accuracy(correct: number, attempts: number): number {
  if (attempts <= 0) return 0;
  return correct / attempts;
}
