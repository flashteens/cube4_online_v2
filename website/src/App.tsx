import React, { useCallback, useEffect, useState } from 'react';
import type { HealthResponse } from '@cube4/shared';
import { AnimatedWildCard } from './components/AnimatedWildCard';
import { BgmHarmonyPlayer } from './components/BgmHarmonyPlayer';
import { RuleMatcherWidget } from './components/RuleMatcherWidget';
import { useI18n } from './i18n';

const PLAY_URL = (import.meta.env.VITE_PLAY_URL as string | undefined)?.trim() || './play/';
const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() || '';
const HEALTH_URL = RAW_API_BASE
  ? `${RAW_API_BASE.replace(/\/+$/, '')}/api/health`
  : './api/health';

export const App: React.FC = () => {
  const { locale, toggleLocale, t } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [healthState, setHealthState] = useState<'checking' | 'online' | 'offline'>('checking');
  const [healthData, setHealthData] = useState<HealthResponse | null>(null);
  const [openFaq, setOpenFaq] = useState<string | null>('q1');

  const checkHealth = useCallback(async () => {
    setHealthState('checking');
    try {
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 3500);
      const res = await fetch(HEALTH_URL, { signal: ctrl.signal });
      clearTimeout(timeout);
      if (!res.ok) throw new Error('bad status');
      const json = (await res.json()) as HealthResponse;
      if (json.status === 'ok') {
        setHealthData(json);
        setHealthState('online');
      } else {
        setHealthState('offline');
      }
    } catch {
      setHealthState('offline');
    }
  }, []);

  useEffect(() => {
    void checkHealth();
  }, [checkHealth]);

  const faqGroups = [
    {
      title: t('faq.catRules'),
      items: ['1', '2', '3', '4', '5'],
    },
    {
      title: t('faq.catOnline'),
      items: ['6', '7', '10'],
    },
    {
      title: t('faq.catOffline'),
      items: ['8', '9'],
    },
  ];

  return (
    <div id="top" className="min-h-screen bg-[#070B28] text-slate-100">
      {/* Sticky Navigation */}
      <nav className="sticky top-0 z-40 border-b border-indigo-400/20 bg-[#070B28]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <a href="#top" className="flex items-center gap-2.5 font-black text-lg tracking-wide">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-purple-600 text-slate-950 font-black">
              4³
            </span>
            <span className="bg-gradient-to-r from-cyan-300 to-purple-300 bg-clip-text text-transparent">
              Cube4 Online
            </span>
          </a>

          <div className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-200">
            <a href="#intro" className="hover:text-cyan-300 transition">
              {t('nav.intro')}
            </a>
            <a href="#rules" className="hover:text-cyan-300 transition">
              {t('nav.rules')}
            </a>
            <a href="#howtoplay" className="hover:text-cyan-300 transition">
              {t('nav.howtoplay')}
            </a>
            <a href="#music" className="hover:text-cyan-300 transition">
              {t('nav.music')}
            </a>
            <a href="#faq" className="hover:text-cyan-300 transition">
              {t('nav.faq')}
            </a>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLocale}
              className="rounded-full border border-indigo-400/40 bg-indigo-950/80 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-indigo-900 cursor-pointer"
            >
              {locale === 'zh-TW' ? 'EN' : '繁體中文'}
            </button>
            <a
              href={PLAY_URL}
              className="hidden sm:inline-block rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-4 py-1.5 text-sm font-black text-slate-950 shadow hover:brightness-110 transition"
            >
              {t('nav.playNow')}
            </a>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden rounded-lg border border-indigo-400/40 px-2.5 py-1.5 text-sm text-slate-200 cursor-pointer"
              aria-label="Menu"
            >
              ☰
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-indigo-400/20 bg-[#0A1038] px-4 py-3 flex flex-col gap-2 text-sm font-semibold">
            {(
              [
                ['#intro', t('nav.intro')],
                ['#rules', t('nav.rules')],
                ['#howtoplay', t('nav.howtoplay')],
                ['#music', t('nav.music')],
                ['#faq', t('nav.faq')],
              ] as const
            ).map(([href, label]) => (
              <a
                key={href}
                href={href}
                onClick={() => setMobileMenuOpen(false)}
                className="py-1.5 text-slate-200 hover:text-cyan-300"
              >
                {label}
              </a>
            ))}
            <a
              href={PLAY_URL}
              className="mt-1 rounded-xl bg-amber-400 py-2 text-center font-black text-slate-950"
            >
              {t('nav.playNow')}
            </a>
          </div>
        )}
      </nav>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-indigo-500/20 bg-[radial-gradient(ellipse_at_top,_rgba(79,70,229,0.42),_rgba(7,11,40,1)_70%)] px-4 py-16 sm:py-24">
        <div className="mx-auto max-w-5xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-4 py-1 text-xs sm:text-sm font-bold text-cyan-200 mb-6">
            <span>◆</span>
            <span>{t('hero.badge')}</span>
          </div>

          <h1 className="text-5xl sm:text-7xl font-black tracking-tight bg-gradient-to-r from-cyan-300 via-white to-purple-300 bg-clip-text text-transparent drop-shadow">
            Cube4 Online
          </h1>
          <p className="mt-2 text-base sm:text-lg font-bold text-indigo-300">
            {t('hero.subtitle')}
          </p>

          <p className="mx-auto mt-5 max-w-2xl text-lg sm:text-xl text-slate-200/95 leading-relaxed">
            {t('hero.tagline')}
          </p>

          {/* Primary CTAs */}
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <a
              href={PLAY_URL}
              className="rounded-full bg-gradient-to-r from-amber-400 via-orange-400 to-pink-500 px-8 py-4 text-lg font-black text-slate-950 shadow-xl shadow-orange-500/25 transition hover:scale-105"
            >
              ▶ {t('hero.playCta')}
            </a>
            <a
              href="#rules"
              className="rounded-full border-2 border-indigo-300/50 bg-indigo-950/60 px-7 py-4 text-lg font-bold text-white hover:bg-indigo-900/70 transition"
            >
              {t('hero.rulesCta')}
            </a>
          </div>

          {/* Live Server Status Pill */}
          <div className="mt-8 flex justify-center">
            <div className="inline-flex flex-wrap items-center gap-2.5 rounded-full border border-white/15 bg-slate-950/75 px-4 py-2 text-xs sm:text-sm">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  healthState === 'online'
                    ? 'bg-emerald-400 animate-pulse'
                    : healthState === 'checking'
                      ? 'bg-sky-400 animate-ping'
                      : 'bg-amber-400'
                }`}
              />
              <span className="font-semibold text-slate-200">
                {healthState === 'online' && healthData
                  ? t('hero.statusOnline', {
                      players: healthData.onlinePlayers,
                      waiting: healthData.waitingRooms,
                    })
                  : healthState === 'checking'
                    ? t('hero.statusChecking')
                    : t('hero.statusOffline')}
              </span>
              <button
                type="button"
                onClick={() => void checkHealth()}
                className="ml-1 rounded-full bg-white/10 hover:bg-white/20 px-2.5 py-0.5 text-xs font-bold text-cyan-200 cursor-pointer"
              >
                ↻ {t('hero.refreshStatus')}
              </button>
            </div>
          </div>

          {/* Showcase Card Fan */}
          <div className="mt-12 flex items-center justify-center gap-3 sm:gap-5">
            <img
              src="./assets/cards/R-O-1.png"
              alt="Red Circle 1"
              className="w-20 sm:w-28 -rotate-12 rounded-xl shadow-2xl border border-white/20 transition hover:-translate-y-2"
            />
            <img
              src="./assets/cards/Y-S-2.png"
              alt="Yellow Square 2"
              className="w-20 sm:w-28 -rotate-4 rounded-xl shadow-2xl border border-white/20 transition hover:-translate-y-2"
            />
            <AnimatedWildCard
              alt="WILD Card"
              className="w-24 sm:w-32 z-10 border-2 border-amber-300/80 transition hover:-translate-y-2"
            />
            <img
              src="./assets/cards/G-D-3.png"
              alt="Green Diamond 3"
              className="w-20 sm:w-28 rotate-4 rounded-xl shadow-2xl border border-white/20 transition hover:-translate-y-2"
            />
            <img
              src="./assets/cards/B-X-4.png"
              alt="Blue Empty 4"
              className="w-20 sm:w-28 rotate-12 rounded-xl shadow-2xl border border-white/20 transition hover:-translate-y-2"
            />
          </div>
        </div>
      </section>

      {/* Main Content Container */}
      <main className="mx-auto max-w-5xl px-4 py-14 space-y-24">
        {/* Section: Intro & Features */}
        <section id="intro" className="scroll-mt-20">
          <h2 className="text-3xl sm:text-4xl font-black text-center text-white">
            {t('intro.heading')}
          </h2>
          <div className="mx-auto mt-5 max-w-3xl space-y-4 text-base sm:text-lg text-slate-300 leading-relaxed text-center">
            <p>{t('intro.p1')}</p>
            <p>{t('intro.p2')}</p>
          </div>

          <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              ['🔥', t('intro.feat1Title'), t('intro.feat1Desc')],
              ['🌐', t('intro.feat2Title'), t('intro.feat2Desc')],
              ['🎡', t('intro.feat3Title'), t('intro.feat3Desc')],
              ['🎵', t('intro.feat4Title'), t('intro.feat4Desc')],
            ].map(([icon, title, desc]) => (
              <div
                key={title}
                className="rounded-2xl border border-indigo-400/25 bg-indigo-950/40 p-5 shadow-lg"
              >
                <div className="text-3xl mb-3">{icon}</div>
                <h3 className="text-base font-extrabold text-cyan-200">{title}</h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Section: Rules & Interactive Matcher */}
        <section id="rules" className="scroll-mt-20">
          <h2 className="text-3xl sm:text-4xl font-black text-center text-white">
            {t('rules.heading')}
          </h2>

          <div className="mt-8 rounded-3xl border border-indigo-400/25 bg-[#0D1340] p-6 sm:p-8">
            <h3 className="text-xl sm:text-2xl font-black text-amber-300">{t('rules.whyTitle')}</h3>
            <p className="mt-3 text-slate-200 leading-relaxed">{t('rules.whyDesc')}</p>

            <ul className="mt-4 space-y-2 text-sm sm:text-base font-semibold text-cyan-100">
              <li>• {t('rules.dimColor')}</li>
              <li>• {t('rules.dimShape')}</li>
              <li>• {t('rules.dimNumber')}</li>
            </ul>
            <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed">
              {t('rules.wildDesc')}
            </p>

            <div className="mt-7 grid grid-cols-3 gap-4 max-w-xl mx-auto text-center">
              <figure>
                <img
                  src="./assets/cards/B-D-2.png"
                  alt={t('rules.cardCap1')}
                  className="mx-auto w-28 sm:w-36 rounded-xl shadow-xl border border-white/20"
                />
                <figcaption className="mt-2 text-xs sm:text-sm font-bold text-slate-200">
                  {t('rules.cardCap1')}
                </figcaption>
              </figure>
              <figure>
                <img
                  src="./assets/cards/G-X-4.png"
                  alt={t('rules.cardCap2')}
                  className="mx-auto w-28 sm:w-36 rounded-xl shadow-xl border border-white/20"
                />
                <figcaption className="mt-2 text-xs sm:text-sm font-bold text-slate-200">
                  {t('rules.cardCap2')}
                </figcaption>
              </figure>
              <figure>
                <AnimatedWildCard
                  alt={t('rules.cardCap3')}
                  className="mx-auto w-28 sm:w-36 border border-amber-300/60"
                />
                <figcaption className="mt-2 text-xs sm:text-sm font-bold text-amber-200">
                  {t('rules.cardCap3')}
                </figcaption>
              </figure>
            </div>
          </div>

          {/* Interactive Rule Matcher */}
          <RuleMatcherWidget />

          {/* Match Flow */}
          <div className="mt-10 rounded-3xl border border-emerald-400/25 bg-emerald-950/25 p-6 sm:p-8">
            <h3 className="text-xl sm:text-2xl font-black text-emerald-300 mb-4">
              {t('flow.title')}
            </h3>
            <ol className="space-y-3 text-sm sm:text-base text-slate-200 leading-relaxed list-decimal list-inside">
              <li>{t('flow.step1')}</li>
              <li>{t('flow.step2')}</li>
              <li>{t('flow.step3')}</li>
              <li>{t('flow.step4')}</li>
              <li>{t('flow.step5')}</li>
            </ol>
          </div>
        </section>

        {/* Section: How to Play */}
        <section id="howtoplay" className="scroll-mt-20">
          <h2 className="text-3xl sm:text-4xl font-black text-center text-white mb-8">
            {t('guide.heading')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[
              [t('guide.card1Title'), t('guide.card1Desc')],
              [t('guide.card2Title'), t('guide.card2Desc')],
              [t('guide.card3Title'), t('guide.card3Desc')],
              [t('guide.card4Title'), t('guide.card4Desc')],
            ].map(([title, desc]) => (
              <div
                key={title}
                className="rounded-2xl border border-sky-400/25 bg-slate-900/75 p-6 shadow-lg"
              >
                <h3 className="text-lg font-extrabold text-amber-300">{title}</h3>
                <p className="mt-2 text-sm sm:text-base text-slate-300 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Section: Original Music Showcase */}
        <section id="music" className="scroll-mt-20">
          <h2 className="text-3xl sm:text-4xl font-black text-center text-white">
            {t('music.heading')}
          </h2>
          <p className="mx-auto mt-4 mb-8 max-w-2xl text-center text-sm sm:text-base text-slate-300 leading-relaxed">
            {t('music.desc')}
          </p>
          <BgmHarmonyPlayer />
        </section>

        {/* Section: FAQ Accordion */}
        <section id="faq" className="scroll-mt-20">
          <h2 className="text-3xl sm:text-4xl font-black text-center text-white mb-10">
            {t('faq.heading')}
          </h2>

          <div className="space-y-8">
            {faqGroups.map((group) => (
              <div key={group.title}>
                <h3 className="text-lg font-black text-cyan-300 mb-3">{group.title}</h3>
                <div className="space-y-2.5">
                  {group.items.map((num) => {
                    const key = `q${num}`;
                    const isOpen = openFaq === key;
                    return (
                      <div
                        key={key}
                        className="rounded-2xl border border-indigo-400/25 bg-slate-900/75 overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => setOpenFaq(isOpen ? null : key)}
                          className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-bold text-slate-100 hover:bg-indigo-950/60 cursor-pointer"
                        >
                          <span className="text-sm sm:text-base">{t(`faq.q${num}`)}</span>
                          <span className="text-cyan-300 text-lg shrink-0">
                            {isOpen ? '−' : '+'}
                          </span>
                        </button>
                        {isOpen && (
                          <div className="border-t border-white/10 px-5 py-4 text-sm sm:text-base text-slate-300 leading-relaxed">
                            {t(`faq.a${num}`)}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-indigo-500/25 bg-[#04071D] px-4 py-10 text-center text-sm text-slate-400">
        <div className="mx-auto max-w-5xl flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-left">
            <div className="font-black text-slate-200">{t('footer.credit')}</div>
            <div className="text-xs mt-1">{t('footer.license')}</div>
          </div>
          <a
            href={PLAY_URL}
            className="rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-6 py-2.5 text-sm font-black text-slate-950 shadow hover:brightness-110"
          >
            ▶ {t('footer.play')}
          </a>
        </div>
      </footer>
    </div>
  );
};
