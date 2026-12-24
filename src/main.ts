/**
 * VECTOR//01 booth controller.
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
  personalBestMessage,
  sanitizeTag,
  LEADERBOARD_KEY,
  type LeaderboardEntry,
} from './logic/leaderboard';
import type { RunSummary } from './logic/run';
import { StartGate, enterShouldStartRun } from './logic/startGate';
import {
  buildPracticeExample,
  loadTutorialStatus,
  recordTutorialOutcome,
} from './logic/tutorial';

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
  // Tutorial manages its own visibility (openTutorial/closeTutorial).
  tutorialScreen.classList.add('hidden');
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

// ------------------------------------------------------------ tutorial (R17)

/**
 * Beginner tutorial: 4 illustrated steps + unscored guided practice.
 * Opens automatically on first visit (no recorded outcome), can be
 * reopened anytime via "How to Play" on the title screen, and never
 * touches leaderboard/score storage. Completing practice (or
 * skipping) records the outcome and returns to the title screen —
 * a scored run is never auto-started.
 */
const tutorialScreen = $('screen-tutorial');
const tutorialStepsEl = $('tutorial-steps');
const tutorialStepEls = Array.from(
  document.querySelectorAll<HTMLElement>('.tutorial-step'),
);
const tutorialPracticeEl = $('tutorial-practice');
const tutorialDoneEl = $('tutorial-done');
const tutorialNavEl = $('tutorial-nav');
const tutorialProgressEl = $('tutorial-progress');
const btnTutorialBack = $<HTMLButtonElement>('btn-tutorial-back');
const btnTutorialNext = $<HTMLButtonElement>('btn-tutorial-next');
const btnTutorialSkip = $<HTMLButtonElement>('btn-tutorial-skip');
const practiceGridEl = $('practice-grid');
const practicePromptEl = $('practice-prompt');
const practiceFeedbackEl = $('practice-feedback');

const PRACTICE_KEYS = '1234qwerasdfzxcv';
const practiceExample = buildPracticeExample();

type TutorialView = 'steps' | 'practice' | 'done';
let tutorialView: TutorialView = 'steps';
let tutorialStep = 1;
let practiceTimers: number[] = [];
let practiceAnswering = false;
let practiceDone = false;
let practiceKeyboardAttached = false;

function renderTutorialView(): void {
  tutorialStepsEl.hidden = tutorialView !== 'steps';
  tutorialPracticeEl.hidden = tutorialView !== 'practice';
  tutorialDoneEl.hidden = tutorialView !== 'done';
  tutorialNavEl.classList.toggle('hidden', tutorialView !== 'steps');
  btnTutorialSkip.hidden = tutorialView === 'done';
  if (tutorialView === 'steps') {
    for (const el of tutorialStepEls) {
      el.hidden = el.dataset.step !== String(tutorialStep);
    }
    tutorialProgressEl.textContent = `Step ${tutorialStep} of 4`;
    btnTutorialBack.classList.toggle('hidden', tutorialStep === 1);
    btnTutorialNext.textContent = tutorialStep < 4 ? 'Next' : 'Try practice';
  } else if (tutorialView === 'practice') {
    tutorialProgressEl.textContent = 'Practice — unscored';
  } else {
    tutorialProgressEl.textContent = 'Tutorial complete';
  }
}

function openTutorial(): void {
  stopPractice();
  tutorialView = 'steps';
  tutorialStep = 1;
  showScreen('none');
  tutorialScreen.classList.remove('hidden');
  renderTutorialView();
  btnTutorialNext.focus();
}

function closeTutorial(): void {
  stopPractice();
  tutorialScreen.classList.add('hidden');
  showScreen('title');
  $('btn-start').focus();
}

function skipTutorial(): void {
  recordTutorialOutcome('skipped');
  closeTutorial();
}

function tutorialNext(): void {
  if (tutorialView !== 'steps') return;
  if (tutorialStep < 4) {
    tutorialStep += 1;
    renderTutorialView();
    btnTutorialNext.focus();
  } else {
    tutorialView = 'practice';
    renderTutorialView();
    startPractice();
  }
}

function tutorialBack(): void {
  if (tutorialView === 'steps' && tutorialStep > 1) {
    tutorialStep -= 1;
    renderTutorialView();
    btnTutorialNext.focus();
  } else if (tutorialView === 'practice') {
    stopPractice();
    tutorialView = 'steps';
    tutorialStep = 4;
    renderTutorialView();
    btnTutorialNext.focus();
  }
}

// ------------------------------------------------------ tutorial practice

function practiceButtons(): HTMLButtonElement[] {
  return Array.from(
    practiceGridEl.querySelectorAll<HTMLButtonElement>('.practice-node'),
  );
}

function buildPracticeGrid(): void {
  practiceGridEl.replaceChildren();
  for (let node = 0; node < 16; node++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'practice-node';
    btn.dataset.node = String(node);
    btn.disabled = true;
    btn.setAttribute(
      'aria-label',
      `Node ${node + 1}, key ${PRACTICE_KEYS.charAt(node).toUpperCase()}`,
    );
    btn.textContent = PRACTICE_KEYS.charAt(node).toUpperCase();
    btn.addEventListener('click', () => answerPractice(node));
    practiceGridEl.appendChild(btn);
  }
}

function later(ms: number, fn: () => void): void {
  practiceTimers.push(window.setTimeout(fn, ms));
}

function clearPracticeTimers(): void {
  for (const id of practiceTimers) window.clearTimeout(id);
  practiceTimers = [];
}

function handlePracticeKey(event: KeyboardEvent): void {
  if (!practiceAnswering || practiceDone) return;
  if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
  const idx = PRACTICE_KEYS.indexOf(event.key.toLowerCase());
  if (idx >= 0) answerPractice(idx);
}

function attachPracticeKeyboard(): void {
  if (practiceKeyboardAttached) return;
  document.addEventListener('keydown', handlePracticeKey);
  practiceKeyboardAttached = true;
}

function stopPractice(): void {
  clearPracticeTimers();
  practiceAnswering = false;
  if (practiceKeyboardAttached) {
    document.removeEventListener('keydown', handlePracticeKey);
    practiceKeyboardAttached = false;
  }
}

function markShown(node: number, order: number, isLast: boolean): void {
  const btn = practiceButtons()[node];
  if (!btn) return;
  btn.classList.add('is-shown');
  if (isLast) btn.classList.add('is-last');
  const badge = document.createElement('span');
  badge.className = 'practice-badge';
  badge.setAttribute('aria-hidden', 'true');
  badge.textContent = String(order);
  btn.appendChild(badge);
}

function clearShownPath(): void {
  for (const btn of practiceButtons()) {
    btn.classList.remove('is-shown', 'is-last');
    btn.querySelector('.practice-badge')?.remove();
  }
}

function setPracticePrompt(text: string): void {
  practicePromptEl.textContent = text;
}

function setPracticeFeedback(text: string, kind: '' | 'good' | 'hint'): void {
  practiceFeedbackEl.textContent = text;
  practiceFeedbackEl.className =
    kind === '' ? 'practice-feedback' : `practice-feedback is-${kind}`;
}

function playPracticePath(): void {
  stopPractice();
  for (const btn of practiceButtons()) {
    btn.classList.remove('is-shown', 'is-last', 'is-wrong', 'is-correct');
    btn.querySelector('.practice-badge')?.remove();
    btn.disabled = true;
  }
  setPracticeFeedback('', '');
  setPracticePrompt('Watch the cyan signal…');
  const { shown } = practiceExample;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finishPath = (): void => {
    clearShownPath();
    setPracticePrompt('Which node comes next? Click, tap, or press its key.');
    for (const btn of practiceButtons()) btn.disabled = false;
    practiceAnswering = true;
    attachPracticeKeyboard();
    practiceButtons()[practiceExample.answer]?.focus();
  };
  if (reduced) {
    shown.forEach((node, i) => markShown(node, i + 1, i === shown.length - 1));
    later(1100, finishPath);
  } else {
    shown.forEach((node, i) => {
      later(i * 550, () => markShown(node, i + 1, i === shown.length - 1));
    });
    later(shown.length * 550 + 700, finishPath);
  }
}

function startPractice(): void {
  buildPracticeGrid();
  practiceDone = false;
  playPracticePath();
}

function answerPractice(node: number): void {
  if (!practiceAnswering || practiceDone) return;
  const btn = practiceButtons()[node];
  if (!btn) return;
  if (node === practiceExample.answer) {
    practiceDone = true;
    practiceAnswering = false;
    btn.classList.add('is-correct');
    setPracticeFeedback(
      'Correct! You predicted the bounce and called the next node. Practice is unscored — no points, no integrity lost.',
      'good',
    );
    recordTutorialOutcome('completed');
    stopPractice();
    for (const b of practiceButtons()) b.disabled = true;
    later(1100, () => {
      tutorialView = 'done';
      renderTutorialView();
      $('btn-tutorial-start').focus();
    });
    return;
  }
  btn.classList.add('is-wrong');
  const lastShown = practiceExample.shown[practiceExample.shown.length - 1];
  setPracticeFeedback(
    node === lastShown
      ? 'That was the last node you saw — the signal vanishes, then you call the NEXT node it would reach. Try one step further.'
      : 'Not quite — follow the direction of travel, and remember it bounces back inside when it hits a wall. Try again!',
    'hint',
  );
  later(800, () => btn.classList.remove('is-wrong'));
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
  const { persisted, outcome, savedEntry } = addEntryWithResult(boardStorage, entry);
  if (!persisted) {
    // Storage unavailable/full/blocked: never claim the score was saved
    // (Round 18: never show a personal-best success outcome either).
    // The form stays enabled so the player can retry or skip.
    savedNote.textContent =
      'Could not save on this device — storage unavailable. Score not saved.';
    savedNote.classList.add('is-error');
    toast('Score not saved — device storage is unavailable.', 5000);
    return;
  }
  savedNote.classList.remove('is-error');
  // Highlight the record now held for this tag: the new run when it was
  // registered/updated, the retained previous best otherwise.
  highlightRunId = savedEntry.runId;
  savedNote.textContent = personalBestMessage(outcome, savedEntry);
  tagInput.disabled = true;
  saveButton.disabled = true;
  saveButton.textContent = 'Saved';
  $('btn-skip').classList.add('hidden');
  renderBoards();
  toast(personalBestMessage(outcome, savedEntry));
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
  $('btn-howto').addEventListener('click', () => openTutorial());
  btnTutorialSkip.addEventListener('click', skipTutorial);
  btnTutorialBack.addEventListener('click', tutorialBack);
  btnTutorialNext.addEventListener('click', tutorialNext);
  $('btn-practice-replay').addEventListener('click', () => {
    if (tutorialView === 'practice' && !practiceDone) playPracticePath();
  });
  $('btn-tutorial-start').addEventListener('click', () => closeTutorial());
  $('btn-board').addEventListener('click', () => openBoard('title'));
  $('btn-results-board').addEventListener('click', () => openBoard('results'));
  $('btn-board-back').addEventListener('click', closeBoard);
  $('btn-board-play').addEventListener('click', () => void startRun());
  $('btn-again').addEventListener('click', () => void startRun());
  $('btn-menu').addEventListener('click', () => void toTitle());
  $('btn-skip').addEventListener('click', skipSaving);
  $('btn-fullscreen').addEventListener('click', () => void toggleFullscreen());
  soundButton.addEventListener('click', toggleSound);
  // About & Credits: native modal dialog (Escape-key cancellation and
  // focus containment are built in; the form method=dialog close button
  // needs no handler). Guarded so unsupported browsers degrade quietly.
  $('btn-about').addEventListener('click', () => {
    const dialog = $('about-dialog') as HTMLDialogElement;
    if (typeof dialog.showModal === 'function' && !dialog.open) {
      dialog.showModal();
    }
  });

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
// First visit (no recorded outcome): teach before the first scored
// run. Returning players are never interrupted automatically.
if (!isSpectatorRoute() && loadTutorialStatus() === null) {
  openTutorial();
}
registerServiceWorker();
