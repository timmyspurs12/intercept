import { describe, expect, it } from 'vitest';
import {
  BASE_POINTS,
  MAX_SPEED_BONUS,
  accuracy,
  averageResponseMs,
  medianResponseMs,
  scoreCorrectCall,
  streakMultiplier,
} from './scoring';

describe('scoreCorrectCall', () => {
  it('awards base + full speed bonus for an instant call at streak 0', () => {
    const s = scoreCorrectCall({ responseMs: 0, windowMs: 2000, streakBefore: 0 });
    expect(s.base).toBe(BASE_POINTS);
    expect(s.speedBonus).toBe(MAX_SPEED_BONUS);
    expect(s.multiplier).toBe(1);
    expect(s.points).toBe(150);
  });

  it('fades the speed bonus to zero at the end of the window', () => {
    const s = scoreCorrectCall({ responseMs: 2000, windowMs: 2000, streakBefore: 0 });
    expect(s.speedBonus).toBe(0);
    expect(s.points).toBe(100);
  });

  it('never pays a negative bonus past the window', () => {
    const s = scoreCorrectCall({ responseMs: 9999, windowMs: 2000, streakBefore: 0 });
    expect(s.speedBonus).toBe(0);
    expect(s.points).toBe(100);
  });

  it('scales with the streak multiplier, capped at x2.0', () => {
    expect(streakMultiplier(0)).toBe(1);
    expect(streakMultiplier(5)).toBeCloseTo(1.5);
    expect(streakMultiplier(10)).toBeCloseTo(2);
    expect(streakMultiplier(99)).toBeCloseTo(2);
    const s = scoreCorrectCall({ responseMs: 0, windowMs: 2000, streakBefore: 8 });
    expect(s.multiplier).toBeCloseTo(1.8);
    expect(s.points).toBe(Math.round(150 * 1.8));
  });
});

describe('response-time statistics', () => {
  it('median handles odd, even and empty lists', () => {
    expect(medianResponseMs([])).toBeNull();
    expect(medianResponseMs([500])).toBe(500);
    expect(medianResponseMs([900, 100, 500])).toBe(500);
    expect(medianResponseMs([100, 200, 300, 400])).toBe(250);
  });

  it('average handles empty lists', () => {
    expect(averageResponseMs([])).toBeNull();
    expect(averageResponseMs([100, 300])).toBe(200);
  });

  it('accuracy is 0 with no attempts', () => {
    expect(accuracy(0, 0)).toBe(0);
    expect(accuracy(3, 4)).toBe(0.75);
  });
});
