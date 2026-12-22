import { describe, expect, it } from 'vitest';
import {
  buildPath,
  difficultyAt,
  generateChallenge,
  mulberry32,
  nextStepState,
  nodeCol,
  nodeIndex,
  nodeRow,
  stepNode,
  type Challenge,
  type Velocity,
} from './challenge';

/**
 * Independent oracle for the bounce rule, derived from first principles
 * and deliberately NOT using the production stepper: unfold the axis —
 * position at time t is start + v*t on an infinite strip, folded back
 * into [0, size) with period 2*(size-1) (0,1,2,3,2,1,0,1… for size 4).
 */
function foldAxis(start: number, v: number, t: number, size = 4): number {
  const period = 2 * (size - 1);
  let u = (start + v * t) % period;
  if (u < 0) u += period;
  return u < size ? u : period - u;
}

function expectedPath(start: number, initialVelocity: Velocity, steps: number): number[] {
  const path: number[] = [];
  for (let t = 0; t <= steps; t++) {
    path.push(
      nodeIndex(
        foldAxis(nodeRow(start), initialVelocity.y, t),
        foldAxis(nodeCol(start), initialVelocity.x, t),
      ),
    );
  }
  return path;
}

/** Velocity in effect after the last shown step = displacement of that step, per axis. */
function expectedFinalVelocity(c: { path: number[] }): Velocity {
  const last = c.path[c.path.length - 1] as number;
  const prev = c.path[c.path.length - 2] as number;
  return { x: nodeCol(last) - nodeCol(prev), y: nodeRow(last) - nodeRow(prev) };
}

function assertValidChallenge(c: Challenge, hasDecoyExpected: boolean): void {
  // Everything in bounds.
  for (const n of [...c.path, c.answer]) {
    expect(n).toBeGreaterThanOrEqual(0);
    expect(n).toBeLessThan(16);
  }
  // Shown path matches the independent folded-traversal oracle exactly
  // (this is what catches "reflect position but not velocity" bugs:
  // the signal must traverse back across the grid after a bounce).
  expect(c.path).toEqual(expectedPath(c.path[0] as number, c.velocity, c.path.length - 1));
  // First shown displacement equals the initial velocity (no immediate
  // bounce by construction), so the velocity is directly observable.
  const first = c.path[0] as number;
  const second = c.path[1] as number;
  expect(nodeCol(second) - nodeCol(first)).toBe(c.velocity.x);
  expect(nodeRow(second) - nodeRow(first)).toBe(c.velocity.y);
  // Final velocity matches the last shown displacement (independent check
  // that reflections were applied to the velocity, not just the position).
  expect(c.finalVelocity).toEqual(expectedFinalVelocity(c));
  // Exactly one correct answer: the folded position one step beyond the
  // shown path. Never "stay where it vanished".
  const steps = c.path.length - 1;
  const expectedAnswer = nodeIndex(
    foldAxis(nodeRow(first), c.velocity.y, steps + 1),
    foldAxis(nodeCol(first), c.velocity.x, steps + 1),
  );
  expect(c.answer).toBe(expectedAnswer);
  expect(c.answer).not.toBe(c.path[c.path.length - 1] as number);
  expect(c.path.length).toBeGreaterThanOrEqual(4);

  if (hasDecoyExpected && c.decoy) {
    const d = c.decoy;
    for (const n of [...d.path, d.answer]) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(16);
    }
    // Decoy follows the same correct traversal rule from its own start.
    expect(d.path).toEqual(expectedPath(d.path[0] as number, d.velocity, d.path.length - 1));
    expect(d.finalVelocity).toEqual(expectedFinalVelocity(d));
    const dSteps = d.path.length - 1;
    expect(d.answer).toBe(
      nodeIndex(
        foldAxis(nodeRow(d.path[0] as number), d.velocity.y, dSteps + 1),
        foldAxis(nodeCol(d.path[0] as number), d.velocity.x, dSteps + 1),
      ),
    );
    // Decoy must not interfere: shown path avoids every primary shown
    // node AND the primary answer node; its own answer collides with
    // neither the primary answer nor the primary's vanishing node.
    for (const n of d.path) {
      expect(c.path).not.toContain(n);
      expect(n).not.toBe(c.answer);
    }
    expect(d.answer).not.toBe(c.answer);
    expect(d.answer).not.toBe(c.path[c.path.length - 1] as number);
  }
}

describe('golden paths — literal expected traversal (independent of the stepper)', () => {
  it('horizontal right: 1 → 2 → 3 → 2 → 1 → 0 → 1 (full traversal after bounce)', () => {
    expect(buildPath(nodeIndex(0, 1), { x: 1, y: 0 }, 6)).toEqual([
      nodeIndex(0, 1),
      nodeIndex(0, 2),
      nodeIndex(0, 3),
      nodeIndex(0, 2),
      nodeIndex(0, 1),
      nodeIndex(0, 0),
      nodeIndex(0, 1),
    ]);
  });

  it('horizontal left: bounces off the left wall and traverses back', () => {
    expect(buildPath(nodeIndex(2, 2), { x: -1, y: 0 }, 5)).toEqual([
      nodeIndex(2, 2),
      nodeIndex(2, 1),
      nodeIndex(2, 0),
      nodeIndex(2, 1),
      nodeIndex(2, 2),
      nodeIndex(2, 3),
    ]);
  });

  it('vertical down: 1 → 2 → 3 → 2 → 1 → 0 → 1', () => {
    expect(buildPath(nodeIndex(1, 0), { x: 0, y: 1 }, 6)).toEqual([
      nodeIndex(1, 0),
      nodeIndex(2, 0),
      nodeIndex(3, 0),
      nodeIndex(2, 0),
      nodeIndex(1, 0),
      nodeIndex(0, 0),
      nodeIndex(1, 0),
    ]);
  });

  it('vertical up: bounces off the top wall and traverses back', () => {
    expect(buildPath(nodeIndex(2, 3), { x: 0, y: -1 }, 5)).toEqual([
      nodeIndex(2, 3),
      nodeIndex(1, 3),
      nodeIndex(0, 3),
      nodeIndex(1, 3),
      nodeIndex(2, 3),
      nodeIndex(3, 3),
    ]);
  });

  it('diagonal simultaneous corner reflection flips both axes at once', () => {
    // (1,1) → (2,2) → (3,3) → corner: both flip → (2,2) → (1,1) → (0,0)
    expect(buildPath(nodeIndex(1, 1), { x: 1, y: 1 }, 5)).toEqual([
      nodeIndex(1, 1),
      nodeIndex(2, 2),
      nodeIndex(3, 3),
      nodeIndex(2, 2),
      nodeIndex(1, 1),
      nodeIndex(0, 0),
    ]);
  });

  it('diagonal single-axis bounce flips only that axis', () => {
    // (0,1) → (1,2) → (2,3) → col flips → (3,2) → row flips → (2,1) → (1,0) → col flips → (0,1)
    expect(buildPath(nodeIndex(0, 1), { x: 1, y: 1 }, 6)).toEqual([
      nodeIndex(0, 1),
      nodeIndex(1, 2),
      nodeIndex(2, 3),
      nodeIndex(3, 2),
      nodeIndex(2, 1),
      nodeIndex(1, 0),
      nodeIndex(0, 1),
    ]);
  });

  it('multiple consecutive bounces keep traversing (period-6 cycle, not period-2 oscillation)', () => {
    expect(buildPath(nodeIndex(1, 0), { x: 1, y: 0 }, 12)).toEqual([
      nodeIndex(1, 0),
      nodeIndex(1, 1),
      nodeIndex(1, 2),
      nodeIndex(1, 3),
      nodeIndex(1, 2),
      nodeIndex(1, 1),
      nodeIndex(1, 0),
      nodeIndex(1, 1),
      nodeIndex(1, 2),
      nodeIndex(1, 3),
      nodeIndex(1, 2),
      nodeIndex(1, 1),
      nodeIndex(1, 0),
    ]);
  });
});

describe('nextStepState velocity reversal (literal expectations)', () => {
  it('reverses vx at the right wall only', () => {
    expect(nextStepState(nodeIndex(0, 3), { x: 1, y: 0 })).toEqual({
      index: nodeIndex(0, 2),
      velocity: { x: -1, y: 0 },
    });
  });

  it('reverses vx at the left wall only', () => {
    expect(nextStepState(nodeIndex(0, 0), { x: -1, y: 0 })).toEqual({
      index: nodeIndex(0, 1),
      velocity: { x: 1, y: 0 },
    });
  });

  it('reverses vy at the bottom and top walls only', () => {
    expect(nextStepState(nodeIndex(3, 1), { x: 0, y: 1 })).toEqual({
      index: nodeIndex(2, 1),
      velocity: { x: 0, y: -1 },
    });
    expect(nextStepState(nodeIndex(0, 1), { x: 0, y: -1 })).toEqual({
      index: nodeIndex(1, 1),
      velocity: { x: 0, y: 1 },
    });
  });

  it('flips both axes on a simultaneous corner hit', () => {
    expect(nextStepState(nodeIndex(3, 3), { x: 1, y: 1 })).toEqual({
      index: nodeIndex(2, 2),
      velocity: { x: -1, y: -1 },
    });
    expect(nextStepState(nodeIndex(0, 0), { x: -1, y: -1 })).toEqual({
      index: nodeIndex(1, 1),
      velocity: { x: 1, y: 1 },
    });
  });

  it('leaves velocity unchanged when no wall is hit (including a zero axis)', () => {
    expect(nextStepState(nodeIndex(1, 1), { x: 1, y: -1 })).toEqual({
      index: nodeIndex(0, 2),
      velocity: { x: 1, y: -1 },
    });
    expect(nextStepState(nodeIndex(1, 3), { x: 1, y: 0 })).toEqual({
      index: nodeIndex(1, 2),
      velocity: { x: -1, y: 0 },
    });
  });

  it('stepNode agrees with nextStepState for a single step (current-velocity semantics)', () => {
    expect(stepNode(nodeIndex(1, 1), { x: 1, y: 0 })).toBe(nodeIndex(1, 2));
    expect(stepNode(nodeIndex(0, 3), { x: 1, y: 0 })).toBe(nodeIndex(0, 2));
    expect(stepNode(nodeIndex(3, 3), { x: 1, y: 1 })).toBe(nodeIndex(2, 2));
  });
});

describe('generateChallenge validity (seed sweep vs independent oracle)', () => {
  it.each([0, 22_000, 60_000, 75_000])(
    'produces valid challenges at elapsed=%ims',
    (elapsed) => {
      for (let seed = 0; seed < 500; seed++) {
        const rng = mulberry32(seed * 7919 + elapsed);
        const difficulty = difficultyAt(elapsed, 9);
        const c = generateChallenge(rng, 0, difficulty);
        assertValidChallenge(c, difficulty.hasDecoy);
        expect(c.path.length).toBe(difficulty.showSteps + 1);
      }
    },
  );

  it('matches a hand-traced golden challenge for seed 42', () => {
    // Draws: start (2,1)=9, velocity (+1,+1) (no immediate bounce).
    // (2,1) → (3,2) → row flips → (2,3) → col flips → (1,2); final (−1,−1); answer (0,1)=1.
    const c = generateChallenge(mulberry32(42), 0, difficultyAt(0, 0));
    expect(c.path).toEqual([9, 14, 11, 6]);
    expect(c.velocity).toEqual({ x: 1, y: 1 });
    expect(c.finalVelocity).toEqual({ x: -1, y: -1 });
    expect(c.answer).toBe(1);
  });

  it('is deterministic for the same seed (whole streams)', () => {
    const streamA: Challenge[] = [];
    const streamB: Challenge[] = [];
    const rngA = mulberry32(42);
    const rngB = mulberry32(42);
    for (let round = 0; round < 5; round++) {
      streamA.push(generateChallenge(rngA, round, difficultyAt(round * 10_000, round)));
      streamB.push(generateChallenge(rngB, round, difficultyAt(round * 10_000, round)));
    }
    expect(streamA).toEqual(streamB);
  });

  it('anti-degeneracy: the previous-node heuristic is nowhere near 100%', () => {
    // Regression guard for audit S1: with correct traversal the answer is
    // the previous node only when the signal vanished at a wall moving
    // outward — a minority of challenges, never all of them.
    const rng = mulberry32(12345);
    let prevHits = 0;
    let firstHits = 0;
    const total = 20_000;
    for (let round = 0; round < total; round++) {
      const c = generateChallenge(rng, round, difficultyAt(0, 0));
      if (c.answer === c.path[c.path.length - 2]) prevHits++;
      if (c.answer === c.path[0]) firstHits++;
    }
    expect(prevHits / total).toBeLessThan(0.75);
    expect(firstHits / total).toBeLessThan(0.75);

    // Late game too: with 4 shown steps neither degenerate heuristic
    // (always-previous / always-first) may approach 100%.
    const lateRng = mulberry32(6789);
    let latePrev = 0;
    let lateFirst = 0;
    for (let round = 0; round < total; round++) {
      const c = generateChallenge(lateRng, round, difficultyAt(75_000, 30));
      if (c.answer === c.path[c.path.length - 2]) latePrev++;
      if (c.answer === c.path[0]) lateFirst++;
    }
    expect(latePrev / total).toBeLessThan(0.75);
    expect(lateFirst / total).toBeLessThan(0.75);
  });
});

describe('difficultyAt ramp', () => {
  it('starts gentle: 3 shown steps, slow signal, long window, no decoy early by time', () => {
    const d = difficultyAt(0, 0);
    expect(d.showSteps).toBe(3);
    expect(d.stepIntervalMs).toBe(430);
    expect(d.responseWindowMs).toBe(2800);
    expect(d.hasDecoy).toBe(false);
  });

  it('ends fast: longer trail, quicker signal, shorter window', () => {
    const d = difficultyAt(75_000, 20);
    // Capped at 4: 5 shown steps would make the answer always equal the
    // start node on a 4-grid (period-6 bounce cycle) — see difficultyAt.
    expect(d.showSteps).toBe(4);
    expect(d.stepIntervalMs).toBe(250);
    expect(d.responseWindowMs).toBe(1500);
    expect(d.hasDecoy).toBe(true);
  });

  it('introduces decoys after the base mechanic is learned', () => {
    expect(difficultyAt(21_999, 0).hasDecoy).toBe(false);
    expect(difficultyAt(22_000, 0).hasDecoy).toBe(true);
    expect(difficultyAt(0, 8).hasDecoy).toBe(true);
  });

  it('clamps beyond the run duration', () => {
    expect(difficultyAt(10_000_000, 999)).toEqual(difficultyAt(75_000, 999));
  });
});
