# AI Workflow Log — VECTOR

This file records **real** AI/tool-assisted work on the project: what was
done, what was reviewed, and what was verified. Entries are added by the
entrant as work happens. Nothing here is invented, and no JetBrains usage is
claimed unless the entrant actually performed it and can point to evidence
(run configurations, inspection results, screenshots kept with the submission
if desired).

Official rules note: third-party technical assistance is permitted only where
the submission remains the entrant's original work product. The entrant owns
the product decisions, reviews the code, runs the tests, and confirms all
assets/dependencies are properly licensed before submitting.

---

## JetBrains usage record (entrant to complete)

WebStorm is the qualifying IDE for this TypeScript browser game. Project
setup provided for that workflow:

- Shareable npm run configurations in `.run/` (`Dev server`, `Build`,
  `Unit tests`) — open the project in WebStorm and they appear in the run
  dropdown. Machine-specific state (`.idea/workspace.xml`, local paths,
  credentials) is git-ignored and must never be committed.

Record actual usage below as it happens. Example prompts for honest entries:

| Date | Tool | What was actually done | Evidence |
| ---- | ---- | ---------------------- | -------- |
| _pending_ | WebStorm | e.g. "Ran TypeScript inspections across `src/logic`; fixed 2 warnings" | _inspection / screenshot_ |
| _pending_ | WebStorm | e.g. "Debugged leaderboard storage failure with breakpoints in `leaderboard.ts`" | _debugger session_ |
| _pending_ | WebStorm | e.g. "Used Git panel to review diff and create commit" | _commit_ |

_If JetBrains Air or Junie is used, preserve its real project configuration
(`.air/` or `.junie/`) and log the tasks it performed here. Do not fabricate
tool usage or screenshots._

---

## Arena session — 19 December 2026 (kickoff vertical slice)

Agent-assisted implementation session (Arena), scoped to the first complete
playable vertical slice in the build brief. Work left uncommitted on branch
`arena/653fc27d-intercept` for entrant review.

**Baseline inspected before changes**

- Repository: `timmyspurs12/intercept`, clean tree at base commit `5a93d61`,
  placeholder `README.md` only.
- Node v22.22.3, npm 10.9.8.
- Phaser **4.3.0** confirmed published on npm and pinned exactly
  (`"phaser": "4.3.0"`, no caret).

**Phaser 4 preparation**

- Read the agent skills shipped inside the installed Phaser 4.3.0 package
  (`node_modules/phaser/skills/`: phaser4-core, game-setup-and-config,
  scenes, input, graphics) instead of relying on Phaser 3 habits.
  Key rules applied: explicit game size (960×640, not the 1024×768 default),
  `Phaser.Scale.FIT`, event constants (`Phaser.Input.Keyboard.Events.KEY_DOWN`,
  `Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN`), state reset in `init` /
  explicit `startRun()` reset, no scene restarts (listeners cannot pile up),
  no removed v3 APIs (`preFX`, `setPipeline`, `Geom.Point`, … none used).

**Decisions implemented**

- Pure logic modules with no Phaser/DOM imports: `src/logic/challenge.ts`
  (seeded generation, bounce rule, difficulty ramp, decoys),
  `src/logic/scoring.ts`, `src/logic/run.ts` (timer/integrity/streak machine),
  `src/logic/leaderboard.ts` (storage adapter + deterministic tie-breaks).
- Mechanic: constant-velocity signal moves on a 4×4 grid, bounces off walls,
  hides, player calls the next node. The answer is defined as
  `stepNode(lastShown, velocity)`; the first shown step never bounces so the
  velocity is always directly observable. Amber decoys (from ~22 s / round 8)
  never share the primary answer and never touch the primary's shown path.
- Hybrid UI: Phaser renders the arena/HUD; DOM panels render title, results
  (3-character tag entry) and leaderboard/spectator views — touch- and
  keyboard-friendly at a booth, and trivially testable.
- Generated WebAudio SFX only (`src/phaser/audio.ts`); original code-drawn
  visuals only; system fonts only; no network resources at runtime.
- localStorage leaderboard (top 10) with storage-event cross-tab updates;
  admin clear behind `?admin=1` with press-and-hold confirmation.
- Hand-rolled service worker (`public/sw.js`) + web manifest for offline
  booth reloads. **Offline behaviour was not verified in this sandbox**
  (no browser available — see below); the Playwright suite includes an
  offline-reload test to run on a real machine before claiming it.

**Verification performed in this session (actual results)**

- `npm run test` — **41/41 Vitest unit tests pass** (challenge validity over
  500-seed sweeps at four difficulty points, scoring caps, run endings,
  20-run state-leak sweep, leaderboard tie-breaks/corrupt-storage handling).
- `npm run build` — **passes** (`tsc --noEmit` strict + Vite production
  build; Phaser bundle ~2 MB / ~450 KB gzip, as expected).
- Dev server smoke-checked over HTTP (title HTML, module graph, icon):
  responses OK.
- Playwright browser tests (`e2e/smoke.spec.ts`) were **written but not
  executed here**: the sandbox has no browser binary and the Playwright
  browser CDN is unreachable from it (`ECONNRESET` on install). The entrant
  must run `npx playwright install chromium && npm run test:e2e` locally
  and record the result before submission.

**Not done in this session (deliberately)**

- No commit, push, publish or deploy (per kickoff instructions).
- No JetBrains tool usage to record above — the entrant completes that
  section with their own WebStorm work.
- Visual/audio tuning on real booth hardware, real-device testing: pending.

**Entrant review checklist**

- [ ] Run the game (`npm run dev`), play several runs by mouse, touch and keyboard.
- [ ] Replace the `[AUTHOR NAME …]` placeholder in `LICENSE`.
- [ ] Run `npm run test:e2e` after installing Playwright Chromium; record results here.
- [ ] Verify offline reload (airplane mode / DevTools offline) after a production build.
- [ ] Use WebStorm for inspections/run/debug; log genuine usage above.
- [x] Product name updated to VECTOR throughout the repository.
- [ ] Complete trademark/name clearance before commercial publication.

---

## Arena session — 19 December 2026 (Round 2 audit, then Round 3 remediation)

**Round 2 (audit, no code changes):** independent acceptance audit of the
vertical slice (`AUDIT_ROUND_2.md`). Re-ran 41 unit tests (pass) and the
production build (pass); a 200k-sample statistical probe found the answer was
always the previous node (defect S1, blocker); service-worker inspection found
hashed assets missing from precache (defect S2). Playwright Chromium install
failed in the sandbox (`ECONNRESET` to both CDNs) — recorded as blocked, with
no browser claims made.

**Round 3 (remediation of S1 + S2 only, per entrant authorization):**

- S1: stateful per-axis reflection in `src/logic/challenge.ts`
  (`nextStepState` flips velocity together with position; `buildPath` and
  answer computation carry the reflected velocity; late `showSteps` capped
  5→4 because 5 steps on a period‑6 cycle made the answer always the start
  node). Golden-path + independent-oracle tests added; 53/53 tests pass;
  200k×3 probe: previous-node heuristic 100% → 23.7%, first-node late
  100% → 0.00%, decoy collisions 0.
- S2: build-time `precache-manifest.js` generated by a small Vite plugin
  (`vite.config.ts`) listing the complete production asset set with a
  content-hashed cache name; `public/sw.js` precaches it atomically on
  install. Completeness verified against `dist/` (14/14 checks); production
  preview served all assets HTTP 200. Real-browser offline acceptance remains
  **blocked** in this sandbox (Chromium install `ECONNRESET`, re-attempted
  this round) — entrant must run the manual steps in `REMEDIATION_ROUND_3.md`.
- No S3–S9 changes, no commit/push/deploy. Details: `REMEDIATION_ROUND_3.md`.
- No JetBrains usage to record for this round either (entrant-owned).

---

## Arena session — 19 December 2026 (Round 4: S3/S4/S5/S7/S8/S9)

Remediation of audit findings S3–S5, S7–S9 only (S6 deferred per entrant;
S1 challenge mathematics and S2 service worker untouched). Changes:
focus-aware Enter-to-start + synchronous `StartGate` re-entrancy guard
(`src/logic/startGate.ts`); monotonic wall-clock frame deltas
(`src/logic/timing.ts`, used by `GameScene.update`) with hidden-tab run
abort + explanatory toast; leaderboard `save()` now reports persistence
success and the UI never claims "Saved" on failure
(`addEntryWithResult`); admin hold-to-clear single-timer guard +
`lostpointercapture`/visibility cleanup; real reduced-motion support
(CSS reset + Phaser shake/tween/pulse gating via `prefersReducedMotion`);
leaderboard ordering now score → accuracy → correct count → best streak →
earlier → tag (median displayed, never ordering). Verified: **78/78 Vitest
tests pass** (incl. fake-clock timing, Enter-focus matrix, throwing-storage
adapters, new tie-break chain), strict `tsc` + production build pass,
prod preview HTTP 200s, S2 precache manifest regenerated correctly.
Playwright Chromium remains uninstallable in this sandbox (`ECONNRESET` to
both CDNs, re-attempted) — two new e2e tests (keyboard focus, reduced
motion) are written and type-check but **not executed here**; details in
`REMEDIATION_ROUND_4.md`. No JetBrains usage to record for this round.
