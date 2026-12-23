/**
 * Visual identity + arena layout shared by the Phaser scene and (in spirit)
 * the DOM booth screens. VECTOR//01 direction: deep ink/graphite surfaces,
 * ivory text, electric mint-cyan signal, controlled blue accent, amber
 * reserved for warnings/decoys, red reserved for errors/lost integrity.
 * No gradients, no external fonts — system stacks only. Presentation only:
 * arena geometry below is unchanged (input mapping depends on it).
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

export function nodeCenter(index: number): { x: number; y: number } {
  const col = index % 4;
  const row = Math.floor(index / 4);
  return {
    x: GRID_X + col * (CELL + GAP) + CELL / 2,
    y: GRID_Y + row * (CELL + GAP) + CELL / 2,
  };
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
export function nodeCoordToPixel(colFloat: number, rowFloat: number): { x: number; y: number } {
  return {
    x: GRID_X + colFloat * (CELL + GAP) + CELL / 2,
    y: GRID_Y + rowFloat * (CELL + GAP) + CELL / 2,
  };
}
