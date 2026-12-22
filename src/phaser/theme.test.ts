import { afterEach, describe, expect, it } from 'vitest';
import { prefersReducedMotion } from './theme';

const w = globalThis as unknown as { window?: unknown };

afterEach(() => {
  delete w.window;
});

describe('prefersReducedMotion', () => {
  it('is false when matchMedia is unavailable (node/SSR-like environment)', () => {
    // No `window` global in the node test environment.
    expect(prefersReducedMotion()).toBe(false);
  });

  it('is true when the media query matches', () => {
    w.window = {
      matchMedia: (query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    };
    expect(prefersReducedMotion()).toBe(true);
  });

  it('is false when the media query does not match', () => {
    w.window = {
      matchMedia: () => ({
        matches: false,
        media: '(prefers-reduced-motion: reduce)',
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
    };
    expect(prefersReducedMotion()).toBe(false);
  });

  it('never throws, even if matchMedia itself throws', () => {
    w.window = {
      matchMedia: () => {
        throw new Error('broken');
      },
    };
    expect(prefersReducedMotion()).toBe(false);
  });
});
