# INTERCEPT//01 — Round 4 Remediation (S3, S4, S5, S7, S8, S9)

**Date:** 19 December 2026 · **Branch:** `arena/653fc27d-intercept`
**Scope honoured:** S6 deferred (challenge generation unchanged, except the
Round‑3 `showSteps` cap already in place); S1 mathematics and S2 service
worker untouched; no visual redesign or new features; no commit/push/deploy.

---

## 1. Files changed

**Created**

| File | Purpose |
|---|---|
| `src/logic/timing.ts` | S4: pure monotonic wall-clock frame-delta helper (`computeFrameDelta`) |
| `src/logic/timing.test.ts` | S4 fake-clock tests (7) |
| `src/logic/startGate.ts` | S3: `enterShouldStartRun` focus predicate + `StartGate` re-entrancy guard |
| `src/logic/startGate.test.ts` | S3 matrix/guard tests (8) |
| `src/phaser/theme.test.ts` | S8: `prefersReducedMotion` tests (4) |
| `REMEDIATION_ROUND_4.md` | This report |

**Modified**

| File | Issues |
|---|---|
| `src/logic/leaderboard.ts` | S9 ordering chain (median removed from comparator, correct-count inserted); S5 `save(): boolean`, `addEntryWithResult` |
| `src/logic/leaderboard.test.ts` | S9 new-chain tests (accuracy → correct count → streak → earlier → tag; tiny-sample fairness); S5 throwing-storage tests (quota/security/unavailable/success) |
| `src/phaser/GameScene.ts` | S4 wall-clock `update`, `visibilitychange` hidden-tab abort (`onRunAborted`, SHUTDOWN listener cleanup); S8 shake/tween/pulse/trail gating on `reducedMotion` (live-updated via media-query listener) |
| `src/phaser/theme.ts` | S8 `prefersReducedMotion()` helper |
| `src/main.ts` | S3 gate wiring (synchronous acquire before `await`, blur trigger, start-failure revert, focus-aware Enter); S4 `handleRunAborted` (title + explanatory toast, no score); S5 honest save flow (`persisted` check, error note, form stays enabled); S7 single-timer hold guard + `lostpointercapture` + visibility cleanup |
| `src/style.css` | S8 real reduced-motion reset; S5 `.saved-note.is-error` style |
| `e2e/smoke.spec.ts` | New browser tests: Enter-on-Sound-button (S3), reduced-motion full call (S8) — written & type-checked, not executed here (§5) |
| `README.md` | Challenge-mechanics paragraph corrected for S1 stateful reflection + new tie-break chain named |
| `AI_WORKFLOW.md` | Round 4 log entry |

All same-file edits were applied sequentially (one batch script per file,
with single-occurrence assertions) — no parallel competing writes.

---

## 2. Root cause & correction per issue

### S3 — Keyboard focus & run re-entrancy
**Root cause:** the global Enter handler started a run whenever the title was
visible, even when Enter was aimed at a focused Sound/Fullscreen/Leaderboard
button (which also activates natively). `startRun` set `uiState='playing'`
only *after* awaiting the scene, so simultaneous triggers (Enter + native
click, double-click, keyboard+pointer) could each pass the check.
**Fix:** `enterShouldStartRun(state, activeTagName, spectator)` (pure,
unit-tested) allows Enter-start only from title, outside spectator, and when
focus is not on BUTTON/INPUT/TEXTAREA/SELECT/A. `StartGate.tryAcquire` is
called synchronously before any `await` and rejects duplicates and any start
while `playing`; `startRun` also blurs the trigger control and reverts to
title with a toast if scene startup throws. Requests during countdown/active
play are rejected by both the gate and the state check.

### S4 — Wall-clock timing & hidden-tab abort
**Root cause:** gameplay advanced by Phaser frame delta clamped to 50ms, so
below ~20fps game time stretched vs real time; nothing handled
`visibilitychange`, so a hidden tab froze the run indefinitely.
**Fix:** `GameScene.update` now derives dt from `performance.now()` via
`computeFrameDelta` (first frame 0; non-finite/backwards → 0; generous 1000ms
safety clamp for pathological gaps — at 5fps/2fps frames pass through
unclamped, so a 75s run lasts 75s). On `document.visibilityState ===
'hidden'` during countdown/showing/hiding/deciding/reveal, the scene
discards the run via `returnToAttract()` (no summary, nothing recorded) and
notifies the controller, which returns to the title screen with the toast
"Run aborted — the tab was hidden. No score recorded." The run is never
resumed. Listeners: the `visibilitychange` handler and the media-query
listener are removed in a `Phaser.Scenes.Events.SHUTDOWN` cleanup handler
(document-level listeners outlive scenes, per Phaser 4 guidance). Normal
mechanics (phases, windows, scoring) unchanged — only the time source and
the hidden case changed.

### S5 — Honest persistence feedback
**Root cause:** `LocalStorageLeaderboardStorage.save()` swallowed
`QuotaExceededError`/`SecurityError` (and unavailable storage) while
`saveScore()` unconditionally displayed "Saved".
**Fix:** `LeaderboardStorage.save()` now returns `boolean` (true only on a
real successful write; false for unavailable storage or any thrown error —
the game loop still never crashes). New `addEntryWithResult` returns
`{entries, persisted}` (`addEntry` preserved for compatibility).
`saveScore` on `persisted=false` shows an amber error note ("Could not save
on this device — storage unavailable. Score not saved.") plus toast, leaves
the form enabled for retry/skip, and sets no highlight/rank. Corrupt-record
handling was already correct (validated on load, corrupt → empty board) and
is unchanged.

### S7 — Admin hold-to-clear timers
**Root cause:** a second `pointerdown` overwrote timer/interval ids without
clearing the first pair, leaking a live interval and a duplicate timeout.
**Fix:** `beginHold` returns immediately if a hold is already active (exactly
one timer + one interval can exist); ids are cleared and reset in one
`stopHoldTimers()` used by cancel and completion; `pointerup`,
`pointerleave`, `pointercancel` **and** `lostpointercapture` (implicit touch
capture) all cancel; a `visibilitychange` listener cancels any outstanding
hold when the tab hides. Scope unchanged (still `?admin=1`-only, 1.2s hold).
Teardown note: this controller is page-lifetime (no component unmount path
exists in this app); timers are cleared on every cancel/complete/hide path.

### S8 — Reduced motion (CSS + Phaser)
**Root cause:** the CSS media query only disabled a transition that was
never defined; Phaser shake/tweens/pulses ignored the preference.
**Fix:** CSS now applies a standard reduced-motion reset (near-zero
animation/transition durations, no smooth scroll) under
`prefers-reduced-motion: reduce`. In Phaser, `prefersReducedMotion()`
(theme.ts, matchMedia-guarded) seeds a live-updated `reducedMotion` flag
(media-query `change` listener, cleaned up on SHUTDOWN). When on: camera
shake (wrong/timeout) disabled; countdown scale-pop disabled (number still
changes + tick sound); feedback text keeps its text/colour/fade but no
scale-pop; deciding ring is static (no sine pulse); reveal ring is static
size (alpha fade retained); attract trail dots are not drawn. Essential
feedback (colours, markers, text, sound) is preserved in both modes.

### S9 — Median & leaderboard fairness
**Root cause:** ordering used median response time (sampled only over
correct calls) as tie-break #3, so a tiny-sample lucky median could outrank
equal score/accuracy with many more correct answers.
**Fix (ordering only; scoring formula untouched):** chain is now
1 score ↓ · 2 accuracy ↓ · 3 **correct count ↓** · 4 best streak ↓ ·
5 earlier submission · 6 tag A–Z · 7 runId (deterministic fallback).
`medianResponseMs` remains stored and displayed (results "Median call",
board meta) but never orders. Tests pin the new behaviour including the
tiny-sample case (2/2 @80ms loses to 10/10 @900ms at equal score/accuracy).

---

## 3. New regression tests

| Suite | New/changed coverage |
|---|---|
| `startGate.test.ts` (8, new) | Enter matrix: body/div/null start; BUTTON/INPUT/TEXTAREA/SELECT/A (any case) blocked; non-title states and spectator blocked; gate acquire/release, double-trigger rejection, playing rejection, repeated-Enter sequence |
| `timing.test.ts` (7, new) | Fake clocks: first-frame 0; 60fps sum; **5fps × 375 frames = 75,000ms into `RunState` (ends exactly at 75s — old clamp gave 18.75s)**; 2fps pass-through; gap clamp (default/custom); backwards/duplicate/NaN timestamps |
| `theme.test.ts` (4, new) | `prefersReducedMotion`: unavailable → false; match → true; no-match → false; throwing matchMedia → false |
| `leaderboard.test.ts` (12 → 18) | accuracy-first; correct-count beats streak+median; tiny-sample fairness; throwing storage (QuotaExceededError, SecurityError) → `persisted=false` with nothing stored; null storage → false; success → true and reload-visible; memory → true. (Old median-ordering test replaced by the new chain, not silently dropped.) |
| `e2e/smoke.spec.ts` (2 new, browser-blocked here) | Enter on focused Sound toggles only (stays in attract), Enter on Start starts exactly one run and Enter during countdown does not restart; reduced-motion emulation still registers a correct call |

Totals: **53 → 78 tests, all passing** (see §4). No previous test was
removed without replacement; the one changed expectation (median ordering)
is the S9 behaviour change itself, now pinned by three tests.

---

## 4. Exact test commands & results

```bash
npm run test
#  ✓ logic/challenge.test.ts (24)  ✓ logic/run.test.ts (10)
#  ✓ logic/leaderboard.test.ts (18)  ✓ logic/scoring.test.ts (7)
#  ✓ logic/startGate.test.ts (8)  ✓ logic/timing.test.ts (7)  ✓ phaser/theme.test.ts (4)
#  Test Files 7 passed · Tests 78 passed

npx tsc --noEmit        # exit 0 (strict, incl. e2e/)
npm run build           # ✓ tsc + vite build; precache-manifest.js emitted
                        #   cache intercept01-56226009 (new content hash)
npm run preview -- --port 4173 --host 0.0.0.0
#   /, /sw.js, /precache-manifest.js, hashed JS/CSS → all HTTP 200
npx playwright install chromium
#   ✗ ECONNRESET from cdn.playwright.dev + Microsoft mirror — BLOCKED (§5)
```

---

## 5. Remaining browser verification blockers

Chromium still cannot be installed in this sandbox (`ECONNRESET` to both
Playwright CDNs on re-attempt this round; no local browser binary), and the
sandbox has no physical devices. Therefore **not** browser-verified here:
S3 focus behaviour in a real browser (unit-tested predicate + gate logic;
e2e written), S4 hidden-tab abort in a real tab (mechanism + fake-clock
timing unit-tested; visibility wiring by inspection), S7 pointer/touch
gesture paths (logic by inspection), S8 visual differences (CSS +
code-gated Phaser branches; e2e written), S5 in a real browser's private
mode (throwing-adapter unit tests stand in). Manual/browser steps for the
entrant are in §9 of `REMEDIATION_ROUND_3.md` plus: focus Sound + Enter
(stays on title), hide the tab mid-"CALL THE INTERCEPT" (returns to title
with abort toast), DevTools storage-override save (error note, no "Saved"),
emulate `prefers-reduced-motion: reduce` (no shake/pops; calls still score).

---

## 6. Updated S3–S9 acceptance matrix

| Issue | Round 2 | Round 4 |
|---|---|---|
| S3 Enter focus / re-entrancy | FAIL (confirmed by inspection) | **PASS (logic)** — predicate + gate unit-tested; browser e2e written, BLOCKED here |
| S4 timing stretch / hidden tab | FAIL (confirmed by inspection) | **PASS (logic)** — wall-clock dt unit-tested with fake clocks incl. 5fps→75s; hidden-abort wired + SHUTDOWN cleanup; browser BLOCKED here |
| S5 false "Saved" | FAIL (confirmed by inspection) | **PASS** — `persisted` reporting unit-tested with throwing adapters; UI branches on it |
| S6 distribution bias | measured | **Deferred by instruction** (unchanged generation; Round‑3 numbers stand) |
| S7 hold-to-clear leak | FAIL (confirmed by inspection) | **PASS (logic)** — single-timer guard, all cancel paths incl. `lostpointercapture`/visibility; gesture paths browser-BLOCKED |
| S8 reduced motion | FAIL | **PASS (logic)** — CSS reset + Phaser gating unit-tested helper; visual confirmation browser-BLOCKED |
| S9 median fairness | FAIL (design) | **PASS** — new ordering pinned by tests; scoring formula untouched |

---

## 7. S1 + S2 preservation confirmation

- **S1:** `src/logic/challenge.ts` mathematics untouched this round
  (stateful reflection, `finalVelocity`, decoy rules, `showSteps` cap all as
  of Round 3). Evidence: challenge suite still 24/24 including golden paths
  and anti-degeneracy tests; no challenge-generation files in the diff.
- **S2:** `public/sw.js` and the Vite precache plugin untouched. Evidence:
  production build still emits `precache-manifest.js` with the complete
  asset list (new content-hashed cache name `intercept01-56226009` purely
  because asset hashes changed with this round's code); preview serves
  `/sw.js` + `/precache-manifest.js` HTTP 200. (S2's remaining browser
  acceptance blocker is unchanged from Round 3.)

## 8. Confirmations

No commits (history still ends at `5a93d61`), no pushes, no deployments.
All work is in the uncommitted working tree on
`arena/653fc27d-intercept` for independent review.
