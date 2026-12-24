import { describe, expect, it } from 'vitest';
import { StartGate, enterShouldStartRun, type StartGateUiState } from './startGate';

describe('enterShouldStartRun (S3 keyboard focus matrix)', () => {
  it('starts on Enter from the title when focus is on the page body', () => {
    expect(enterShouldStartRun('title', 'BODY', false)).toBe(true);
    expect(enterShouldStartRun('title', 'DIV', false)).toBe(true);
    expect(enterShouldStartRun('title', null, false)).toBe(true);
    expect(enterShouldStartRun('title', undefined, false)).toBe(true);
  });

  it('never starts when Enter is aimed at a focused control (native activation owns it)', () => {
    for (const tag of ['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A', 'button']) {
      expect(enterShouldStartRun('title', tag, false)).toBe(false);
    }
  });

  it('never starts outside the title state', () => {
    for (const state of ['playing', 'results', 'board'] as StartGateUiState[]) {
      expect(enterShouldStartRun(state, 'BODY', false)).toBe(false);
    }
  });

  it('never starts from the spectator route', () => {
    expect(enterShouldStartRun('title', 'BODY', true)).toBe(false);
  });
});

describe('StartGate re-entrancy (S3)', () => {
  it('allows exactly one acquisition until released (double-click / Enter+click race)', () => {
    const gate = new StartGate();
    expect(gate.tryAcquire('title')).toBe(true);
    expect(gate.busy).toBe(true);
    // Simultaneous second trigger while the first start is in flight:
    expect(gate.tryAcquire('title')).toBe(false);
    expect(gate.tryAcquire('playing')).toBe(false);
    gate.release();
    expect(gate.busy).toBe(false);
    expect(gate.tryAcquire('title')).toBe(true);
  });

  it('rejects starts while a run is already playing', () => {
    const gate = new StartGate();
    expect(gate.tryAcquire('playing')).toBe(false);
    gate.release();
    expect(gate.tryAcquire('playing')).toBe(false);
  });

  it('allows starts from results/board states once released', () => {
    const gate = new StartGate();
    expect(gate.tryAcquire('results')).toBe(true);
    gate.release();
    expect(gate.tryAcquire('board')).toBe(true);
    gate.release();
  });

  it('repeated Enter presses after acquire+release still cannot double-start a playing run', () => {
    // Simulates: Enter (acquire) → scene starts (playing) → Enter again.
    const gate = new StartGate();
    let state: StartGateUiState = 'title';
    const pressEnter = (): boolean => {
      if (!enterShouldStartRun(state, 'BODY', false)) return false;
      const ok = gate.tryAcquire(state);
      if (ok) state = 'playing';
      return ok;
    };
    expect(pressEnter()).toBe(true);
    gate.release();
    expect(pressEnter()).toBe(false);
    expect(pressEnter()).toBe(false);
  });
});
