/**
 * Challenge generation for INTERCEPT//01.
 *
 * Pure module: no Phaser, no DOM, no wall-clock. Given a seeded RNG and a
 * difficulty snapshot it produces one micro-round that always has exactly
 * one correct answer.
 *
 * Mechanic: a signal starts on a grid node and moves with a constant
 * velocity (king-move: dx, dy in -1..1, not both zero), bouncing off the
 * arena walls. The player watches a short shown path, the signal is hidden,
 * and the player must call the next node the signal would reach. The answer
 * is defined as `stepNode(lastShownNode, velocity)` using the same bounce
 * rule, so every generated challenge is provably unambiguous by construction.
 */

export const GRID_SIZE = 4;
export const NODE_COUNT = GRID_SIZE * GRID_SIZE;

/** Run length target (75 s) and hard ceiling (3 min) from the brief. */
export const RUN_DURATION_MS = 75_000;
export const MAX_RUN_DURATION_MS = 180_000;

export interface Velocity {
  readonly x: number;
  readonly y: number;
}

export interface DecoySignal {
  /** Nodes shown while the decoy travels (includes its start node). */
  path: number[];
  /** Initial velocity at path[0] (the direction of the first shown step). */
  velocity: Velocity;
  /** Effective velocity after the last shown step; the answer steps with this. */
  finalVelocity: Velocity;
  /** Where the decoy would go next — never the primary's answer. */
  answer: number;
}

export interface Challenge {
  /** 0-based micro-round index within the run. */
  id: number;
  /** Shown nodes, start first. Length >= 2; the last entry is where the signal hides. */
  path: number[];
  /** Initial velocity at path[0] (the direction of the first shown step). */
  velocity: Velocity;
  /** Effective velocity after the last shown step; the answer steps with this. */
  finalVelocity: Velocity;
  /** The single correct intercept node. */
  answer: number;
  /** Optional later-run distractor. Visually distinct (amber, dimmer); never shares the primary answer. */
  decoy?: DecoySignal;
}

export interface Difficulty {
  /** Number of moves shown before the signal hides (path length = showSteps + 1). */
  showSteps: number;
  /** Milliseconds per node-to-node step while showing. */
  stepIntervalMs: number;
  /** Milliseconds the player has to answer once the signal hides. */
  responseWindowMs: number;
  /** Pause at the last shown node before hiding, in ms. */
  hideDelayMs: number;
  hasDecoy: boolean;
}

/** Node index helpers. Nodes are row-major: index = row * GRID_SIZE + col. */
export function nodeRow(index: number): number {
  return Math.floor(index / GRID_SIZE);
}
export function nodeCol(index: number): number {
  return index % GRID_SIZE;
}
export function nodeIndex(row: number, col: number): number {
  return row * GRID_SIZE + col;
}

/**
 * Advance one axis by one step, reversing the axis velocity when the next
 * position would leave the grid. Returns [nextPosition, nextVelocity].
 * With |v| <= 1 and a single step, reversing moves back to the inside
 * neighbour (e.g. at column 3 with vx=+1 → column 2 with vx=−1), and
 * movement then continues in the reflected direction on later steps.
 */
function advanceAxis(pos: number, v: number, size: number): [number, number] {
  let nextPos = pos + v;
  let nextV = v;
  if (nextPos < 0 || nextPos >= size) {
    nextV = -v;
    nextPos = pos + nextV;
  }
  return [nextPos, nextV];
}

/**
 * One stateful step: move from `index` with the *current effective*
 * `velocity`, flipping each axis independently when its next position
 * would leave the grid (a diagonal corner hit flips both axes). Returns
 * the next node and the velocity now in effect. Position and velocity
 * must always be advanced together like this — reusing a stale velocity
 * after a bounce is what made paths oscillate against walls (audit S1).
 */
export function nextStepState(
  index: number,
  velocity: Velocity,
): { index: number; velocity: Velocity } {
  const [row, vy] = advanceAxis(nodeRow(index), velocity.y, GRID_SIZE);
  const [col, vx] = advanceAxis(nodeCol(index), velocity.x, GRID_SIZE);
  return { index: nodeIndex(row, col), velocity: { x: vx, y: vy } };
}

/**
 * Next node for a single step given the *current effective* velocity.
 * Equivalent to `nextStepState(index, velocity).index` — kept as a
 * convenience for one-step lookups. For multi-step paths use
 * `buildPath`/`nextStepState`, which carry the reflected velocity forward;
 * calling this repeatedly with the same velocity object is incorrect
 * after a bounce.
 */
export function stepNode(index: number, velocity: Velocity): number {
  return nextStepState(index, velocity).index;
}

/** Deterministic PRNG (mulberry32). Same seed => same stream, always. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALL_VELOCITIES: Velocity[] = [
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
];

function randomInt(rng: () => number, maxExclusive: number): number {
  return Math.floor(rng() * maxExclusive);
}

/**
 * Walk `steps` stateful moves from `start` with initial `velocity`,
 * flipping axis velocities at walls, returning every visited node
 * (including the start) and the velocity in effect after the last step.
 */
function walkPath(
  start: number,
  velocity: Velocity,
  steps: number,
): { path: number[]; endVelocity: Velocity } {
  const path = [start];
  let current = start;
  let currentVelocity = velocity;
  for (let i = 0; i < steps; i++) {
    const next = nextStepState(current, currentVelocity);
    current = next.index;
    currentVelocity = next.velocity;
    path.push(current);
  }
  return { path, endVelocity: currentVelocity };
}

/**
 * Walk `steps` moves from `start` with initial `velocity`, returning
 * every visited node including the start. Traversal is stateful:
 * velocities reverse at walls, so a rightward signal starting at
 * column 1 visits columns 1, 2, 3, 2, 1, 0, 1, …
 */
export function buildPath(start: number, velocity: Velocity, steps: number): number[] {
  return walkPath(start, velocity, steps).path;
}

/**
 * Pick a start/velocity pair whose FIRST step does not bounce. That first
 * displacement shows the true velocity directly, so the predicted answer
 * stays inferable even when a later shown step (or the hidden step itself)
 * is the one that bounces off a wall. Falls back to a known-good pairing.
 */
function pickStartAndVelocity(
  rng: () => number,
): { start: number; velocity: Velocity } {
  for (let attempt = 0; attempt < 24; attempt++) {
    const start = randomInt(rng, NODE_COUNT);
    const velocity = ALL_VELOCITIES[randomInt(rng, ALL_VELOCITIES.length)];
    if (!velocity) continue;
    const row = nodeRow(start) + velocity.y;
    const col = nodeCol(start) + velocity.x;
    const bouncesImmediately =
      row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE;
    if (!bouncesImmediately) return { start, velocity };
  }
  // Deterministic fallback: centre-ish start moving diagonally inward.
  return { start: nodeIndex(1, 1), velocity: { x: 1, y: 1 } };
}

/**
 * Build a decoy that cannot be confused with the primary answer: its shown
 * path avoids the primary's shown nodes *and* the primary's answer node
 * entirely, and its next node differs from both the primary's last shown
 * node and the primary's answer. Returns undefined if no clean decoy is
 * found quickly (the challenge is still valid without one).
 */
function buildDecoy(
  rng: () => number,
  primaryPath: number[],
  primaryAnswer: number,
  showSteps: number,
): DecoySignal | undefined {
  const forbidden = new Set([...primaryPath, primaryAnswer]);
  const primaryLast = primaryPath[primaryPath.length - 1];
  for (let attempt = 0; attempt < 32; attempt++) {
    const { start, velocity } = pickStartAndVelocity(rng);
    if (forbidden.has(start)) continue;
    const { path, endVelocity } = walkPath(start, velocity, showSteps);
    if (path.some((n) => forbidden.has(n))) continue;
    const answer = nextStepState(path[path.length - 1] as number, endVelocity).index;
    if (answer === primaryAnswer || answer === primaryLast) continue;
    return { path, velocity, finalVelocity: endVelocity, answer };
  }
  return undefined;
}

/**
 * Difficulty ramp over a 75-second run. Pure function of elapsed time and
 * round index so it can be unit-tested and tuned without the renderer.
 */
export function difficultyAt(elapsedMs: number, roundIndex: number): Difficulty {
  const progress = Math.min(1, Math.max(0, elapsedMs / RUN_DURATION_MS));
  // Capped at 4 shown steps: on a 4-cell axis the bounce cycle has period
  // 2*(4-1)=6, so with 5 shown steps the answer (t=6) would always fold
  // back to the start node — a degenerate "always click the first node"
  // strategy (measured 100% in the Round 3 probe). At 4 steps the answer
  // (t=5) never coincides with t=0 on a moving axis.
  const showSteps = 3 + (progress >= 0.34 ? 1 : 0);
  return {
    showSteps,
    stepIntervalMs: Math.round(430 - 180 * progress), // 430 -> 250
    responseWindowMs: Math.round(2800 - 1300 * progress), // 2800 -> 1500
    hideDelayMs: 300,
    hasDecoy: elapsedMs >= 22_000 || roundIndex >= 8,
  };
}

/**
 * Generate one challenge. The correct answer is always the next stateful
 * step from the last shown node with `finalVelocity` (the velocity in
 * effect after the shown path, reflections included), and is never the
 * last shown node. `velocity` remains the initial velocity — the first
 * shown step never bounces, so it displays that velocity directly.
 */
export function generateChallenge(
  rng: () => number,
  roundIndex: number,
  difficulty: Difficulty,
): Challenge {
  const { start, velocity } = pickStartAndVelocity(rng);
  const { path, endVelocity } = walkPath(start, velocity, difficulty.showSteps);
  const answer = nextStepState(path[path.length - 1] as number, endVelocity).index;

  const challenge: Challenge = {
    id: roundIndex,
    path,
    velocity,
    finalVelocity: endVelocity,
    answer,
  };
  if (difficulty.hasDecoy) {
    const decoy = buildDecoy(rng, path, answer, difficulty.showSteps);
    if (decoy) challenge.decoy = decoy;
  }
  return challenge;
}
