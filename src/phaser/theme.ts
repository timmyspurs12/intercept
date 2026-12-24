/**
 * Visual identity + arena layout shared by the Phaser scene and (in spirit)
 * the DOM booth screens. VECTOR//01 direction: deep ink/graphite surfaces,
 * ivory text, electric mint-cyan signal, controlled blue accent, amber
 * reserved for warnings/decoys, red reserved for errors/lost integrity.
 * No gradients, no external fonts — system stacks only.
 *
 * Responsive layout (portrait gameplay fix): the game now runs under
 * Phaser Scale RESIZE, so the logical size equals the live parent size
 * and `computeLayout()` derives every position from it:
 *  - landscape: the original 960x640 composition, fit-transformed into
 *    the available box (identical composition to the old FIT mode);
 *  - portrait: a dedicated arrangement — HUD pinned to the top, prompt
 *    above a width-driven 4x4 grid centred in the remaining space.
 * Gameplay values (cell counts, rules) never change; only presentation
 * coordinates do. Input zones are rebuilt from the same layout, and the
 * scene re-applies it on every resize/orientation change.
 */

export const VIEW_WIDTH = 960;
export const VIEW_HEIGHT = 640;

export const CELL = 102;
export const GAP = 14;
export const GRID_PIXELS = 4 * CELL + 3 * GAP; // 450
export const GRID_X = (VIEW_WIDTH - GRID_PIXELS) / 2;
export const GRID_Y = 150;
export const ARENA_PAD = 18;

export const COLORS = {
  bg: 0x070b10,
  panel: 0x101923,
  node: 0x14212d,
  nodeLine: 0x263746,
  nodeLineBright: 0x385165,
  ivory: 0xf4f7f8,
  muted: 0x8da0ad,
  cyan: 0x35f2d0,
  cyanDim: 0x0d746a,
  blue: 0x6688ff,
  amber: 0xf5b84b,
  red: 0xff6677,
} as const;

export const CSS = {
  bg: '#070b10',
  panel: '#101923',
  ivory: '#f4f7f8',
  muted: '#8da0ad',
  cyan: '#35f2d0',
  blue: '#6688ff',
  amber: '#f5b84b',
  red: '#ff6677',
  line: '#263746',
} as const;

/** System font stacks only — the game must run fully offline after first load. */
export const FONT_DISPLAY =
  '"Avenir Next", "Segoe UI", system-ui, -apple-system, Roboto, "Helvetica Neue", Arial, sans-serif';
export const FONT_MONO =
  'ui-monospace, "SF Mono", "Cascadia Mono", Consolas, "Liberation Mono", monospace';

/** Keyboard hints printed on the nodes, row-major: 1-4 / QWER / ASDF / ZXCV. */
export const NODE_KEY_HINTS = [
  '1', '2', '3', '4',
  'Q', 'W', 'E', 'R',
  'A', 'S', 'D', 'F',
  'Z', 'X', 'C', 'V',
] as const;

export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ArenaLayout {
  mode: 'landscape' | 'portrait';
  width: number;
  height: number;
  /** Multiplies base font sizes (with a readability floor on small landscapes). */
  textScale: number;
  /** Multiplies base graphic radii/line widths (proportional to grid size). */
  geomScale: number;
  gridX: number;
  gridY: number;
  gridSize: number;
  cell: number;
  gap: number;
  arenaPad: number;
  cells: Array<{ x: number; y: number }>;
  scoreLabel: { x: number; y: number };
  scoreValue: { x: number; y: number };
  streakLabel: { x: number; y: number };
  streakValue: { x: number; y: number };
  timeLabel: { x: number; y: number };
  timeValue: { x: number; y: number };
  integrityLabel: { x: number; y: number };
  pips: Array<{ x: number; y: number; r: number }>;
  prompt: { x: number; y: number };
  countdown: { x: number; y: number };
  feedback: { x: number; y: number };
  timerBar: { x: number; y: number; w: number; h: number };
  windowBar: { x: number; y: number; w: number; h: number };
}

const ZERO_INSETS: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function buildCells(gridX: number, gridY: number, cell: number, gap: number): Array<{ x: number; y: number }> {
  const cells: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < 16; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    cells.push({
      x: gridX + col * (cell + gap) + cell / 2,
      y: gridY + row * (cell + gap) + cell / 2,
    });
  }
  return cells;
}

/**
 * Derive the full arena layout for a logical viewport size.
 * Landscape (width >= height) preserves the original 960x640 composition
 * via a fit transform; portrait stacks HUD -> prompt -> grid within the
 * safe-area-inset box, sizing the grid from the available width/height.
 */
export function computeLayout(width: number, height: number, insets: SafeInsets = ZERO_INSETS): ArenaLayout {
  const w = Math.max(200, width);
  const h = Math.max(200, height);
  const availW = Math.max(160, w - insets.left - insets.right);
  const availH = Math.max(160, h - insets.top - insets.bottom);
  const centreX = insets.left + availW / 2;

  if (w >= h) {
    // Landscape: original composition, fit-transformed (old FIT geometry).
    const s = Math.min(availW / VIEW_WIDTH, availH / VIEW_HEIGHT);
    const ox = insets.left + (availW - VIEW_WIDTH * s) / 2;
    const oy = insets.top + (availH - VIEW_HEIGHT * s) / 2;
    const X = (v: number): number => ox + v * s;
    const Y = (v: number): number => oy + v * s;
    const gridSize = GRID_PIXELS * s;
    const cell = CELL * s;
    const gap = GAP * s;
    const arenaPad = ARENA_PAD * s;
    const textScale = clamp(s, 0.75, 2);
    return {
      mode: 'landscape',
      width: w,
      height: h,
      textScale,
      geomScale: s,
      gridX: X(GRID_X),
      gridY: Y(GRID_Y),
      gridSize,
      cell,
      gap,
      arenaPad,
      cells: buildCells(X(GRID_X), Y(GRID_Y), cell, gap),
      scoreLabel: { x: X(36), y: Y(22) },
      scoreValue: { x: X(36), y: Y(42) },
      streakLabel: { x: X(36), y: Y(80) },
      streakValue: { x: X(36) + 72 * textScale, y: Y(74) },
      timeLabel: { x: X(VIEW_WIDTH / 2), y: Y(20) },
      timeValue: { x: X(VIEW_WIDTH / 2), y: Y(38) },
      integrityLabel: { x: X(VIEW_WIDTH - 36), y: Y(22) },
      pips: [0, 1, 2].map((i) => ({ x: X(VIEW_WIDTH - 44 - i * 30), y: Y(66), r: 10 * s })),
      prompt: { x: X(VIEW_WIDTH / 2), y: Y(116) },
      countdown: { x: X(VIEW_WIDTH / 2), y: Y(VIEW_HEIGHT / 2 - 20) },
      feedback: { x: X(VIEW_WIDTH / 2), y: Y(GRID_Y + GRID_PIXELS / 2) },
      timerBar: { x: ox, y: oy, w: VIEW_WIDTH * s, h: Math.max(3, 5 * s) },
      windowBar: {
        x: X(GRID_X),
        y: Y(GRID_Y) + gridSize + arenaPad + 8 * s,
        w: gridSize,
        h: Math.max(5, 8 * s),
      },
    };
  }

  // Portrait: HUD at top, prompt, then a width-driven grid centred in
  // the remaining vertical space (balanced, minimal-feeling whitespace).
  const ps = clamp(availW / 430, 0.8, 1.7);
  const arenaPad = clamp(availW * 0.045, 12, 26);
  const hudTop = insets.top + 12 * ps;
  const promptY = hudTop + 116 * ps;
  const gridTop = promptY + 18 * ps;
  const reserveBelow = arenaPad + 26 * ps; // answer-window bar + breathing room
  const availGridH = Math.max(160, h - insets.bottom - gridTop - reserveBelow);
  const gridSize = Math.max(160, Math.min(availW - 2 * (arenaPad + 10), availGridH));
  const gap = clamp(gridSize * 0.031, 8, 18);
  const cell = (gridSize - 3 * gap) / 4;
  const gridX = insets.left + (availW - gridSize) / 2;
  const gridY = gridTop + Math.max(0, (availGridH - gridSize) / 2);
  const geomScale = gridSize / GRID_PIXELS;
  const rightEdge = insets.left + availW;
  return {
    mode: 'portrait',
    width: w,
    height: h,
    textScale: ps,
    geomScale,
    gridX,
    gridY,
    gridSize,
    cell,
    gap,
    arenaPad,
    cells: buildCells(gridX, gridY, cell, gap),
    scoreLabel: { x: insets.left + 18 * ps, y: hudTop },
    scoreValue: { x: insets.left + 18 * ps, y: hudTop + 20 * ps },
    streakLabel: { x: insets.left + 18 * ps, y: hudTop + 64 * ps },
    streakValue: { x: insets.left + 18 * ps + 72 * ps, y: hudTop + 58 * ps },
    timeLabel: { x: centreX, y: hudTop },
    timeValue: { x: centreX, y: hudTop + 18 * ps },
    integrityLabel: { x: rightEdge - 18 * ps, y: hudTop },
    pips: [0, 1, 2].map((i) => ({
      x: rightEdge - 26 * ps - i * 30 * ps,
      y: hudTop + 46 * ps,
      r: Math.max(6, 10 * ps),
    })),
    prompt: { x: centreX, y: promptY },
    countdown: { x: gridX + gridSize / 2, y: gridY + gridSize / 2 },
    feedback: { x: gridX + gridSize / 2, y: gridY + gridSize / 2 },
    timerBar: { x: insets.left, y: insets.top, w: availW, h: Math.max(3, 5 * ps) },
    windowBar: {
      x: gridX,
      y: gridY + gridSize + arenaPad + 8 * ps,
      w: gridSize,
      h: Math.max(6, 8 * ps),
    },
  };
}

/** Default (identity) landscape layout at the original 960x640 size. */
export const DEFAULT_LAYOUT: ArenaLayout = computeLayout(VIEW_WIDTH, VIEW_HEIGHT);

export function nodeCenter(index: number, layout: ArenaLayout = DEFAULT_LAYOUT): { x: number; y: number } {
  return layout.cells[index] as { x: number; y: number };
}

/**
 * Whether the user has requested reduced motion at the OS/browser level
 * (audit S8). The Phaser scene uses this to disable screen shake,
 * scale-pop tweens and pulsing rings while keeping essential gameplay
 * feedback (state colour changes, static markers, text). Returns false
 * when `matchMedia` is unavailable (SSR/tests/very old browsers).
 */
export function prefersReducedMotion(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
    );
  } catch {
    return false;
  }
}

/** Pixel position for fractional node coordinates (attract drift / interpolation). */
export function nodeCoordToPixel(
  colFloat: number,
  rowFloat: number,
  layout: ArenaLayout = DEFAULT_LAYOUT,
): { x: number; y: number } {
  return {
    x: layout.gridX + colFloat * (layout.cell + layout.gap) + layout.cell / 2,
    y: layout.gridY + rowFloat * (layout.cell + layout.gap) + layout.cell / 2,
  };
}
