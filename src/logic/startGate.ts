/**
 * Run-start gating (audit S3).
 *
 * Two cooperating checks, both pure/testable:
 *
 * 1. `enterShouldStartRun` — the global Enter-to-start handler may only
 *    fire when focus is NOT on an interactive control. Enter on a focused
 *    button/link/input already activates that control natively; starting
 *    a run as well was a keyboard-accessibility bug.
 *
 * 2. `StartGate` — re-entrancy guard for `startRun` itself: at most one
 *    run may begin from any source (click, tap, Enter, double-click,
 *    simultaneous keyboard+pointer). Acquisition is synchronous, before
 *    any await, so back-to-back triggers in the same tick cannot both
 *    pass. Requests while a run is already playing are rejected.
 */

/** Minimal UI-state surface the gate needs (mirrors the booth controller). */
export type StartGateUiState = 'title' | 'playing' | 'results' | 'board';

/** Tags whose focused element already consumes Enter/activation natively. */
const ENTER_CONSUMING_TAGS = new Set(['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A']);

/**
 * Should a global Enter keypress start a run? Only from the title screen,
 * only outside spectator mode, and only when focus is not on a control
 * that consumes Enter itself. `activeTagName` is
 * `document.activeElement?.tagName` (e.g. 'BODY', 'BUTTON', 'INPUT').
 */
export function enterShouldStartRun(
  uiState: StartGateUiState,
  activeTagName: string | null | undefined,
  isSpectator: boolean,
): boolean {
  if (isSpectator || uiState !== 'title') return false;
  const tag = (activeTagName ?? '').toUpperCase();
  return !ENTER_CONSUMING_TAGS.has(tag);
}

/**
 * Synchronous one-at-a-time guard for run creation. `tryAcquire` must be
 * called before any `await` in the start path; `release` in a `finally`.
 */
export class StartGate {
  private inFlight = false;

  get busy(): boolean {
    return this.inFlight;
  }

  /** Returns true exactly once per run start; false for duplicates/re-entry. */
  tryAcquire(uiState: StartGateUiState): boolean {
    if (this.inFlight || uiState === 'playing') return false;
    this.inFlight = true;
    return true;
  }

  release(): void {
    this.inFlight = false;
  }
}
