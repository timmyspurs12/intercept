# INTERCEPT//01 — Round 15 Remediation: Toast Test Timing (Trace-Based)

**Base commit:** `b4bf163f049f55da1fd165577ea69fe6f54b9682` ·
**Branch:** `arena/653fc27d-intercept`
**Changed this round:** `e2e/smoke.spec.ts` only, plus this report.
**No production code changed** — toast durations (2800 ms / 5000 ms),
`src/main.ts`, `GameScene.ts`, `public/sw.js` untouched. Round 10
documentation preserved uncommitted. No commits/pushes/merges/deploys.

---

## 1. Evidence (Round 14 local trace) and baseline

Local Playwright trace (pause/resume test): toast visible ~114851 ms;
hidden transition completed ~116721 ms (⇨ ~1.9 s of the 2.8 s already
consumed by click/assertion latency + the old 1000 ms wait, before
hiding); visible transition completed ~121592 ms with the toast
**visible immediately** (snapshot 121730 ms) but **hidden by the next
polling snapshot (~122321 ms)**; the Playwright visibility assertion
did not begin until ~123066 ms. The old `setVisibility()` — dispatch,
then a separate `waitForFunction()` poll, then a second
`page.evaluate()` — spent the banked remainder (≲1 s) inside the
helper + assertion round trips.

Baseline reproduced in this sandbox before the fix (Playwright runner,
real Chromium): pause/resume **failed** at the "+700 ms still visible"
check (`#toast` already hidden) — same failure signature. The
touchscreen test **passed** pre-fix here (see §3).

## 2. Exact correction (`e2e/smoke.spec.ts` only)

- **`setVisibility()` reworked** to a single `page.evaluate()`: set
  fixture state → dispatch `visibilitychange` → read
  `{state, hidden, toast:{text,hidden}}` in the same task (document
  listeners are synchronous during dispatch) → assert the returned
  visibility fields in Node. The redundant `waitForFunction()` +
  second evaluate are gone; the post-dispatch snapshot is returned
  (`VisibilitySnapshot`) so callers assert toast state with **zero**
  extra browser round trips. Transition assertions are preserved
  (now on the snapshot) and strengthened with same-task toast reads.
- **Pause/resume timing:** pre-hide visible wait 1000 ms → **500 ms**
  (toast confirmed visible first, then hide promptly so ≳2 s of the
  2.8 s remains banked). Hidden wait stays **3200 ms** — longer than
  the *full* duration, so an unpaused timer would still expire.
  Assertions added/kept: same-task snapshot shows a visible toast
  becoming hidden on hide; same-task snapshot shows it revealed on
  visible return; still visible ~900 ms after resume (banked
  remainder); hidden within 4000 ms. No assertion weakened — the
  pause proof (survives 3.2 s hidden) and duration proof (visible
  well after resume, then hides on schedule) are intact.
- **Abort toast (5 s):** same-task snapshot assertions added at both
  transitions (pending `{ABORT, hidden:true}` at hide; shown
  `{ABORT, hidden:false}` at return). All existing assertions kept
  (5500 ms hidden pending, no score/storage/results, still visible
  at +3500 ms after return, hidden within 4000 ms).
- **Replacement toast (2.8 s):** same-task snapshot assertions added
  (abort pending at hide; replacement shown at return); existing
  pending-read, +1500 ms still-visible, hidden-within-4000 ms, and
  no-resurfacing assertions kept verbatim.
- Production durations and application behaviour unchanged.

## 3. Touchscreen failure — independent investigation

Test: `pointer: touchscreen tap on the correct node still scores`.

- **Coordinates:** `nodePoint()` scaling (canvas `boundingBox()` ×
  grid constants 306/201 + 116 steps over 960×640) is resolution- and
  viewport-independent; the mouse-click twin test passes through the
  identical coordinates and zones.
- **Phaser handling:** zones fire `GAMEOBJECT_POINTER_DOWN` →
  `tryAnswer()`, which scores **only while `phase==='deciding'`**
  (2.8 s window) and otherwise returns false. A touch tap in Chromium
  produces pointer events that Phaser 4 consumes on the same path —
  proven here: the test **passed pre-fix** in real Chromium
  (Playwright runner), so tap→pointerdown→score works end-to-end.
- **Most probable local cause (same latency class as the toast
  trace):** the old flow called `nodePoint()` (a `boundingBox()`
  round trip) *after* `waitForDeciding()` returned; on the slow
  local runner that gap can push the tap past the deciding window,
  so `tryAnswer()` correctly ignores it and no score registers.
- **Fix (test-only, no assertion change):** measure the canvas box
  *before* starting the run (stable for the fixed viewport), compute
  the tap point in Node from the deciding state, and tap immediately
  on detection. Score assertion (`waitScoreAbove(page, 0)`)
  unchanged. **No application input defect was proven or changed.**
  (The user's exact local failure signature for this test was not
  provided beyond its name; if it recurs on a clean-port local run,
  capture its trace/error-context for a follow-up.)

## 4. Verification results (actually executed)

```bash
npm run test                        # 78/78 passed (7 files)
npx tsc --noEmit                    # clean
npm run build                       # ✓ built
npx playwright test -g "toast:|hidden tab|touchscreen tap"
                                    # 5 passed (57.7s) — pause/resume
                                    # FAILED pre-fix in same harness
CI=1 npm run test:e2e               # 21 passed (4.0m), 0 failed
```

Environment caveat, stated plainly: Arena cannot download Playwright's
bundled Chromium 139 headless-shell (CDN blocked since Round 1), so
the browser binary was Chromium **138.0.7204** (npm
`@sparticuz/chromium`, outside the repo) symlinked into Playwright
1.54's expected executable path, Linux sandbox. The tests genuinely
executed against the production build + preview server. A local
Windows rerun on the bundled 139 build (port 4173 free, ideally
`CI=1 npm run test:e2e` per Round 14) is still recommended before
claiming acceptance *on that machine* — but the timing defects
evidenced by the Round 14 trace are fixed in the test code, and the
full suite is green here.

## 5. Remaining items (unchanged)

Real tab-switch behaviour (vs synthetic fixture transitions) still
needs manual confirmation; physical touch/kiosk testing; `LICENSE`
placeholder; WebStorm evidence; name clearance. Round 16 authorisation
(commit/push) not yet given — changes left uncommitted.

---

*Round 15 complete: setVisibility is single-evaluate with same-task
snapshot assertions, pause/resume timing budget fits the traced
latencies with margin, touchscreen tap no longer spends the deciding
window on a boundingBox round trip, no application code touched, and
the full suite executed 21/21 in Chromium in this sandbox.*
