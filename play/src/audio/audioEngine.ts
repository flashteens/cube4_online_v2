/**
 * Cube4 Online — Web Audio Engine
 * Handles sample-accurate dual-layer synchronized BGM + all 38 .mp3 SFX cues.
 * Author: FlashTeens
 */

export type BgmStage = 'title' | 'lobby' | 'playing' | 'paused';

export type SfxCode =
  | 'BF' | 'D0' | 'D1' | 'D2' | 'D3' | 'DF' | 'DT'
  | 'EA' | 'EJ' | 'EL' | 'EM'
  | 'HD' | 'HP' | 'HR'
  | 'KB' | 'KG' | 'KP' | 'KW'
  | 'PC' | 'PK' | 'PL' | 'PN' | 'PP' | 'PS'
  | 'RI' | 'SP' | 'SY' | 'TC' | 'TY'
  | 'WA' | 'WC' | 'YC' | 'YI' | 'YK' | 'YL' | 'YN' | 'YP' | 'YS';

const SFX_FILES: Record<SfxCode, string> = {
  BF: '_bf.mp3',
  D0: '_d0.mp3',
  D1: '_d1.mp3',
  D2: '_d2.mp3',
  D3: '_d3.mp3',
  DF: '_df.mp3',
  DT: '_dt.mp3',
  EA: '_ea.mp3',
  EJ: '_ej.mp3',
  EL: '_el.mp3',
  EM: '_em.mp3',
  HD: '_hd_hit_low.mp3',
  HP: '_hp_hit_med.mp3',
  HR: '_hr.mp3',
  KB: '_kb.mp3',
  KG: '_kg.mp3',
  KP: '_kp.mp3',
  KW: '_kw.mp3',
  PC: '_pc.mp3',
  PK: '_pk.mp3',
  PL: '_pl.mp3',
  PN: '_pn.mp3',
  PP: '_pp.mp3',
  PS: '_ps.mp3',
  RI: '_ri.mp3',
  SP: '_sp.mp3',
  SY: '_sy.mp3',
  TC: '_tc.mp3',
  TY: '_ty.mp3',
  WA: '_wa.mp3',
  WC: '_wc.mp3',
  YC: '_yc.mp3',
  YI: '_yi.mp3',
  YK: '_yk.mp3',
  YL: '_yl.mp3',
  YN: '_yn.mp3',
  YP: '_yp.mp3',
  YS: '_ys.mp3',
};

const BGM_MUTE_KEY = 'cube4.audio.bgmMuted';
const SFX_MUTE_KEY = 'cube4.audio.sfxMuted';

function readBool(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

class Cube4AudioEngine {
  private ctx: AudioContext | null = null;
  private bgmMaster: GainNode | null = null;
  private sfxMaster: GainNode | null = null;
  private initGain: GainNode | null = null;
  private wholeGain: GainNode | null = null;
  private initBuf: AudioBuffer | null = null;
  private wholeBuf: AudioBuffer | null = null;
  private bgmCycleToken = 0;
  private bgmStarted = false;
  private bgmLoading = false;
  private currentStage: BgmStage = 'title';

  private sfxBuffers = new Map<SfxCode, AudioBuffer>();
  private sfxPending = new Map<SfxCode, Promise<AudioBuffer | null>>();
  private activeTurnGong: AudioBufferSourceNode | null = null;

  private bgmMuted = readBool(BGM_MUTE_KEY);
  private sfxMuted = readBool(SFX_MUTE_KEY);
  private listeners = new Set<() => void>();

  isBgmMuted(): boolean {
    return this.bgmMuted;
  }

  isSfxMuted(): boolean {
    return this.sfxMuted;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.bgmMaster = this.ctx.createGain();
      this.bgmMaster.gain.value = this.bgmMuted ? 0 : 0.45;
      this.bgmMaster.connect(this.ctx.destination);

      this.sfxMaster = this.ctx.createGain();
      this.sfxMaster.gain.value = this.sfxMuted ? 0 : 0.85;
      this.sfxMaster.connect(this.ctx.destination);

      this.initGain = this.ctx.createGain();
      this.wholeGain = this.ctx.createGain();
      this.initGain.connect(this.bgmMaster);
      this.wholeGain.connect(this.bgmMaster);
      this.applyStageGains(0);
    }
    return this.ctx;
  }

  /** Must be called on first user pointer/keyboard gesture to satisfy browser autoplay policy. */
  unlock(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    if (!this.bgmStarted && !this.bgmLoading) {
      void this.startDualLayerBgm();
    }
    // Warm up most frequent SFX in the background
    void this.preloadSfx(['KB', 'KG', 'KW', 'YK', 'YS', 'YC', 'YI', 'TY', 'HD', 'HP', 'HR']);
  }

  private async fetchAudioBuffer(url: string): Promise<AudioBuffer | null> {
    const ctx = this.ensureContext();
    if (!ctx) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      return await ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private async startDualLayerBgm(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx || !this.initGain || !this.wholeGain) return;
    this.bgmLoading = true;
    try {
      const [initBuf, wholeBuf] = await Promise.all([
        this.fetchAudioBuffer('./assets/bgm/cube4_intro_bgm.mp3'),
        this.fetchAudioBuffer('./assets/bgm/cube4_bgm.mp3'),
      ]);
      if (!initBuf || !wholeBuf || this.bgmStarted) return;

      this.initBuf = initBuf;
      this.wholeBuf = wholeBuf;
      this.bgmStarted = true;
      this.startSynchronizedBgmCycle();
      this.applyStageGains(0.25);
    } finally {
      this.bgmLoading = false;
    }
  }

  /**
   * Starts both BGM tracks as one-shot sources at the exact same AudioContext timestamp
   * and waits until BOTH tracks finish playing before restarting them together from t = 0.
   * Eliminates loop-boundary drift caused by minor MP3 duration differences.
   */
  private startSynchronizedBgmCycle(): void {
    const ctx = this.ctx;
    if (!ctx || !this.initGain || !this.wholeGain || !this.initBuf || !this.wholeBuf) return;

    const cycleToken = ++this.bgmCycleToken;
    let endedCount = 0;
    const onTrackEnded = () => {
      if (cycleToken !== this.bgmCycleToken) return;
      endedCount += 1;
      if (endedCount === 2) {
        this.startSynchronizedBgmCycle();
      }
    };

    const startAt = ctx.currentTime + 0.04;
    const initSrc = ctx.createBufferSource();
    initSrc.buffer = this.initBuf;
    initSrc.loop = false;
    initSrc.connect(this.initGain);
    initSrc.onended = onTrackEnded;

    const wholeSrc = ctx.createBufferSource();
    wholeSrc.buffer = this.wholeBuf;
    wholeSrc.loop = false;
    wholeSrc.connect(this.wholeGain);
    wholeSrc.onended = onTrackEnded;

    initSrc.start(startAt);
    wholeSrc.start(startAt);
  }

  setBgmStage(stage: BgmStage): void {
    this.currentStage = stage;
    this.applyStageGains(0.35);
  }

  private applyStageGains(rampSec: number): void {
    if (!this.ctx || !this.initGain || !this.wholeGain) return;
    const now = this.ctx.currentTime;
    let initTarget = 1.0;
    let wholeTarget = 0.0;

    switch (this.currentStage) {
      case 'title':
        initTarget = 1.0;
        wholeTarget = 0.0;
        break;
      case 'lobby':
        initTarget = 0.0;
        wholeTarget = 1.0;
        break;
      case 'playing':
        initTarget = 1.0;
        wholeTarget = 1.0;
        break;
      case 'paused':
        initTarget = 0.35;
        wholeTarget = 0.35;
        break;
    }

    this.initGain.gain.cancelScheduledValues(now);
    this.wholeGain.gain.cancelScheduledValues(now);
    if (rampSec <= 0) {
      this.initGain.gain.setValueAtTime(initTarget, now);
      this.wholeGain.gain.setValueAtTime(wholeTarget, now);
    } else {
      this.initGain.gain.setValueAtTime(this.initGain.gain.value, now);
      this.wholeGain.gain.setValueAtTime(this.wholeGain.gain.value, now);
      this.initGain.gain.linearRampToValueAtTime(initTarget, now + rampSec);
      this.wholeGain.gain.linearRampToValueAtTime(wholeTarget, now + rampSec);
    }
  }

  toggleBgmMute(): void {
    this.bgmMuted = !this.bgmMuted;
    try {
      localStorage.setItem(BGM_MUTE_KEY, String(this.bgmMuted));
    } catch {
      // ignore
    }
    if (this.ctx && this.bgmMaster) {
      this.bgmMaster.gain.setTargetAtTime(this.bgmMuted ? 0 : 0.45, this.ctx.currentTime, 0.03);
    }
    this.emit();
  }

  toggleSfxMute(): void {
    this.sfxMuted = !this.sfxMuted;
    try {
      localStorage.setItem(SFX_MUTE_KEY, String(this.sfxMuted));
    } catch {
      // ignore
    }
    if (this.ctx && this.sfxMaster) {
      this.sfxMaster.gain.setTargetAtTime(this.sfxMuted ? 0 : 0.85, this.ctx.currentTime, 0.02);
    }
    if (this.sfxMuted) {
      this.stopTurnGong();
    }
    this.emit();
  }

  async preloadSfx(codes: readonly SfxCode[]): Promise<void> {
    await Promise.all(codes.map((c) => this.loadSfxBuffer(c)));
  }

  private loadSfxBuffer(code: SfxCode): Promise<AudioBuffer | null> {
    const cached = this.sfxBuffers.get(code);
    if (cached) return Promise.resolve(cached);

    const inflight = this.sfxPending.get(code);
    if (inflight) return inflight;

    const promise = this.fetchAudioBuffer(`./assets/sfx/${SFX_FILES[code]}`).then((buf) => {
      this.sfxPending.delete(code);
      if (buf) this.sfxBuffers.set(code, buf);
      return buf;
    });
    this.sfxPending.set(code, promise);
    return promise;
  }

  playSfx(code: SfxCode, volume = 1.0): void {
    if (this.sfxMuted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.sfxMaster) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const playBuf = (buf: AudioBuffer) => {
      if (this.sfxMuted || !this.ctx || !this.sfxMaster) return;
      if (code === 'TY') {
        this.stopTurnGong();
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const gain = this.ctx.createGain();
      gain.gain.value = volume;
      src.connect(gain);
      gain.connect(this.sfxMaster);
      if (code === 'TY') {
        this.activeTurnGong = src;
        src.onended = () => {
          if (this.activeTurnGong === src) {
            this.activeTurnGong = null;
          }
        };
      }
      src.start();
    };

    const cached = this.sfxBuffers.get(code);
    if (cached) {
      playBuf(cached);
    } else {
      void this.loadSfxBuffer(code).then((buf) => {
        if (buf) playBuf(buf);
      });
    }
  }

  /** Immediately silences the turn-start gong (TY) when the player plays a card right away. */
  stopTurnGong(): void {
    if (this.activeTurnGong) {
      try {
        this.activeTurnGong.stop();
      } catch {
        // ignore if already stopped
      }
      this.activeTurnGong = null;
    }
  }
}

export const audioEngine = new Cube4AudioEngine();
