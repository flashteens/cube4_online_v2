/**
 * Reproducible synthesizer for Cube4 Online's 7 generated SFX cues (.mp3).
 * Realizes the sound-design prompts documented in docs/client-spec.md §6.3.
 * Author: FlashTeens
 *
 * Generates standard 44.1 kHz, 128 kbps mono MP3 files into ./sfx/:
 *   _bf.mp3 - Arcade access-denied wrong-password double buzzer
 *   _d0.mp3 - Cartoon-arcade fiery Time's Up boom explosion
 *   _hr.mp3 - Tactile wooden turntable release click
 *   _pl.mp3 - Sympathetic descending muted-brass surrender cue
 *   _pn.mp3 - Festive game-show crowd cheer & applause burst
 *   _pp.mp3 - Punchy dry tabletop stamp / heavy wooden thud (other player Pass)
 *   _ty.mp3 - Dramatic bright orchestral crash-cymbal / brass gong splash (Your Turn!)
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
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

/** Simple 2-pole resonant bandpass biquad filter for realistic crowd formants & cymbal shimmer */
class BiquadBandpass {
  private b0: number;
  private b1: number;
  private b2: number;
  private a1: number;
  private a2: number;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(freqHz: number, q: number) {
    const w0 = (2 * Math.PI * freqHz) / SAMPLE_RATE;
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.b1 = 0;
    this.b2 = -alpha / a0;
    this.a1 = (-2 * Math.cos(w0)) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

function encodeMonoMp3(samples: Float32Array): Buffer {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i] ?? 0);
    if (a > peak) peak = a;
  }
  const scale = peak > 0.92 ? 0.92 / peak : peak > 0 ? Math.min(1.4, 0.9 / peak) : 1.0;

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
    if (mp3buf.length > 0) chunks.push(Buffer.from(mp3buf));
  }
  const endBuf = encoder.flush();
  if (endBuf.length > 0) chunks.push(Buffer.from(endBuf));
  return Buffer.concat(chunks);
}

/** _bf.mp3: Crisp arcade access-denied double-pulse low brassy buzzer (0.44s) */
function synthBF(): Float32Array {
  const duration = 0.44;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  let lp = 0;
  let phase1 = 0;
  let phase2 = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const in1 = t < 0.16;
    const in2 = t >= 0.21 && t < 0.42;
    let env = 0;
    if (in1) {
      const u = t / 0.16;
      env = Math.min(1, u * 14) * Math.pow(1 - u, 0.35);
    } else if (in2) {
      const u = (t - 0.21) / 0.21;
      env = Math.min(1, u * 14) * Math.pow(1 - u, 0.55);
    }
    const f1 = in1 ? 220 - 25 * (t / 0.16) : 175 - 30 * ((t - 0.21) / 0.21);
    const f2 = f1 * 0.935;
    phase1 += (2 * Math.PI * f1) / SAMPLE_RATE;
    phase2 += (2 * Math.PI * f2) / SAMPLE_RATE;

    const saw = ((phase1 / Math.PI) % 2) - 1;
    const sq = Math.sin(phase2) >= 0 ? 1 : -1;
    const raw = (0.58 * saw + 0.42 * sq) * env * 0.72;
    lp += 0.2 * (raw - lp);
    out[i] = lp;
  }
  return out;
}

/** _d0.mp3: Energetic cartoon-arcade fiery Time's Up boom explosion (0.95s) */
function synthD0(): Float32Array {
  const duration = 0.95;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const rand = createRng(40409);
  const sizzleBp = new BiquadBandpass(4200, 1.4);
  let lp = 0;
  let subPhase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const white = rand() * 2 - 1;
    const noiseEnv = Math.exp(-t * 4.4) * (t < 0.008 ? t / 0.008 : 1);
    const cutoff = 0.42 * Math.exp(-t * 4.2) + 0.02;
    lp += cutoff * (white * noiseEnv - lp);

    const subFreq = 150 * Math.exp(-t * 4.5) + 28;
    subPhase += (2 * Math.PI * subFreq) / SAMPLE_RATE;
    const sub = Math.sin(subPhase) * Math.exp(-t * 3.8) * 0.92;

    const crack = t < 0.028 ? (rand() * 2 - 1) * (1 - t / 0.028) * 0.85 : 0;
    const sizzle = sizzleBp.process(white) * Math.exp(-t * 3.2) * 0.32;
    const tail = t > duration - 0.05 ? Math.max(0, (duration - t) / 0.05) : 1;
    out[i] = Math.tanh((lp * 1.65 + sub + crack + sizzle) * 1.15) * 0.9 * tail;
  }
  return out;
}

/** _hr.mp3: Tactile wooden/mechanical turntable release click (0.11s) */
function synthHR(): Float32Array {
  const duration = 0.11;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const rand = createRng(7719);
  const bp = new BiquadBandpass(1800, 2.2);

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.exp(-t * 54) * (t < 0.0018 ? t / 0.0018 : 1);
    const pop = Math.sin(2 * Math.PI * (780 - 320 * Math.min(1, t * 28)) * t) * 0.7;
    const ping = Math.sin(2 * Math.PI * 1550 * t) * Math.exp(-t * 82) * 0.35;
    const click = bp.process(rand() * 2 - 1) * Math.exp(-t * 65) * 0.5;
    out[i] = (pop + ping + click) * env * 0.88;
  }
  return out;
}

/** _pl.mp3: Sympathetic descending muted-brass surrender cue (0.62s) */
function synthPL(): Float32Array {
  const duration = 0.62;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const notes = [
    { start: 0.0, freq: 329.63, bend: -4 },  // E4
    { start: 0.14, freq: 261.63, bend: -5 }, // C4
    { start: 0.28, freq: 220.0, bend: -22 }, // A3 gentle sigh slide
  ];
  let lp = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    let sum = 0;
    for (const note of notes) {
      if (t >= note.start) {
        const dt = t - note.start;
        const env = Math.min(1, dt / 0.012) * Math.exp(-dt * 6.5);
        const f = note.freq + note.bend * Math.min(1, dt * 3.5);
        const phase = 2 * Math.PI * f * dt;
        const tri = (2 / Math.PI) * Math.asin(Math.sin(phase));
        const brass = Math.sin(phase) * 0.55 + Math.sin(phase * 2) * 0.28 + tri * 0.35;
        sum += brass * env * 0.42;
      }
    }
    lp += 0.22 * (sum - lp);
    const tail = t > duration - 0.04 ? Math.max(0, (duration - t) / 0.04) : 1;
    out[i] = lp * tail;
  }
  return out;
}

/** _pn.mp3: Festive game-show crowd cheer & applause burst + celebratory shimmer (1.85s) */
function synthPN(): Float32Array {
  const duration = 1.85;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const rand = createRng(882026);

  // Pre-generate ~110 staggered organic hand claps across the burst
  const claps: Array<{ t0: number; amp: number; decay: number }> = [];
  for (let k = 0; k < 115; k++) {
    const t0 = 0.02 + Math.pow(rand(), 1.15) * 1.45;
    const crowdEnv = Math.min(1, t0 / 0.18) * (t0 > 0.95 ? Math.max(0.15, 1 - (t0 - 0.95) / 0.9) : 1);
    claps.push({
      t0,
      amp: (0.28 + rand() * 0.45) * crowdEnv,
      decay: 55 + rand() * 55,
    });
  }

  const clapBp1 = new BiquadBandpass(1350, 1.3);
  const clapBp2 = new BiquadBandpass(2450, 1.6);
  const cheerF1 = new BiquadBandpass(680, 3.2);
  const cheerF2 = new BiquadBandpass(1280, 3.5);
  const cheerF3 = new BiquadBandpass(2350, 4.0);

  const fanfareNotes = [
    { start: 0.0, freq: 523.25 },  // C5
    { start: 0.06, freq: 659.25 }, // E5
    { start: 0.12, freq: 783.99 }, // G5
    { start: 0.18, freq: 1046.5 }, // C6
  ];

  // Accumulate clap impulses
  const clapImpulse = new Float32Array(n);
  for (const c of claps) {
    const startIdx = Math.floor(c.t0 * SAMPLE_RATE);
    const len = Math.min(n - startIdx, Math.floor(0.06 * SAMPLE_RATE));
    for (let j = 0; j < len; j++) {
      const dt = j / SAMPLE_RATE;
      const noise = rand() * 2 - 1;
      clapImpulse[startIdx + j] = (clapImpulse[startIdx + j] ?? 0) + noise * Math.exp(-dt * c.decay) * c.amp;
    }
  }

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const white = rand() * 2 - 1;

    // Swelling cheering chorus envelope
    const cheerEnv =
      Math.min(1, t / 0.12) *
      (t < 0.85 ? 1.0 : Math.exp(-(t - 0.85) * 2.2));

    const cheer =
      (cheerF1.process(white) * 0.55 +
        cheerF2.process(white) * 0.45 +
        cheerF3.process(white) * 0.25) *
      cheerEnv *
      1.35;

    const clapRaw = clapImpulse[i] ?? 0;
    const applause = (clapBp1.process(clapRaw) * 0.7 + clapBp2.process(clapRaw) * 0.65) * 1.45;

    // Uplifting sparkle chord right at start
    let sparkle = 0;
    for (const note of fanfareNotes) {
      if (t >= note.start) {
        const dt = t - note.start;
        const env = Math.min(1, dt / 0.008) * Math.exp(-dt * 4.8);
        sparkle += (Math.sin(2 * Math.PI * note.freq * dt) + 0.35 * Math.sin(4 * Math.PI * note.freq * dt)) * env * 0.14;
      }
    }

    const tail = t > duration - 0.08 ? Math.max(0, (duration - t) / 0.08) : 1;
    out[i] = Math.tanh((cheer + applause + sparkle) * 1.1) * 0.88 * tail;
  }
  return out;
}

/** _pp.mp3: Punchy dry tabletop stamp / heavy wooden thud when another player passes (0.26s) */
function synthPP(): Float32Array {
  const duration = 0.26;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const rand = createRng(9944);
  const woodBp = new BiquadBandpass(920, 2.4);
  let bodyPhase = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const attack = t < 0.002 ? t / 0.002 : 1;

    // Decisive low-mid wooden stamp thump
    const bodyFreq = 68 + 125 * Math.exp(-t * 38);
    bodyPhase += (2 * Math.PI * bodyFreq) / SAMPLE_RATE;
    const thump = Math.sin(bodyPhase) * Math.exp(-t * 20) * 0.95;

    // Dry wood-block click transient
    const clickTone =
      (Math.sin(2 * Math.PI * 920 * t) * 0.55 + Math.sin(2 * Math.PI * 1480 * t) * 0.3) *
      Math.exp(-t * 68);
    const knockNoise = woodBp.process(rand() * 2 - 1) * Math.exp(-t * 52) * 0.65;

    const tail = t > duration - 0.03 ? Math.max(0, (duration - t) / 0.03) : 1;
    out[i] = Math.tanh((thump + clickTone * 0.65 + knockNoise) * attack * 1.35) * 0.9 * tail;
  }
  return out;
}

/** _ty.mp3: Warm, clear orchestral crash-cymbal / brass gong splash for YOUR TURN!! (1.25s) */
function synthTY(): Float32Array {
  const duration = 1.25;
  const n = Math.floor(SAMPLE_RATE * duration);
  const out = new Float32Array(n);
  const rand = createRng(51509);

  // Warm metallic cymbal oscillator bank (inharmonic ratios)
  const metalFreqs = [294.2, 441.8, 578.6, 792.4, 1068.5, 1396.2];
  // Silkier mid-high shimmer bands (avoids harsh 7–10 kHz hiss)
  const shimmerBp1 = new BiquadBandpass(2600, 1.2);
  const shimmerBp2 = new BiquadBandpass(4200, 1.5);
  const midClangBp = new BiquadBandpass(1650, 1.6);
  const strikeBp = new BiquadBandpass(1350, 1.3);

  let smoothWash = 0;

  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const attack = t < 0.008 ? t / 0.008 : 1;
    const white = rand() * 2 - 1;

    // 1. Softened metallic partials (blended sine/soft-clip instead of harsh square)
    let metal = 0;
    for (let k = 0; k < metalFreqs.length; k++) {
      const f = metalFreqs[k]!;
      metal += Math.tanh(Math.sin(2 * Math.PI * f * t) * 1.8) * (1 / metalFreqs.length);
    }
    const ring = metal * Math.sin(2 * Math.PI * 1980 * t);

    // 2. Smooth, warm cymbal shimmer wash (gentler white noise + low-pass polish)
    const crashEnv = Math.exp(-t * 2.7) * attack;
    const rawWash =
      (shimmerBp1.process(white * 0.65 + ring * 0.45) * 0.72 +
        shimmerBp2.process(white * 0.45) * 0.42 +
        midClangBp.process(ring + white * 0.25) * 0.52) *
      crashEnv;
    smoothWash += 0.34 * (rawWash - smoothWash);

    // 3. Prominent, warm brass gong / orchestral chime bloom
    const bloomEnv = Math.min(1, t / 0.018) * Math.exp(-t * 2.65);
    const gongBody =
      (Math.sin(2 * Math.PI * 220 * t) * 0.26 +
        Math.sin(2 * Math.PI * 293.66 * t) * 0.40 +
        Math.sin(2 * Math.PI * 440 * t) * 0.28 +
        Math.sin(2 * Math.PI * 587.33 * t) * 0.22 +
        Math.sin(2 * Math.PI * 880 * t) * 0.12) *
      bloomEnv;

    // 4. Warm filtered mallet strike (no raw white-noise spike)
    const hit = t < 0.028 ? strikeBp.process(white) * (1 - t / 0.028) * 0.32 : 0;

    const tail = t > duration - 0.07 ? Math.max(0, (duration - t) / 0.07) : 1;
    out[i] = Math.tanh((smoothWash * 0.68 + gongBody * 1.05 + hit) * 1.08) * 0.88 * tail;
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

const force = process.argv.includes('--force');

for (const item of targets) {
  const outPath = path.join(sfxDir, item.filename);
  if (!force && fs.existsSync(outPath)) {
    console.log(`Skipped ${item.filename} (already exists; pass --force to regenerate)`);
    continue;
  }
  const pcm = item.synth();
  const mp3 = encodeMonoMp3(pcm);
  fs.writeFileSync(outPath, mp3);
  console.log(`Generated ${item.filename} (${mp3.length} bytes)`);
}
