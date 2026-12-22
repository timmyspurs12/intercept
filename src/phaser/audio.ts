/**
 * Original sound effects synthesized with WebAudio — no audio assets, no
 * recordings, works offline. The context is created/resumed on a user
 * gesture (Start button). A persisted mute toggle is owned by the booth UI.
 */

const MUTE_KEY = 'intercept01.muted';

export function loadMutedPreference(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function storeMutedPreference(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Private mode etc.: muting still applies for this session.
  }
}

interface ToneOptions {
  freq: number;
  endFreq?: number;
  durationMs: number;
  type?: OscillatorType;
  gain?: number;
  delayMs?: number;
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  muted: boolean;

  constructor(muted = false) {
    this.muted = muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    storeMutedPreference(muted);
  }

  /** Create/resume the context. Call from a user gesture. */
  unlock(): void {
    try {
      if (!this.ctx) {
        const Ctor =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  private tone({ freq, endFreq, durationMs, type = 'sine', gain = 0.12, delayMs = 0 }: ToneOptions): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const start = ctx.currentTime + delayMs / 1000;
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + durationMs / 1000);
    env.gain.setValueAtTime(0, start);
    env.gain.linearRampToValueAtTime(gain, start + 0.012);
    env.gain.exponentialRampToValueAtTime(0.0001, start + durationMs / 1000);
    osc.connect(env).connect(ctx.destination);
    osc.start(start);
    osc.stop(start + durationMs / 1000 + 0.05);
  }

  click(): void {
    this.tone({ freq: 760, durationMs: 60, type: 'triangle', gain: 0.08 });
  }

  runStart(): void {
    this.tone({ freq: 330, endFreq: 660, durationMs: 220, type: 'sine', gain: 0.12 });
  }

  countdownTick(final: boolean): void {
    this.tone({ freq: final ? 880 : 440, durationMs: final ? 160 : 90, type: 'sine', gain: 0.14 });
  }

  correct(streak: number): void {
    // Rise through a pentatonic ladder as the streak grows — pure feedback, no assets.
    const steps = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
    const semitones = steps[Math.min(Math.max(0, streak - 1), steps.length - 1)] as number;
    const base = 523.25 * Math.pow(2, semitones / 12);
    this.tone({ freq: base, durationMs: 110, type: 'sine', gain: 0.14 });
    this.tone({ freq: base * 1.5, durationMs: 170, type: 'sine', gain: 0.12, delayMs: 70 });
  }

  wrong(): void {
    this.tone({ freq: 196, endFreq: 98, durationMs: 240, type: 'sawtooth', gain: 0.1 });
  }

  timeout(): void {
    this.tone({ freq: 262, durationMs: 110, type: 'square', gain: 0.08 });
    this.tone({ freq: 262, durationMs: 110, type: 'square', gain: 0.08, delayMs: 140 });
  }

  runEnd(): void {
    this.tone({ freq: 659, durationMs: 140, type: 'triangle', gain: 0.12 });
    this.tone({ freq: 523, durationMs: 140, type: 'triangle', gain: 0.12, delayMs: 130 });
    this.tone({ freq: 392, durationMs: 260, type: 'triangle', gain: 0.12, delayMs: 260 });
  }
}
