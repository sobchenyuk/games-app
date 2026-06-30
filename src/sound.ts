// Tiny synthesized SFX engine — no audio files, just WebAudio oscillators/noise.
// AudioContext must be resumed from a user gesture (mobile browsers suspend it
// until then), so we lazily create/resume it on first call from a touch/click handler.

let ctx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) return null;
  if (!ctx) ctx = new Ctor();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

interface ToneOpts {
  freq: number;
  duration: number;
  type?: OscillatorType;
  gain?: number;
  glideTo?: number;
  delay?: number;
}

function tone({ freq, duration, type = 'square', gain = 0.18, glideTo, delay = 0 }: ToneOpts) {
  const c = getCtx();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const osc = c.createOscillator();
  const amp = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, glideTo), t0 + duration);
  amp.gain.setValueAtTime(0, t0);
  amp.gain.linearRampToValueAtTime(gain, t0 + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(amp).connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

function noiseBurst(duration: number, gain = 0.22, delay = 0) {
  const c = getCtx();
  if (!c) return;
  const t0 = c.currentTime + delay;
  const bufferSize = Math.floor(c.sampleRate * duration);
  const buffer = c.createBuffer(1, bufferSize, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
  const src = c.createBufferSource();
  src.buffer = buffer;
  const amp = c.createGain();
  amp.gain.setValueAtTime(gain, t0);
  amp.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 2200;
  src.connect(filter).connect(amp).connect(c.destination);
  src.start(t0);
  src.stop(t0 + duration + 0.02);
}

export const sfx = {
  move() {
    tone({ freq: 220, duration: 0.045, type: 'square', gain: 0.08 });
  },
  rotate() {
    tone({ freq: 330, duration: 0.07, type: 'square', gain: 0.1, glideTo: 440 });
  },
  softDrop() {
    tone({ freq: 180, duration: 0.04, type: 'square', gain: 0.06 });
  },
  hardDrop() {
    tone({ freq: 140, duration: 0.09, type: 'sawtooth', gain: 0.16, glideTo: 50 });
    noiseBurst(0.08, 0.12, 0.01);
  },
  lock() {
    tone({ freq: 110, duration: 0.06, type: 'triangle', gain: 0.12 });
  },
  lineClear(count: number) {
    const base = 440;
    for (let i = 0; i < Math.min(count, 4); i++) {
      tone({ freq: base + i * 110, duration: 0.12, type: 'square', gain: 0.14, delay: i * 0.06 });
    }
    if (count >= 4) tone({ freq: 1320, duration: 0.25, type: 'square', gain: 0.12, delay: 0.24 });
  },
  gameOver() {
    [440, 370, 311, 220].forEach((f, i) => tone({ freq: f, duration: 0.22, type: 'sawtooth', gain: 0.14, delay: i * 0.14 }));
  },
  step() {
    tone({ freq: 160, duration: 0.04, type: 'square', gain: 0.07 });
  },
  push() {
    tone({ freq: 90, duration: 0.1, type: 'triangle', gain: 0.14 });
    noiseBurst(0.06, 0.06, 0.005);
  },
  wallBump() {
    tone({ freq: 80, duration: 0.06, type: 'square', gain: 0.1 });
  },
  boxOnTarget() {
    tone({ freq: 523, duration: 0.1, type: 'sine', gain: 0.16 });
    tone({ freq: 784, duration: 0.14, type: 'sine', gain: 0.14, delay: 0.07 });
  },
  boxOffTarget() {
    tone({ freq: 392, duration: 0.08, type: 'sine', gain: 0.1, glideTo: 280 });
  },
  levelWin() {
    [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, duration: 0.16, type: 'sine', gain: 0.16, delay: i * 0.09 }));
  },
  jump() {
    tone({ freq: 300, duration: 0.12, type: 'sine', gain: 0.14, glideTo: 620 });
  },
  bounce() {
    tone({ freq: 220, duration: 0.06, type: 'triangle', gain: 0.1 });
  },
  ring() {
    tone({ freq: 660, duration: 0.09, type: 'sine', gain: 0.14, glideTo: 990 });
  },
  key() {
    tone({ freq: 500, duration: 0.08, type: 'square', gain: 0.12 });
    tone({ freq: 750, duration: 0.08, type: 'square', gain: 0.1, delay: 0.05 });
  },
  spring() {
    tone({ freq: 200, duration: 0.18, type: 'sawtooth', gain: 0.15, glideTo: 700 });
  },
  hurt() {
    tone({ freq: 260, duration: 0.18, type: 'sawtooth', gain: 0.16, glideTo: 60 });
    noiseBurst(0.12, 0.1, 0.01);
  },
  exit() {
    [392, 523, 659, 880].forEach((f, i) => tone({ freq: f, duration: 0.14, type: 'sine', gain: 0.15, delay: i * 0.08 }));
  },
  uiClick() {
    tone({ freq: 700, duration: 0.04, type: 'square', gain: 0.08 });
  },
};
