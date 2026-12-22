# INTERCEPT//01 — Round 3 Critical Remediation (S1 + S2 only)

**Date:** 19 December 2026 · **Branch:** `arena/653fc27d-intercept`
**Authorization:** fix audit defects S1 (blocker) and S2 (high) only. No S3–S9
changes, no new features, no commit/push/deploy.

---

## 1. Files modified / created in this round

Modified:

| File | Change |
|---|---|
| `src/logic/challenge.ts` | S1: stateful per-axis reflection (`advanceAxis`/`nextStepState`), stateful `walkPath` behind `buildPath`, `finalVelocity` on `Challenge`/`DecoySignal`, decoy exclusion includes the primary answer node, late `showSteps` capped 5→4 (see §3) |
| `src/logic/challenge.test.ts` | S1 regression suite: literal golden paths, velocity-reversal goldens, independent folded-coordinate oracle (replaces the circular `stepNode` oracle), anti-degeneracy tests |
| `src/phaser/GameScene.ts` | Debug hook only: expose `finalVelocity` alongside `velocity` (consistency with new field; no gameplay/rendering change) |
| `vite.config.ts` | S2: small build-time plugin emitting `precache-manifest.js` (complete asset list + content-hashed cache name) |
| `public/sw.js` | S2: `importScripts('./precache-manifest.js')` with static fallback; precaches the generated list atomically on install (all other behaviour unchanged) |
| `README.md` | Offline-behaviour paragraph corrected to describe build-time precaching and the pending browser verification |
| `AI_WORKFLOW.md` | Factual Round 2/Round 3 log entries appended |

Created:

| File | Change |
|---|---|
| `REMEDIATION_ROUND_3.md` | This report |

Not committed. Temporary probe/verification scripts were used during the
round and deleted; reproduction commands are given in §9. `dist/` is build
output (git-ignored).

Process note: several first-pass parallel edits to the same file were lost to
a write race (detected via test/typecheck failures, e.g. `walkPath is not
defined`, missing `finalVelocity` fields). Each was re-applied sequentially
and re-verified; the final tree passes the full suite and strict type-check,
and concurrent-edit behaviour is noted here for transparency.

---

## 2. Root causes

### S1 — position reflected, velocity not (blocker)
`bounceCoord` mapped an out-of-range *position* back inside (4→2, −1→1) but
`buildPath`/`generateChallenge` re-applied the **original** velocity every
step. After the first wall hit an axis therefore oscillated period‑2 between
the wall node and its neighbour (`…3,2,3,2…`) instead of traversing back
(`…3,2,1,0,1…`, period 6). With 3–5 shown steps every axis always reaches a
wall, after which the next step always returns to the previous node — hence
answer == previous node in 100% of challenges. The old tests used `stepNode`
itself as the expected-value oracle, so they encoded the bug.

**Fix:** position and velocity now advance together. `advanceAxis(pos, v)`
reverses `v` when `pos+v` would leave the grid and steps in the reflected
direction; `nextStepState` applies this per axis independently (diagonal
corner hits flip both). `walkPath` carries the effective velocity through
the whole shown path; the answer is the next stateful step using
`finalVelocity` (velocity after the last shown step). `velocity` keeps its
meaning as the *initial* velocity (first step still never bounces, so it
stays directly observable). Public API preserved: `stepNode` remains as a
documented single-step helper with current-velocity semantics; `Challenge`
gains the additive `finalVelocity` field.

### S2 — hashed assets never precached (high)
The hand-written SW precached only `index.html`, manifest and icon.
Hashed JS/CSS were expected to be captured by runtime caching, but first-load
asset fetches happen *before* the worker is registered/controls the page, so
they are never seen by its fetch handler. First offline reload therefore
loaded a cached HTML shell whose JS/CSS missed cache and failed.

**Fix:** a minimal Vite plugin (`vite.config.ts`) emits
`precache-manifest.js` at build time listing `./index.html`,
`./manifest.webmanifest`, `./icon.svg` and every generated bundle file
(hashed JS/CSS), plus a cache name embedding a content hash of that list
(any asset change ⇒ new cache; `activate` deletes old caches — existing
behaviour retained). `sw.js` loads it via `importScripts` (static fallback
for non-build runs) and `cache.addAll(...)`s the full list on install:
`addAll` is atomic, and `skipWaiting` runs only after it resolves, so a
failed install activates nothing and cannot falsely claim offline readiness.
No new dependencies; runtime caching and navigation fallback unchanged.

---

## 3. S1 before/after measurements (200,000 deterministic samples per phase)

Methodology identical to Round 2 (seed `0xA0D17`, fresh stream per phase;
temporary vite-node probe, deleted after use — reproduce per §9).
Early = elapsed 0 (3 shown steps), Mid = 22s/round 8 (3 steps + decoy),
Late = 75s/round 30 (5 steps before, **4 steps after** — see note).

| Metric | Before (Round 2) E / M / L | After (Round 3) E / M / L |
|---|---|---|
| Previous-node heuristic | **100.00 / 100.00 / 100.00%** | **23.65 / 23.77 / 23.77%** |
| First-node heuristic | 23.89 / 23.83 / 23.83% | 23.96 / 23.84 / **0.00%** |
| Most-frequent-node heuristic | 9.67 / 9.56 / 9.56% | 9.57 / 9.56 / 9.60% |
| Answer already in shown path | 100 / 100 / 100% | 47.61 / 47.61 / 47.61% |
| Centre-4 answer nodes share | 38.16 / 38.06 / 38.06% | 38.08 / 38.12 / 38.15% |
| Movement H / V / Diagonal | ≈28.5 / 28.7 / 42.7% (all phases) | 28.54/28.75/42.71 · 28.60/28.63/42.77 · 28.53/28.59/42.87% |
| Decoy present (when requested) | 100% (late probe) | — / 99.98 / 99.97% |
| Decoy path ∩ primary path | 0 (by construction) | 0 occurrences (400k challenges) |
| Decoy path through primary answer | 0.00% (artifact: answer ∈ path then) | 0 occurrences (excluded by construction now) |
| Decoy answer == primary answer/last | 0 | 0 occurrences |

**Intermediate finding (honest sequencing):** the first fixed-traversal probe
at late `showSteps=5` showed first-node heuristic = **100.00%**: on a 4-cell
axis the bounce cycle has period 6, so a 5-step shown path (t=0…5) has its
answer at t=6 ≡ t=0 — the start node, always. Capping late `showSteps` at 4
(t=5 never folds to t=0 on a moving axis) removes it (0.00% measured). Trail
progression 3→4 steps plus faster step interval/window is retained.

**Remaining biases (measured, not fixed — S6 territory, deferred):**
centre nodes attract ≈9.5% each vs corners ≈3.5% (period‑6 visit frequencies:
edge axis positions occur 1/6 of steps vs inner 2/6, compounded by the
no-immediate-bounce rejection sampling); diagonals 42.7% vs 50% for uniform
direction choice (rejection removes proportionally more diagonal edge starts);
previous/first heuristics ≈24% at 3 steps are the inherent wall-return cases
of the small grid (intended play still beats them by reading velocity);
decoy absent in 0.02–0.03% of late challenges (32-attempt fallback).
None approaches a degenerate strategy: best blind heuristic is now ≈24%.

---

## 4. New regression tests & results

`src/logic/challenge.test.ts` (12 → 24 tests; suite total 41 → **53**):

- **Golden literal paths** (no production stepper as oracle): horizontal
  right `1→2→3→2→1→0→1`, horizontal left, vertical down `1→2→3→2→1→0→1`,
  vertical up, diagonal simultaneous corner flip, diagonal single-axis flip,
  12-step multiple-consecutive-bounce traversal.
- **`nextStepState` reversal goldens:** each wall separately, both-axes corner
  hits, interior/no-flip and zero-axis cases.
- **Independent oracle sweep:** shown path, final velocity, answer and decoy
  equivalents recomputed by unfolded-coordinate folding
  (`fold(start + v·t)`, period 6) — 500 seeds × 4 difficulty points; asserts
  in-bounds everywhere and decoy non-interference (path disjoint from primary
  path **and** answer node; decoy answer distinct).
- **Hand-traced golden challenge:** seed 42 → path `[9,14,11,6]`, velocity
  `{1,1}`, finalVelocity `{-1,-1}`, answer `1` (traced by hand in the test).
- **Anti-degeneracy tests:** previous-node and first-node heuristics < 75%
  over 20,000 seeded challenges at early *and* late difficulty.
- Determinism (whole-stream equality) and difficulty-ramp tests retained
  (late `showSteps` expectation updated 5→4 with rationale).

Result: `npm run test` → **53/53 pass** (challenge 24, run 10, leaderboard
12, scoring 7).

---

## 5. Production precache inventory (actual build output)

`npm run build` output (`dist/`): `index.html`, `sw.js`,
`precache-manifest.js`, `manifest.webmanifest`, `icon.svg`,
`assets/index-BkP5Zheg.css`, `assets/index-DzU8pWem.js`.

Generated `dist/precache-manifest.js` (cache `intercept01-29103dce`):

```js
self.__PRECACHE_URLS__ = ["./index.html","./manifest.webmanifest","./icon.svg",
  "./assets/index-BkP5Zheg.css","./assets/index-DzU8pWem.js"];
```

Completeness was verified by script (14/14 PASS): every file under
`dist/assets` is listed; every `./…` asset referenced by `dist/index.html`
(icon, manifest, CSS, JS) is listed; every listed URL exists in `dist`;
`dist/sw.js` importScripts the manifest, `addAll`s the generated list, and
calls `skipWaiting` only after `addAll` resolves. There are no local fonts
or additional images in the build (system fonts; code-drawn/SVG-only
assets), so HTML + JS + CSS + manifest + icon is the complete required set.
Production preview (`vite preview`, port 4173) served `/`, `/sw.js`,
`/precache-manifest.js`, `/manifest.webmanifest`, `/icon.svg`, both hashed
assets — all HTTP 200.

---

## 6. Offline test results — PASS / FAIL / BLOCKED, distinguished

| Step | Result |
|---|---|
| Production build | **PASS** (strict `tsc` + Vite) |
| Precached asset set complete & matches build output | **PASS** (scripted inventory, §5) |
| Atomic install / no false readiness (code) | **PASS by inspection** (`addAll` all-or-nothing; `skipWaiting` chained after success) |
| Cache versioning & cleanup (code) | **PASS by inspection** (content-hashed cache name per build; `activate` deletes non-current caches — pre-existing logic retained) |
| Online play unaffected (HTTP serving) | **PASS** (preview 200s; SW fetch logic otherwise unchanged) |
| Fresh-profile browser: install finishes, Cache Storage contents, offline reload, start/complete a game offline, leaderboard offline | **BLOCKED** — Chromium unavailable in this sandbox (below) |
| Playwright suite (`npm run test:e2e`, incl. offline-reload test) | **BLOCKED** — same reason; suite exists and type-checks, never executed |

Blocker (re-attempted this round, exact failure):
`npx playwright install chromium` → downloads from
`cdn.playwright.dev` and `playwright.download.prss.microsoft.com` both fail
with `ECONNRESET` ("Client network socket disconnected before secure TLS
connection was established"); no local browser binary exists. **Offline
acceptance is therefore NOT claimed as browser-verified.** Manual
verification path for a real machine is in §9.

---

## 7. Full test & build results (exact commands)

```bash
npm run test    # Test Files 4 passed; Tests 53 passed (challenge 24, run 10, leaderboard 12, scoring 7)
npm run build   # ✓ tsc --noEmit (strict) + vite build; dist/assets/index-*.js 1,982 kB (gzip 452 kB),
                #   precache-manifest.js emitted (0.32 kB)
npm run preview -- --port 4173 --host 0.0.0.0
#   /, /sw.js, /precache-manifest.js, /manifest.webmanifest, /icon.svg,
#   /assets/index-DzU8pWem.js, /assets/index-BkP5Zheg.css → all HTTP 200
npx playwright install chromium   # ✗ ECONNRESET (both CDNs) — BLOCKED, see §6
```

No regressions: public APIs preserved (`stepNode`, `buildPath`,
`generateChallenge`, `difficultyAt` signatures unchanged; additive
`finalVelocity`), scoring/run/leaderboard modules untouched, renderer
behaviour unchanged apart from the debug field.

---

## 8. Updated acceptance matrix (changed rows only)

| Criterion | Round 2 | Round 3 |
|---|---|---|
| One correct answer requiring signal reading (prev-node exploit) | **FAIL** (100%) | **PASS** — 23.7% heuristic ceiling from wall-return cases; golden + oracle tests; 200k probe |
| Late-game degeneracy (first-node) | not measured at correct traversal | **PASS** — caught at 100% between iterations, capped `showSteps` 5→4, measured 0.00% |
| Offline after first online load | **FAIL** (inspection) | **PARTIAL** — complete build-time precache implemented & inventory-verified; browser acceptance **BLOCKED** |
| All other rows | as in `AUDIT_ROUND_2.md` §1 | unchanged (S3–S9 untouched by design) |

Overall: S1 corrected and independently verifiable (tests + probe). S2
corrected in code and build output; full acceptance still needs the browser
run in §9. The product should not be submitted until that run passes on a
real machine.

---

## 9. Reproducing the verification (manual / reviewer commands)

```bash
npm install
npm run test                       # 53/53
npm run build                      # dist/precache-manifest.js lists all assets
cat dist/precache-manifest.js      # cache name + URL list
npm run preview                    # serve prod build (port 4173)

# S1 probe (temporary script: import generateChallenge/difficultyAt/mulberry32
# from src/logic/challenge.ts, ~10 lines as in probe.r3 during the round):
npx vite-node probe.r3.ts          # prev-heuristic ≈23.7% all phases; first-node late 0.00%

# Offline acceptance on a machine WITH a browser:
npx playwright install chromium
npm run test:e2e                   # includes offline-reload test (fresh context)
# Manual equivalent: fresh profile → open prod build online → DevTools →
# Application → Service Workers (activated) + Cache Storage
# (intercept01-<hash> containing index.html + hashed JS/CSS + manifest + icon)
# → Network: Offline → reload → title loads, game plays, leaderboard saves.
# Update check: rebuild with any asset change → new cache name; old cache
# deleted on activate; hard-reload online once to activate the new worker.
```

---

## 10. Remaining S3–S9 issues (unchanged, by instruction)

S3 Enter-on-focused-button double-action (`src/main.ts:428`); S4 no
blur/hidden handling + 50ms dt clamp slow-motion (`GameScene.ts:311-312`);
S5 false "Saved" on storage failure (`src/main.ts:280-290`,
`leaderboard.ts:184-195`); S6 distribution biases (§3, measured above);
S7 admin hold-to-clear timer leak (`src/main.ts:383-396`); S8
reduced-motion ineffective in Phaser layer (`src/style.css:483`); S9 median
samples correct calls only (`src/logic/run.ts:177`). Plus from Round 2:
`LICENSE` author placeholder, WebStorm configs unvalidated in-IDE, and all
browser/hardware verification items (§6) still pending on a real machine.

**Confirmations:** no commits (history still ends at `5a93d61`), no pushes,
no deployments were made in this round. All changes are in the uncommitted
working tree on `arena/653fc27d-intercept` for independent review.
