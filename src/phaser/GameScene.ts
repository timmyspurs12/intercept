/**
 * The Phaser 4 game scene: attract mode, ready countdown, signal tracking,
 * intercept calls, reveal feedback and HUD.
 *
 * All rules live in `src/logic/*` (pure, tested). This scene only renders
 * state and forwards input events into the run machine. It never restarts
 * itself: a fresh run is a full manual reset via `startRun()`, so scene
 * listeners registered in `create()` cannot pile up across booth sessions.
 */
import Phaser from 'phaser';
import {
  difficultyAt,
  generateChallenge,
  mulberry32,
  nodeCol,
  nodeIndex,
  nodeRow,
  type Challenge,
  type Difficulty,
} from '../logic/challenge';
import { RunState, type AnswerResult, type RunSummary } from '../logic/run';
import { streakMultiplier } from '../logic/scoring';
import { computeFrameDelta } from '../logic/timing';
import type { SoundEngine } from './audio';
import {
  ARENA_PAD,
  CELL,
  COLORS,
  FONT_DISPLAY,
  FONT_MONO,
  GAP,
  GRID_PIXELS,
  GRID_X,
  GRID_Y,
  NODE_KEY_HINTS,
  prefersReducedMotion,
  VIEW_HEIGHT,
  VIEW_WIDTH,
  nodeCenter,
  nodeCoordToPixel,
} from './theme';

export interface GameCallbacks {
  sound: SoundEngine;
  onRunEnd(summary: RunSummary): void;
  onSceneReady(scene: GameScene): void;
  /** Fired when an active run is aborted because the tab was hidden (S4). No score is recorded. */
  onRunAborted?: (reason: 'tab-hidden') => void;
}

type Phase =
  | 'attract'
  | 'countdown'
  | 'showing'
  | 'hiding'
  | 'deciding'
  | 'reveal'
  | 'ended';

const COUNT_STEP_MS = 650;
const REVEAL_MS = 750;
const SHOW_DWELL_MS = 260;

export interface DebugState {
  phase: Phase;
  score: number;
  integrity: number;
  streak: number;
  remainingMs: number;
  round: number;
  challenge: {
    path: number[];
    answer: number;
    velocity: { x: number; y: number };
    finalVelocity: { x: number; y: number };
  } | null;
  summary: RunSummary;
}

interface TrailDot {
  x: number;
  y: number;
  ageMs: number;
}

export class GameScene extends Phaser.Scene {
  /** Set true at the end of create(). Safe to call startRun() afterwards. */
  ready = false;

  private callbacks: GameCallbacks | null = null;
  private run = new RunState();
  private rng: () => number = mulberry32(1);
  private phase: Phase = 'attract';
  private phaseTimeMs = 0;
  private round = 0;
  private challenge: Challenge | null = null;
  private difficulty: Difficulty = difficultyAt(0, 0);
  private decideElapsedMs = 0;
  private countdownStep = -1;
  private pickedNode: number | null = null;
  private lastOutcome: AnswerResult | null = null;
  private hoverNode = -1;
  private finished = false;
  /** Last performance.now() timestamp fed to computeFrameDelta (S4). */
  private lastWallMs: number | null = null;
  /** Live prefers-reduced-motion state (S8); updated on media changes. */
  private reducedMotion = false;
  private motionQuery: MediaQueryList | null = null;

  /**
   * Hidden tab during an active run: abort immediately without recording
   * a score (S4). The run is never resumed with stretched answer windows;
   * Phaser's loop also pauses while hidden, so this fires on the
   * visibility change itself, before any further frames run.
   */
  private handleVisibilityChange = (): void => {
    if (document.visibilityState !== 'hidden') return;
    const activePhases: Phase[] = ['countdown', 'showing', 'hiding', 'deciding', 'reveal'];
    if (!activePhases.includes(this.phase)) return;
    this.returnToAttract();
    this.callbacks?.onRunAborted?.('tab-hidden');
  };

  private handleMotionPreferenceChange = (event: MediaQueryListEvent): void => {
    this.reducedMotion = event.matches;
  };

  // Attract-mode drifting signal (fractional node coords).
  private attractCol = 0.4;
  private attractRow = 1.2;
  private attractVx = 0.0016; // nodes per ms
  private attractVy = 0.0011;
  private attractTrail: TrailDot[] = [];

  // Render objects (created once in create()).
  private bgGfx!: Phaser.GameObjects.Graphics;
  private nodeGfx!: Phaser.GameObjects.Graphics;
  private signalGfx!: Phaser.GameObjects.Graphics;
  private hudGfx!: Phaser.GameObjects.Graphics;
  private scoreValue!: Phaser.GameObjects.Text;
  private timeValue!: Phaser.GameObjects.Text;
  private streakValue!: Phaser.GameObjects.Text;
  private promptText!: Phaser.GameObjects.Text;
  private countdownText!: Phaser.GameObjects.Text;
  private feedbackText!: Phaser.GameObjects.Text;

  constructor() {
    super('Game');
  }

  init(): void {
    // State that must reset on every boot lives here (Phaser 4 guidance:
    // constructor runs once, init runs on every start).
    this.phase = 'attract';
    this.phaseTimeMs = 0;
    this.round = 0;
    this.challenge = null;
    this.pickedNode = null;
    this.lastOutcome = null;
    this.hoverNode = -1;
    this.finished = false;
    this.run.reset();
  }

  create(): void {
    this.callbacks = this.registry.get('interceptCallbacks') as GameCallbacks;

    this.bgGfx = this.add.graphics().setDepth(0);
    this.nodeGfx = this.add.graphics().setDepth(1);
    this.signalGfx = this.add.graphics().setDepth(3);
    this.hudGfx = this.add.graphics().setDepth(2);

    const labelStyle: Phaser.Types.GameObjects.Text.TextStyle = {
      fontFamily: FONT_DISPLAY,
      fontSize: '13px',
      color: '#8da0ad',
    };
    const valueStyle: Phaser.Types.GameObjects.Text.TextStyle = {
      fontFamily: FONT_MONO,
      fontSize: '30px',
      color: '#f4f7f8',
    };

    this.add.text(36, 22, 'SCORE', labelStyle).setDepth(4);
    this.scoreValue = this.add
      .text(36, 40, '0', valueStyle)
      .setDepth(4);
    this.add.text(36, 80, 'STREAK', labelStyle).setDepth(4);
    this.streakValue = this.add
      .text(108, 74, 'x1.0', { ...valueStyle, fontSize: '22px', color: '#35f2d0' })
      .setDepth(4);

    this.add.text(VIEW_WIDTH / 2, 20, 'TIME', labelStyle).setOrigin(0.5, 0).setDepth(4);
    this.timeValue = this.add
      .text(VIEW_WIDTH / 2, 38, '1:15', { ...valueStyle, fontSize: '36px' })
      .setOrigin(0.5, 0)
      .setDepth(4);

    this.add
      .text(VIEW_WIDTH - 36, 22, 'INTEGRITY', labelStyle)
      .setOrigin(1, 0)
      .setDepth(4);

    this.promptText = this.add
      .text(VIEW_WIDTH / 2, 116, '', {
        fontFamily: FONT_DISPLAY,
        fontSize: '22px',
        color: '#f4f7f8',
        fontStyle: 'bold',
      })
      .setOrigin(0.5, 0.5)
      .setDepth(5);

    this.countdownText = this.add
      .text(VIEW_WIDTH / 2, VIEW_HEIGHT / 2 - 20, '', {
        fontFamily: FONT_MONO,
        fontSize: '110px',
        color: '#35f2d0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(6)
      .setAlpha(0);

    this.feedbackText = this.add
      .text(VIEW_WIDTH / 2, GRID_Y + GRID_PIXELS / 2, '', {
        fontFamily: FONT_MONO,
        fontSize: '46px',
        color: '#35f2d0',
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(6)
      .setAlpha(0);

    // Key hints on every node + one invisible-but-interactive zone per node.
    for (let i = 0; i < 16; i++) {
      const c = nodeCenter(i);
      this.add
        .text(c.x + CELL / 2 - 10, c.y - CELL / 2 + 7, NODE_KEY_HINTS[i] as string, {
          fontFamily: FONT_MONO,
          fontSize: '13px',
          color: '#8da0ad',
        })
        .setOrigin(0.5, 0)
        .setDepth(2);

      const zone = this.add.zone(c.x, c.y, CELL, CELL).setDepth(5);
      zone.setInteractive({ useHandCursor: true });
      zone.setData('nodeIndex', i);
      zone.on(Phaser.Input.Events.GAMEOBJECT_POINTER_DOWN, () => this.tryAnswer(i));
      zone.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OVER, () => {
        this.hoverNode = i;
      });
      zone.on(Phaser.Input.Events.GAMEOBJECT_POINTER_OUT, () => {
        if (this.hoverNode === i) this.hoverNode = -1;
      });
    }

    // Keyboard calls: 1-4 / QWER / ASDF / ZXCV. A generic listener (not
    // addKey captures) so keys remain available to the DOM tag input.
    // Scene input listeners are cleaned up by Phaser on shutdown.
    const keyboard = this.input.keyboard;
    if (keyboard) {
      keyboard.on(
        Phaser.Input.Keyboard.Events.ANY_KEY_DOWN,
        (event: KeyboardEvent) => {
          if (event.repeat) return;
          const active = document.activeElement;
          if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
          const idx = '1234qwerasdfzxcv'.indexOf(event.key.toLowerCase());
          if (idx >= 0) this.tryAnswer(idx);
        },
      );
    }

    // Reduced-motion preference (matches the CSS media query semantics).
    this.reducedMotion = prefersReducedMotion();
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = this.motionQuery.matches;
      this.motionQuery.addEventListener('change', this.handleMotionPreferenceChange);
    }
    // Hidden-tab abort (S4). Removed on SHUTDOWN below — document-level
    // listeners outlive scenes, unlike Phaser's own scene input cleanup.
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.motionQuery?.removeEventListener('change', this.handleMotionPreferenceChange);
      this.motionQuery = null;
    });

    this.ready = true;
    this.installDebugHook();
    this.callbacks?.onSceneReady(this);
  }

  // ------------------------------------------------------------------ flow

  /** Start a brand-new run (also the clean-reset path between booth players). */
  startRun(seed: number): void {
    if (!this.ready) return;
    this.rng = mulberry32(seed);
    this.run.start(`run-${seed.toString(36)}-${Date.now().toString(36)}`);
    this.round = 0;
    this.challenge = null;
    this.pickedNode = null;
    this.lastOutcome = null;
    this.hoverNode = -1;
    this.finished = false;
    this.decideElapsedMs = 0;
    this.countdownStep = -1;
    this.lastWallMs = null;
    this.phaseTimeMs = 0;
    this.phase = 'countdown';
    this.feedbackText.setAlpha(0);
    this.countdownText.setAlpha(1).setText('3');
    this.promptText.setText('GET READY');
    this.callbacks?.sound.runStart();
  }

  /** Clear all transient run state and fall back to the attract animation. */
  returnToAttract(): void {
    this.run.reset();
    this.phase = 'attract';
    this.phaseTimeMs = 0;
    this.challenge = null;
    this.pickedNode = null;
    this.lastOutcome = null;
    this.hoverNode = -1;
    this.finished = false;
    this.lastWallMs = null;
    this.attractTrail = [];
    this.feedbackText.setAlpha(0);
    this.countdownText.setAlpha(0);
    this.promptText.setText('');
  }

  /** Player call (mouse/touch/keyboard/debug). Only counts while deciding. */
  tryAnswer(index: number): boolean {
    if (this.phase !== 'deciding' || !this.challenge) return false;
    const sound = this.callbacks?.sound;
    const outcome = this.run.answer(index, this.decideElapsedMs, this.difficulty.responseWindowMs);
    if (outcome.kind === 'ignored') return false;
    this.pickedNode = index;
    this.lastOutcome = outcome;
    if (outcome.kind === 'correct') {
      sound?.correct(outcome.streak);
    } else {
      sound?.wrong();
      if (!this.reducedMotion) this.cameras.main.shake(130, 0.004);
    }
    this.enterReveal(outcome);
    return true;
  }

  override update(_time: number, _deltaMs: number): void {
    // Monotonic wall-clock delta: elapsed gameplay time tracks real time
    // at any frame rate (the old 50ms clamp stretched runs below ~20fps).
    const step = computeFrameDelta(performance.now(), this.lastWallMs);
    this.lastWallMs = step.currentMs;
    const dt = step.dtMs;
    this.phaseTimeMs += dt;

    switch (this.phase) {
      case 'attract':
        this.updateAttract(dt);
        break;
      case 'countdown':
        this.updateCountdown();
        break;
      case 'showing':
        if (this.tickRun(dt)) return;
        if (this.phaseTimeMs >= this.showDurationMs()) {
          this.phase = 'hiding';
          this.phaseTimeMs = 0;
          this.promptText.setText('');
        }
        break;
      case 'hiding':
        if (this.tickRun(dt)) return;
        if (this.phaseTimeMs >= this.difficulty.hideDelayMs) {
          this.phase = 'deciding';
          this.phaseTimeMs = 0;
          this.decideElapsedMs = 0;
          this.promptText.setText('CALL THE NEXT NODE');
        }
        break;
      case 'deciding': {
        if (this.tickRun(dt)) return;
        this.decideElapsedMs += dt;
        if (this.decideElapsedMs >= this.difficulty.responseWindowMs) this.doTimeout();
        break;
      }
      case 'reveal':
        if (this.tickRun(dt)) return;
        if (this.phaseTimeMs >= REVEAL_MS) {
          if (this.run.isOver) {
            this.finishRun();
          } else {
            this.round += 1;
            this.beginChallenge();
          }
        }
        break;
      case 'ended':
        break;
    }

    this.draw();
  }

  // -------------------------------------------------------------- internals

  /** Advance the run clock; on time-up, finish immediately. Returns true if finished. */
  private tickRun(dt: number): boolean {
    if (this.run.tick(dt)) {
      this.finishRun();
      return true;
    }
    return false;
  }

  private updateCountdown(): void {
    const step = Math.floor(this.phaseTimeMs / COUNT_STEP_MS);
    if (step !== this.countdownStep && step <= 2) {
      this.countdownStep = step;
      this.countdownText.setText(String(3 - step));
      if (!this.reducedMotion) {
        this.countdownText.setScale(1.25);
        this.tweens.add({ targets: this.countdownText, scale: 1, duration: 220, ease: 'Quad.easeOut' });
      } else {
        this.countdownText.setScale(1);
      }
      this.callbacks?.sound.countdownTick(false);
    }
    if (this.phaseTimeMs >= COUNT_STEP_MS * 3) {
      this.countdownText.setAlpha(0);
      this.callbacks?.sound.countdownTick(true);
      this.beginChallenge();
    }
  }

  private beginChallenge(): void {
    this.difficulty = difficultyAt(this.run.elapsed, this.round);
    this.challenge = generateChallenge(this.rng, this.round, this.difficulty);
    this.run.setChallenge(this.challenge);
    this.pickedNode = null;
    this.lastOutcome = null;
    this.phase = 'showing';
    this.phaseTimeMs = 0;
    this.promptText.setText('TRACK THE SIGNAL');
  }

  private doTimeout(): void {
    const outcome = this.run.timeoutChallenge();
    if (outcome.kind === 'ignored') return;
    this.pickedNode = null;
    this.lastOutcome = outcome;
    this.callbacks?.sound.timeout();
    if (!this.reducedMotion) this.cameras.main.shake(90, 0.0025);
    this.enterReveal(outcome);
  }

  private enterReveal(outcome: AnswerResult): void {
    this.phase = 'reveal';
    this.phaseTimeMs = 0;
    this.promptText.setText('');
    this.tweens.killTweensOf(this.feedbackText);
    if (outcome.kind === 'correct') {
      this.feedbackText.setText(`+${outcome.points}`).setColor('#35f2d0');
    } else if (outcome.kind === 'timeout') {
      this.feedbackText.setText('TOO LATE').setColor('#f5b84b');
    } else {
      this.feedbackText.setText('MISS').setColor('#ff6677');
    }
    if (this.reducedMotion) {
      // No scale-pop: same essential text feedback, gentle fade only.
      this.feedbackText.setAlpha(1).setScale(1);
      this.tweens.add({
        targets: this.feedbackText,
        alpha: 0,
        duration: REVEAL_MS,
        ease: 'Quad.easeOut',
      });
    } else {
      this.feedbackText.setAlpha(1).setScale(0.7);
      this.tweens.add({
        targets: this.feedbackText,
        scale: 1,
        alpha: 0,
        duration: REVEAL_MS,
        ease: 'Quad.easeOut',
      });
    }
  }

  private finishRun(): void {
    if (this.finished) return;
    this.finished = true;
    this.phase = 'ended';
    this.phaseTimeMs = 0;
    this.countdownText.setAlpha(0);
    this.feedbackText.setAlpha(0);
    this.promptText.setText('');
    this.callbacks?.sound.runEnd();
    this.callbacks?.onRunEnd(this.run.summary());
  }

  private showDurationMs(): number {
    const steps = this.challenge ? this.challenge.path.length - 1 : 0;
    return SHOW_DWELL_MS + steps * this.difficulty.stepIntervalMs;
  }

  /** Fractional progress along the shown path, in steps (0 .. steps). */
  private showProgress(): number {
    const steps = this.challenge ? this.challenge.path.length - 1 : 0;
    const raw = (this.phaseTimeMs - SHOW_DWELL_MS) / this.difficulty.stepIntervalMs;
    return Math.min(steps, Math.max(0, raw));
  }

  private pathPixelAt(path: number[], progress: number): { x: number; y: number } {
    const clamped = Math.min(path.length - 1, Math.max(0, progress));
    const from = Math.floor(clamped);
    const to = Math.min(path.length - 1, from + 1);
    const frac = clamped - from;
    const a = nodeCenter(path[from] as number);
    const b = nodeCenter(path[to] as number);
    return { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac };
  }

  private updateAttract(dt: number): void {
    this.attractCol += this.attractVx * dt;
    this.attractRow += this.attractVy * dt;
    if (this.attractCol < 0) { this.attractCol = -this.attractCol; this.attractVx = Math.abs(this.attractVx); }
    if (this.attractCol > 3) { this.attractCol = 6 - this.attractCol; this.attractVx = -Math.abs(this.attractVx); }
    if (this.attractRow < 0) { this.attractRow = -this.attractRow; this.attractVy = Math.abs(this.attractVy); }
    if (this.attractRow > 3) { this.attractRow = 6 - this.attractRow; this.attractVy = -Math.abs(this.attractVy); }

    const p = nodeCoordToPixel(this.attractCol, this.attractRow);
    this.attractTrail.push({ x: p.x, y: p.y, ageMs: 0 });
    if (this.attractTrail.length > 42) this.attractTrail.shift();
    for (const dot of this.attractTrail) dot.ageMs += dt;
    this.attractTrail = this.attractTrail.filter((d) => d.ageMs < 650);
  }

  // ---------------------------------------------------------------- drawing

  private draw(): void {
    const time = this.time.now;
    this.drawBackground();
    this.drawNodes(time);
    this.drawSignal(time);
    this.drawHud();
  }

  private drawBackground(): void {
    const g = this.bgGfx;
    g.clear();
    g.fillStyle(COLORS.bg, 1);
    g.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
    // Arena frame with corner ticks only — deliberately uncluttered.
    const x = GRID_X - ARENA_PAD;
    const y = GRID_Y - ARENA_PAD;
    const w = GRID_PIXELS + ARENA_PAD * 2;
    g.lineStyle(2, COLORS.nodeLine, 0.9);
    g.strokeRoundedRect(x, y, w, w, 14);
    // Corner ticks use the controlled blue accent so frame vs signal read apart.
    g.lineStyle(3, COLORS.blue, 0.55);
    const t = 22;
    const corners: Array<[number, number, number, number]> = [
      [x, y, 1, 1],
      [x + w, y, -1, 1],
      [x, y + w, 1, -1],
      [x + w, y + w, -1, -1],
    ];
    for (const [cx, cy, sx, sy] of corners) {
      g.lineBetween(cx, cy + sy * t, cx, cy);
      g.lineBetween(cx, cy, cx + sx * t, cy);
    }
  }

  private nodeFill(index: number): { fill: number; fillAlpha: number; line: number; lineAlpha: number } {
    const dim = this.phase === 'attract' || this.phase === 'ended';
    let line: number = COLORS.nodeLine;
    let lineAlpha = dim ? 0.55 : 0.95;
    let fill: number = COLORS.node;
    let fillAlpha = 1;

    if (this.phase === 'reveal' && this.challenge) {
      if (index === this.challenge.answer) {
        fill = COLORS.cyan;
        fillAlpha = 0.9;
        line = COLORS.cyan;
        lineAlpha = 1;
      } else if (index === this.pickedNode && this.lastOutcome?.kind === 'wrong') {
        // Red is reserved for errors; amber stays exclusive to decoys/warnings.
        fill = COLORS.red;
        fillAlpha = 0.85;
        line = COLORS.red;
        lineAlpha = 1;
      }
    }
    if (this.phase === 'showing' && this.challenge) {
      const progress = this.showProgress();
      const shownUpTo = Math.floor(progress);
      const pathIndex = this.challenge.path.indexOf(index);
      if (pathIndex >= 0 && pathIndex <= shownUpTo) {
        fill = COLORS.cyanDim;
        fillAlpha = 0.35;
        line = COLORS.cyan;
        lineAlpha = 0.8;
      }
    }
    if (this.phase === 'deciding' && index === this.hoverNode) {
      line = COLORS.cyan;
      lineAlpha = 1;
      fill = 0x1a2b3a;
    }
    if (
      (this.phase === 'hiding' || this.phase === 'deciding' || this.phase === 'reveal') &&
      this.challenge &&
      index === (this.challenge.path[this.challenge.path.length - 1] as number) &&
      this.phase !== 'reveal'
    ) {
      line = COLORS.cyan;
      lineAlpha = 0.75;
    }
    return { fill, fillAlpha, line, lineAlpha };
  }

  private drawNodes(_time: number): void {
    const g = this.nodeGfx;
    g.clear();
    for (let i = 0; i < 16; i++) {
      const c = nodeCenter(i);
      const s = this.nodeFill(i);
      g.fillStyle(s.fill, s.fillAlpha);
      g.fillRoundedRect(c.x - CELL / 2, c.y - CELL / 2, CELL, CELL, 10);
      g.lineStyle(2, s.line, s.lineAlpha);
      g.strokeRoundedRect(c.x - CELL / 2, c.y - CELL / 2, CELL, CELL, 10);
    }
    // Reveal: an X on a wrong pick.
    if (
      this.phase === 'reveal' &&
      this.pickedNode !== null &&
      this.lastOutcome?.kind === 'wrong'
    ) {
      const c = nodeCenter(this.pickedNode);
      const r = 16;
      g.lineStyle(4, COLORS.bg, 0.85);
      g.lineBetween(c.x - r, c.y - r, c.x + r, c.y + r);
      g.lineBetween(c.x + r, c.y - r, c.x - r, c.y + r);
    }
  }

  private drawSignal(time: number): void {
    const g = this.signalGfx;
    g.clear();

    if (this.phase === 'attract') {
      if (!this.reducedMotion) {
        for (const dot of this.attractTrail) {
          const a = Math.max(0, 0.5 * (1 - dot.ageMs / 650));
          g.fillStyle(COLORS.cyan, a);
          g.fillCircle(dot.x, dot.y, 5);
        }
      }
      const p = nodeCoordToPixel(this.attractCol, this.attractRow);
      this.drawSignalDot(g, p.x, p.y, 13, 1);
      return;
    }

    if (this.phase === 'showing' && this.challenge) {
      const progress = this.showProgress();
      // Trail: every shown node up to the current position, fading backwards.
      for (let i = 0; i < this.challenge.path.length; i++) {
        if (i > Math.ceil(progress)) break;
        const c = nodeCenter(this.challenge.path[i] as number);
        const age = progress - i;
        g.fillStyle(COLORS.cyan, Math.max(0.08, 0.55 - age * 0.16));
        g.fillCircle(c.x, c.y, 6);
      }
      // Connector along the travelled part of the path.
      g.lineStyle(2, COLORS.cyan, 0.35);
      const upto = Math.floor(progress);
      for (let i = 0; i < upto; i++) {
        const a = nodeCenter(this.challenge.path[i] as number);
        const b = nodeCenter(this.challenge.path[i + 1] as number);
        g.lineBetween(a.x, a.y, b.x, b.y);
      }
      const pos = this.pathPixelAt(this.challenge.path, progress);
      this.drawSignalDot(g, pos.x, pos.y, 14, 1);

      // Decoy: smaller amber diamond on the same step clock.
      if (this.challenge.decoy) {
        const dPos = this.pathPixelAt(this.challenge.decoy.path, progress);
        const r = 9;
        g.fillStyle(COLORS.amber, 0.75);
        g.beginPath();
        g.moveTo(dPos.x, dPos.y - r);
        g.lineTo(dPos.x + r, dPos.y);
        g.lineTo(dPos.x, dPos.y + r);
        g.lineTo(dPos.x - r, dPos.y);
        g.closePath();
        g.fillPath();
      }
      return;
    }

    if (this.phase === 'hiding' && this.challenge) {
      const lastNode = this.challenge.path[this.challenge.path.length - 1] as number;
      const c = nodeCenter(lastNode);
      const alpha = Math.max(0, 1 - this.phaseTimeMs / this.difficulty.hideDelayMs);
      this.drawSignalDot(g, c.x, c.y, 14, alpha);
      return;
    }

    if (this.phase === 'deciding' && this.challenge) {
      // The signal is hidden; only a soft pulse marks where it vanished.
      const lastNode = this.challenge.path[this.challenge.path.length - 1] as number;
      const c = nodeCenter(lastNode);
      const pulse = this.reducedMotion ? 15 : 15 + 3 * Math.sin(time / 160);
      g.lineStyle(2, COLORS.cyan, 0.5);
      g.strokeCircle(c.x, c.y, pulse);
      return;
    }

    if (this.phase === 'reveal' && this.challenge) {
      const c = nodeCenter(this.challenge.answer);
      const t = Math.min(1, this.phaseTimeMs / REVEAL_MS);
      const correct = this.lastOutcome?.kind === 'correct';
      const color = correct ? COLORS.cyan : COLORS.amber;
      g.lineStyle(4, color, 1 - t);
      g.strokeCircle(c.x, c.y, this.reducedMotion ? 26 : 18 + t * 46);
      this.drawSignalDot(g, c.x, c.y, 14, 1 - t * 0.6);
    }
  }

  private drawSignalDot(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    radius: number,
    alpha: number,
  ): void {
    g.fillStyle(COLORS.cyan, 0.22 * alpha);
    g.fillCircle(x, y, radius * 1.9);
    g.fillStyle(COLORS.cyan, 0.95 * alpha);
    g.fillCircle(x, y, radius);
    g.fillStyle(COLORS.ivory, alpha);
    g.fillCircle(x, y, radius * 0.42);
  }

  private drawHud(): void {
    const summary = this.run.summary();
    const inRun =
      this.phase === 'countdown' ||
      this.phase === 'showing' ||
      this.phase === 'hiding' ||
      this.phase === 'deciding' ||
      this.phase === 'reveal' ||
      this.phase === 'ended';

    this.scoreValue.setText(String(summary.score));
    const remainingSec = Math.ceil(this.run.remainingMs / 1000);
    const mm = Math.floor(remainingSec / 60);
    const ss = String(remainingSec % 60).padStart(2, '0');
    this.timeValue.setText(`${mm}:${ss}`);
    this.timeValue.setColor(remainingSec <= 10 && inRun ? '#f5b84b' : '#f4f7f8');
    this.streakValue.setText(
      summary.currentStreak > 0
        ? `${summary.currentStreak}  x${streakMultiplier(summary.currentStreak).toFixed(1)}`
        : 'x1.0',
    );

    const hudAlpha = inRun ? 1 : 0.35;
    this.scoreValue.setAlpha(hudAlpha);
    this.timeValue.setAlpha(hudAlpha);
    this.streakValue.setAlpha(hudAlpha);

    const g = this.hudGfx;
    g.clear();
    // Run timer bar across the top.
    const fraction = Math.min(1, this.run.remainingMs / 75_000);
    g.fillStyle(COLORS.nodeLine, 0.6);
    g.fillRect(0, 0, VIEW_WIDTH, 5);
    g.fillStyle(remainingSec <= 10 && inRun ? COLORS.amber : COLORS.cyan, 0.9);
    g.fillRect(0, 0, VIEW_WIDTH * fraction, 5);

    // Integrity diamonds, top-right.
    for (let i = 0; i < 3; i++) {
      const cx = VIEW_WIDTH - 44 - i * 30;
      const cy = 66;
      const r = 10;
      const filled = i < summary.integrity;
      if (filled) g.fillStyle(COLORS.cyan, 0.95);
      else g.fillStyle(COLORS.red, 0.22);
      g.beginPath();
      g.moveTo(cx, cy - r);
      g.lineTo(cx + r, cy);
      g.lineTo(cx, cy + r);
      g.lineTo(cx - r, cy);
      g.closePath();
      g.fillPath();
      g.lineStyle(2, filled ? COLORS.cyan : COLORS.red, filled ? 1 : 0.55);
      g.strokePath();
    }

    // Answer-window bar under the arena while deciding.
    if (this.phase === 'deciding') {
      const w = GRID_PIXELS;
      const x = GRID_X;
      const y = GRID_Y + GRID_PIXELS + ARENA_PAD + 8;
      const left = Math.max(0, 1 - this.decideElapsedMs / this.difficulty.responseWindowMs);
      g.fillStyle(COLORS.nodeLine, 0.7);
      g.fillRoundedRect(x, y, w, 8, 4);
      g.fillStyle(left < 0.3 ? COLORS.amber : COLORS.cyan, 0.95);
      g.fillRoundedRect(x, y, w * left, 8, 4);
    }
  }

  // ------------------------------------------------------------------ debug

  getDebugState(): DebugState {
    return {
      phase: this.phase,
      score: this.run.summary().score,
      integrity: this.run.currentIntegrity,
      streak: this.run.currentStreak,
      remainingMs: this.run.remainingMs,
      round: this.round,
      challenge: this.challenge
        ? {
            path: [...this.challenge.path],
            answer: this.challenge.answer,
            velocity: { ...this.challenge.velocity },
            finalVelocity: { ...this.challenge.finalVelocity },
          }
        : null,
      summary: this.run.summary(),
    };
  }

  /** Test/debug helper: answer the pending challenge correctly, if deciding. */
  debugAnswerCorrect(): boolean {
    if (this.phase !== 'deciding' || !this.challenge) return false;
    return this.tryAnswer(this.challenge.answer);
  }

  debugAnswerWrong(): boolean {
    if (this.phase !== 'deciding' || !this.challenge) return false;
    return this.tryAnswer((this.challenge.answer + 1) % 16);
  }

  /**
   * Expose a tiny state hook for the Playwright smoke test. Enabled only in
   * dev builds or with an explicit `?test=1` query flag — never by default
   * in production booth use.
   */
  private installDebugHook(): void {
    const params = new URLSearchParams(window.location.search);
    if (!import.meta.env.DEV && !params.has('test')) return;
    const w = window as unknown as {
      __intercept?: {
        getState: () => DebugState;
        answerCorrect: () => boolean;
        answerWrong: () => boolean;
        nodeIndex: (row: number, col: number) => number;
        nodeRow: (index: number) => number;
        nodeCol: (index: number) => number;
      };
    };
    w.__intercept = {
      getState: () => this.getDebugState(),
      answerCorrect: () => this.debugAnswerCorrect(),
      answerWrong: () => this.debugAnswerWrong(),
      nodeIndex,
      nodeRow,
      nodeCol,
    };
  }
}
