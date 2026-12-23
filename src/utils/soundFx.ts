/**
 * Subtle, optional Web Audio API micro-sound feedback.
 * Muted by default so nothing ever plays unexpectedly.
 */
const SOUND_PREF_KEY = 'visionai_sound_enabled_v1';

let audioCtx: AudioContext | null = null;

export function isSoundEnabled(): boolean {
  try {
    return localStorage.getItem(SOUND_PREF_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  freq: number,
  endFreq: number,
  durationSec: number,
  gainPeak = 0.045,
  delaySec = 0
) {
  if (!isSoundEnabled()) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime + delaySec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

export function playScanCompleteChime(tone: 'emerald' | 'amber' | 'crimson') {
  if (tone === 'emerald') {
    playTone(523.25, 659.25, 0.18, 0.04, 0);
    playTone(659.25, 783.99, 0.24, 0.04, 0.11);
  } else if (tone === 'amber') {
    playTone(440, 466.16, 0.2, 0.035, 0);
  } else {
    playTone(392, 311.13, 0.22, 0.04, 0);
  }
}

export function playGameResultChime(correct: boolean) {
  if (correct) {
    playTone(587.33, 880, 0.18, 0.045, 0);
  } else {
    playTone(260, 196, 0.2, 0.035, 0);
  }
}

export function playSubtleClick() {
  playTone(720, 540, 0.055, 0.025, 0);
}
