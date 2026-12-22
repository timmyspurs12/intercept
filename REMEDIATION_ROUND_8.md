# INTERCEPT//01 — Round 8 Remediation: Keyboard Input & Browser Tests

**Authorised scope only:** the Round 7 keyboard-event correction, spectator
test correction, reduced-motion test separation, and the new regression
coverage. **No commits, pushes, merges, or deployments.**

---

## 1. Root cause and actual correction

**Root cause (Round 7, confirmed in pinned Phaser 4.3.0 source):**
`Phaser.Input.Keyboard.Events.KEY_DOWN` is the `'keydown-'` *prefix* for
dynamic per-key events (`'keydown-A'`, …). Phaser's KeyboardPlugin emits
`KEY_DOWN + KeyMap[code]` and the generic `ANY_KEY_DOWN` (`'keydown'`) —
never the bare prefix. The game's generic listener therefore never fired,
so no keyboard call could ever reach `tryAnswer()`.

**Actual correction — one line in `src/phaser/GameScene.ts:266`:**

```diff
-        Phaser.Input.Keyboard.Events.KEY_DOWN,
+        Phaser.Input.Keyboard.Events.ANY_KEY_DOWN,
```

Everything around it is preserved verbatim: the `1234qwerasdfzxcv` mapping
(row-major, matching the printed hints), the `event.repeat` guard, the
INPUT/TEXTAREA focus guard, and the `tryAnswer()` scoring pathway. No DOM
keyboard listener was added; input still flows through Phaser's Keyboard
Plugin exactly as designed. Phaser emits the native `KeyboardEvent` as the
`ANY_KEY_DOWN` payload, so the existing handler body needed no changes.

**Spectator correction (test-only):** the application rendering was
correct; the assertion was not. The empty-state test now asserts the
visible empty message and zero rows instead of demanding visibility of an
empty `<ol>` (zero bounding box). No application change was made to
display an artificial empty list.

**Reduced-motion correction (test-only):** reduced-motion verification is
now separated from keyboard verification (debug-hook and pointer paths that
bypass the keyboard entirely, plus a keyboard case that is only meaningful
now that the keyboard defect is fixed). The S8 implementation itself is
unchanged.

---

## 2. Files modified

| File | Change |
|---|---|
| `src/phaser/GameScene.ts` | 1 line: `KEY_DOWN` → `ANY_KEY_DOWN` (line 266) |
| `e2e/smoke.spec.ts` | Revised spectator + reduced-motion tests; added keyboard/pointer regression tests and helpers (seeded runs, canvas-node clicks) |
| `REMEDIATION_ROUND_8.md` | This report |

Nothing else was touched (`git diff --name-only` shows exactly those two
code/test files). The local export zip/checksum from Round 6 are untouched
and remain uncommitted local artifacts, as do the Round 7 triage report.

---

## 3. New and revised test coverage (17 Playwright tests total)

Existing tests kept: full booth loop, offline reload, S3 Enter-focus,
spectator (revised), reduced-motion keyboard (revised).

**Keyboard regression (new):**

| Requirement | Test | How it proves it in a real browser |
|---|---|---|
| All 16 mapped keys reach the correct node | 4 tests, one per key row (nodes 0–3, 4–7, 8–11, 12–15) | Each node gets a fresh run with a deterministic seed (stubbed `Date.now`/`Math.random` → `newSeed()` yields the seed whose first challenge answer is that node, precomputed from production generation logic). The test asserts the seeded answer, presses the node's real key via `page.keyboard.press`, and requires the score to increase. |
| Uppercase + lowercase inputs | Same tests | Pressed keys mix case by letter (`Q w E r A s D f Z x C v`); digits are caseless. Handler lower-casing is exercised in-browser. |
| Repeated keydown ignored | `keyboard: repeated keydown events are ignored` | A genuine `repeat:true` keydown for the correct key is dispatched during `deciding` (through Phaser's window listener/queue): score must stay 0 and phase stay `deciding`; a real press immediately after scores. |
| Tag-input typing triggers no answers | `keyboard: typing into the tag input does not trigger game answers` | Run ended via debug hook; node keys typed into the focused `#tag-input` enter/sanitise into the tag (`QWA`) with score/phase unchanged. |
| Keys outside deciding don't score | `keyboard: presses outside the deciding phase do not score` | Key pressed in attract (phase/score unchanged) and during `showing` (score 0, integrity 3); the same challenge then scores normally in `deciding`. |
| Valid keyboard answer increments score | Full booth loop + every seeded row test | Real `keyboard.press` → `waitScoreAbove` on the game's own debug state. |
| Mouse/touch unaffected | `pointer: mouse click…` and `pointer: touchscreen tap…` | Real mouse click and real touch tap (`hasTouch` context) on the correct node's canvas zone each score. |

**Spectator (revised/added):**

| Requirement | Test |
|---|---|
| Empty board | Screen visible, `#spectator-empty` visible with "No scores yet", `#spectator-list li` count = 0 |
| Populated board | Seeds two entries using the real `intercept01.leaderboard.v1` schema (deliberately out of order), navigates to `#/leaderboard`, asserts 2 rows sorted by score (ACE/1234 first, BOB second), and `#spectator-empty` hidden |

**Reduced motion (separated):**

| Requirement | Test |
|---|---|
| Media query active | Both new tests assert `matchMedia('(prefers-reduced-motion: reduce)').matches === true` in-page after `emulateMedia` |
| Correct answer via debug hook (input-independent) | `answerCorrect()` during deciding → score increases and the next challenge reaches `showing` (essential loop/feedback continues) |
| Correct answer via real pointer | Mouse click on the correct node under reduced motion → score increases |
| Keyboard under reduced motion | Original test retained (now valid post-fix) |

---

## 4. Exact test results (this sandbox)

```bash
npm run test        # Test Files 7 passed (7) · Tests 78 passed (78)
npx tsc --noEmit    # clean (exit 0), includes e2e/smoke.spec.ts
npm run build       # ✓ built; assets index-LPfU6qMx.js (new hash from the
                    #   one-line change) + index-CCgF2XJZ.css; precache
                    #   regenerates as intercept01-7a711e8e (S2 mechanism)
                    #   chunk-size warning only (pre-existing)
npx playwright test --list   # 17 tests discovered in 1 file (spec loads/compiles)
npx playwright install chromium
                    # ✗ ECONNRESET (Chromium 139.0.7258.5 / v1181) — sandbox
                    #   egress cannot reach the Playwright CDN (same as Rounds 1–7)
npm run test:e2e    # ✗ 17 failed — ALL at browser launch:
                    #   "browserType.launch: Executable doesn't exist at
                    #    ~/.cache/ms-playwright/chromium_headless_shell-1181/…"
                    #   Zero assertions executed; reproduced identically on a
                    #   single-test run. No test was weakened to hide this.
```

## 5. Browser evidence

**Not executed in this sandbox** — it has no browser binary and cannot
download one (`ECONNRESET`, re-attempted this round). The e2e failures
above are exclusively missing-executable launch errors, not assertion or
application failures; the suite's assertions simply never ran here.

Prior real-browser evidence from the first Windows execution (Round 7,
pre-fix code) still stands for the unchanged control paths: **offline
reload PASS** and **S3 Enter-focus PASS** — those code paths were not
modified in Round 8 (test code for them is byte-identical in behaviour).

To obtain the Round 8 browser evidence on a real machine (Chromium already
proven to work there):

```powershell
npx playwright install chromium   # if not already installed
npm run test:e2e                  # expected: 17 passed
```

Acceptance target for that run: all 5 original tests (full loop, spectator
now split in two, offline, S3, reduced-motion) plus the 12 new/revised
regression tests pass in Chromium. If any seeded keyboard row fails, the
trace (`trace: retain-on-failure` is configured) plus the in-test seed
sanity assertion (`challenge.answer === node`) will show whether the seed
stub or the key path is at fault. Note the Round 8 changes are currently
**uncommitted in the Arena workspace** — they reach the Windows machine
only via a future authorised commit/push (or file transfer), as in Round 6.

## 6. S1–S9 preservation confirmation

`git diff` touches only the keyboard event constant and the e2e spec.
Specifically untouched: `src/logic/challenge.ts` (S1 bounce math, S6
generation/distribution), `public/sw.js` + `vite.config.ts` precache
plugin (S2 — rebuild regenerated the versioned manifest correctly),
`src/logic/startGate.ts` (S3), timing/hidden-tab code (S4),
`src/logic/leaderboard.ts` storage/ordering (S5/S9),
`src/logic/timing.ts` (S4), admin hold-to-clear (S7), and
`src/phaser/theme.ts` reduced-motion helper + scene gating (S8). The full
78-test unit suite (including S1 oracle/golden tests and S9 ordering
tests) passes unchanged.

## 7. Remaining blockers

1. **Browser execution evidence for Round 8 is pending a real machine.**
   The Arena sandbox cannot install Chromium (`ECONNRESET` on every
   attempt across Rounds 1–8); `npm run test:e2e` here fails at launch
   with the executable missing. The 17 tests are type-checked, loadable
   (`--list`), and ready — but **not yet proven passing**. Do not treat
   Round 8 as browser-verified until the Windows run in §5 reports green.
2. **Transfer:** the fix and tests are uncommitted in Arena (per this
   round's no-commit rule). A further explicit authorisation is needed to
   commit/push them to `arena/653fc27d-intercept` for the Windows run —
   the same flow used successfully in Round 6.
3. Carried over (unchanged this round): physical touch/kiosk testing,
   `LICENSE` author placeholder, WebStorm evidence, and name clearance
   remain entrant-owned submission items.

---

*Round 8 corrections are implemented and unit-verified; browser acceptance
is blocked solely by the sandbox's inability to obtain a browser, exactly
as documented above — no failures were suppressed or assertions weakened.*
