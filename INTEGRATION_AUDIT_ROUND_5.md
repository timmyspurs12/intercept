# INTERCEPT//01 — Round 5 Independent Integration Acceptance Audit

**Date:** 19 December 2026 · **Branch:** `arena/653fc27d-intercept`
**Nature:** verification only — **no application code was modified** in this
round (only this report was added; working tree otherwise untouched).
**Final recommendation: PARTIAL** — reliable enough to advance to human
gameplay testing and competitive balancing on real hardware; **not** yet
acceptance-complete for submission, solely because browser/device evidence
remains blocked in this sandbox (§6–7).

---

## 1. Actual files inspected

Prior reports: `AUDIT_ROUND_2.md`, `REMEDIATION_ROUND_3.md`,
`REMEDIATION_ROUND_4.md`. Implementation (inspected directly, regions):

- `src/logic/challenge.ts` — `advanceAxis`/`nextStepState` (l.84–120, 164),
  `walkPath`, decoy construction, `difficultyAt` + `showSteps` cap (l.243).
- `src/logic/timing.ts` — `computeFrameDelta`; `src/logic/startGate.ts` —
  `enterShouldStartRun`, `StartGate`; `src/logic/leaderboard.ts` —
  comparator (l.88), `save(): boolean` (l.46, 156, 191),
  `addEntryWithResult` (l.241); `src/logic/run.ts`/`scoring.ts` (unchanged
  interfaces relied on by probes).
- `src/phaser/GameScene.ts` — callbacks incl. `onRunAborted` (l.48),
  wall-clock `update` (l.360), visibility handler + SHUTDOWN cleanup
  (l.284–292), `reducedMotion` gating (11 sites: shakes l.351/461,
  countdown pop l.429, feedback pop l.477, attract trail l.660, pulse
  l.721, reveal ring l.733), media-query wiring (l.276–283).
- `src/phaser/theme.ts` — `prefersReducedMotion` (l.71–83);
  `src/phaser/createGame.ts`, `src/phaser/audio.ts` (compat paths).
- `src/main.ts` — gate acquire before await (l.223), Enter predicate
  (l.486), `handleRunAborted` (l.257), honest save branch (l.311–325),
  hold-to-clear guard + listeners (l.427–451); `src/style.css` —
  reduced-motion reset, `.saved-note.is-error`; `index.html` — screens,
  admin zone, autofocus Start.
- `public/sw.js` (importScripts l.20, atomic install l.37–38, cleanup
  l.48), `vite.config.ts` precache plugin (l.18–56), `package.json`,
  `dist/` build output + generated `dist/precache-manifest.js`,
  `e2e/smoke.spec.ts`, `LICENSE`, `.run/*.run.xml`, `vercel.json`,
  `README.md`, `AI_WORKFLOW.md`.

## 2. Exact commands & results

```bash
npm run test            # Test Files 7 passed · Tests 78 passed
npx tsc --noEmit        # clean, exit 0
npm run build           # ✓ strict tsc + vite; cache intercept01-56226009
node verify.r5.mjs      # 15/15 PASS (manifest completeness, §5; script deleted after)
npm run preview -- --port 4173 --host 0.0.0.0
#   /, /sw.js, /precache-manifest.js, /manifest.webmanifest, /icon.svg,
#   /assets/index-8fnZACmg.js, /assets/index-CCgF2XJZ.css → all HTTP 200
npx vite-node probe.r5a.ts        # exhaustive bounce: ALL PASS (below)
npx vite-node probe.r5stats.ts    # 200k×3 stats: reproduce R3 exactly (§4)
npx vite-node probe.r5b.ts        # gate/timing/storage/order/motion: ALL PASS*
npx playwright install chromium   # ✗ ECONNRESET (both CDNs) — BLOCKED (§6)
npm run test:e2e                  # NOT RUN — no browser binary exists (searched
                                  # PATH, /usr/bin, /usr/local/bin, /opt, ~/.cache/ms-playwright)
```

\* Probe B initially reported one FAIL caused by the probe's own loop bound
(summed 74,916ms < 75,000ms expiry); after ticking the final frame it passes.
Recorded here for honesty; not a product defect.

Rebuild determinism: this round's build reproduces Round 4's cache name
(`intercept01-56226009`) and asset hashes exactly — no code drift since R4
(only docs changed), and cache versioning is evidenced across rounds
(R3 `intercept01-29103dce` with older hashes → R4/R5 `…56226009`).

## 3. Independent verification (S1–S5, S7–S9; S6 deferred/untouched)

Verdicts mean *logic-level verified* (code inspection + executed probes/
tests). Browser-executed evidence remains blocked (§6) for every row.

- **S1 PASS.** Exhaustive cross-check this round: production `buildPath`
  equals an independently coded period‑6 folding oracle for **all**
  16 starts × 8 velocities × 0–13 steps (1,792 combos, 0 mismatches);
  `nextStepState` position+velocity for all 128 start×velocity combos;
  10,000 seeded challenges: stream determinism PASS, answer == fold(t+1)
  and `finalVelocity` == last displacement with 0 mismatches. Corner and
  single-axis flips covered by the exhaustive sweep and the suite's literal
  goldens. Late cap intact (`challenge.ts:243`, `showSteps` max 4);
  answer==first-node in 50,000 late probe challenges: **0**.
- **S2 PASS (code/build), browser BLOCKED.** §5.
- **S3 PASS (logic).** Inspected: synchronous `tryAcquire` before any
  `await` (`main.ts:223`), blur of trigger, Enter routed through
  `enterShouldStartRun` with the live `activeElement.tagName` (l.486).
  Independent probe: simultaneous acquire sequence `[true,false,false]`,
  playing-state rejection, double-release safety, focus matrix incl.
  lowercase tags. Browser double-click/Enter behaviour: BLOCKED (§6).
- **S4 PASS (logic).** `GameScene.update` (l.360) uses
  `computeFrameDelta(performance.now(), …)`; pure-helper tests + this
  round's jittered ~8fps probe (seeded 100–159ms frames into `RunState`):
  summed dt tracks wall time (74,916ms at last in-loop frame; run ends on
  the next frame) — the old 50ms clamp would have yielded ≈18.75s.
  Hidden-tab: handler (l.116–121) aborts only in active phases via
  `returnToAttract()` (no summary recorded) and notifies
  `onRunAborted`; main shows title + explanatory toast (l.257). Listener
  cleanup registered on scene SHUTDOWN (l.287–292). Browser hide/return
  behaviour: BLOCKED.
- **S5 PASS.** `save()` boolean contract inspected in both adapters;
  independent probe with throwing adapters: QuotaExceededError →
  `persisted=false` + nothing stored; SecurityError → false; null storage
  → false; corrupt JSON → empty board; memory/writable → true. UI branch
  (`main.ts:311–325`) claims success only when `persisted`, error note +
  enabled form otherwise.
- **S7 PASS (logic).** Inspected `beginHold` single-timer guard (l.427),
  unified `stopHoldTimers`, cancel on up/leave/cancel/
  `lostpointercapture` (l.445–451) and visibility-hidden. Gesture-level
  browser behaviour: BLOCKED.
- **S8 PASS (logic).** `prefersReducedMotion()` (theme.ts:71–83) probed
  with stubbed `window` (match/no-match/throwing/absent). Scene gates
  verified at 6 sites (shakes ×2, countdown pop, feedback pop, attract
  trail, deciding pulse, reveal ring) with a live media-query listener;
  CSS reset present. Visual confirmation: BLOCKED.
- **S9 PASS.** Comparator inspected (score → accuracy → correct → streak →
  earlier → tag → runId); independent probe confirms median irrelevance
  (identical keys, 10ms vs 9999ms medians → tag decides), correct-count
  beating streak+median, score dominance, earlier-submission precedence.
  Scoring formula untouched.
- **S6 (deferred):** generation byte-identical behaviour confirmed by the
  stats reproduction (§4) — no sampler changes this round, as instructed.

## 4. Statistical measurements (200,000 deterministic samples/phase)

Same seed/method as Round 3 (`0xA0D17`). Results **identical to Round 3**
(early/mid/late), confirming no generation regression in Round 4:

| Metric | Early (3 steps) | Mid (3 + decoy) | Late (4 + decoy) |
|---|---|---|---|
| Previous-node heuristic | 23.65% | 23.77% | 23.77% |
| First-node heuristic | 23.96% | 23.84% | 0.00% |
| Most-frequent-node | 9.57% (node 9) | 9.56% (node 5) | 9.60% (node 10) |
| Answer histogram range | 3.5% (corners) – 9.6% (centre) | same pattern | same pattern |
| Centre-4 share | 38.08% | 38.12% | 38.15% |
| Answer in shown path | 47.61% | 47.61% | 47.61% |
| Movement H/V/D | 28.54/28.75/42.71% | 28.60/28.63/42.77% | 28.53/28.59/42.87% |
| Decoy present / collisions | n/a | 99.98% / **0** touches, path hits, answer collisions | 99.97% / **0 / 0 / 0** |

No unexpected regressions. Remaining biases are the known S6 items
(centre concentration, diagonal under-representation, ~24% wall-return
heuristics at 3 steps) — measured, deferred by instruction.

## 5. Service-worker / offline (production build inspected; browser BLOCKED)

Executed here: build + inventory script (**15/15 PASS** — every `dist`
asset and every `index.html` reference is in the precache list; every listed
URL exists; `skipWaiting` only after `addAll` resolves; activate deletes
non-current caches) and preview HTTP 200s for all assets including
`/precache-manifest.js`. Cache name `intercept01-56226009` is a content
hash of the URL list (vite.config.ts:37): identical rebuild → identical
name (verified R4→R5), changed assets in R3→R4 → new name (verified across
rounds). Install is atomic via `cache.addAll` (failure ⇒ no activation, no
false readiness); old-cache cleanup is `activate`-time deletion of all
non-current keys (retained from the original SW). S2 implementation intact
(`public/sw.js`/`vite.config.ts` untouched this round).
**Not executed:** actual SW install in a browser, Cache Storage contents,
offline reload, offline gameplay/saving — no browser exists here (§6).

## 6. Browser acceptance matrix (Round 5 §D items)

Browser availability searched first: no chromium/chrome/edge/firefox in
PATH, `/usr/bin`, `/usr/local/bin`, `/opt`, `/usr/lib`, or
`~/.cache/ms-playwright` (empty). Download re-attempted after the search:
`ECONNRESET` from `cdn.playwright.dev` and the Microsoft mirror.
`npm run test:e2e` was therefore **not run** (no browser to run it with).
**Zero browser tests were executed this round.** Inspection-only evidence
is distinguished below.

| # | Browser test | Executed? | Evidence / blocker |
|---|---|---|---|
| 1 | Enter while Start focused | **BLOCKED** | Code: native button activation + gate (main.ts:223,486); e2e written |
| 2 | Enter while Sound focused | **BLOCKED** | Predicate unit/probe-verified; e2e written |
| 3 | Double-click Start | **BLOCKED** | Gate probe-verified; no browser click |
| 4 | Enter + pointer simultaneously | **BLOCKED** | Gate probe sequence `[true,false,false]` |
| 5 | Hide tab mid-run | **BLOCKED** | Handler inspected (GameScene l.116–121, 286); no real tab |
| 6 | Return: no score recorded | **BLOCKED** | Abort discards run by construction (returnToAttract, no summary path); unverified live |
| 7 | Throttled frame rates | **BLOCKED** in browser | Fake-clock + jittered probe PASS at logic level |
| 8 | Reduced motion on | **BLOCKED** visually | Helper probed; gating inspected; e2e written |
| 9 | Force localStorage failure | **BLOCKED** in browser | Throwing-adapter probes PASS; UI branch inspected |
| 10 | Admin hold/cancel gestures | **BLOCKED** | Guard/listeners inspected; no touch/pointer device |
| 11 | Fresh-profile SW install | **BLOCKED** | Manifest/build verified (§5); no browser |
| 12 | Offline reload | **BLOCKED** | As §5 |
| 13 | Offline game + score save | **BLOCKED** | Logic paths verified; no browser |

**Exact manual procedure (real machine):** `npm i && npx playwright
install chromium && npm run test:e2e` (covers 1, 2, 8, 11–13 and the full
loop), then manually: start a run → switch tab away at "CALL THE
INTERCEPT" → return (expect title + abort toast, `#best-score` unchanged);
DevTools rendering → throttle CPU ×20 → run still ends ≈75s wall time;
console-override `Storage.prototype.setItem` to throw → save shows the
error note, not "Saved"; `?admin=1` board → press-and-hold clears,
slide-off/2nd-finger/hide-tab cancels; fresh profile →
Application → Service Workers active + Cache Storage lists all 5 URLs →
Offline → reload → play a full run and save a score.

## 7. Remaining operational risks (report-only, unfixed by design)

- **`?admin=1` exposure:** anyone with access to the booth URL/machine can
  append the flag and wipe the local board after a 1.2s hold. No credential
  exists to protect. Acceptable only with physical supervision of the booth
  device; the flag is visible in URL/history if the admin view is opened
  in public. Consider a per-event secret or removing the control from
  public builds (product decision, not made here).
- **Same-origin ≠ cross-device:** leaderboard lives in one browser
  profile's localStorage on one device. The spectator view syncs only
  between tabs of that same profile (storage events); other browsers/
  devices/profiles never see these scores. Event signage must not imply a
  global/cross-device board.
- **Persistence limits:** honest failure reporting now exists (S5), but a
  blocked/full/evicted store still loses scores; browsers may evict
  localStorage/Cache Storage under pressure (e.g. Safari's script-written
  storage caps) — a long-running kiosk could lose the board/offline cache
  between event days. Mitigation is operational (dedicated kiosk profile,
  periodic checks), not code.
- **Browser compatibility:** SW requires a secure context (HTTPS or
  localhost) — plain-HTTP LAN serving gets no offline support (game still
  works online). `MediaQueryList.addEventListener` is called unguarded
  (GameScene.ts:282): pre‑Safari‑14 engines would throw during scene
  creation (very low risk on current booth browsers; noted, unfixed).
  Phaser AUTO falls back WebGL→Canvas per its 4.3 docs (unverified here).
  PWA installability typically expects ≥144px PNG icons; only an SVG icon
  ships, so the browser install prompt may be unavailable (fullscreen
  button still works where the Fullscreen API exists; iPhone Safari lacks
  element fullscreen).
- **Touch/kiosk uncertainty:** no physical touch, tablet, or kiosk testing
  has ever been performed for this project (sandbox has no browser/devices
  across all five rounds). Implicit pointer capture, long-press callouts,
  portrait phone target sizes (~41px nodes at 390px wide), and kiosk
  browser chrome behaviour are all unverified.
- **Competition compliance outstanding:** `LICENSE` author placeholder
  unreplaced; JetBrains/WebStorm evidence still entrant-owned and pending
  (`.run/` configs never validated inside WebStorm); working-title name
  clearance unresolved; demo video/Devpost submission items are future
  entrant tasks per the brief plan; browser/device acceptance (§6) is the
  largest open evidence gap.

## 8. Final recommendation: **PARTIAL**

**Advance to human gameplay testing: YES.** The combined implementation is
internally consistent and independently verified at every level this
environment allows: exhaustive bounce mathematics, deterministic
generation, timing/stability under fake low-fps clocks, re-entrancy and
focus guards, honest storage reporting with throwing-adapter evidence,
fair leaderboard ordering, reduced-motion gating, and a complete,
versioned, atomic production precache with a reproducible build
(78/78 tests, strict type-check clean, all preview assets 200).
No regressions were found in Round 5; S1/S2 remain intact and S6 was
correctly left alone.

**Submission-ready: NOT YET.** Acceptance is PARTIAL rather than ACCEPT
because *zero* browser-executed evidence exists (no browser binary could be
obtained in this sandbox in any round): real input paths, hidden-tab
behaviour, throttled rendering, SW install/offline reload, touch/kiosk
behaviour, and physical-device readability all remain BLOCKED (§6), plus
the compliance items in §7. The next step is precisely the human testing
this round gates: run the §6 manual procedure (Playwright suite + device
checks) on a real machine, replace the LICENSE placeholder, and record
genuine WebStorm evidence — after which ACCEPT can be reassessed.
