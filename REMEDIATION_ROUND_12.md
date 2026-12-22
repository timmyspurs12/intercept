# INTERCEPT//01 — Round 12 Remediation: Hidden-Tab Abort Notification Lifecycle

**Base commit:** `ccc3fed0169a919e5221f2a0330ba0466f1e9f2f` ·
**Branch:** `arena/653fc27d-intercept`
**Changed this round:** `src/main.ts`, `e2e/smoke.spec.ts`, this report.
Round 10 documentation changes preserved untouched; `GameScene.ts`,
service worker, scoring, challenge generation, and leaderboard logic
untouched. No commits/pushes/merges/deploys.

---

## 1. Reproduced failure

Hiding an active run and returning correctly restored the title screen
(the S4 abort itself worked), but no abort notification was visible.
Diagnostic state of the toast element after return:

```js
{
  text: "Run aborted — the tab was hidden. No score recorded.",
  hidden: true,
  display: "none",
  visibility: "visible"
}
```

## 2. Root cause

`handleRunAborted()` (`src/main.ts`, unchanged) correctly calls
`toast('Run aborted — the tab was hidden. No score recorded.', 5000)`.
The old `toast()` unconditionally showed the element and started its
5-second `setTimeout` immediately — **including while the document was
hidden**. Background-tab timers keep running, so the timeout expired
during the hidden period, set `hidden = true`, and by the time the user
returned the notification was already gone (text retained, element
hidden). No other code was involved: abort mechanism, phases, scoring,
and leaderboard recording all behaved correctly (aborted runs record no
score, as required).

## 3. Exact correction (`src/main.ts` toast lifecycle only)

`toast()` is now a small visibility-aware state machine
(`toastRemainingMs` + segment start timestamp + one shared
`visibilitychange` listener):

- **Created while hidden → pending:** text is set, remaining = full
  duration, element stays `hidden`, no timer runs. On
  `visibilitychange` to visible the toast is shown and its normal
  duration starts then.
- **Hidden mid-toast → paused:** the unused portion of the current
  segment is banked (`remaining -= now − segmentStart`, clamped ≥ 0),
  the timer is cleared, and the element is suspended while hidden. On
  return it reappears and counts down only the banked remainder. An
  expiry exactly at the hide boundary resolves to hidden/no-active
  (hardened during review so no toast can be left shown forever).
- **Ordinary visible toasts:** unchanged behaviour — shown immediately,
  hidden after the requested duration (default 2800 ms; abort uses
  5000 ms).
- **Replacement:** a newer `toast()` first clears the previous timer,
  resets the remaining duration, and reuses the single listener
  (registration is flag-guarded) — no duplicate listeners, no stale
  timers that could hide/resurrect the wrong text.
- **Cleanup:** hiding a toast (expiry) clears the timer, zeroes the
  remaining time, removes the visibility listener, and hides the
  element. The listener is registered only while a toast is active or
  pending.

The abort message is unchanged, verbatim:
`Run aborted — the tab was hidden. No score recorded.`
`handleRunAborted`, `GameScene`, phases, scoring, and leaderboard logic
were not modified.

## 4. Regression coverage (4 new Playwright tests, 21 total)

Visibility transitions are **real**: a second page in the same browser
context is brought to the front, which genuinely hides the game page
(`visibilityState === 'hidden'` asserted), then the game page is brought
back. No synthetic `visibilityState` overrides.

| Requirement | New test | Key assertions |
|---|---|---|
| 1–5: hide mid-run → abort → title, no score recorded, toast visible on return for full duration | `hidden tab: abort toast stays pending while hidden…` | Scores first via debug hook; hides via second page; while hidden the abort toast is pending (`hidden`, exact text) even after waiting 5.5 s (> its 5 s duration); debug state back to `attract`/score 0, results screen hidden, **no leaderboard entry in localStorage**; on return: title visible, toast visible with exact text, still visible 3.5 s later, then hides within its 5 s window |
| 6: normal visible toast behaviour | `toast: normal visible-page toast shows then hides…` | Fullscreen-failure toast (stubbed `requestFullscreen` rejection) appears immediately and hides after its usual duration |
| Pause/resume mid-toast (correction requirement) | `toast: hiding mid-toast pauses the remaining duration…` | Toast shown ~1 s, hidden for 3.2 s (> remaining ~1.8 s), still visible on return and only then expires |
| 7: replacement while pending, no duplicates | `toast: a newer toast replaces a pending older toast while hidden…` | While abort toast pending, a newer fullscreen toast replaces it (element text swaps, stays hidden while hidden); on return only the newer text shows/expires normally and the abort text never resurfaces; single `#toast` element reused |

All 17 pre-existing tests/assertions are preserved unchanged; the new
tests live in `e2e/smoke.spec.ts` (+175 lines, additions only).

## 5. Test execution results (this sandbox)

```bash
npm run test                  # 78/78 passed (7 files)
npx tsc --noEmit              # clean (after fixing querySelector<HTMLElement> casts in new tests)
npm run build                 # ✓ built in ~4s
npx playwright test --list    # 21 tests discovered (17 existing + 4 new)
npm run test:e2e              # ✗ 21 failed at browser launch only:
                              #   "Executable doesn't exist at
                              #    ~/.cache/ms-playwright/
                              #    chromium_headless_shell-1181/…"
```

**Browser acceptance is NOT claimed.** Arena still cannot launch
Chromium (no executable; CDN `ECONNRESET`, unchanged since Round 1), so
none of the 21 tests — including the 4 new visibility regressions —
executed assertions here. The launch-failure `test-results/` artifacts
were cleaned up after inspection.

## 6. Remaining blockers / next step

1. **Local Windows run required:** after transferring these uncommitted
   changes (future authorised commit/push), run `npm run test:e2e`.
   Expected: 21/21, including the abort-toast lifecycle. The new tests
   rely on second-page `bringToFront()` producing a genuine
   `visibilitychange` hidden→visible cycle in Chromium (asserted as a
   precondition inside the tests, so any environment difference fails
   loudly rather than silently passing) and on ordinary timing margins
   (e.g. still-visible checks at 3.5 s of a 5 s toast).
2. **Transfer:** Round 12 changes are uncommitted per this round's
   restrictions, alongside the preserved Round 10 docs.
3. Carried over, unchanged: physical touch/kiosk testing, `LICENSE`
   placeholder, WebStorm evidence, name clearance.

---

*Round 12 complete: toast timing is now visibility-aware with pending/
pause/resume semantics and single-listener cleanup; abort behaviour and
all game logic preserved; unit/type/build verification green, browser
acceptance explicitly pending local execution.*
