/**
 * Run state machine: timer, integrity, streaks and counters for one
 * 75-second run. Pure logic — the Phaser scene advances it with `tick(dt)`
 * and reports calls with `answer(...)` / `timeoutChallenge()`.
 *
 * Invariants (covered by tests):
 * - A run ends when the timer expires OR integrity reaches zero, never later
 *   than MAX_RUN_DURATION_MS.
 * - After the run ends, answers/timeouts are ignored.
 * - Each challenge can be scored at most once: answering or timing out
 *   clears the pending challenge, so a double-tap cannot double-count.
 * - `reset()` / a fresh `start()` leaves no trace of the previous player.
 */
import type { Challenge } from './challenge';
import { RUN_DURATION_MS } from './challenge';
import {
  accuracy,
  averageResponseMs,
  medianResponseMs,
  scoreCorrectCall,
} from './scoring';

export const MAX_INTEGRITY = 3;

export type RunEndReason = 'time' | 'integrity';
export type RunPhase = 'idle' | 'running' | 'ended';

export interface AnswerResult {
  kind: 'correct' | 'wrong' | 'timeout' | 'ignored';
  points: number;
  /** Current streak after this call (0 after a miss/timeout). */
  streak: number;
  integrity: number;
  runEnded: boolean;
}

export interface RunSummary {
  runId: string;
  score: number;
  correct: number;
  wrong: number;
  timeouts: number;
  attempts: number;
  accuracy: number;
  medianResponseMs: number | null;
  averageResponseMs: number | null;
  bestStreak: number;
  currentStreak: number;
  integrity: number;
  endReason: RunEndReason | null;
  /** Active gameplay time consumed, in ms (excludes the ready countdown). */
  durationMs: number;
}

export class RunState {
  phase: RunPhase = 'idle';
  runId = '';

  private timeRemainingMs = RUN_DURATION_MS;
  private elapsedMs = 0;
  private integrity = MAX_INTEGRITY;
  private score = 0;
  private correct = 0;
  private wrong = 0;
  private timeouts = 0;
  private streak = 0;
  private bestStreak = 0;
  private responseTimes: number[] = [];
  private endReason: RunEndReason | null = null;
  private pending: Challenge | null = null;

  /** Begin a fresh run. Resets every counter so no state can leak across players. */
  start(runId: string): void {
    this.phase = 'running';
    this.runId = runId;
    this.timeRemainingMs = RUN_DURATION_MS;
    this.elapsedMs = 0;
    this.integrity = MAX_INTEGRITY;
    this.score = 0;
    this.correct = 0;
    this.wrong = 0;
    this.timeouts = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.responseTimes = [];
    this.endReason = null;
    this.pending = null;
  }

  /** Return to a clean idle state (attract mode / after results). */
  reset(): void {
    this.phase = 'idle';
    this.runId = '';
    this.timeRemainingMs = RUN_DURATION_MS;
    this.elapsedMs = 0;
    this.integrity = MAX_INTEGRITY;
    this.score = 0;
    this.correct = 0;
    this.wrong = 0;
    this.timeouts = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.responseTimes = [];
    this.endReason = null;
    this.pending = null;
  }

  get isRunning(): boolean {
    return this.phase === 'running';
  }

  get isOver(): boolean {
    return this.phase === 'ended';
  }

  get remainingMs(): number {
    return Math.max(0, this.timeRemainingMs);
  }

  get elapsed(): number {
    return this.elapsedMs;
  }

  get currentIntegrity(): number {
    return this.integrity;
  }

  get currentStreak(): number {
    return this.streak;
  }

  get pendingChallenge(): Challenge | null {
    return this.pending;
  }

  /** Make a generated challenge answerable. */
  setChallenge(challenge: Challenge): void {
    if (this.phase !== 'running') return;
    this.pending = challenge;
  }

  /**
   * Advance the run clock. Returns true on the tick that ends the run.
   * No-op before start or after the run has ended.
   */
  tick(dtMs: number): boolean {
    if (this.phase !== 'running' || dtMs <= 0) return false;
    this.timeRemainingMs -= dtMs;
    this.elapsedMs += dtMs;
    if (this.timeRemainingMs <= 0) {
      this.timeRemainingMs = 0;
      this.end('time');
      return true;
    }
    return false;
  }

  /**
   * Score the player's call for the pending challenge. The first valid
   * call consumes the challenge; later calls are ignored.
   */
  answer(pickedNode: number, responseMs: number, windowMs: number): AnswerResult {
    if (this.phase !== 'running' || !this.pending) {
      return this.ignoredResult();
    }
    const challenge = this.pending;
    this.pending = null;

    if (pickedNode === challenge.answer) {
      const { points } = scoreCorrectCall({
        responseMs,
        windowMs,
        streakBefore: this.streak,
      });
      this.score += points;
      this.correct += 1;
      this.responseTimes.push(Math.round(responseMs));
      this.streak += 1;
      this.bestStreak = Math.max(this.bestStreak, this.streak);
      return {
        kind: 'correct',
        points,
        streak: this.streak,
        integrity: this.integrity,
        runEnded: false,
      };
    }

    this.wrong += 1;
    this.applyMiss();
    return {
      kind: 'wrong',
      points: 0,
      streak: this.streak,
      integrity: this.integrity,
      runEnded: this.isOver,
    };
  }

  /** The answer window expired with no call: counts as a miss, no response sample. */
  timeoutChallenge(): AnswerResult {
    if (this.phase !== 'running' || !this.pending) {
      return this.ignoredResult();
    }
    this.pending = null;
    this.timeouts += 1;
    this.applyMiss();
    return {
      kind: 'timeout',
      points: 0,
      streak: this.streak,
      integrity: this.integrity,
      runEnded: this.isOver,
    };
  }

  summary(): RunSummary {
    const attempts = this.correct + this.wrong + this.timeouts;
    return {
      runId: this.runId,
      score: this.score,
      correct: this.correct,
      wrong: this.wrong,
      timeouts: this.timeouts,
      attempts,
      accuracy: accuracy(this.correct, attempts),
      medianResponseMs: medianResponseMs(this.responseTimes),
      averageResponseMs: averageResponseMs(this.responseTimes),
      bestStreak: this.bestStreak,
      currentStreak: this.streak,
      integrity: this.integrity,
      endReason: this.endReason,
      durationMs: Math.round(this.elapsedMs),
    };
  }

  private applyMiss(): void {
    this.streak = 0;
    this.integrity = Math.max(0, this.integrity - 1);
    if (this.integrity <= 0) this.end('integrity');
  }

  private end(reason: RunEndReason): void {
    this.phase = 'ended';
    this.endReason = reason;
    this.pending = null;
  }

  private ignoredResult(): AnswerResult {
    return {
      kind: 'ignored',
      points: 0,
      streak: this.streak,
      integrity: this.integrity,
      runEnded: this.isOver,
    };
  }
}
