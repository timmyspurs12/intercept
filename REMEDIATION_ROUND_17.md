# INTERCEPT//01 — Round 17: Beginner Tutorial Implementation

**Base commit:** `caa8a9e5d8f278dd33d803cf49bab4688762edba` ·
**Branch:** `arena/653fc27d-intercept`
**Changed:** `index.html`, `src/main.ts`, `src/style.css`,
`src/logic/tutorial.ts` (new), `src/logic/tutorial.test.ts` (new),
`e2e/smoke.spec.ts`, `PLAYTEST_PROTOCOL.md` (additive Round 17
subsection + one procedure-row update; all Round 10 content
preserved), plus this report.
**Not changed:** `src/logic/challenge.ts`, `run.ts`, scoring/difficulty
constants, challenge generation, wall-bounce mechanics, leaderboard
ordering/persistence, PWA/service-worker behaviour, CSV template.
No commit/push/merge/deploy.

---

## 1. What was built

**Entry & persistence (§1).** First visit (no recorded outcome)
auto-opens the tutorial before any scored run (non-spectator routes
only). Persistent **How to Play** button on the title screen reopens
it anytime. Visible **Skip tutorial** at every stage. Outcomes are
recorded under versioned key `intercept01.tutorial.completed.v1`
(`{v:1, status:'completed'|'skipped', at}`) via `recordTutorialOutcome`
with a safe in-memory fallback when localStorage is unavailable or
blocked. Returning players are never auto-interrupted; reopening
never touches leaderboard/score storage. Finishing (practice correct)
or skipping returns to the title screen — no scored run auto-starts;
the done panel's **Start run** button returns to the title's Start
action.

**Four illustrated steps (§2), inline SVG only (offline-safe, no
external assets):**

1. *Track the cyan signal* — 4×4/16-node grid, cyan path with numbered
   positions 1→4 and directional arrows; horizontal/vertical/diagonal
   movement explained.
2. *Walls make it bounce* — two diagrams derived from the actual
   `advanceAxis`/`nextStepState` semantics (verified against
   `src/logic/challenge.ts`): right-edge example (path enters the
   right-wall node, dashed continuation would exit, solid reflection
   back inside to column 2 — only that axis reverses) and corner
   example (both axes reverse). Text states per-axis reversal and
   corner both-axis reversal; signal never leaves the grid.
3. *Call the NEXT node* — last-seen node (dashed ivory ring, labelled)
   differentiated from the correct next node (cyan, pulsing ring,
   "NEXT — call this node"); mouse/touch/keyboard-key calling
   explained.
4. *Ignore the amber decoy* — cyan target path vs amber decoy path
   visual comparison; compact run summary: 75 s, 3 integrity,
   wrong-call/timeout −1 integrity, correct-call scoring with
   speed/streak multipliers.

**Interactive unscored practice (§3).** Deterministic example derived
with production `nextStepState` (never duplicated bounce rules):
start node 6, velocity (+1,+1) → shown path **6 → 11 → 14 → 9**
(the 11→14 step is the right-wall bounce), answer **9 → 4**. The
4×4 practice grid animates the cyan path with step badges, hides it,
then accepts mouse click, touch tap (native buttons) or keyboard
(`1234qwerasdfzxcv` mapping, same as the game). Wrong answers give
targeted help (last-seen node → "one step further"; otherwise bounce
hint) with unlimited retries; correct answers give positive feedback
and complete the tutorial. No score/integrity/streak/leaderboard/
timer involvement — practice runs on the attract phase and asserts
score 0 in tests. Replay-signal button included.

**Visual/interaction (§4).** Existing graphite/cyan/amber identity,
system typography, responsive layout (320 px diagrams, fluid
practice grid), progress indicator ("Step N of 4" / Practice /
Complete), Back/Next ("Try practice" on step 4), Skip, focus moves
to the primary action on view change, visible `:focus-visible`
outlines, ARIA labels/live regions (`role=status` feedback,
labelled grid/buttons), reduced-motion support (global CSS
kill-switch + JS shows the practice path at once under
`prefers-reduced-motion`).

## 2. Test compatibility (§5)

- Existing suite: a `test.beforeEach` now seeds the tutorial flag on
  the **default page fixture only**, so the 21 pre-existing tests
  keep testing gameplay without the auto-open covering the title
  screen. The touchscreen test's own context seeds the flag
  explicitly. **The app is not disabled under test conditions** —
  dedicated tutorial tests use fresh browser contexts with clean
  storage and exercise the real first-visit flow.
- 7 new E2E tests cover all nine required items: auto-open on first
  visit; Next/Back navigation + progress; bounce illustration/text
  at step 2; skip records `skipped` and does not reopen on reload;
  completing practice → done panel → Start run returns to title
  (phase still `attract`, score 0, no auto-start) and does not
  auto-reopen after reload; practice rejects the last-seen node (9)
  with help, accepts node 4, with score-0/attract/leaderboard-null
  assertions throughout; How to Play reopens manually with stored
  data untouched.
- 4 new unit tests pin the practice example to the production path
  walker (`buildPath` [6,11,14,9], answer 4 via stateful
  `nextStepState`, bounce landing at shown index 2) and the storage
  fallback round-trip.

## 3. Playtest documentation (§6)

`PLAYTEST_PROTOCOL.md` gained an "In-app tutorial (Round 17 onwards)"
subsection in §1 plus one wording update to the §2 step-1 row:
first-time participants receive the tutorial before their first
scored run; facilitators let them complete/skip without additional
prediction coaching (existing no-coaching rule unchanged); the
outcome (`Tutorial: completed|skipped`, plus any How-to-Play replay)
is recorded in the session header; the administrator script remains
a recap only; **P01 remains a pre-tutorial baseline and is not
rewritten or relabelled**. No participant results invented; the CSV
template is unchanged.

## 4. Verification (actually executed)

```bash
npm run test                        # 82 passed (8 files) — 78 existing + 4 tutorial
npx tsc --noEmit                    # clean
npm run build                       # ✓ built
npx playwright test --list          # 28 tests
npx playwright test -g "tutorial:"  # 7 passed (46.1s)
CI=1 npm run test:e2e               # 28 passed (4.3m), 0 failed
```

Versions/environment: Playwright **1.54.0**; browser **Chromium
138.0.7204** in this sandbox (Arena cannot fetch the bundled 139
headless-shell — npm-sourced binary symlinked into Playwright's
expected path; same caveat as Rounds 14–16). Tests genuinely
executed against the production build/preview, including the
offline service-worker test with the tutorial inline in the bundle.
Local Windows/Chromium 139 rerun (`CI=1 npm run test:e2e`, port 4173
free) remains the acceptance confirmation for that machine.

## 5. Remaining limitations

- Real tab-switch behaviour and physical touch/kiosk behaviour still
  need manual confirmation (unchanged from earlier rounds).
- If localStorage is blocked, the completion flag falls back to
  in-memory state for the session only (tutorial may reappear next
  visit) — acceptable safe degradation, never a crash.
- Auto-open deliberately does not trigger on the spectator
  (`#/leaderboard`) route.
- Carried over: `LICENSE` placeholder, WebStorm evidence, name
  clearance. Round 18 (commit/push) not yet authorised.

---

*Round 17 complete: first-time players are taught signal tracking,
wall bounces, next-node calling and decoy avoidance — with derived,
bounce-accurate practice — before their first scored run; all 28 E2E
and 82 unit tests pass in Chromium here; no gameplay, scoring,
leaderboard or PWA behaviour changed; no commit/push.*
