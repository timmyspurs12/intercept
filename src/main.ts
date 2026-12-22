/**
 * INTERCEPT//01 booth controller.
 *
 * Owns the DOM screens (title/attract, results, leaderboard, spectator
 * route), session/idle behaviour and score persistence, and talks to the
 * Phaser scene through `GameScene.startRun()` / the `onRunEnd` callback.
 * All scoring rules live in `src/logic/*`.
 */
import './style.css';
import { createGame } from './phaser/createGame';
import { GameScene } from './phaser/GameScene';
import { SoundEngine, loadMutedPreference } from './phaser/audio';
import {
  LocalStorageLeaderboardStorage,
  addEntryWithResult,
  bestScore,
  clearLeaderboard,
  entryFromRun,
  isValidTag,
  loadLeaderboard,
  sanitizeTag,
  LEADERBOARD_KEY,
  type LeaderboardEntry,
} from './logic/leaderboard';
import type { RunSummary } from './logic/run';
import { StartGate, enterShouldStartRun } from './logic/startGate';

/** Auto-return timings for unattended booth operation (ms). */
const RESULTS_IDLE_MS = 30_000;
const BOARD_IDLE_MS = 60_000;

type UiState = 'title' | 'playing' | 'results' | 'board';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

const params = new URLSearchParams(window.location.search);
const isAdminMode = params.has('admin');
const sound = new SoundEngine(loadMutedPreference());
const boardStorage = new LocalStorageLeaderboardStorage();

const startGate = new StartGate();
let scene: GameScene | null = null;
let sceneReadyPromise: Promise<GameScene> | null = null;
let gameCreated = false;
let uiState: UiState = 'title';
let boardReturn: 'title' | 'results' = 'title';
let lastSummary: RunSummary | null = null;
let highlightRunId: string | null = null;
let idleTimer: number | undefined;
let toastTimer: number | undefined;
/** Remaining display time for the current toast; 0 = no active toast.
 * The countdown only runs while the document is visible (Round 12):
 * a toast raised while hidden stays pending with its full duration,
 * and a visible toast pauses when the tab hides. */
let toastRemainingMs = 0;
/** performance.now() when the current countdown segment started, 0 when paused/pending. */
let toastSegmentStartedAtMs = 0;
let toastVisibilityListening = false;

const titleScreen = $('screen-title');
const resultsScreen = $('screen-results');
const boardScreen = $('screen-board');
const spectatorScreen = $('screen-spectator');
const tagInput = $<HTMLInputElement>('tag-input');
const saveButton = $<HTMLButtonElement>('btn-save');
const savedNote = $('saved-note');
const soundButton = $<HTMLButtonElement>('btn-sound');

function isSpectatorRoute(): boolean {
  return (
    window.location.hash.startsWith('#/leaderboard') ||
    params.get('display') === 'leaderboard'
  );
}

function newSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
}

// ------------------------------------------------------------ Phaser wiring

function ensureGame(): void {
  if (gameCreated) return;
  gameCreated = true;
  sceneReadyPromise = new Promise<GameScene>((resolve) => {
    createGame('game-root', {
      sound,
      onRunEnd: (summary) => handleRunEnd(summary),
      onRunAborted: () => handleRunAborted(),
      onSceneReady: (s) => {
        scene = s;
        resolve(s);
      },
    });
  });
}

async function readyScene(): Promise<GameScene> {
  ensureGame();
  if (!scene && sceneReadyPromise) scene = await sceneReadyPromise;
  if (!scene) throw new Error('Game scene failed to start');
  return scene;
}

// ------------------------------------------------------------------- screens

function showScreen(name: 'title' | 'results' | 'board' | 'none'): void {
  titleScreen.classList.toggle('hidden', name !== 'title');
  resultsScreen.classList.toggle('hidden', name !== 'results');
  boardScreen.classList.toggle('hidden', name !== 'board');
  if (!isSpectatorRoute()) spectatorScreen.classList.add('hidden');
}

function applyRoute(): void {
  const spectator = isSpectatorRoute();
  document.body.classList.toggle('is-spectator', spectator);
  if (spectator) {
    titleScreen.classList.add('hidden');
    resultsScreen.classList.add('hidden');
    boardScreen.classList.add('hidden');
    spectatorScreen.classList.remove('hidden');
    renderBoards();
  } else {
    spectatorScreen.classList.add('hidden');
    ensureGame();
    if (uiState === 'playing') {
      showScreen('none');
    } else if (uiState === 'results') {
      showScreen('results');
    } else if (uiState === 'board') {
      showScreen('board');
    } else {
      showScreen('title');
    }
  }
}

function ensureToastVisibilityListener(): void {
  if (toastVisibilityListening) return;
  document.addEventListener('visibilitychange', handleToastVisibilityChange);
  toastVisibilityListening = true;
}

function removeToastVisibilityListener(): void {
  if (!toastVisibilityListening) return;
  document.removeEventListener('visibilitychange', handleToastVisibilityChange);
  toastVisibilityListening = false;
}

function clearToastTimer(): void {
  window.clearTimeout(toastTimer);
  toastTimer = undefined;
  toastSegmentStartedAtMs = 0;
}

function hideToast(): void {
  clearToastTimer();
  toastRemainingMs = 0;
  removeToastVisibilityListener();
  $('toast').hidden = true;
}

function scheduleToastHide(): void {
  clearToastTimer();
  toastSegmentStartedAtMs = performance.now();
  toastTimer = window.setTimeout(hideToast, toastRemainingMs);
  ensureToastVisibilityListener();
}

function handleToastVisibilityChange(): void {
  if (document.hidden) {
    // Pause: bank the unused portion of the current segment so hidden
    // time never consumes the visible display duration.
    const hadActiveToast = toastRemainingMs > 0;
    if (toastTimer !== undefined) {
      const elapsedMs = performance.now() - toastSegmentStartedAtMs;
      toastRemainingMs = Math.max(0, toastRemainingMs - elapsedMs);
      clearToastTimer();
    }
    // Suspended (or expiring exactly as we hid): not shown while hidden.
    if (hadActiveToast) $('toast').hidden = true;
    return;
  }
  if (toastRemainingMs <= 0) {
    $('toast').hidden = true;
    removeToastVisibilityListener();
    return;
  }
  // Resume (or first display of a pending toast) with the full
  // remaining duration starting now.
  $('toast').hidden = false;
  scheduleToastHide();
}

function toast(message: string, ms = 2800): void {
  const el = $('toast');
  el.textContent = message;
  // A newer toast replaces any older one: cancel its timer first so no
  // stale timeout or duplicate listener can hide/show the wrong text.
  clearToastTimer();
  toastRemainingMs = ms;
  if (document.hidden) {
    // Created while hidden (e.g. the tab-hidden abort): stay pending
    // until the document becomes visible again.
    el.hidden = true;
    ensureToastVisibilityListener();
  } else {
    el.hidden = false;
    scheduleToastHide();
  }
}

// -------------------------------------------------------------------- boards

function formatMedian(ms: number | null): string {
  return ms === null ? '—' : `${ms}ms`;
}

function renderBoardList(listEl: HTMLOListElement, emptyEl: HTMLElement): void {
  const entries = loadLeaderboard(boardStorage);
  listEl.replaceChildren();
  emptyEl.classList.toggle('hidden', entries.length > 0);
  entries.forEach((entry, i) => {
    const li = document.createElement('li');
    li.className = 'board-row' + (entry.runId === highlightRunId ? ' is-latest' : '');

    const rank = document.createElement('span');
    rank.className = 'board-row__rank';
    rank.textContent = `#${String(i + 1).padStart(2, '0')}`;

    const tag = document.createElement('span');
    tag.className = 'board-row__tag';
    tag.textContent = entry.tag;

    const meta = document.createElement('span');
    meta.className = 'board-row__meta';
    meta.textContent =
      `${entry.bestStreak} streak · ${Math.round(entry.accuracy * 100)}% · ` +
      `${entry.correct}/${entry.attempts} · ${formatMedian(entry.medianResponseMs)}`;

    const score = document.createElement('span');
    score.className = 'board-row__score';
    score.textContent = String(entry.score);

    li.append(rank, tag, meta, score);
    listEl.append(li);
  });
}

function renderBoards(): void {
  renderBoardList($<HTMLOListElement>('board-list'), $('board-empty'));
  renderBoardList($<HTMLOListElement>('spectator-list'), $('spectator-empty'));
  updateBestLine();
}

function updateBestLine(): void {
  const best = bestScore(loadLeaderboard(boardStorage));
  const line = $('best-line');
  if (best === null) {
    line.hidden = true;
  } else {
    line.hidden = false;
    $('best-score').textContent = String(best);
  }
}

function openBoard(from: 'title' | 'results'): void {
  boardReturn = from;
  uiState = 'board';
  renderBoards();
  showScreen('board');
  scheduleIdleReset();
}

function closeBoard(): void {
  if (boardReturn === 'results' && lastSummary) {
    uiState = 'results';
    showScreen('results');
  } else {
    uiState = 'title';
    showScreen('title');
    updateBestLine();
  }
  scheduleIdleReset();
}

// ---------------------------------------------------------------- flow control

async function startRun(): Promise<void> {
  // Synchronous guard (S3): simultaneous triggers (double-click,
  // Enter+click, keyboard+pointer) can only ever create one run.
  if (!startGate.tryAcquire(uiState)) return;
  uiState = 'playing';
  sound.unlock();
  sound.click();
  // Drop focus from the (now hidden) trigger control so Space/Enter
  // during play cannot re-activate it.
  (document.activeElement as HTMLElement | null)?.blur?.();
  try {
    const s = await readyScene();
    lastSummary = null;
    highlightRunId = null;
    window.clearTimeout(idleTimer);
    showScreen('none');
    s.startRun(newSeed());
  } catch {
    uiState = 'title';
    showScreen('title');
    toast('Could not start the game — please try again.');
  } finally {
    startGate.release();
  }
}

async function toTitle(): Promise<void> {
  const s = await readyScene().catch(() => null);
  s?.returnToAttract();
  lastSummary = null;
  highlightRunId = null;
  uiState = 'title';
  renderBoards();
  showScreen('title');
  scheduleIdleReset();
}

function handleRunAborted(): void {
  // Tab hidden mid-run (S4): the scene discarded the run without
  // recording a score. Return to attract with an explanation; the run
  // is never resumed with stretched answer windows.
  if (uiState !== 'playing') return;
  uiState = 'title';
  lastSummary = null;
  highlightRunId = null;
  showScreen('title');
  updateBestLine();
  toast('Run aborted — the tab was hidden. No score recorded.', 5000);
}

function handleRunEnd(summary: RunSummary): void {
  lastSummary = summary;
  uiState = 'results';

  $('results-kicker').textContent =
    summary.endReason === 'time' ? 'Run complete — time called it' : 'Run complete — integrity lost';
  $('results-score').textContent = String(summary.score);
  $('results-sub').textContent =
    summary.attempts === 0
      ? 'No calls made that run.'
      : `${summary.correct} correct of ${summary.attempts} calls` +
        (summary.bestStreak > 1 ? ` · best streak ${summary.bestStreak}` : '');
  $('stat-accuracy').textContent = `${Math.round(summary.accuracy * 100)}%`;
  $('stat-median').textContent = formatMedian(summary.medianResponseMs);
  $('stat-streak').textContent = String(summary.bestStreak);
  $('stat-correct').textContent = `${summary.correct}/${summary.attempts}`;

  // Fresh results form for this player — nothing inherited from the last run.
  tagInput.value = '';
  tagInput.disabled = false;
  saveButton.disabled = true;
  saveButton.textContent = 'Save score';
  savedNote.textContent = '';
  savedNote.classList.remove('is-error');
  $('btn-skip').classList.remove('hidden');

  showScreen('results');
  scheduleIdleReset();
}

function saveScore(): void {
  if (!lastSummary || tagInput.disabled) return;
  const entry: LeaderboardEntry | null = entryFromRun(
    lastSummary,
    tagInput.value,
    new Date().toISOString(),
  );
  if (!entry) {
    toast('Enter a 3-character tag (A-Z, 0-9) — or skip saving.');
    return;
  }
  const { entries: board, persisted } = addEntryWithResult(boardStorage, entry);
  if (!persisted) {
    // Storage unavailable/full/blocked: never claim the score was saved.
    // The form stays enabled so the player can retry or skip.
    savedNote.textContent =
      'Could not save on this device — storage unavailable. Score not saved.';
    savedNote.classList.add('is-error');
    toast('Score not saved — device storage is unavailable.', 5000);
    return;
  }
  savedNote.classList.remove('is-error');
  highlightRunId = entry.runId;
  const rank = board.findIndex((e) => e.runId === entry.runId);
  savedNote.textContent =
    rank >= 0 ? `Saved — #${rank + 1} on this device.` : 'Saved on this device.';
  tagInput.disabled = true;
  saveButton.disabled = true;
  saveButton.textContent = 'Saved';
  $('btn-skip').classList.add('hidden');
  renderBoards();
  toast(`Score saved${rank >= 0 ? ` — #${rank + 1} on the board` : ''}.`);
}

function skipSaving(): void {
  tagInput.disabled = true;
  saveButton.disabled = true;
  savedNote.textContent = 'Score not saved.';
  $('btn-skip').classList.add('hidden');
}

// ------------------------------------------------------------------ idle/reset

function scheduleIdleReset(): void {
  window.clearTimeout(idleTimer);
  if (uiState === 'results') {
    idleTimer = window.setTimeout(() => void toTitle(), RESULTS_IDLE_MS);
  } else if (uiState === 'board' && !isSpectatorRoute()) {
    idleTimer = window.setTimeout(() => {
      boardReturn = 'title';
      void toTitle();
    }, BOARD_IDLE_MS);
  }
}

function pokeIdle(): void {
  if (uiState === 'results' || uiState === 'board') scheduleIdleReset();
}

// ---------------------------------------------------------------------- sounds

function refreshSoundButton(): void {
  soundButton.textContent = sound.muted ? 'Sound: off' : 'Sound: on';
  soundButton.setAttribute('aria-pressed', String(sound.muted));
}

function toggleSound(): void {
  sound.unlock();
  sound.setMuted(!sound.muted);
  refreshSoundButton();
  if (!sound.muted) sound.click();
}

async function toggleFullscreen(): Promise<void> {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    toast('Fullscreen is not available in this browser view.');
  }
}

// --------------------------------------------------------------------- wiring

function wire(): void {
  $('btn-start').addEventListener('click', () => void startRun());
  $('btn-board').addEventListener('click', () => openBoard('title'));
  $('btn-results-board').addEventListener('click', () => openBoard('results'));
  $('btn-board-back').addEventListener('click', closeBoard);
  $('btn-board-play').addEventListener('click', () => void startRun());
  $('btn-again').addEventListener('click', () => void startRun());
  $('btn-menu').addEventListener('click', () => void toTitle());
  $('btn-skip').addEventListener('click', skipSaving);
  $('btn-fullscreen').addEventListener('click', () => void toggleFullscreen());
  soundButton.addEventListener('click', toggleSound);

  tagInput.addEventListener('input', () => {
    const clean = sanitizeTag(tagInput.value);
    if (tagInput.value !== clean) tagInput.value = clean;
    saveButton.disabled = !isValidTag(clean);
  });
  $('tag-form').addEventListener('submit', (event) => {
    event.preventDefault();
    saveScore();
  });

  // Admin-only clear: visible only with ?admin=1, and requires a deliberate
  // 1.2-second press-and-hold so a stray booth tap cannot wipe the board.
  const adminZone = $('admin-zone');
  adminZone.hidden = !isAdminMode;
  const clearButton = $<HTMLButtonElement>('btn-clear');
  let holdTimer: number | undefined;
  let holdTick: number | undefined;
  let holdStartedAt = 0;
  const stopHoldTimers = (): void => {
    window.clearTimeout(holdTimer);
    window.clearInterval(holdTick);
    holdTimer = undefined;
    holdTick = undefined;
  };
  const cancelHold = (): void => {
    stopHoldTimers();
    clearButton.textContent = 'Hold to clear';
  };
  const beginHold = (): void => {
    // Exactly one hold timer/interval may exist (S7): a second
    // pointerdown (second finger, double-tap) must not spawn duplicates
    // whose ids would be lost and leaked.
    if (holdTimer !== undefined || holdTick !== undefined) return;
    holdStartedAt = Date.now();
    holdTick = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - holdStartedAt) / 1200) * 100));
      clearButton.textContent = `Clearing… hold (${pct}%)`;
    }, 60);
    holdTimer = window.setTimeout(() => {
      cancelHold();
      clearLeaderboard(boardStorage);
      highlightRunId = null;
      renderBoards();
      toast('Local leaderboard cleared (admin).');
    }, 1200);
  };
  clearButton.addEventListener('pointerdown', beginHold);
  clearButton.addEventListener('pointerup', cancelHold);
  clearButton.addEventListener('pointerleave', cancelHold);
  clearButton.addEventListener('pointercancel', cancelHold);
  // Touch pointers use implicit capture: after pointerup the browser
  // fires lostpointercapture on the element — treat it as a cancel too.
  clearButton.addEventListener('lostpointercapture', cancelHold);
  // Never leave a hold running while the tab is backgrounded.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') cancelHold();
  });

  // Global keys: M = mute, Enter = start from title, Esc = back out.
  document.addEventListener('keydown', (event) => {
    pokeIdle();
    const active = document.activeElement;
    const typing = active === tagInput;
    if (event.key === 'Escape') {
      if (isSpectatorRoute()) {
        if (window.location.hash.startsWith('#/leaderboard')) {
          window.location.hash = '';
        } else {
          // ?display=leaderboard mode: drop the param, then route to title.
          const url = new URL(window.location.href);
          url.searchParams.delete('display');
          url.hash = '';
          window.location.href = url.toString();
        }
      } else if (uiState === 'board') {
        closeBoard();
      } else if (uiState === 'results') {
        void toTitle();
      } else if (uiState === 'playing') {
        void toTitle(); // operator abort: run discarded, state fully cleared
      }
      return;
    }
    if (typing) return;
    if (event.key.toLowerCase() === 'm') toggleSound();
    if (
      event.key === 'Enter' &&
      enterShouldStartRun(uiState, document.activeElement?.tagName, isSpectatorRoute())
    ) {
      void startRun();
    }
  });

  document.addEventListener('pointerdown', () => {
    sound.unlock();
    pokeIdle();
  });

  // Cross-tab board updates (spectator display in a second tab/window).
  window.addEventListener('storage', (event) => {
    if (event.key === LEADERBOARD_KEY) renderBoards();
  });
  window.addEventListener('focus', renderBoards);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) renderBoards();
  });
  window.addEventListener('hashchange', applyRoute);
}

// ------------------------------------------------------------------------ boot

function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  try {
    const swUrl = new URL('./sw.js', document.baseURI);
    void navigator.serviceWorker.register(swUrl.toString()).catch(() => {
      // Offline caching is a progressive enhancement; play never depends on it.
    });
  } catch {
    // Unsupported scope (e.g. unusual embedding) — ignore.
  }
}

wire();
refreshSoundButton();
renderBoards();
if (!isSpectatorRoute()) ensureGame();
applyRoute();
registerServiceWorker();
