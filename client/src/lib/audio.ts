import type { NotificationSound } from '../types';

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/** Unlock Web Audio on first user gesture so live SSE alerts chime immediately */
export function primeAudioContext(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  type: OscillatorType,
  peakGain: number
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.03);
}

/**
 * Distinct synthesized Web Audio chimes (zero external MP3 dependencies)
 */
export function playChime(sound: NotificationSound, force = false): void {
  if (!force) {
    try {
      const enabled = localStorage.getItem('lifeos_sound_enabled');
      if (enabled === 'false') return;
    } catch {
      // ignore storage errors
    }
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  switch (sound) {
    case 'task-chime': {
      // Crisp, focused two-tone marimba/bell chime (C6 -> E6)
      playTone(ctx, 1046.5, 0, 0.24, 'triangle', 0.2);
      playTone(ctx, 1318.51, 0.11, 0.34, 'sine', 0.22);
      break;
    }

    case 'daily-bell': {
      // Calm warm singing-bowl bell (A4 + E5 + A5 harmonic resonance)
      playTone(ctx, 440, 0, 1.1, 'sine', 0.18);
      playTone(ctx, 659.25, 0.02, 0.9, 'sine', 0.09);
      playTone(ctx, 880, 0.04, 0.75, 'triangle', 0.05);
      break;
    }

    case 'order-alert': {
      // Prominent, unmistakable cash/order triple-chime (G5 -> B5 -> D6 -> G6)
      playTone(ctx, 783.99, 0, 0.22, 'triangle', 0.28);
      playTone(ctx, 987.77, 0.1, 0.22, 'triangle', 0.28);
      playTone(ctx, 1174.66, 0.2, 0.26, 'triangle', 0.3);
      playTone(ctx, 1567.98, 0.32, 0.55, 'sine', 0.32);
      playTone(ctx, 2349.32, 0.34, 0.45, 'sine', 0.1);
      break;
    }

    case 'gemini-ping': {
      // Futuristic harmonic AI ping (D5 -> A5 + F#6 shimmer)
      playTone(ctx, 587.33, 0, 0.35, 'sine', 0.16);
      playTone(ctx, 880, 0.07, 0.42, 'sine', 0.16);
      playTone(ctx, 1479.98, 0.14, 0.52, 'triangle', 0.11);
      break;
    }
  }
}

export const SOUND_LABELS: Record<NotificationSound, string> = {
  'task-chime': 'Task Chime',
  'daily-bell': 'Daily Bell',
  'order-alert': 'Order Alert',
  'gemini-ping': 'Gemini Ping',
};
