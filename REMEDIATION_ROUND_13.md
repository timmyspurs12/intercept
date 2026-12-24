# INTERCEPT//01 — Round 13 Remediation: Playwright Visibility Simulation

**Base commit:** `3589e4d53db3a3c8a5e6419b2c0aeb4fafc17c04` ·
**Branch:** `arena/653fc27d-intercept`
**Changed this round:** `e2e/smoke.spec.ts` only, plus this report.
**No application code changed** (`src/main.ts` toast state machine from
Round 12, `GameScene.ts`, `public/sw.js`, scoring/generation/leaderboard
all untouched). Round 10 documentation changes preserved uncommitted.
No commits/pushes/merges/deploys.

---

## 1. Evidence and root cause (test harness only)

The Round 12 local suite (Windows) produced **18 passed / 3 failed**.
All three failures timed out inside `hidePage()` waiting for

```js
document.visibilityState === 'hidden'
```

before any toast assertion ran. The Round 12 helper assumed opening a
second Playwright page and calling `bringToFront()` on it necessarily
hides the first page. In the local execution environment it did not
produce a visibility-state transition, so the precondition wait timed
out. This is a **test-harness defect in the simulation**, not evidence
of an application defect: the three affected tests (abort-toast
lifecycle, mid-toast pause/resume, pending-toast replacement) never
reached the application assertions.

## 2. Exact correction (`e2e/smoke.spec.ts` only)

- **Removed** `hidePage()`/`showPage()` and the second-page
  `bringToFront()` assumption entirely (no remaining calls; the name
  survives only in an explanatory comment).
- **Added `installVisibilityFixture(page)`**, called *before* `page.goto`
  in each of the three affected tests. Via `page.addInitScript` —
  which runs before any application script on navigation, hence before
  `src/main.ts` registers its listeners — it installs configurable
  getters for `document.visibilityState` and `document.hidden` on
  `Document.prototype` (falling back to the document instance),
  backed by a test-owned state variable initialised to `'visible'`.
- **Added `setVisibility(page, 'hidden' | 'visible')`** replacing both
  old helpers at all six call sites: it updates the fixture state and
  dispatches a real `document.dispatchEvent(new
  Event('visibilitychange'))`, then **asserts the transition took
  effect** (`waitForFunction` on `visibilityState`, plus an explicit
  `{visibilityState, hidden}` read-back assertion) before the test
  continues.
- The actual application handlers execute unchanged: GameScene's
  hidden-tab abort and main.ts's toast pause/pending/resume logic all
  run off the dispatched event and the getters. The toast element and
  `toast()` are never mocked or called directly (the replacement test
  still raises its newer toast through the real Fullscreen button
  failure path).
- All four Round 12 toast scenarios and their substantive assertions
  are preserved verbatim (abort lifecycle incl. no-score-recorded;
  normal visible-page toast — which never needed the fixture;
  pause/resume; pending replacement without duplicates). No test was
  skipped, weakened, or deleted; suite stays at 21 tests.

## 3. Verification results (this sandbox)

```bash
npm run test                  # 78/78 passed (7 files)
npx tsc --noEmit              # clean
npm run build                 # ✓ built
npx playwright test --list    # 21 tests discovered
npm run test:e2e              # ✗ 21 failed at browser launch only:
                              #   "Executable doesn't exist at
                              #    ~/.cache/ms-playwright/
                              #    chromium_headless_shell-1181/…"
```

**21/21 passing is NOT claimed from this sandbox** — Arena still cannot
launch Chromium (no executable; CDN `ECONNRESET`, unchanged since
Round 1), so no browser assertions executed here; launch-failure
artifacts were cleaned up. `git diff` confirms the only modified files
are `e2e/smoke.spec.ts` (this round) plus the pre-existing uncommitted
Round 10 documentation changes; the app-code diff is empty.

## 4. Remaining blockers / next step

1. **Local Windows re-run:** transfer these uncommitted changes (future
   authorised commit/push) and run `npm run test:e2e`. Expected 21/21:
   the 18 previously passing tests are untouched, and the 3 visibility
   tests now drive transitions deterministically. If a toast assertion
   then fails, that will be a genuine application finding to report
   separately — assertions were not weakened to hide it.
2. **Synthetic vs real visibility (explicit limitation):** the fixture
   validates the application's `visibilitychange` *event handling*
   (abort, pending, pause/resume, replacement) under controlled
   transitions. It does **not** reproduce real browser tab-switch
   behaviour — actual background-tab timer throttling, `requestAnimationFrame`
   suspension, and OS/browser visibility timing. Real tab-switch
   behaviour still requires manual confirmation on a real machine
   (the original Round 12 field report — abort toast expiring unseen —
   was exactly such a manual observation, and the fix targets it).
3. Carried over, unchanged: physical touch/kiosk testing, `LICENSE`
   placeholder, WebStorm evidence, name clearance.

---

*Round 13 complete: visibility simulation is now deterministic and
pre-init, the unreliable second-page assumption is gone, all Round 12
toast assertions preserved, application code untouched, and browser
acceptance explicitly pending the local 21-test run.*
