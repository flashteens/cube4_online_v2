import { describe, expect, it } from 'vitest';
import {
  ALL_REGULAR_CARDS,
  MatchEngine,
  WILD_HAND_CODE,
  cardCodeToFilename,
  decideBotAction,
  decodeCard,
  drawRandomCard,
  drawRandomRegularCard,
  encodeRegularCard,
  encodeRegularCardByName,
  getCardRelation,
  getCommonCounts,
  isRegularCard,
  isWildCard,
  sampleCutDelayMs,
  sampleTurnDelayMs,
} from '../src/index.js';

describe('@cube4/shared card encoding', () => {
  it('encodes and decodes all 64 regular cards uniquely', () => {
    const filenames = new Set<string>();
    for (const code of ALL_REGULAR_CARDS) {
      expect(isRegularCard(code)).toBe(true);
      expect(isWildCard(code)).toBe(false);
      const d = decodeCard(code);
      expect(encodeRegularCard(d.colorIndex, d.shapeIndex, d.numberIndex)).toBe(code);
      filenames.add(cardCodeToFilename(code));
    }
    expect(filenames.size).toBe(64);
    expect(cardCodeToFilename(encodeRegularCardByName('blue', 'diamond', 1))).toBe('B-D-1.png');
    expect(cardCodeToFilename(encodeRegularCardByName('green', 'empty', 4))).toBe('G-X-4.png');
  });

  it('computes common feature counts and relations accurately', () => {
    const rO1 = encodeRegularCardByName('red', 'circle', 1);
    const gO1 = encodeRegularCardByName('green', 'circle', 1);
    const gO4 = encodeRegularCardByName('green', 'circle', 4);
    const bD3 = encodeRegularCardByName('blue', 'diamond', 3);

    expect(getCommonCounts(rO1, rO1)).toBe(3);
    expect(getCardRelation(rO1, rO1)).toBe('cut');

    expect(getCommonCounts(rO1, gO1)).toBe(2);
    expect(getCardRelation(rO1, gO1)).toBe('match');

    expect(getCommonCounts(rO1, gO4)).toBe(1);
    expect(getCardRelation(rO1, gO4)).toBe('half_match');

    expect(getCommonCounts(rO1, bD3)).toBe(0);
    expect(getCardRelation(rO1, bD3)).toBe('none');

    expect(getCardRelation(null, bD3)).toBe('match');
  });

  it('follows exact deck probabilities (1/32 WILD, PASS always regular)', () => {
    // Deterministic check: rngInt(32) === 0 produces WILD
    expect(drawRandomCard(() => 0)).toBe(WILD_HAND_CODE);
    expect(drawRandomCard((m) => (m === 32 ? 1 : 42))).toBe(42);
    for (let i = 0; i < 64; i++) {
      const c = drawRandomRegularCard(() => i);
      expect(isRegularCard(c)).toBe(true);
      expect(isWildCard(c)).toBe(false);
    }
  });
});

describe('@cube4/shared MatchEngine', () => {
  it('runs a full 3-player game with Match, Half-match, Cut, Self-Cut, and Win', () => {
    const engine = new MatchEngine(3);
    expect(engine.addWaitingPlayer(1, 'Alice')).toEqual({ ok: true, readyToStart: false });
    expect(engine.addWaitingPlayer(2, 'Bob')).toEqual({ ok: true, readyToStart: false });
    expect(engine.addWaitingPlayer(3, 'Cara')).toEqual({ ok: true, readyToStart: true });

    // Start with deterministic RNG: starter = index 0 (player 1)
    let call = 0;
    const seq = [0]; // turnIndex = 0
    const rng = (max: number) => {
      if (call < seq.length) return seq[call++]! % max;
      return (call++ % max);
    };
    expect(engine.startGame(rng)).toBe(true);
    expect(engine.getCurrentTurnPlayerId()).toBe(1);

    // Override hands directly via seat reference for deterministic edge-case verification
    const rO1 = encodeRegularCardByName('red', 'circle', 1);
    const rO2 = encodeRegularCardByName('red', 'circle', 2);
    const yS2 = encodeRegularCardByName('yellow', 'square', 2);
    const bD4 = encodeRegularCardByName('blue', 'diamond', 4);

    engine.getSeat(1)!.hand = [rO1, rO1];
    engine.getSeat(2)!.hand = [rO2, yS2];
    engine.getSeat(3)!.hand = [bD4, WILD_HAND_CODE];

    // Player 1 plays first card on empty table -> match, turn -> 2
    const m1 = engine.playCard(1, rO1);
    expect(m1.ok).toBe(true);
    if (m1.ok) {
      expect(m1.action).toBe('match');
      expect(m1.nextTurnPlayerId).toBe(2);
    }

    // Player 1 self-CUTs with second identical rO1 -> wins #1! Turn stays on player 2
    const m2 = engine.playCard(1, rO1);
    expect(m2.ok).toBe(true);
    if (m2.ok) {
      expect(m2.action).toBe('cut');
      expect(m2.winnerRank).toBe(1);
      expect(m2.interceptedPlayerId).toBe(2);
      expect(m2.nextTurnPlayerId).toBe(2);
      expect(m2.gameOver).toBe(false);
    }

    // Player 2 tries to play yS2 against rO1 (0 common) -> INVALID_CARD
    const bad = engine.playCard(2, yS2);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.code).toBe('INVALID_CARD');

    // Player 2 plays rO2 (Match 2/3) -> 1 card left, turn -> 3
    const m3 = engine.playCard(2, rO2);
    expect(m3.ok).toBe(true);
    if (m3.ok) {
      expect(m3.action).toBe('match');
      expect(m3.nextTurnPlayerId).toBe(3);
    }

    // Player 3 plays WILD declaring rO2 (Cut 3/3) -> 1 card left, turn -> 2
    const m4 = engine.playCard(3, WILD_HAND_CODE, rO2);
    expect(m4.ok).toBe(true);
    if (m4.ok) {
      expect(m4.action).toBe('cut');
      expect(m4.wasWild).toBe(true);
      expect(m4.nextTurnPlayerId).toBe(2);
    }

    // Player 2's LAST card is yS2 which only Half-matches rO2 (number 2) -> MUST draw and NOT win!
    const m5 = engine.playCard(2, yS2, undefined, (m) => (m === 32 ? 1 : rO2));
    expect(m5.ok).toBe(true);
    if (m5.ok) {
      expect(m5.action).toBe('half_match');
      expect(m5.drawnCardCode).toBe(rO2);
      expect(m5.actorCardCount).toBe(1);
      expect(m5.winnerRank).toBeUndefined();
      expect(m5.gameOver).toBe(false);
      expect(m5.nextTurnPlayerId).toBe(3);
    }

    // Player 3 passes -> generates a regular card
    const p1 = engine.passTurn(3, 'manual', () => rO2);
    expect(p1.ok).toBe(true);
    if (p1.ok) {
      expect(p1.generatedCardCode).toBe(rO2);
      expect(p1.nextTurnPlayerId).toBe(2);
    }

    // Player 2 plays rO2 (Cut!) -> wins #2, Player 3 loses #3, game over!
    const m6 = engine.playCard(2, rO2);
    expect(m6.ok).toBe(true);
    if (m6.ok) {
      expect(m6.winnerRank).toBe(2);
      expect(m6.gameOver).toBe(true);
      expect(m6.rankings?.map((r) => [r.playerId, r.rank, r.outcome])).toEqual([
        [1, 1, 'won'],
        [2, 2, 'won'],
        [3, 3, 'lost'],
      ]);
    }
  });

  it('awards last-standing winner when penultimate player forfeits', () => {
    const engine = new MatchEngine(2);
    engine.addWaitingPlayer(10, 'P1');
    engine.addWaitingPlayer(20, 'P2');
    engine.startGame(() => 0);

    const res = engine.eliminatePlayer(10, 'give_up');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.rank).toBe(2);
      expect(res.gameOver).toBe(true);
      expect(res.lastStandingWinnerId).toBe(20);
      expect(res.rankings?.map((r) => [r.playerId, r.rank, r.outcome])).toEqual([
        [20, 1, 'won'],
        [10, 2, 'forfeited'],
      ]);
    }
  });
});

describe('@cube4/shared AI bot', () => {
  it('prioritizes Match/Cut over Half-match over Pass and Cuts out of turn', () => {
    const rO1 = encodeRegularCardByName('red', 'circle', 1);
    const rO2 = encodeRegularCardByName('red', 'circle', 2);
    const yS1 = encodeRegularCardByName('yellow', 'square', 1);
    const bD4 = encodeRegularCardByName('blue', 'diamond', 4);

    // On turn: picks rO2 (Match) over yS1 (Half-match)
    expect(decideBotAction({ hand: [yS1, rO2, bD4], tableCard: rO1, isMyTurn: true })).toEqual({
      type: 'play',
      handCardCode: rO2,
    });

    // On turn with only Half-match: picks yS1
    expect(decideBotAction({ hand: [yS1, bD4], tableCard: rO1, isMyTurn: true })).toEqual({
      type: 'play',
      handCardCode: yS1,
    });

    // On turn with no match: passes
    expect(decideBotAction({ hand: [bD4], tableCard: rO1, isMyTurn: true })).toEqual({
      type: 'pass',
    });

    // Off turn with Cut card: Cuts!
    expect(decideBotAction({ hand: [bD4, rO1], tableCard: rO1, isMyTurn: false })).toEqual({
      type: 'play',
      handCardCode: rO1,
    });

    // Off turn without Cut card: returns null
    expect(decideBotAction({ hand: [rO2], tableCard: rO1, isMyTurn: false })).toBeNull();
  });

  it('produces reaction delays within specification ranges', () => {
    for (let i = 0; i < 200; i++) {
      const turnDelay = sampleTurnDelayMs();
      expect(turnDelay).toBeGreaterThanOrEqual(1500);
      expect(turnDelay).toBeLessThanOrEqual(5000);

      const cutDelay = sampleCutDelayMs();
      expect(cutDelay).toBeGreaterThan(2000);
      expect(cutDelay).toBeLessThanOrEqual(4800);
    }
  });
});
