/**
 * Wall-clock frame timing for gameplay.
 *
 * Phaser frame deltas are clamped by the renderer (and must be clamped
 * here in the old code to avoid spiral-of-death), but clamping the
 * *game* delta to 50ms meant that below ~20fps game time ran slower
 * than real time — a "75 second" run could take 150s+ of wall time on a
 * struggling booth laptop (audit S4). Instead, the scene derives each
 * frame's delta from a monotonic wall clock (`performance.now()`), so
 * elapsed gameplay time tracks real time at any frame rate. A generous
 * per-frame cap still guards against pathological single-frame gaps
 * (debugger pauses, OS suspends); the hidden-tab case is handled
 * separately by aborting the run (see GameScene visibility handling),
 * so the cap is a safety net, not the normal path.
 */

export const MAX_FRAME_DT_MS = 1000;

export interface FrameDelta {
  /** Milliseconds to advance gameplay by this frame. */
  dtMs: number;
  /** Timestamp to feed back as `previousMs` on the next frame. */
  currentMs: number;
}

/**
 * Compute this frame's delta from monotonic timestamps.
 * - First frame (previousMs null): dt 0.
 * - Non-finite or backwards timestamps: dt 0, clock re-baselined.
 * - Otherwise dt = now - previous, clamped to [0, maxMs].
 */
export function computeFrameDelta(
  nowMs: number,
  previousMs: number | null,
  maxMs: number = MAX_FRAME_DT_MS,
): FrameDelta {
  if (!Number.isFinite(nowMs)) {
    return { dtMs: 0, currentMs: previousMs ?? 0 };
  }
  if (previousMs === null || !Number.isFinite(previousMs)) {
    return { dtMs: 0, currentMs: nowMs };
  }
  const raw = nowMs - previousMs;
  if (raw <= 0) {
    return { dtMs: 0, currentMs: nowMs };
  }
  return { dtMs: Math.min(raw, maxMs), currentMs: nowMs };
}
