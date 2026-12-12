// Web Audio API synthesizer for scan & biometric capture feedback sounds
// Works offline with zero external audio asset dependencies

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function unlockAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio context errors on restricted browsers
  }
}

interface ToneStep {
  freq: number;
  delay: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
}

function playToneSequence(steps: ToneStep[]): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const baseTime = ctx.currentTime + 0.01;
    for (const step of steps) {
      const osc = ctx.createOscillator();
      const gainNode = ctx.createGain();
      const start = baseTime + step.delay;
      const end = start + step.duration;
      const peakGain = step.gain ?? 0.22;

      osc.type = step.type ?? 'sine';
      osc.frequency.setValueAtTime(step.freq, start);

      gainNode.gain.setValueAtTime(0.0001, start);
      gainNode.gain.exponentialRampToValueAtTime(peakGain, start + 0.015);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

      osc.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc.start(start);
      osc.stop(end + 0.01);
    }
  } catch {
    // Ignore playback errors cleanly
  }
}

/** Crisp ascending chime when face scan completes on time / compliant */
export function playScanSuccessSound(): void {
  playToneSequence([
    { freq: 880, delay: 0, duration: 0.11, type: 'sine', gain: 0.22 },
    { freq: 1318.5, delay: 0.1, duration: 0.18, type: 'sine', gain: 0.25 },
  ]);
}

/** Distinct two-tone alert when face scan completes with warning (Terlambat / Pulang Awal / Di Luar Jadwal) */
export function playScanWarningSound(): void {
  playToneSequence([
    { freq: 659.25, delay: 0, duration: 0.12, type: 'triangle', gain: 0.24 },
    { freq: 523.25, delay: 0.13, duration: 0.18, type: 'triangle', gain: 0.24 },
  ]);
}

/** Short low tone when face is unrecognized or not detected during manual verification */
export function playScanErrorSound(): void {
  playToneSequence([
    { freq: 311.13, delay: 0, duration: 0.1, type: 'sawtooth', gain: 0.14 },
    { freq: 233.08, delay: 0.11, duration: 0.14, type: 'sawtooth', gain: 0.14 },
  ]);
}

/** Short confirmation blip when capturing a face sample angle */
export function playCaptureShutterSound(): void {
  playToneSequence([
    { freq: 987.77, delay: 0, duration: 0.085, type: 'sine', gain: 0.2 },
  ]);
}
