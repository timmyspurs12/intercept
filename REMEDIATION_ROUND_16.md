# INTERCEPT//01 — Round 16 Remediation: Deterministic Toast Clock + Mouse Timing

**Base commit:** `fc4ce4333060ed7d3333bc176d88a40f5b3f9e4d` ·
**Branch:** `arena/653fc27d-intercept`
**Changed this round:** `e2e/smoke.spec.ts` only, plus this report.
**No production code/config changed** (`src/main.ts`, `GameScene.ts`,
`public/sw.js`, `playwright.config.ts`, `package.json`/lockfiles
untouched; toast durations unchanged). Round 10 docs preserved
uncommitted. No commits/pushes/merges/deploys.

---

## 1. Local evidence motivating this round

Round 15 pulled locally to Chromium 139, `CI=1 npm run test:e2e`:
**17 passed / 4 failed** — mouse click (`waitScoreAbove` timeout),
abort toast (hidden at +3500 ms post-return), pause/resume (hidden at
+900 ms), replacement (hidden at +1500 ms). Touchscreen passed. The
Round 15 same-task snapshots succeed locally, so the app
pauses/resumes correctly; fixed *real-time* waits were simply not
robust on that runner. Round 16 removes real-time duration assertions
from the toast tests entirely.

## 2. Playwright 1.54 Clock API — installed-version reality

Checked against the installed `playwright-core@1.54.0` typings:

- `page.clock.install({ time? })` is the only install option in 1.54
  (`shouldAdvanceTime` does not exist yet — first attempt failed
  `tsc` with TS2353 and was corrected). Per the 1.54 docs, after
  install "timers run normally during page loading" until
  `pauseAt()` freezes the clock — exactly the pattern used here.
- `pauseAt(now)` races: the mocked clock keeps flowing between the
  `Date.now()` read and the `pauseAt` call, throwing
  *"Cannot fast-forward to the past"* (observed here). Fix in
  `freezeClock()`: `pauseAt(now + 5000)`. Safe at every freeze point
  because no toast timer exists yet (freezes always precede toast
  creation / hidden dispatch), Phaser clamps per-frame dt to 1000 ms
  (`computeFrameDelta`/`MAX_FRAME_DT_MS`), and all later advances are
  relative (`fastForward`).
- `runFor()` vs `fastForward()`: both pass, but `runFor` frame-stepped
  virtual time slowly (abort test 25.8 s targeted / 40.9 s in-suite).
  `fastForward()` jumps firing due `setTimeout`s with identical
  semantics for these assertions (abort 7.4 s / 8.0 s, pause/resume
  1.0 s) — adopted for all virtual advances, keeping well clear of
  the 90 s test timeout on slower runners.
- **Phaser conflict check:** none blocking. The clock is installed
  before navigation with time flowing in real time, so Phaser
  startup/countdown/showing→deciding progress normally; time is
  frozen only after the required phase is reached (abort/replacement)
  or before toast creation where no scene progression is needed
  (pause/resume). No assertion was weakened to accommodate the clock.

## 3. Deterministic toast tests (virtual-time budgets)

Common helpers: `installDeterministicClock()` (install before
navigation, after the visibility fixture's `addInitScript`),
`freezeClock()`, existing single-evaluate `setVisibility()` snapshots,
`readToast()`. Real app handlers + real (mocked) timers throughout;
`toast()`/handlers never called directly. `waitForFunction` is only
used pre-freeze (real time) or with interval polling post-freeze
(replacement text wait).

- **Abort toast (5000 ms):** realtime run-up to deciding + scored →
  freeze → hidden dispatch (same-task snapshot: pending) → assert
  attract/0/no-storage/no-results → `fastForward(5500)` hidden →
  still pending → visible (snapshot: shown) → `fastForward(4500)` →
  still shown → `fastForward(1000)` → hidden. (Virtual total after
  resume 5500 > 5000; shown at 4500 proves the hidden 5.5 s consumed
  none of the duration.)
- **Pause/resume (2800 ms):** freeze **before** creating the toast →
  toast created at a known virtual instant → `fastForward(500)`
  visible → hide (same-task: hidden, **exactly 2300 ms banked**) →
  `fastForward(3200)` hidden (unpaused timer would have expired) →
  visible (same-task: shown) → `fastForward(2000)` still shown
  (< 2300) → `fastForward(400)` hidden (> 2300). A timer restarted
  from the full 2800 ms would still be visible at 2400 ms — so this
  proves the *remaining* duration was preserved, not restarted.
- **Replacement (2800 ms):** realtime to deciding → freeze → hidden
  (snapshot: abort pending) → raise fullscreen-failure toast while
  hidden → pending read `{FULLSCREEN, hidden:true}` →
  `fastForward(1000)` still pending → visible (snapshot: shown) →
  `fastForward(2700)` still shown (< 2800: hidden time consumed
  none) → `fastForward(200)` hidden → abort text never resurfaces.

## 4. Mouse-test timing (Objective B)

`pointer: mouse click on the correct node still scores` now mirrors
the Round 15 touchscreen correction (touchscreen passes locally):
canvas `boundingBox()` is measured **before** starting the run, the
click point is computed in Node via the shared `nodeClientPoint()`
helper (also now used by the touchscreen test), and `page.mouse.click`
fires immediately after `waitForDeciding()` returns — no
`boundingBox()` round trip inside the 2.8 s deciding window. Real
mouse path and `waitScoreAbove(page, 0)` assertion unchanged
(`clickNode()` remains for the reduced-motion pointer test).

## 5. Verification (actually executed)

```bash
npm run test                        # 78/78 passed (7 files)
npx tsc --noEmit                    # clean
npm run build                       # ✓ built
npx playwright test -g "mouse click on the correct node|hidden tab|hiding mid-toast|newer toast replaces"
                                    # 4 passed (mouse 6.4s; abort 7.4s;
                                    # pause/resume 1.0s; replacement 7.7s)
CI=1 npm run test:e2e               # 21 passed (3.6m), 0 failed
```

Versions/environment, stated plainly: Playwright **1.54.0**;
browser **Chromium 138.0.7204** (Arena cannot fetch the bundled
139 headless-shell — CDN blocked since Round 1 — so the npm-sourced
Chromium binary was symlinked into Playwright's expected path),
Linux sandbox. Tests genuinely executed against the production
build/preview. Local Windows/Chromium 139 acceptance is **not**
claimed from this run; with virtual-time budgets there are no
real-time duration assertions left to flake, but the local rerun
(`CI=1 npm run test:e2e`, port 4173 free) remains the confirmation
step. Real tab-switch behaviour (vs synthetic transitions) still
requires manual confirmation, unchanged.

---

*Round 16 complete: the three toast tests now prove pending / pause /
resume / replacement / exact remaining durations in deterministic
virtual time, the mouse test no longer spends the deciding window on
a boundingBox round trip, no application code touched, no commit/push.*
