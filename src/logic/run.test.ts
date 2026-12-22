import { describe, expect, it } from 'vitest';
import { difficultyAt, generateChallenge, mulberry32 } from './challenge';
import { RunState } from './run';

function freshRun(seed = 7): { run: RunState; answer: number } {
  const run = new RunState();
  run.start(`run-${seed}`);
  const challenge = generateChallenge(mulberry32(seed), 0, difficultyAt(0, 0));
  run.setChallenge(challenge);
  return { run, answer: challenge.answer };
}

describe('RunState scoring and streaks', () => {
  it('correct call scores points, builds streak and records response time', () => {
    const { run, answer } = freshRun();
    const result = run.answer(answer, 500, 2800);
    expect(result.kind).toBe('correct');
    expect(result.points).toBeGreaterThan(100);
    expect(result.streak).toBe(1);
    const summary = run.summary();
    expect(summary.score).toBe(result.points);
    expect(summary.correct).toBe(1);
    expect(summary.bestStreak).toBe(1);
    expect(summary.medianResponseMs).toBe(500);
    expect(summary.accuracy).toBe(1);
  });

  it('wrong call resets the streak, keeps the best streak and costs integrity', () => {
    const { run, answer } = freshRun();
    run.answer(answer, 400, 2800);
    const next = generateChallenge(mulberry32(8), 1, difficultyAt(0, 1));
    run.setChallenge(next);
    const wrongNode = (next.answer + 1) % 16;
    const result = run.answer(wrongNode, 400, 2800);
    expect(result.kind).toBe('wrong');
    expect(result.points).toBe(0);
    expect(result.streak).toBe(0);
    expect(result.integrity).toBe(2);
    const summary = run.summary();
    expect(summary.bestStreak).toBe(1);
    expect(summary.wrong).toBe(1);
    expect(summary.accuracy).toBe(0.5);
  });

  it('a challenge can only be scored once (double answers are ignored)', () => {
    const { run, answer } = freshRun();
    run.answer(answer, 300, 2800);
    const again = run.answer(answer, 100, 2800);
    expect(again.kind).toBe('ignored');
    expect(run.summary().correct).toBe(1);
    expect(run.summary().attempts).toBe(1);
  });

  it('answers are ignored with no pending challenge and before start', () => {
    const idle = new RunState();
    expect(idle.answer(0, 100, 1000).kind).toBe('ignored');
    const { run } = freshRun();
    run.timeoutChallenge();
    expect(run.answer(0, 100, 1000).kind).toBe('ignored');
  });
});

describe('RunState endings', () => {
  it('ends by integrity after three misses and then ignores everything', () => {
    const { run } = freshRun(11);
    for (let i = 0; i < 3; i++) {
      const c = generateChallenge(mulberry32(20 + i), i, difficultyAt(0, i));
      run.setChallenge(c);
      const result = run.answer((c.answer + 1) % 16, 300, 2800);
      if (i < 2) expect(result.runEnded).toBe(false);
    }
    const summary = run.summary();
    expect(summary.endReason).toBe('integrity');
    expect(summary.integrity).toBe(0);
    expect(summary.wrong).toBe(3);
    expect(run.isOver).toBe(true);
    // Post-end input and ticks change nothing.
    expect(run.answer(3, 100, 1000).kind).toBe('ignored');
    expect(run.timeoutChallenge().kind).toBe('ignored');
    expect(run.tick(10_000)).toBe(false);
    expect(run.summary().score).toBe(summary.score);
  });

  it('timeout consumes integrity, resets streak and is not a response sample', () => {
    const { run, answer } = freshRun(13);
    run.answer(answer, 600, 2800);
    run.setChallenge(generateChallenge(mulberry32(14), 1, difficultyAt(0, 1)));
    const result = run.timeoutChallenge();
    expect(result.kind).toBe('timeout');
    expect(result.streak).toBe(0);
    expect(result.integrity).toBe(2);
    const summary = run.summary();
    expect(summary.timeouts).toBe(1);
    expect(summary.medianResponseMs).toBe(600); // only the correct call sampled
  });

  it('ends when the 75s timer expires, exactly once', () => {
    const { run } = freshRun(17);
    expect(run.tick(74_999)).toBe(false);
    expect(run.isRunning).toBe(true);
    expect(run.tick(1)).toBe(true);
    expect(run.isOver).toBe(true);
    expect(run.summary().endReason).toBe('time');
    expect(run.remainingMs).toBe(0);
    expect(run.tick(1000)).toBe(false);
  });

  it('a long tick cannot push a run past the 3-minute ceiling', () => {
    const { run } = freshRun(19);
    run.tick(60_000);
    run.tick(60_000);
    expect(run.isOver).toBe(true);
    expect(run.summary().durationMs).toBeLessThanOrEqual(180_000);
  });
});

describe('RunState reset between booth players', () => {
  it('20 back-to-back runs leak no state between players', () => {
    const run = new RunState();
    for (let i = 0; i < 20; i++) {
      run.start(`run-${i}`);
      const c = generateChallenge(mulberry32(100 + i), 0, difficultyAt(0, 0));
      run.setChallenge(c);
      // Alternate outcomes so streaks/integrity differ run to run.
      if (i % 2 === 0) run.answer(c.answer, 400, 2800);
      else run.answer((c.answer + 1) % 16, 400, 2800);
      run.tick(5_000);

      // Fresh run must start from a pristine slate every single time.
      run.start(`next-${i}`);
      const s = run.summary();
      expect(s.score).toBe(0);
      expect(s.correct).toBe(0);
      expect(s.wrong).toBe(0);
      expect(s.timeouts).toBe(0);
      expect(s.bestStreak).toBe(0);
      expect(s.currentStreak).toBe(0);
      expect(s.integrity).toBe(3);
      expect(s.medianResponseMs).toBeNull();
      expect(run.remainingMs).toBe(75_000);
      expect(run.pendingChallenge).toBeNull();
    }
  });

  it('reset() returns to a clean idle state', () => {
    const { run, answer } = freshRun(23);
    run.answer(answer, 300, 2800);
    run.reset();
    expect(run.phase).toBe('idle');
    expect(run.summary().score).toBe(0);
    expect(run.tick(1000)).toBe(false);
  });
});
