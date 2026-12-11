import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';

type MixMode = 'intro' | 'whole' | 'harmony';

export const BgmHarmonyPlayer: React.FC = () => {
  const { t } = useI18n();
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [mixMode, setMixMode] = useState<MixMode>('harmony');

  const ctxRef = useRef<AudioContext | null>(null);
  const initGainRef = useRef<GainNode | null>(null);
  const wholeGainRef = useRef<GainNode | null>(null);
  const sourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const buffersRef = useRef<{ init: AudioBuffer; whole: AudioBuffer } | null>(null);
  const cycleTokenRef = useRef(0);

  const applyGains = (mode: MixMode) => {
    const ctx = ctxRef.current;
    const g1 = initGainRef.current;
    const g2 = wholeGainRef.current;
    if (!ctx || !g1 || !g2) return;
    const now = ctx.currentTime;
    const t1 = mode === 'whole' ? 0 : 0.65;
    const t2 = mode === 'intro' ? 0 : 0.65;
    g1.gain.cancelScheduledValues(now);
    g2.gain.cancelScheduledValues(now);
    g1.gain.setValueAtTime(g1.gain.value, now);
    g2.gain.setValueAtTime(g2.gain.value, now);
    g1.gain.linearRampToValueAtTime(t1, now + 0.25);
    g2.gain.linearRampToValueAtTime(t2, now + 0.25);
  };

  const stopPlayback = () => {
    cycleTokenRef.current += 1;
    for (const s of sourcesRef.current) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        // ignore
      }
    }
    sourcesRef.current = [];
    setPlaying(false);
  };

  const launchSynchronizedPair = (mode: MixMode) => {
    const ctx = ctxRef.current;
    const bufs = buffersRef.current;
    const g1 = initGainRef.current;
    const g2 = wholeGainRef.current;
    if (!ctx || !bufs || !g1 || !g2) return;

    const token = ++cycleTokenRef.current;
    let endedCount = 0;
    const onEnded = () => {
      if (cycleTokenRef.current !== token) return;
      endedCount += 1;
      if (endedCount === 2) {
        launchSynchronizedPair(mode);
      }
    };

    const s1 = ctx.createBufferSource();
    const s2 = ctx.createBufferSource();
    s1.buffer = bufs.init;
    s2.buffer = bufs.whole;
    s1.loop = false;
    s2.loop = false;
    s1.connect(g1);
    s2.connect(g2);
    s1.onended = onEnded;
    s2.onended = onEnded;

    const startAt = ctx.currentTime + 0.04;
    g1.gain.setValueAtTime(mode === 'whole' ? 0 : 0.65, startAt);
    g2.gain.setValueAtTime(mode === 'intro' ? 0 : 0.65, startAt);
    s1.start(startAt);
    s2.start(startAt);
    sourcesRef.current = [s1, s2];
  };

  useEffect(() => {
    return () => {
      stopPlayback();
      void ctxRef.current?.close();
    };
  }, []);

  const togglePlay = async () => {
    if (playing) {
      stopPlayback();
      return;
    }

    setLoading(true);
    try {
      if (!ctxRef.current) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        ctxRef.current = ctx;
        const g1 = ctx.createGain();
        const g2 = ctx.createGain();
        g1.connect(ctx.destination);
        g2.connect(ctx.destination);
        initGainRef.current = g1;
        wholeGainRef.current = g2;
      }

      const ctx = ctxRef.current;
      if (ctx.state === 'suspended') await ctx.resume();

      if (!buffersRef.current) {
        const [r1, r2] = await Promise.all([
          fetch('./assets/bgm/cube4_intro_bgm.mp3').then((r) => r.arrayBuffer()),
          fetch('./assets/bgm/cube4_bgm.mp3').then((r) => r.arrayBuffer()),
        ]);
        const [b1, b2] = await Promise.all([ctx.decodeAudioData(r1), ctx.decodeAudioData(r2)]);
        buffersRef.current = { init: b1, whole: b2 };
      }

      launchSynchronizedPair(mixMode);
      setPlaying(true);
    } finally {
      setLoading(false);
    }
  };

  const changeMode = (mode: MixMode) => {
    setMixMode(mode);
    if (playing) applyGains(mode);
  };

  return (
    <div className="rounded-3xl border border-purple-400/35 bg-gradient-to-br from-indigo-950/90 via-purple-950/70 to-slate-900/90 p-6 shadow-2xl">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['intro', t('music.modeIntro')],
              ['whole', t('music.modeWhole')],
              ['harmony', t('music.modeHarmony')],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => changeMode(key)}
              className={`rounded-full px-4 py-2 text-xs sm:text-sm font-bold border transition cursor-pointer ${
                mixMode === key
                  ? 'bg-cyan-400 border-white text-slate-950 shadow'
                  : 'bg-slate-900/70 border-indigo-400/40 text-indigo-100 hover:bg-slate-800'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={() => void togglePlay()}
          className={`rounded-full px-6 py-2.5 text-sm font-black transition cursor-pointer shadow-lg ${
            playing
              ? 'bg-rose-500 hover:bg-rose-400 text-white'
              : 'bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-110 text-slate-950'
          }`}
        >
          {loading ? '...' : playing ? `⏹ ${t('music.stop')}` : `▶ ${t('music.play')}`}
        </button>
      </div>

      <div className="mt-5 flex flex-wrap gap-3 pt-4 border-t border-white/10 text-sm">
        <a
          href="./assets/bgm/cube4_intro_bgm.mp3"
          download="cube4_intro_bgm.mp3"
          className="rounded-xl border border-cyan-400/40 bg-slate-900/80 hover:bg-slate-800 px-4 py-2 font-semibold text-cyan-200"
        >
          ⬇ {t('music.dlIntro')}
        </a>
        <a
          href="./assets/bgm/cube4_bgm.mp3"
          download="cube4_bgm.mp3"
          className="rounded-xl border border-purple-400/40 bg-slate-900/80 hover:bg-slate-800 px-4 py-2 font-semibold text-purple-200"
        >
          ⬇ {t('music.dlWhole')}
        </a>
      </div>
    </div>
  );
};
