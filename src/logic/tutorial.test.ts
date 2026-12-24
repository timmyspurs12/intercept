import { describe, expect, it } from 'vitest';
import { buildPath, nextStepState } from './challenge';
import {
  buildPracticeExample,
  loadTutorialStatus,
  recordTutorialOutcome,
} from './tutorial';

describe('tutorial completion flag (safe fallback)', () => {
  it('records and loads an outcome without localStorage (in-memory fallback)', () => {
    recordTutorialOutcome('skipped');
    expect(loadTutorialStatus()).toBe('skipped');
    recordTutorialOutcome('completed');
    expect(loadTutorialStatus()).toBe('completed');
  });
});

describe('buildPracticeExample (derived from production nextStepState)', () => {
  it('matches the production path walker for the same start/velocity', () => {
    const example = buildPracticeExample();
    expect(example.shown).toEqual(buildPath(6, { x: 1, y: 1 }, 3));
    expect(example.shown).toEqual([6, 11, 14, 9]);
  });

  it('answer is exactly one stateful step beyond the last shown node', () => {
    const example = buildPracticeExample();
    // Velocity after the shown walk: (+1,+1) → right wall flips x →
    // (-1,+1) → bottom wall flips y → (-1,-1).
    expect(nextStepState(9, { x: -1, y: -1 }).index).toBe(example.answer);
    expect(example.answer).toBe(4);
  });

  it('includes a wall bounce during the shown path', () => {
    const example = buildPracticeExample();
    expect(example.bounceAtShownIndex).toBe(2);
    // The bounce step lands back inside the grid (reflection), at node 14.
    expect(example.shown[example.bounceAtShownIndex]).toBe(14);
  });
});
