/**
 * Cube4 Online — Independent Fair AI Bot Decision Engine
 * Each bot sees ONLY its own hand, the visible table card, and whether it is its turn.
 * Author: FlashTeens
 */
import {
  ALL_REGULAR_CARDS,
  WILD_HAND_CODE,
  defaultRngInt,
  getCommonCounts,
  isRegularCard,
  isWildCard,
  type RngIntFn,
} from './card.js';

export interface BotView {
  hand: readonly number[];
  tableCard: number | null;
  isMyTurn: boolean;
}

export type BotAction =
  | { type: 'play'; handCardCode: number; declaredCardCode?: number }
  | { type: 'pass' }
  | null;

function pickRandom<T>(items: readonly T[], rngInt: RngIntFn): T {
  return items[rngInt(items.length)]!;
}

/**
 * Picks the best declared regular card (0..63) when playing a WILD card on the bot's turn.
 * Always picks among Cut/Match targets (common >= 2 with tableCard) so no card draw occurs,
 * preferring targets that also overlap strongly with remaining regular cards in the bot's hand.
 */
function chooseWildTargetOnTurn(
  tableCard: number | null,
  remainingHand: readonly number[],
  rngInt: RngIntFn,
): number {
  const candidates =
    tableCard === null
      ? ALL_REGULAR_CARDS
      : ALL_REGULAR_CARDS.filter((c) => getCommonCounts(tableCard, c) >= 2);

  const otherRegulars = remainingHand.filter(isRegularCard);
  if (otherRegulars.length === 0) {
    return pickRandom(candidates, rngInt);
  }

  let bestScore = -1;
  let bestTargets: number[] = [];
  for (const cand of candidates) {
    let score = 0;
    for (const card of otherRegulars) {
      score += getCommonCounts(cand, card);
    }
    if (score > bestScore) {
      bestScore = score;
      bestTargets = [cand];
    } else if (score === bestScore) {
      bestTargets.push(cand);
    }
  }
  return pickRandom(bestTargets, rngInt);
}

/**
 * Pure, strictly isolated bot decision function.
 */
export function decideBotAction(
  view: BotView,
  rngInt: RngIntFn = defaultRngInt,
): BotAction {
  const { hand, tableCard, isMyTurn } = view;
  if (hand.length === 0) return null;

  const regularCards = hand.filter(isRegularCard);
  const hasWild = hand.some(isWildCard);

  if (!isMyTurn) {
    if (tableCard === null) return null;

    // Regular Cut check
    const cutCards = regularCards.filter((c) => getCommonCounts(tableCard, c) === 3);
    if (cutCards.length > 0) {
      return { type: 'play', handCardCode: pickRandom(cutCards, rngInt) };
    }

    // Winning WILD Cut when holding only 1 card (the WILD card itself)
    if (hand.length === 1 && hasWild) {
      return {
        type: 'play',
        handCardCode: WILD_HAND_CODE,
        declaredCardCode: tableCard,
      };
    }

    return null;
  }

  // --- Bot's Turn ---
  if (tableCard === null) {
    if (regularCards.length > 0) {
      return { type: 'play', handCardCode: pickRandom(regularCards, rngInt) };
    }
    return {
      type: 'play',
      handCardCode: WILD_HAND_CODE,
      declaredCardCode: rngInt(64),
    };
  }

  // Tier 1a: Regular Match or Cut (common >= 2, no draw)
  const tier1Regular = regularCards.filter((c) => getCommonCounts(tableCard, c) >= 2);
  if (tier1Regular.length > 0) {
    return { type: 'play', handCardCode: pickRandom(tier1Regular, rngInt) };
  }

  // Tier 1b: WILD card (choose a Match/Cut target so no draw occurs)
  if (hasWild) {
    const remaining = [...hand];
    const wildIdx = remaining.findIndex(isWildCard);
    if (wildIdx !== -1) remaining.splice(wildIdx, 1);
    return {
      type: 'play',
      handCardCode: WILD_HAND_CODE,
      declaredCardCode: chooseWildTargetOnTurn(tableCard, remaining, rngInt),
    };
  }

  // Tier 2: Regular Half-match (common === 1, draws 1)
  const tier2Half = regularCards.filter((c) => getCommonCounts(tableCard, c) === 1);
  if (tier2Half.length > 0) {
    return { type: 'play', handCardCode: pickRandom(tier2Half, rngInt) };
  }

  // Tier 3: No playable card -> Pass
  return { type: 'pass' };
}

/**
 * Human-like turn reaction delay: 1,500 ms to 5,000 ms (triangular mode 2,000 ms, mean ~2,833 ms).
 */
export function sampleTurnDelayMs(rng: () => number = Math.random): number {
  const min = 1500;
  const max = 5000;
  const mode = 2000;
  const u = rng();
  const fc = (mode - min) / (max - min);
  const val =
    u < fc
      ? min + Math.sqrt(u * (max - min) * (mode - min))
      : max - Math.sqrt((1 - u) * (max - min) * (max - mode));
  return Math.round(val);
}

/**
 * Human-like out-of-turn Cut delay: strictly > 2,000 ms (2,200 ms to 4,800 ms, mean ~3,500 ms).
 */
export function sampleCutDelayMs(rng: () => number = Math.random): number {
  const min = 2200;
  const max = 4800;
  // Average of two uniforms for a smooth bell-like distribution centered at 3500 ms
  const t = (rng() + rng()) * 0.5;
  return Math.round(min + t * (max - min));
}
