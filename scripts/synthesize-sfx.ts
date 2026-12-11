/**
 * Reproducible synthesizer for Cube4 Online's 7 generated SFX cues (.mp3).
 * Author: FlashTeens
 *
 * Generates standard 44.1 kHz, 128 kbps mono MP3 files into ./sfx/:
 *   _bf.mp3 - Wrong room password buzzer
 *   _d0.mp3 - 20-second Time's Up explosion
 *   _hr.mp3 - Player Wheel pointer-up release click
 *   _pl.mp3 - Another player forfeited
 *   _pn.mp3 - Another player won
 *   _pp.mp3 - Another player passed
 *   _ty.mp3 - Your turn gong / metallic chime
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
// Execute lame.min.js in an isolated VM context so its global lamejs constructor initializes cleanly
const lameBundlePath = require.resolve('lamejs/lame.min.js');
const lameBundleSrc = fs.readFileSync(lameBundlePath, 'utf-8');
const vmCtx: Record<string, unknown> = {
  Int8Array,
  Uint8Array,
  Int16Array,
  Uint16Array,
  Int32Array,
  Float32Array,
  ArrayBuffer,
  Math,
  console,
};
vmCtx.self = vmCtx;
vmCtx.window = vmCtx;
vm.runInNewContext(lameBundleSrc, vmCtx);
const lamejs = vmCtx.lamejs as {
  Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => {
    encodeBuffer(samples: Int16Array): Int8Array;
    flush(): Int8Array;
  };
};

const SAMPLE_RATE = 44100;
const BITRATE = 128;

// Deterministic PRNG for reproducible noise textures
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function encodeMonoMp3(samples: Float32Array): Buffer {
  // Normalize gently to prevent clipping while maintaining crisp loudness
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i] ?? 0);
    if (a > peak) peak = a;
  }
  const scale = peak > 0.92 ? 0.92 / peak : 1.0;

  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const v = clamp((samples[i] ?? 0) * scale, -1, 1);
    pcm[i] = Math.round(v * 32767);
  }

  const encoder = new lamejs.Mp3Encoder(1, SAMPLE_RATE, BITRATE);
  const chunks: Buffer[] = [];
  const blockSize = 1152;

  for (let i = 0; i < pcm.length; i += blockSize) {
    const slice = pcm.subarray(i, i + blockSize);
    const mp3buf = encoder.encodeBuffer(slice);
    if (mp3buf.length > 0) {
      chunks.push(Buffer.from(mp3buf));
    }
  }
  const endBuf = encoder.flush();
  if (endBuf.length > 0) {
    chunks.push(Buffer.from(endBuf));
  }
  return Buffer.concat(chunks);
}

/** _bf.mp3: Low descending 2-pulse buzzer for wrong room password (0.42s) */
function synthBF(): Float32Array {
  const duration = 0.42;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  let lp = 0;
  let phase1 = 0;
  let phase2 = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const inPulse1 = t < 0.16;
    const inPulse2 = t >= 0.20 && t < 0.40;
    let env = 0;
    if (inPulse1) {
      const u = t / 0.16;
      env = Math.min(1, u * 12) * Math.pow(1 - u, 0.4);
    } else if (inPulse2) {
      const u = (t - 0.20) / 0.20;
      env = Math.min(1, u * 12) * Math.pow(1 - u, 0.6);
    }
    const freq1 = inPulse1 ? 220 - 25 * (t / 0.16) : 175 - 30 * ((t - 0.20) / 0.20);
    const freq2 = freq1 * 0.94; // dissonant beating
    phase1 += (2 * Math.PI * freq1) / SAMPLE_RATE;
    phase2 += (2 * Math.PI * freq2) / SAMPLE_RATE;

    // Saw + square blend
    const saw = ((phase1 / Math.PI) % 2) - 1;
    const sq = Math.sin(phase2) >= 0 ? 1 : -1;
    const raw = (0.6 * saw + 0.4 * sq) * env * 0.7;

    // Gentle low-pass filter
    lp += 0.18 * (raw - lp);
    out[i] = lp;
  }
  return out;
}

/** _d0.mp3: Punchy Time's Up starburst explosion (0.85s) */
function synthD0(): Float32Array {
  const duration = 0.85;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const rand = createRng(40401);
  let lp = 0;
  let subPhase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const noise = rand() * 2 - 1;
    const noiseEnv = Math.exp(-t * 5.2) * (t < 0.01 ? t / 0.01 : 1);
    const cutoffAlpha = 0.35 * Math.exp(-t * 4.5) + 0.025;
    lp += cutoffAlpha * (noise * noiseEnv - lp);

    const subFreq = 135 * Math.exp(-t * 4.2) + 30;
    subPhase += (2 * Math.PI * subFreq) / SAMPLE_RATE;
    const sub = Math.sin(subPhase) * Math.exp(-t * 4.0) * 0.85;

    // Initial crack transient
    const crack = t < 0.025 ? (rand() * 2 - 1) * (1 - t / 0.025) * 0.7 : 0;
    out[i] = Math.tanh((lp * 1.6 + sub + crack) * 1.15) * 0.9;
  }
  return out;
}

/** _hr.mp3: Crisp Player Wheel release click (0.12s) */
function synthHR(): Float32Array {
  const duration = 0.12;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const rand = createRng(7712);
  let lp = 0;
  let prev = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t * 48) * (t < 0.002 ? t / 0.002 : 1);
    const pop = Math.sin(2 * Math.PI * (640 - 180 * Math.min(1, t * 20)) * t) * 0.65;
    const wood = Math.sin(2 * Math.PI * 1320 * t) * Math.exp(-t * 70) * 0.3;
    const nVal = (rand() * 2 - 1) * 0.35;
    // Simple bandpass on noise
    lp += 0.35 * (nVal - lp);
    const bp = lp - prev * 0.6;
    prev = lp;
    out[i] = (pop + wood + bp) * env * 0.85;
  }
  return out;
}

/** _pl.mp3: Subtle downward 3-note chime when another player forfeits (0.55s) */
function synthPL(): Float32Array {
  const duration = 0.55;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const notes = [
    { start: 0.0, freq: 329.63 },  // E4
    { start: 0.13, freq: 261.63 }, // C4
    { start: 0.26, freq: 220.0 },  // A3
  ];

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    let sum = 0;
    for (const note of notes) {
      if (t >= note.start) {
        const dt = t - note.start;
        const env = Math.min(1, dt / 0.008) * Math.exp(-dt * 7.5);
        const sine = Math.sin(2 * Math.PI * note.freq * dt);
        const tri = (2 / Math.PI) * Math.asin(Math.sin(2 * Math.PI * note.freq * dt));
        sum += (0.65 * sine + 0.35 * tri) * env * 0.45;
      }
    }
    out[i] = sum;
  }
  return out;
}

/** _pn.mp3: Bright upward celebratory arpeggio when another player wins (0.65s) */
function synthPN(): Float32Array {
  const duration = 0.65;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const notes = [
    { start: 0.0, freq: 523.25 },  // C5
    { start: 0.08, freq: 659.25 }, // E5
    { start: 0.16, freq: 783.99 }, // G5
    { start: 0.24, freq: 1046.5 }, // C6
  ];

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    let sum = 0;
    for (const note of notes) {
      if (t >= note.start) {
        const dt = t - note.start;
        const env = Math.min(1, dt / 0.006) * Math.exp(-dt * 5.8);
        const mod = Math.sin(2 * Math.PI * note.freq * 2 * dt) * 0.35 * Math.exp(-dt * 12);
        const carrier = Math.sin(2 * Math.PI * note.freq * dt + mod);
        const overtone = Math.sin(2 * Math.PI * note.freq * 2 * dt) * 0.2;
        sum += (carrier + overtone) * env * 0.34;
      }
    }
    out[i] = sum;
  }
  return out;
}

/** _pp.mp3: Airy swoosh + neutral wooden knock when another player passes (0.32s) */
function synthPP(): Float32Array {
  const duration = 0.32;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const rand = createRng(9931);
  let lp = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    // Swoosh envelope peaking around 0.09s
    const swooshEnv = Math.sin(Math.min(1, t / 0.24) * Math.PI) * Math.exp(-t * 4.5);
    const alpha = 0.05 + 0.22 * Math.sin(Math.min(1, t / 0.24) * Math.PI);
    lp += alpha * ((rand() * 2 - 1) - lp);

    // Gentle wooden tap at t=0.06s
    let tap = 0;
    if (t >= 0.06) {
      const dt = t - 0.06;
      tap =
        (Math.sin(2 * Math.PI * 330 * dt) * 0.7 + Math.sin(2 * Math.PI * 680 * dt) * 0.3) *
        Math.exp(-dt * 28) *
        0.55;
    }
    out[i] = lp * swooshEnv * 0.7 + tap;
  }
  return out;
}

/** _ty.mp3: Resonant turn-start gong / brass bell chime (1.15s) */
function synthTY(): Float32Array {
  const duration = 1.15;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const f0 = 293.66; // D4
  const partials = [
    { ratio: 1.0, amp: 0.55, decay: 2.4 },
    { ratio: 1.5, amp: 0.22, decay: 3.1 },
    { ratio: 2.0, amp: 0.32, decay: 3.6 },
    { ratio: 2.76, amp: 0.24, decay: 4.5 },
    { ratio: 4.07, amp: 0.14, decay: 6.2 },
    { ratio: 5.43, amp: 0.08, decay: 8.5 },
  ];
  const rand = createRng(5150);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const attack = Math.min(1, t / 0.005);
    // Subtle shimmer modulation
    const shimmer = 1 + 0.06 * Math.sin(2 * Math.PI * 6.5 * t);
    let tone = 0;
    for (const p of partials) {
      tone += Math.sin(2 * Math.PI * f0 * p.ratio * t) * p.amp * Math.exp(-t * p.decay);
    }
    // Soft mallet strike transient
    const strike = t < 0.018 ? (rand() * 2 - 1) * (1 - t / 0.018) * 0.28 : 0;
    // Fade-out tail cleanly over final 40ms
    const tail = t > duration - 0.04 ? Math.max(0, (duration - t) / 0.04) : 1;
    out[i] = Math.tanh((tone * shimmer + strike) * attack * 1.1) * 0.85 * tail;
  }
  return out;
}

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sfxDir = path.join(rootDir, 'sfx');
fs.mkdirSync(sfxDir, { recursive: true });

const targets: Array<{ filename: string; synth: () => Float32Array }> = [
  { filename: '_bf.mp3', synth: synthBF },
  { filename: '_d0.mp3', synth: synthD0 },
  { filename: '_hr.mp3', synth: synthHR },
  { filename: '_pl.mp3', synth: synthPL },
  { filename: '_pn.mp3', synth: synthPN },
  { filename: '_pp.mp3', synth: synthPP },
  { filename: '_ty.mp3', synth: synthTY },
];

for (const item of targets) {
  const pcm = item.synth();
  const mp3 = encodeMonoMp3(pcm);
  const outPath = path.join(sfxDir, item.filename);
  fs.writeFileSync(outPath, mp3);
  console.log(`Generated ${item.filename} (${mp3.length} bytes)`);
}
