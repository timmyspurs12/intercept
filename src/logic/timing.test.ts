import { describe, expect, it } from 'vitest';
import { MAX_FRAME_DT_MS, computeFrameDelta } from './timing';
import { RunState } from './run';

describe('computeFrameDelta (fake clocks)', () => {
  it('returns 0 on the first frame', () => {
    expect(computeFrameDelta(1000, null)).toEqual({ dtMs: 0, currentMs: 1000 });
  });

  it('passes through normal 60fps deltas', () => {
    let prev: number | null = null;
    let total = 0;
    for (let i = 0; i <= 60; i++) {
      const step = computeFrameDelta(i * (1000 / 60), prev);
      prev = step.currentMs;
      total += step.dtMs;
    }
    expect(total).toBeCloseTo(1000, 6);
  });

  it('low frame rate: 75s of wall time at 5fps still sums to 75s (no stretch)', () => {
    // Regression for S4: the old 50ms frame clamp would only advance
    // 375 frames * 50ms = 18.75s of game time for 75s of wall time.
    const run = new RunState();
    run.start('fps-test');
    let prev: number | null = null;
    let wall = 0;
    for (let t = 0; t <= 75_000; t += 200) {
      const step = computeFrameDelta(t, prev);
      prev = step.currentMs;
      wall += step.dtMs;
      run.tick(step.dtMs);
    }
    expect(wall).toBe(75_000);
    expect(run.isOver).toBe(true);
    expect(run.summary().endReason).toBe('time');
    expect(run.summary().durationMs).toBe(75_000);
  });

  it('low frame rate: 2fps frames are not clamped away', () => {
    let prev: number | null = null;
    let total = 0;
    for (let t = 0; t <= 10_000; t += 500) {
      const step = computeFrameDelta(t, prev);
      prev = step.currentMs;
      total += step.dtMs;
    }
    expect(total).toBe(10_000);
  });

  it('clamps a pathological single-frame gap to MAX_FRAME_DT_MS', () => {
    expect(computeFrameDelta(60_000, 1000).dtMs).toBe(MAX_FRAME_DT_MS);
    expect(computeFrameDelta(60_000, 1000, 250).dtMs).toBe(250);
  });

  it('backwards or duplicate timestamps yield 0 and re-baseline', () => {
    expect(computeFrameDelta(500, 1000)).toEqual({ dtMs: 0, currentMs: 500 });
    expect(computeFrameDelta(1000, 1000)).toEqual({ dtMs: 0, currentMs: 1000 });
    // Next sane frame after a backwards jump measures from the new baseline.
    expect(computeFrameDelta(516, 500).dtMs).toBe(16);
  });

  it('non-finite timestamps yield 0 without poisoning the clock', () => {
    expect(computeFrameDelta(Number.NaN, 1000)).toEqual({ dtMs: 0, currentMs: 1000 });
    expect(computeFrameDelta(1016, Number.NaN).dtMs).toBe(0);
  });
});
