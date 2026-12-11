import React, { useState } from 'react';
import {
  CARD_COLORS,
  CARD_NUMBERS,
  CARD_SHAPES,
  cardCodeToFilename,
  encodeRegularCardByName,
  getCardRelation,
  getCommonCounts,
  type CardColor,
  type CardNumber,
  type CardShape,
} from '@cube4/shared';
import { useI18n } from '../i18n';

interface CardSpec {
  color: CardColor;
  shape: CardShape;
  number: CardNumber;
}

const COLOR_DOT: Record<CardColor, string> = {
  red: 'bg-red-500',
  yellow: 'bg-amber-400',
  green: 'bg-emerald-500',
  blue: 'bg-blue-500',
};

const SHAPE_SYMBOL: Record<CardShape, string> = {
  circle: '○',
  square: '□',
  diamond: '◇',
  empty: '╳',
};

export const RuleMatcherWidget: React.FC = () => {
  const { t } = useI18n();
  const [tableCard, setTableCard] = useState<CardSpec>({
    color: 'red',
    shape: 'circle',
    number: 2,
  });
  const [yourCard, setYourCard] = useState<CardSpec>({
    color: 'green',
    shape: 'circle',
    number: 2,
  });

  const codeA = encodeRegularCardByName(tableCard.color, tableCard.shape, tableCard.number);
  const codeB = encodeRegularCardByName(yourCard.color, yourCard.shape, yourCard.number);
  const common = getCommonCounts(codeA, codeB);
  const relation = getCardRelation(codeA, codeB);

  const sameColor = tableCard.color === yourCard.color;
  const sameShape = tableCard.shape === yourCard.shape;
  const sameNumber = tableCard.number === yourCard.number;

  const badgeStyle =
    relation === 'cut'
      ? 'border-amber-300 bg-amber-400/15 text-amber-200'
      : relation === 'match'
        ? 'border-sky-400 bg-sky-500/15 text-sky-100'
        : relation === 'half_match'
          ? 'border-orange-400 bg-orange-500/15 text-orange-100'
          : 'border-rose-400 bg-rose-500/15 text-rose-100';

  const resultTitle =
    relation === 'cut'
      ? t('matcher.resCutTitle')
      : relation === 'match'
        ? t('matcher.resMatchTitle')
        : relation === 'half_match'
          ? t('matcher.resHalfTitle')
          : t('matcher.resNoneTitle');

  const resultDesc =
    relation === 'cut'
      ? t('matcher.resCutDesc')
      : relation === 'match'
        ? t('matcher.resMatchDesc')
        : relation === 'half_match'
          ? t('matcher.resHalfDesc')
          : t('matcher.resNoneDesc');

  const renderCardPicker = (
    label: string,
    spec: CardSpec,
    setSpec: React.Dispatch<React.SetStateAction<CardSpec>>,
    code: number,
  ) => (
    <div className="flex flex-col items-center rounded-2xl border border-indigo-400/25 bg-slate-900/70 p-4">
      <div className="text-xs font-bold uppercase tracking-wider text-cyan-300 mb-3">{label}</div>
      <img
        src={`./assets/cards/${cardCodeToFilename(code)}`}
        alt={`${spec.color} ${spec.shape} ${spec.number}`}
        className="w-28 sm:w-32 rounded-xl shadow-lg border border-white/20 mb-4"
      />

      {/* Color Row */}
      <div className="flex gap-2 mb-2">
        {CARD_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setSpec((prev) => ({ ...prev, color: c }))}
            title={t(`color.${c}`)}
            className={`h-7 w-7 rounded-full border-2 transition cursor-pointer ${COLOR_DOT[c]} ${
              spec.color === c ? 'border-white scale-110 ring-2 ring-white/50' : 'border-transparent opacity-60 hover:opacity-100'
            }`}
          />
        ))}
      </div>

      {/* Shape Row */}
      <div className="flex gap-1.5 mb-2">
        {CARD_SHAPES.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setSpec((prev) => ({ ...prev, shape: s }))}
            className={`rounded-lg px-2.5 py-1 text-sm font-bold border transition cursor-pointer ${
              spec.shape === s
                ? 'bg-indigo-500 border-cyan-300 text-white'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {SHAPE_SYMBOL[s]}
          </button>
        ))}
      </div>

      {/* Number Row */}
      <div className="flex gap-1.5">
        {CARD_NUMBERS.map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setSpec((prev) => ({ ...prev, number: n }))}
            className={`rounded-lg px-3 py-1 text-sm font-black border transition cursor-pointer ${
              spec.number === n
                ? 'bg-cyan-400 border-white text-slate-950'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
            }`}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="mt-10 rounded-3xl border border-cyan-400/30 bg-indigo-950/50 p-5 sm:p-7 shadow-2xl">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
        <h3 className="text-lg sm:text-xl font-black text-amber-300">{t('matcher.title')}</h3>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => {
              setTableCard({ color: 'blue', shape: 'diamond', number: 2 });
              setYourCard({ color: 'blue', shape: 'diamond', number: 2 });
            }}
            className="rounded-full bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/50 px-3 py-1 text-xs font-bold text-amber-200 cursor-pointer"
          >
            {t('matcher.presetCut')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTableCard({ color: 'red', shape: 'circle', number: 2 });
              setYourCard({ color: 'green', shape: 'circle', number: 2 });
            }}
            className="rounded-full bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/50 px-3 py-1 text-xs font-bold text-sky-200 cursor-pointer"
          >
            {t('matcher.presetMatch')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTableCard({ color: 'yellow', shape: 'square', number: 3 });
              setYourCard({ color: 'yellow', shape: 'diamond', number: 1 });
            }}
            className="rounded-full bg-orange-400/20 hover:bg-orange-400/30 border border-orange-300/50 px-3 py-1 text-xs font-bold text-orange-200 cursor-pointer"
          >
            {t('matcher.presetHalf')}
          </button>
          <button
            type="button"
            onClick={() => {
              setTableCard({ color: 'red', shape: 'circle', number: 1 });
              setYourCard({ color: 'blue', shape: 'empty', number: 4 });
            }}
            className="rounded-full bg-rose-400/20 hover:bg-rose-400/30 border border-rose-300/50 px-3 py-1 text-xs font-bold text-rose-200 cursor-pointer"
          >
            {t('matcher.presetNone')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {renderCardPicker(t('matcher.tableLabel'), tableCard, setTableCard, codeA)}
        {renderCardPicker(t('matcher.yourLabel'), yourCard, setYourCard, codeB)}
      </div>

      {/* Live Result Panel */}
      <div className={`mt-5 rounded-2xl border-2 p-4 transition-colors ${badgeStyle}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-lg font-black">{resultTitle}</div>
          <div className="flex items-center gap-2 text-xs font-bold">
            <span
              className={`rounded-full px-2.5 py-0.5 ${
                sameColor ? 'bg-emerald-500/30 text-emerald-200' : 'bg-slate-800/70 text-slate-400'
              }`}
            >
              {sameColor ? '✓' : '✕'} {t(`color.${yourCard.color}`)}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 ${
                sameShape ? 'bg-emerald-500/30 text-emerald-200' : 'bg-slate-800/70 text-slate-400'
              }`}
            >
              {sameShape ? '✓' : '✕'} {SHAPE_SYMBOL[yourCard.shape]}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 ${
                sameNumber ? 'bg-emerald-500/30 text-emerald-200' : 'bg-slate-800/70 text-slate-400'
              }`}
            >
              {sameNumber ? '✓' : '✕'} #{yourCard.number}
            </span>
            <span className="ml-1 opacity-90">{t('matcher.sharedCount', { count: common })}</span>
          </div>
        </div>
        <p className="mt-1.5 text-sm opacity-95">{resultDesc}</p>
      </div>
    </div>
  );
};
