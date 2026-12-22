# INTERCEPT//01 — Round 2 Independent Acceptance Audit

**Date:** 19 December 2026 · **Branch:** `arena/653fc27d-intercept` (working tree preserved, uncommitted)
**Scope:** Audit only. No code was changed in this round; no commit/push/deploy.

## Verdict up front

The **logic core is sound in structure** (deterministic generation, scoring,
run machine, leaderboard ordering all unit-tested), but the audit found one
**blocker defect that degenerates the core mechanic**, one **offline-claim
defect**, and several medium/low issues. Browser/hardware verification is
**blocked in this sandbox** (details in §4). Recommendation: **do not submit
yet** — fix S1/S2, then verify the production browser loop + offline reload on
a real machine.

---

## 1. Acceptance matrix

Status key: **PASS** verified · **FAIL** confirmed defect · **PARTIAL**
code/unit-verified but browser/hardware confirmation missing · **BLOCKED**
cannot be verified in this environment.

| # | Criterion (brief §7 + audit areas) | Status | Evidence |
|---|---|---|---|
| 1 | First-time player understands & starts unaided | PARTIAL | Instructions + one-action start inspected in `index.html`/`src/main.ts`; not browser-playtested |
| 2 | Complete 75s start→play→results loop | PARTIAL | Run machine unit-tested; full loop in a real browser BLOCKED (§4) |
| 3 | Every challenge has one provably correct answer — **and requires reading the signal** | **FAIL** | Answer is unique by construction, but see S1: correct answer is *always* the previous node, so the mechanic can be beaten without tracking. Fails the intent of "correct reads… not just raw clicking" |
| 4 | Correct/wrong/timeout/streak/integrity/scoring transitions | PARTIAL | 41 unit tests pass; browser input paths BLOCKED |
| 5 | Mouse, touch, keyboard input | PARTIAL | All three paths exist in code; touch is unified-pointer only, never physically tested; keyboard has defect S3 |
| 6 | Results: score, accuracy, response metric, best streak | PASS | `RunState.summary()` + tests; DOM populated in `handleRunEnd` (`src/main.ts`). Caveat S9 on median definition |
| 7 | Score persists after refresh, appears on board | PARTIAL | Adapter unit-tested against fake localStorage incl. corrupt data; real-browser refresh BLOCKED |
| 8 | Spectator view updates from another run on same device/origin | PARTIAL | `storage` listener (`src/main.ts:439`) + route inspected; cross-tab behaviour BLOCKED in browser. **Same-browser only — no cross-device sync exists or is claimed in code** |
| 9 | 20 consecutive runs leak no state | PASS | Unit sweep (20 runs, pristine counters each start) + fresh `RunState` per `startRun` |
| 10 | Playable offline after initial load | **FAIL** | Inspection: service worker precaches only shell files, not hashed JS/CSS (`public/sw.js:10`); first-load assets are fetched before SW control, so first offline reload breaks. Browser confirmation also BLOCKED |
| 11 | `npm run build` + unit tests + browser smoke pass | PARTIAL | Build ✓, unit ✓ (commands §6); Playwright suite BLOCKED (§4) |
| 12 | No third-party IP / network-only resources | PASS | Grep: zero external runtime URLs in `src/`, `index.html`, `public/`; system fonts; synthesized audio; code-drawn visuals |
| — | Desktop rendering 1920×1080 / 1366×768 | PARTIAL | FIT math: 1620×1080 @1.69× and 1152×768 @1.2× canvas (computed, §5 audit); sharpness unverified without browser |
| — | Mobile portrait layout | PARTIAL | At 390px wide the FIT canvas is ≈418px logical→ node targets ≈41px, below the usual 44px guidance; tablet portrait is fine (≈87px). Brief targets desktop/tablet |
| — | Reduced motion | **FAIL** | CSS media query exists (`src/style.css:483`) but only nulls a transition that is never defined; Phaser shake/tweens/pulses ignore the preference entirely (S8) |
| — | Keyboard accessibility | PARTIAL | Focusable DOM buttons + visible focus; canvas keys global. Defect S3 (Enter double-action) |
| — | Automatic results reset (30s idle) | PARTIAL | `scheduleIdleReset` in `src/main.ts` inspected; timer behaviour not browser-verified |
| — | README completeness | PARTIAL | Complete except offline overclaim at `README.md:107-108` contradicts S2 |
| — | MIT licence | PARTIAL | Text present; author placeholder still unreplaced (`LICENSE:3`) — must fix before submission |
| — | Honest AI/workflow evidence | PASS | `AI_WORKFLOW.md` claims only what was done; JetBrains section honestly pending, nothing fabricated |
| — | WebStorm configuration | PARTIAL | `.run/` npm configs present; XML format plausible but **not validated inside a real WebStorm** (none available here) |
| — | Deployment readiness | PARTIAL | Static build + `vercel.json` verified locally; deliberately **not deployed** (per instructions) |

---

## 2. Confirmed defects (with locations)

### S1 · BLOCKER — Bounce traversal is wrong; answer is always the previous node
`src/logic/challenge.ts:75-86` (`bounceCoord` + `stepNode`)

`bounceCoord` reflects the *position* (4→2, −1→1) but the velocity is never
flipped, so iterative stepping oscillates period‑2 between the wall node and
its neighbour forever instead of traversing back across the grid (period‑6).
Proof (run this round via vite-node):
`buildPath(nodeIndex(0,1), {x:1,y:0}, 5)` cols = `1,2,3,2,3,2` — expected
`1,2,3,2,1,0`. With 3–5 shown steps every axis always hits a wall, after which
the next step always returns to the previous node. Statistical probe
(200,000 generated challenges per phase, same seed): **answer == second-to-last
shown node in 100.00% of early, mid and late challenges**; answer in shown path
100%; "continue straight ignoring bounce" 0.00%.

Why tests missed it: `src/logic/challenge.test.ts:22,32,44` assert against
`stepNode` itself (circular oracle) and only test single-step bounces
(lines 49–58). No test asserted traversal after a bounce, nor any
anti-degeneracy/distribution property.

Impact: the intended skill (track velocity, predict) is bypassed — clicking
the node shown just before the vanishing node scores 100% (exploit X1).

### S2 · HIGH — Offline works only after the *second* online load, not the first
`public/sw.js:10`, registration in `src/main.ts` (end of file)

Precache list is `['./index.html', './manifest.webmanifest', './icon.svg']` —
the hashed JS/CSS (`dist/assets/index-*.js|css`) are only runtime-cached via
the fetch handler. But first-load asset fetches happen *before* the SW is
registered/controls the page, so they are never captured. First-ever offline
reload: cached index loads, hashed assets miss cache → network fails → broken.
`README.md:107-108` ("reload and keep playing… after the first online load")
overclaims until fixed. Production serving itself verified: `vite preview`
returned 200 for `/`, `/sw.js`, manifest, icon, and both hashed assets.

### S3 · MEDIUM — Enter on a focused title button both activates it *and* starts the run
`src/main.ts:428-430`

The global keydown handler starts the run on Enter whenever the title is
showing and the tag input isn't focused — with no exception for focused
buttons. Keyboard users who Tab to Sound/Fullscreen/Leaderboard and press
Enter trigger that button **and** start a run. Relatedly `startRun`
(`src/main.ts:217`) has no re-entrancy guard (Enter on Start fires handler +
native click → scene started twice; countdown/sound restart — cosmetic).

### S4 · MEDIUM — No blur/hidden handling in gameplay; answer window can stretch/freeze
`src/phaser/GameScene.ts:311-312` (`dt` clamp 50ms), no visibility handling in the scene

Only `src/main.ts:443` listens to `visibilitychange` (board re-render).
In-game clocks advance solely from Phaser `update` deltas: a hidden tab
freezes the run indefinitely (infinite think time, booth stall), and a blurred
but visible window can stretch the answer window in real time. Phaser's own
hidden-pause behaviour is documented in its bundled skills but was **not**
browser-verified here. Same clamp: below ~20fps game time runs slower than
real time (at 5fps a "75s" run takes ≈300 real seconds, breaching the 3-minute
ceiling in wall-clock terms; fine at normal 60fps booth hardware).

### S5 · MEDIUM-LOW — UI claims "Saved" even when localStorage persistence fails
`src/main.ts:280-290` + `src/logic/leaderboard.ts:184-195`

`LocalStorageLeaderboardStorage.save()` swallows quota/private-mode errors by
design, but `saveScore()` then unconditionally reports `Saved — #N`. On a
browser where storage throws, the score silently vanishes on reload while the
player was told it saved. Fix direction: surface save success/failure.

### S6 · LOW — Generation distribution bias (re-probe after S1 fix)
Probe (200k/phase): straight velocities ≈14.3% vs diagonals ≈10.7% (edge-start
rejection), centre-4 answer nodes 38% vs 25% uniform, most-frequent answer
9.6% vs 6.25%. Largely a downstream artifact of S1 oscillation; re-measure
after the fix before tuning the sampler.

### S7 · LOW — Admin hold-to-clear timer/interval leak on repeated pointerdown
`src/main.ts:383-396`

A second `pointerdown` overwrites `holdTick`/`holdTimer` ids without clearing
the first interval/timeout: leaked 60ms interval keeps rewriting the button
label after release. Admin-only (`?admin=1`), pointer-only (no keyboard path
to clear — acceptable for an admin function, but note it).

### S8 · LOW — Reduced-motion preference effectively unimplemented in the game
`src/style.css:483`; no `matchMedia` anywhere in `src/`

CSS kills a transition that is never defined; camera shake, pulses and tweens
in `GameScene` run regardless. DOM side is otherwise fine.

### S9 · LOW — "Median call" samples correct answers only
`src/logic/run.ts:177` (push only in the correct branch), summary at `:227`

Median response time excludes wrong/timeout calls. As a leaderboard tie-break
it can favour a small-sample fast median when score+accuracy tie exactly.
Either document the definition on the results screen or sample all answers.

### Minor / informational
- `LICENSE:3` author placeholder unreplaced (submission blocker, trivial fix).
- Duplicate tags are allowed and show as separate rows (by-design for booth
  initials; noted so it's a conscious choice). No runId de-duplication in
  `insertEntry` — UI prevents double-save (`tagInput.disabled`), so unreachable
  in normal play.
- Spectator admin clear is unavailable inside the spectator panel itself
  (admin zone lives only in the overlay board) — acceptable, noted.

---

## 3. Gameplay / scoring exploits

| ID | Exploit | Severity | Status |
|---|---|---|---|
| X1 | **Always click the second-to-last shown node → 100% correct, max streaks** (consequence of S1) | Critical | **Confirmed** (200k-challenge probe, all phases) |
| X2 | Always guess most-frequent answer node: 9.6% vs 6.25% random | Low | Confirmed statistically; likely shrinks after S1 fix |
| X3 | Always guess first shown node: 23.9% | Low | Artifact of S1 oscillation |
| X4 | Hide/blur tab during "CALL THE INTERCEPT" to freeze/stretch the answer window (S4) | Medium | Mechanism confirmed in code; magnitude browser-unverified |
| X5 | Engineer a small-sample fast median for tie-breaks (S9) | Low/theoretical | Requires exact score+accuracy tie; no practical rank theft found |
| — | Double-scoring one challenge (double-click, multi-touch, key mash) | — | **Not possible**: scene phase guard (`GameScene.ts:294`) + `RunState` clears pending on first score (`run.ts:167`); held-key repeats ignored (`GameScene.ts:240`) |
| — | Answering during the show phase for speed bonus | — | Not possible: response clock starts only in deciding phase; early clicks ignored |
| — | Banking a partial run then aborting | — | Not possible: Esc discards; only completed runs reach results |

Verified-good mechanics (no defect): seeded RNG is deterministic and its
stream is uniform (bias in X2/S6 comes from rejection sampling, not the PRNG);
first-step-non-bounce constraint makes velocity directly observable, so the
*formal* uniqueness argument holds; decoys are present in 100% of late probes,
never share the primary answer or last node (`challenge.ts` buildDecoy), and
their paths are disjoint from the primary path; scoring caps (speed ≤ +50,
multiplier ≤ ×2.0) enforced and unit-tested; integrity never goes negative;
timer-end and integrity-end precedence behave (integrity scored first wins).

---

## 4. Browser & offline verification — BLOCKED, exact blocker

Commands run this round (see §6 for full list): Vitest **41/41 pass**;
production build **pass**; `vite preview` on 4173 served `/`, `/sw.js`,
manifest, icon, hashed JS/CSS all HTTP 200.

Playwright Chromium **cannot be installed in this sandbox**:
`npx playwright install chromium` → downloads from
`https://cdn.playwright.dev/.../chromium-linux.zip` and the Microsoft mirror
both die with `ECONNRESET` ("Client network socket disconnected before secure
TLS connection was established"). No preinstalled browser binary exists.
Consequently **no claim is made** about: real gameplay rendering/input,
cross-tab spectator sync in a browser, SW lifecycle in a browser, devicePixelRatio
sharpness, touch devices, or frame rates. The Playwright suite
(`e2e/smoke.spec.ts` — full loop, spectator route, offline reload) is written
and type-checks, but has never been executed.

---

## 5. Unverified assumptions

1. Phaser pauses the loop when the tab is hidden and caps delta on blur
   (per Phaser 4.3 bundled skill docs; mechanism assumed in S4).
2. Phaser FIT canvas backing-store resolution keeps 960×640 text sharp enough
   at 1920×1080 (no browser to screenshot).
3. Unified pointer events behave identically for taps on target tablets
   (no physical device; no emulation performed either).
4. Service-worker behaviour in real browsers (S2 is code-inspection-proven;
   the exact failure symptom needs a browser).
5. `.run/*.xml` WebStorm configs import cleanly in current WebStorm versions
   (format follows JetBrains' documented schema; not opened in the IDE here).
6. Booth hardware sustains ≥30fps (below ~20fps S4's slow-motion grows;
   below 5fps the 3-minute wall-clock ceiling breaks).
7. localStorage quota/availability on the booth browser (S5 covers failure
   handling; the failure itself was not reproduced in a browser).

---

## 6. Exact commands & results (this audit)

```bash
npm run test
#  ✓ challenge.test.ts (12)  ✓ run.test.ts (10)  ✓ leaderboard.test.ts (12)
#  ✓ scoring.test.ts (7)   — Test Files 4 passed, Tests 41 passed

npm run build
#  ✓ tsc --noEmit + vite build — dist/assets/index-*.js 1,982 kB (gzip 452 kB)

npx vite-node <probe>   # temporary probe scripts (deleted after use)
#  buildPath(nodeIndex(0,1),{x:1,y:0},5) cols → 1,2,3,2,3,2  (expect 1,2,3,2,1,0)
#  200k challenges/phase: answer==prev node 100.00% (early/mid/late)

npx playwright install chromium
#  ✗ ECONNRESET from cdn.playwright.dev and mirror — no browser available

npm run preview -- --port 4173 --host 0.0.0.0   # then curl: /, /sw.js,
#  /manifest.webmanifest, /icon.svg, hashed assets → all HTTP 200
```

### Remaining manual tests (run on a machine with a browser)

```bash
npm install
npx playwright install chromium
npm run test:e2e        # full loop + spectator + offline-reload (prod build)
npm run preview         # manual play on the production build
```
Manual checks, in order:
1. **S1 repro (no browser needed):** the vite-node probe above; after the fix,
   re-run the 200k probe — `answer==prev` should drop to the natural
   boundary-bounce rate (roughly ≤1/3 of axes), never 100%.
2. **S2 repro:** fresh browser profile → load prod build once (online) →
   DevTools Network = Offline → reload. Expect failure today; after fix,
   title screen + playable run offline. Then one online reload and repeat.
3. **S3 repro:** keyboard-only — Tab to "Sound: on", press Enter. Today: sound
   toggles **and** the run starts.
4. **S4 repro:** start a run; at "CALL THE INTERCEPT" switch tab/window away
   20s; return and observe the remaining window.
5. **S5 repro:** DevTools console —
   `Storage.prototype.setItem = () => { throw new Error('quota') }` — then
   finish a run and save: UI still says "Saved", reload loses it.
6. **Cross-tab:** tab A plays & saves; tab B at `/#/leaderboard` updates
   without reload (same browser only — a second browser/profile will *not*
   sync; that is by design, local-only).
7. **Devices:** 1920×1080 + 1366×768 screenshots; tablet portrait/landscape
   taps; confirm node touch targets ≥44px at the smallest booth display.
8. **WebStorm:** open project, confirm the three `.run/` configs appear and
   Dev/Build/Unit tests run; log the session in `AI_WORKFLOW.md`.

---

## 7. Recommended fixes, ranked (for the next round — not applied here)

1. **S1 (blocker):** make bounce stateful — flip velocity per axis on bounce
   (or fold an unfolded coordinate). Add regression tests: full-traversal
   path (`1,2,3,2,1,0`), plus statistical anti-degeneracy tests
   (answer≠prev rate, heuristic baselines ≪100%, answer-node distribution).
2. **S2:** precache hashed assets (build-time SW manifest or install-time
   index parsing); correct README claim; pass the Playwright offline test.
3. **S3:** ignore global Enter-start when a button is focused (let native
   activation work); add re-entrancy guard in `startRun`.
4. **S4:** explicit pause/abort on `visibilitychange`/blur during play
   (e.g. abort to attract after a short grace period); consider wall-clock
   run timer so the 75s/3-min bounds hold at low fps.
5. **S5:** return success from leaderboard `save()`; honest saved/failed UI.
6. **S6–S9:** re-probe distributions after S1; fix hold-to-clear id handling;
   gate shake/tweens on `prefers-reduced-motion`; define/document median.
7. **Submission hygiene:** replace `LICENSE` placeholder; run Playwright +
   device checks; record JetBrains evidence honestly.
