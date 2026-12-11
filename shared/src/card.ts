/**
 * Cube4 Online — 7-Bit Card Encoding & Infinite Deck Probabilities
 * Author: FlashTeens
 */

export const CARD_MASK = {
  SENTINEL: 0x80,
  WILD: 0x40,
  CONTENT: 0x3f,
  COLOR: 0x30,
  SHAPE: 0x0c,
  NUMBER: 0x03,
} as const;

export const TABLE_EMPTY = 0x80;
export const WILD_HAND_CODE = 0x40;

export const CARD_COLORS = ['red', 'yellow', 'green', 'blue'] as const;
export type CardColor = (typeof CARD_COLORS)[number];

export const CARD_SHAPES = ['circle', 'square', 'diamond', 'empty'] as const;
export type CardShape = (typeof CARD_SHAPES)[number];

export const CARD_NUMBERS = [1, 2, 3, 4] as const;
export type CardNumber = (typeof CARD_NUMBERS)[number];

export type CardRelation = 'cut' | 'match' | 'half_match' | 'none';

export const COLOR_LETTERS = ['R', 'Y', 'G', 'B'] as const;
export const SHAPE_LETTERS = ['O', 'S', 'D', 'X'] as const;

export const WILD_FRAME_FILENAMES = [
  '_WILD-RO.png',
  '_WILD-YO.png',
  '_WILD-GO.png',
  '_WILD-BO.png',
] as const;

export const CARD_BACK_FILENAME = '_BACK.png';

export const ALL_REGULAR_CARDS: readonly number[] = Array.from({ length: 64 }, (_, i) => i);

export type RngIntFn = (maxExclusive: number) => number;

export const defaultRngInt: RngIntFn = (maxExclusive: number): number =>
  Math.floor(Math.random() * maxExclusive);

export interface DecodedCard {
  code: number;
  content: number;
  isWild: boolean;
  colorIndex: 0 | 1 | 2 | 3;
  shapeIndex: 0 | 1 | 2 | 3;
  numberIndex: 0 | 1 | 2 | 3;
  color: CardColor;
  shape: CardShape;
  number: CardNumber;
}

export function encodeRegularCard(
  colorIndex: 0 | 1 | 2 | 3,
  shapeIndex: 0 | 1 | 2 | 3,
  numberIndex: 0 | 1 | 2 | 3,
): number {
  return ((colorIndex & 3) << 4) | ((shapeIndex & 3) << 2) | (numberIndex & 3);
}

export function encodeRegularCardByName(
  color: CardColor,
  shape: CardShape,
  number: CardNumber,
): number {
  const c = CARD_COLORS.indexOf(color) as 0 | 1 | 2 | 3;
  const s = CARD_SHAPES.indexOf(shape) as 0 | 1 | 2 | 3;
  const n = (number - 1) as 0 | 1 | 2 | 3;
  return encodeRegularCard(c, s, n);
}

export function isRegularCard(code: number): boolean {
  return Number.isInteger(code) && code >= 0 && code <= 0x3f;
}

export function isWildCard(code: number): boolean {
  return Number.isInteger(code) && code >= 0 && code <= 0x7f && (code & CARD_MASK.WILD) !== 0;
}

export function isValidHandCard(code: number): boolean {
  return isRegularCard(code) || code === WILD_HAND_CODE;
}

export function decodeCard(code: number): DecodedCard {
  const content = code & CARD_MASK.CONTENT;
  const colorIndex = ((content >> 4) & 3) as 0 | 1 | 2 | 3;
  const shapeIndex = ((content >> 2) & 3) as 0 | 1 | 2 | 3;
  const numberIndex = (content & 3) as 0 | 1 | 2 | 3;
  return {
    code,
    content,
    isWild: (code & CARD_MASK.WILD) !== 0,
    colorIndex,
    shapeIndex,
    numberIndex,
    color: CARD_COLORS[colorIndex],
    shape: CARD_SHAPES[shapeIndex],
    number: CARD_NUMBERS[numberIndex],
  };
}

/**
 * Counts how many of the 3 features (color, border shape, number) two cards share (0..3).
 * Ignores WILD and sentinel bits.
 */
export function getCommonCounts(a: number, b: number): 0 | 1 | 2 | 3 {
  let count = 0;
  if ((a & CARD_MASK.COLOR) === (b & CARD_MASK.COLOR)) count++;
  if ((a & CARD_MASK.SHAPE) === (b & CARD_MASK.SHAPE)) count++;
  if ((a & CARD_MASK.NUMBER) === (b & CARD_MASK.NUMBER)) count++;
  return count as 0 | 1 | 2 | 3;
}

export function getCardRelation(tableCard: number | null, playedContent: number): CardRelation {
  if (tableCard === null || (tableCard & CARD_MASK.SENTINEL) !== 0) {
    return 'match';
  }
  const common = getCommonCounts(tableCard, playedContent);
  if (common === 3) return 'cut';
  if (common === 2) return 'match';
  if (common === 1) return 'half_match';
  return 'none';
}

/**
 * Infinite deck draw for initial dealing and Half-match penalty draws:
 * - P(WILD) = 1/32
 * - P(each regular card) = (31/32) * (1/64)
 */
export function drawRandomCard(rngInt: RngIntFn = defaultRngInt): number {
  if (rngInt(32) === 0) {
    return WILD_HAND_CODE;
  }
  return rngInt(64);
}

/**
 * Uniform draw strictly from the 64 regular non-wild cards (used for system PASS card).
 */
export function drawRandomRegularCard(rngInt: RngIntFn = defaultRngInt): number {
  return rngInt(64);
}

/**
 * Maps a regular card code (0..63) to its canonical PNG filename (e.g. "B-D-1.png").
 */
export function cardCodeToFilename(code: number): string {
  if (isWildCard(code) && code === WILD_HAND_CODE) {
    return WILD_FRAME_FILENAMES[0];
  }
  const { colorIndex, shapeIndex, number } = decodeCard(code);
  return `${COLOR_LETTERS[colorIndex]}-${SHAPE_LETTERS[shapeIndex]}-${number}.png`;
}
