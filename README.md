# VECTOR//01

**Read the pattern. Own the grid.**

A fast tactical-anticipation arcade mini-game for event booths: a signal runs
across a 4×4 arena grid, vanishes — and you call where it goes next. One
75-second run, three integrity points, rising speed, decoy signals, and a
local leaderboard that keeps working with no Wi-Fi.

Built with **Vite + TypeScript + Phaser 4.3.0** (pinned exactly). Game rules,
challenge generation and scoring are pure, deterministic modules with unit
tests — completely independent of the renderer. All visuals are original
code-drawn vector shapes, all sound is synthesized with WebAudio, and there
are no third-party logos, artwork, fonts or network assets at runtime.

> Working title — name clearance is not yet complete.

## Quick start

Requires Node.js 20+ (developed on Node 22).

```bash
npm install
npm run dev        # http://localhost:5173
```

Other commands:

```bash
npm run build      # type-check (strict) + production build into dist/
npm run preview    # serve the production build locally
npm run test       # Vitest unit tests (pure game logic)
npm run test:e2e   # Playwright browser smoke tests (needs a browser install, see below)
```

## How to play

1. **Track** — the cyan signal steps across the grid with a constant velocity
   and bounces off the arena walls.
2. **Call** — when it vanishes, pick its next node: click/tap the node, or use
   the keyboard hints printed on each node (`1–4`, `QWER`, `ASDF`, `ZXCV`).
3. **Survive** — 75 seconds per run; a wrong call or a timeout costs one of
   three integrity points and resets your streak. Amber diamond decoys appear
   later in the run — ignore them.

Scoring: 100 points per correct call, plus up to +50 for a fast call, scaled
by a streak multiplier (×1.0 up to ×2.0 at a 10-call streak). The results
screen shows total score, accuracy, median call time and best streak, and
invites an optional 3-character tag for the local leaderboard.

## Player tags & personal bests

- **Your tag is your local identity.** The optional 3-character tag
  (A–Z / 0–9) entered on the results screen identifies you on this
  device — use the same tag each session and the game recognises you.
- **One personal best per tag.** The first save registers the tag
  ("Player registered — personal best saved."). A later run replaces
  your stored record only when its score is **strictly higher**
  ("New personal best!"), and then the whole record is replaced with
  that run's metrics. An equal or lower score leaves your previous
  record untouched — timestamp and run included ("Personal best
  remains …"). A tag appears at most once on the leaderboard.
- **The board shows the top 10; storage keeps everyone.** Only the
  ten best personal bests are displayed, but every distinct tag's
  record is retained on the device — falling outside the top 10 never
  deletes or forgets a player, and your best is still recognised and
  compared next session.
- **Local to this browser/device only.** Records live in the
  browser's local storage (`intercept01.leaderboard.v1`) on this
  device. There is no account, password, server storage, or
  cross-device synchronisation, and the tag is not secure
  authentication (anyone using this device can type it). **Clearing
  browser/site storage removes all local records**, including the
  displayed leaderboard and every personal best.

## Project structure

```
index.html                  Booth screens (title / results / leaderboard / spectator)
public/
  sw.js                     Hand-rolled offline service worker
  manifest.webmanifest      PWA manifest (fullscreen kiosk install)
  icon.svg                  Original icon (code-drawn SVG)
src/
  main.ts                   Booth controller: screens, idle auto-return, persistence wiring
  style.css                 DOM booth-screen styling (system fonts only)
  logic/                    Pure game logic — no Phaser, no DOM
    challenge.ts            Seeded challenges, bounce rule, difficulty ramp, decoys
    scoring.ts              Base/speed/streak scoring + response-time stats
    run.ts                  Run state machine (timer, integrity, streaks)
    leaderboard.ts          Storage adapter + localStorage store, tie-breaks, personal bests (one record per tag)
    *.test.ts               Vitest suites for all of the above
  phaser/
    createGame.ts           Phaser 4 bootstrap (explicit 960×640, FIT scaling)
    GameScene.ts            Attract mode, countdown, gameplay rendering, HUD, input
    audio.ts                Synthesized WebAudio SFX + persisted mute preference
    theme.ts                Palette, layout constants, node key hints
e2e/smoke.spec.ts           Playwright: full booth loop, spectator route, offline reload
.run/                       Shareable WebStorm npm run configurations (Dev / Build / Tests)
AI_WORKFLOW.md              Honest log of AI-assisted work and JetBrains evidence
```

Every challenge has exactly one correct answer by construction: the signal
moves with stateful per-axis reflection (velocity reverses at walls, axes
independent), the first shown step never bounces (so the initial velocity is
always directly observable), and the answer is the next stateful step from
the last shown node using the velocity in effect at that moment. Unit tests
include literal golden traversals, an independent folded-coordinate oracle
sweeping hundreds of seeds, and the leaderboard's deterministic ordering
(score → accuracy → correct count → best streak → earlier submission →
tag; median response time is displayed but never orders the board).

## Booth operations

- **Start**: one click/tap/Enter on the attract screen. `Esc` during a run
  aborts it (operator action; state is fully cleared).
- **Spectator leaderboard**: open `#/leaderboard` (or `?display=leaderboard`)
  in a second tab/window on the same device — it updates live via storage
  events whenever another run saves a score. Press `Esc` to return.
- **Auto-return**: after a completed run the results screen returns to the
  attract screen after 30 s idle; the leaderboard overlay after 60 s.
- **Sound**: fully playable muted. Toggle with the title-screen button or the
  `M` key; the preference persists on the device.
- **Fullscreen/kiosk**: the Fullscreen button, or install the PWA
  (`display: fullscreen` in the manifest). The arena letterboxes to any
  desktop/tablet display.
- **Admin clear**: append `?admin=1` to the URL; the leaderboard then shows a
  clear control that requires a 1.2-second press-and-hold, so stray player
  taps cannot wipe scores.

## Offline behaviour

The production build registers `public/sw.js`. At build time Vite generates
`precache-manifest.js` listing the complete asset set (HTML entry, every
hashed JS/CSS chunk, manifest, icon) with a content-hashed cache name; the
worker precaches that full list atomically on install (a failed install
activates nothing), deletes superseded caches on activate, and serves
same-origin assets cache-first with a cached-shell fallback for navigations —
so a booth machine can reload and keep playing with the network disabled
after its first online visit. This is covered by an automated test
(`e2e/smoke.spec.ts`, "offline reload works…") that must be run on a machine
with Playwright browsers installed before offline support is claimed as
verified in a real browser (see `REMEDIATION_ROUND_3.md`).

## Browser smoke tests

```bash
npx playwright install chromium   # one-time browser download
npm run test:e2e                  # builds, serves dist/, drives the full loop
```

The suite plays a complete run (start → correct keyboard call → three misses →
results → tag save → board persists after reload), checks the spectator route,
and verifies the offline reload. It uses the game's `?test=1` state hook
(dev/`?test=1` only — never enabled in a plain production load).

## WebStorm (JetBrains)

WebStorm is the intended qualifying IDE. The repo includes shareable npm run
configurations under `.run/` (Dev server / Build / Unit tests) and a
`.gitignore` that keeps machine-specific `.idea` state out of version control.
Use WebStorm for TypeScript inspections, run/debug configurations, Git review
and test execution — and record the genuine usage in `AI_WORKFLOW.md`. Never
commit credentials, local paths or workspace files.

Phaser 4 note: the project follows the agent skills shipped with the pinned
Phaser 4.3.0 package (`node_modules/phaser/skills/`) — explicit game size,
`Phaser.Scale.FIT`, event constants, and scene-state resets in `init` /
explicit reset methods rather than Phaser 3 idioms.

## Deployment

Static site — no server, API keys, accounts or environment variables needed.
`vercel.json` is included for a one-click Vite static deploy
(`npm run build` → `dist/`). Deploying is a deliberate entrant action; nothing
in this repo deploys automatically.

## Known gaps / next steps

- Run the Playwright suite (incl. the offline-reload test) on a real machine
  and on target booth hardware; tune step speeds/windows from playtesting.
- Verify touch behaviour and fullscreen kiosk mode on a tablet.
- Complete the JetBrains evidence + AI-workflow entry from real WebStorm
  sessions.
- Confirm working-title clearance before publication.

## License

Copyright (C) 2026 Sotonwa Oluwatimilehin Adeola.

VECTOR//01 is licensed under the GNU Affero General Public License v3.0 only
(AGPL-3.0-only) — see `LICENSE` for the complete licence text and `COPYRIGHT`
for the copyright notice. The software is provided without warranty of any
kind. Redistribution and modification are permitted under the terms of
AGPL-3.0-only, including its copyleft and network-use source-disclosure
requirements.

All third-party dependencies remain under their own licenses (Phaser, Vite,
TypeScript, Vitest, Playwright); no third-party game IP, artwork or audio is
used in the game itself.
