import React, { useState } from 'react';
import {
  CARD_COLORS,
  CARD_NUMBERS,
  CARD_SHAPES,
  cardCodeToFilename,
  encodeRegularCardByName,
  getCardRelation,
  type CardColor,
  type CardNumber,
  type CardShape,
} from '@cube4/shared';
import { audioEngine } from '../audio/audioEngine';
import { useI18n } from '../i18n';

interface WildCardPickerProps {
  tableCard: number | null;
  isMyTurn: boolean;
  onConfirm: (declaredCardCode: number) => void;
  onCancel: () => void;
}

const COLOR_STYLES: Record<CardColor, string> = {
  red: 'bg-red-600 border-red-300 text-white',
  yellow: 'bg-amber-400 border-yellow-200 text-slate-950',
  green: 'bg-emerald-600 border-emerald-300 text-white',
  blue: 'bg-blue-600 border-blue-300 text-white',
};

const SHAPE_ICONS: Record<CardShape, string> = {
  circle: '○',
  square: '□',
  diamond: '◇',
  empty: '╳',
};

export const WildCardPicker: React.FC<WildCardPickerProps> = ({
  tableCard,
  isMyTurn,
  onConfirm,
  onCancel,
}) => {
  const { t } = useI18n();
  const [color, setColor] = useState<CardColor>('red');
  const [shape, setShape] = useState<CardShape>('circle');
  const [num, setNum] = useState<CardNumber>(1);

  const selectedCode = encodeRegularCardByName(color, shape, num);
  const relation = getCardRelation(tableCard, selectedCode);

  let canPlay = false;
  let previewText = '';
  let previewClass = '';

  if (tableCard === null) {
    canPlay = isMyTurn;
    previewText = isMyTurn ? t('wild.previewFirst') : t('wild.previewNotTurn');
    previewClass = isMyTurn
      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
      : 'bg-red-500/20 border-red-400 text-red-200';
  } else if (relation === 'cut') {
    canPlay = true;
    previewText = t('wild.previewCut');
    previewClass = 'bg-amber-400/20 border-amber-300 text-amber-100';
  } else if (!isMyTurn) {
    canPlay = false;
    previewText = t('wild.previewNotTurn');
    previewClass = 'bg-red-500/20 border-red-400 text-red-200';
  } else if (relation === 'match') {
    canPlay = true;
    previewText = t('wild.previewMatch');
    previewClass = 'bg-sky-500/20 border-sky-400 text-sky-100';
  } else if (relation === 'half_match') {
    canPlay = true;
    previewText = t('wild.previewHalf');
    previewClass = 'bg-orange-500/20 border-orange-400 text-orange-100';
  } else {
    canPlay = false;
    previewText = t('wild.previewNone');
    previewClass = 'bg-red-500/20 border-red-400 text-red-200';
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3"
      role="dialog"
      aria-modal="true"
      aria-label={t('wild.title')}
    >
      <div className="w-full max-w-lg rounded-2xl border border-indigo-400/40 bg-slate-900/95 p-4 md:p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-lg font-bold text-amber-300">{t('wild.title')}</h2>
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('KB');
              onCancel();
            }}
            className="rounded-lg px-2.5 py-1 text-sm text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[1fr_116px] gap-4 items-center">
          <div className="space-y-3">
            {/* Color */}
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                {t('wild.color')}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {CARD_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => {
                      setColor(c);
                      audioEngine.playSfx('WC');
                    }}
                    className={`rounded-xl py-2 text-sm font-bold border-2 transition cursor-pointer ${
                      COLOR_STYLES[c]
                    } ${color === c ? 'ring-2 ring-white scale-105' : 'opacity-65 hover:opacity-100'}`}
                  >
                    {t(`color.${c}`)}
                  </button>
                ))}
              </div>
            </div>

            {/* Shape */}
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                {t('wild.shape')}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {CARD_SHAPES.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setShape(s);
                      audioEngine.playSfx('WC');
                    }}
                    className={`rounded-xl py-2 text-sm font-bold border transition cursor-pointer ${
                      shape === s
                        ? 'bg-indigo-500 border-cyan-300 text-white ring-2 ring-cyan-200'
                        : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    <span className="text-base block leading-tight">{SHAPE_ICONS[s]}</span>
                    <span className="text-[11px] opacity-90">{t(`shape.${s}`).split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Number */}
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
                {t('wild.number')}
              </div>
              <div className="grid grid-cols-4 gap-2">
                {CARD_NUMBERS.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setNum(n);
                      audioEngine.playSfx('WC');
                    }}
                    className={`rounded-xl py-2 text-lg font-black border transition cursor-pointer ${
                      num === n
                        ? 'bg-cyan-500 border-white text-slate-950 ring-2 ring-white'
                        : 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Live Card Preview */}
          <div className="flex flex-col items-center">
            <img
              src={`./assets/cards/${cardCodeToFilename(selectedCode)}`}
              alt={`${color} ${shape} ${num}`}
              className="w-24 sm:w-28 rounded-xl shadow-lg border border-white/25"
            />
          </div>
        </div>

        {/* Rule Preview Banner */}
        <div className={`mt-4 rounded-xl border px-3 py-2 text-xs sm:text-sm font-medium ${previewClass}`}>
          {previewText}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              audioEngine.playSfx('KB');
              onCancel();
            }}
            className="rounded-xl bg-slate-700 hover:bg-slate-600 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            {t('app.cancel')}
          </button>
          <button
            type="button"
            disabled={!canPlay}
            onClick={() => {
              audioEngine.playSfx('KW');
              onConfirm(selectedCode);
            }}
            className={`rounded-xl px-5 py-2 text-sm font-bold transition ${
              canPlay
                ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 hover:brightness-110 cursor-pointer shadow-lg'
                : 'bg-slate-700/50 text-slate-400 cursor-not-allowed'
            }`}
          >
            {t('wild.playBtn')}
          </button>
        </div>
      </div>
    </div>
  );
};
