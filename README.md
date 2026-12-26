# VECTOR

**Read the pattern. Own the grid.**

A fast tactical-anticipation arcade game designed for event booths. Track a moving signal across a 4×4 arena, predict its next position when it disappears, ignore decoys, and survive a 75-second run.

<p align="center">
  <a href="https://youtu.be/y1b_XhFVTgo">
    <img src="https://img.youtube.com/vi/y1b_XhFVTgo/hqdefault.jpg" alt="Watch the VECTOR gameplay demonstration" width="720">
  </a>
  <br>
  <strong><a href="https://youtu.be/y1b_XhFVTgo">Watch the VECTOR demo</a></strong>
</p>

<p align="center">
  <a href="https://intercept-alpha-five.vercel.app/">Play VECTOR</a> ·
  <a href="https://youtu.be/y1b_XhFVTgo">Watch the demo</a> ·
  <a href="https://github.com/timmyspurs12/vector">Source code</a>
</p>

**Hackathon:** Cloud9 × JetBrains — Sky's The Limit 2026

**Category:** Category 3 — Event Mini Game

**Format:** Single-player, browser-based arcade game; no account or server required.

## The game

VECTOR turns pattern recognition and anticipation into a short, repeatable challenge. The player watches a cyan signal travel across a 4×4 grid. Once the signal vanishes, the player calls the next node using touch, mouse, or keyboard. The signal reflects from the arena walls, so players must track its direction as well as its position. Amber decoys appear as the run progresses; they are distractions, not valid answers.

Each run lasts up to **75 seconds**. Players start with **three integrity points**; a wrong answer or timeout costs one. Difficulty increases over the run, making later calls faster and more demanding.

### How to play

1. **Track** — follow the cyan signal as it moves and bounces around the grid.
2. **Call** — when it disappears, select the node where it will go next.
3. **Survive** — build a streak, avoid amber decoys, and protect your three integrity points until the run ends.

**Controls**

- Touch: tap a grid node.
- Mouse: click a grid node.
- Keyboard: `1–4`, `QWER`, `ASDF`, `ZXCV` (row by row).
- `M`: toggle sound. `Esc`: abort an active run or close supported overlays.

## Features

- **Short booth-ready sessions:** a 75-second run, quick results, and an immediate path to another round.
- **Skill-based prediction:** a 4×4 arena, wall reflections, a progressively tighter response window, and later decoy signals.
- **Responsive presentation:** dedicated portrait and landscape layouts; touch, mouse, and keyboard input.
- **Accessible motion setting:** respects the system's reduced-motion preference while retaining essential gameplay feedback.
- **Local leaderboard and personal bests:** optional three-character tags, one best record per tag, and a top-10 display.
- **Spectator view:** open `#/leaderboard` in another tab or window on the same device; saved results update through browser storage events.
- **Offline play:** the production build precaches its application shell and assets. After the first successful online load and service-worker installation, the game can be reloaded and played offline.
- **No runtime accounts or backend:** scores are stored in the current browser's local storage. There is no login, remote score service, or cross-device synchronisation.
- **Original presentation:** arena graphics are drawn in code, sound effects are synthesised with WebAudio, and the game uses system font stacks rather than downloaded fonts or runtime artwork assets.

## Scoring and records

A correct call earns **100 base points**, plus up to **50 speed-bonus points**, scaled by a streak multiplier from **×1.0 to ×2.0** at a 10-call streak. The results screen reports the score, accuracy, median response time, and best streak. Median response time is informational and does not affect leaderboard ordering. A player may save a three-character tag (`A–Z` / `0–9`) to track a personal best on that browser and device.

The first save registers a tag. A later run replaces that tag's record only when its score is strictly higher; equal or lower scores preserve the existing personal-best record. The leaderboard displays the top ten records, while lower-ranked personal records remain stored locally.

**Storage is local to the browser/device.** Anyone using the same browser profile can view or enter a tag. Clearing browser/site storage removes the saved records. The tag is a leaderboard label, not authentication.

## Deterministic game logic

The signal reflects independently on the horizontal and vertical axes. Its first shown step does not bounce, and the next valid position is determined from the last shown node and the velocity in effect at that moment. Leaderboard ties are resolved deterministically by score, accuracy, correct count, best streak, earlier submission, and tag.

## Built with

- **Phaser 4.3.0** — arena rendering, game loop, and pointer/keyboard input.
- **TypeScript** — game and application logic.
- **Vite** — development server and production build.
- **Vitest** — unit tests for deterministic game logic.
- **Playwright** — browser end-to-end and responsive-layout tests.
- **WebAudio API** — synthesised sound effects.

The challenge generation, scoring, run state, timing, and leaderboard rules are kept in pure logic modules wherever practical, separate from the Phaser renderer and DOM screens.

## Run locally

**Requirements:** Node.js 20 or newer and npm.

```bash
# Clone the repository
git clone https://github.com/timmyspurs12/vector.git
cd vector

# Install the exact dependency tree
npm ci

# Start the development server
npm run dev
```

Vite prints the local development URL (normally `http://localhost:5173`).

### Available commands

```bash
npm run dev        # Start the Vite development server
npm run build      # Type-check and create the production build in dist/
npm run preview    # Preview the production build
npm run typecheck  # Run the TypeScript check
npm run test       # Run Vitest unit tests
npm run test:e2e   # Run Playwright browser tests
```

### Run browser tests

Install the Playwright Chromium browser once, then run the end-to-end suite:

```bash
npx playwright install chromium
npm run test:e2e
```

The end-to-end suite covers the gameplay loop, score saving and persistence, keyboard and pointer input, responsive layouts, tutorial, spectator leaderboard, reduced-motion behaviour, and offline reload.

### Current verification note

The local production build and unit-test suite have passed. Manual acceptance checks on an Android Redmi 13C, including portrait/landscape play and offline reload after the first online visit, have also passed. The latest full local Playwright run passed **65 of 66 tests**; one portrait touch-target test timed out waiting for a score update. This is recorded rather than presented as a completely green end-to-end run.

## Booth operation

- Open the deployed URL on the booth device and allow the first online load to complete so the service worker can install and cache the application assets.
- Use the title screen's **Start run** action to begin. The game can be operated by touch, mouse, or keyboard.
- After a run, players can enter a three-character tag and save their personal best. They can also skip saving and start another run.
- Open `https://intercept-alpha-five.vercel.app/#/leaderboard` in a second tab/window on the same device for the spectator leaderboard. It updates when another tab saves a result.
- The results screen returns to the attract/title screen after 30 seconds of inactivity; the leaderboard overlay returns after 60 seconds.
- The game is playable muted. The sound preference is stored on the device.
- For a kiosk-style display, use the Fullscreen control or install the PWA where supported.
- The optional operator clear control is available with `?admin=1` and requires a press-and-hold action to reduce accidental activation.

## Project structure

```text
index.html                  DOM screens: title, tutorial, results, leaderboard
public/
  sw.js                     Offline service worker
  manifest.webmanifest      PWA manifest
  icon.svg                  Original vector icon
src/
  main.ts                   Screen flow, idle behaviour, and persistence wiring
  style.css                 Responsive DOM screen styling
  logic/                    Pure game rules and unit tests
    challenge.ts            Seeded signal paths, wall reflections, difficulty, decoys
    scoring.ts              Base, speed, and streak scoring
    run.ts                  Run state, timer, integrity, and streaks
    leaderboard.ts          Local storage, ordering, and personal-best rules
    timing.ts               Frame-time handling
  phaser/
    createGame.ts            Phaser 4 bootstrap and responsive scale setup
    GameScene.ts             Arena, gameplay phases, rendering, and input
    audio.ts                 WebAudio sound effects
    theme.ts                 Visual system and responsive arena layout
e2e/
  smoke.spec.ts              Playwright end-to-end suite
.run/                         Shareable WebStorm npm run configurations
AI_WORKFLOW.md                Record of AI-assisted work and JetBrains evidence
```

The game uses a responsive Phaser `RESIZE` layout: presentation coordinates and input zones are recalculated for the available viewport, including orientation changes. Gameplay state is preserved when the display is resized.

## WebStorm and development workflow

The repository includes shareable npm run configurations in `.run/` for common development tasks. WebStorm can be used for TypeScript inspections, run configurations, debugging, Git review, and test execution. The `AI_WORKFLOW.md` file is the place to record actual AI assistance and JetBrains tool usage for the project. Only record tools and work that were genuinely used; do not add credentials, machine-specific paths, or private workspace files.

## Deployment

VECTOR is a static Vite application. There is no application server, database, API key, or environment variable required at runtime. Build with `npm run build`; the deployable static site is generated in `dist/`. The repository includes `vercel.json` for static hosting.

**Live demo:** https://intercept-alpha-five.vercel.app/

## License

Copyright © 2026 Sotonwa Oluwatimilehin Adeola.

VECTOR is licensed under **GNU AGPL-3.0-only**. See [`LICENSE`](LICENSE) for the complete licence text and [`COPYRIGHT`](COPYRIGHT) for the copyright notice. The software is provided without warranty. Redistribution and modification are permitted under the terms of AGPL-3.0-only, including its copyleft and network-use source-disclosure requirements.

Third-party dependencies are distributed under their respective licences. The game itself uses original code-drawn visuals and synthesised audio and does not use third-party game IP or runtime artwork assets.
