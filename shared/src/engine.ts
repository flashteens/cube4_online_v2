/**
 * Cube4 Online — Canonical Synchronous Match Engine
 * Single source of truth shared by @cube4/server (online) and @cube4/play (offline).
 * Author: FlashTeens
 */
import {
  WILD_HAND_CODE,
  defaultRngInt,
  drawRandomCard,
  drawRandomRegularCard,
  getCardRelation,
  isRegularCard,
  isWildCard,
  type RngIntFn,
} from './card.js';
import type {
  BotFillVoteState,
  EliminationReason,
  ErrorCode,
  FinalRankingEntry,
  PassReason,
  PlayActionKind,
  PlayerStatus,
  PublicPlayerInfo,
  RoomPhase,
  RoomSnapshot,
} from './protocol.js';

export interface SeatState {
  id: number;
  nickname: string | null;
  hand: number[];
  status: PlayerStatus;
  rank: number | null;
  isBot: boolean;
  botIndex: number | null;
}

export type PlayCardOutcome =
  | { ok: false; code: ErrorCode; messageKey: string }
  | {
      ok: true;
      actorId: number;
      action: PlayActionKind;
      playedCardCode: number;
      wasWild: boolean;
      actorCardCount: number;
      drawnCardCode?: number;
      nextTurnPlayerId: number | null;
      winnerRank?: number;
      interceptedPlayerId: number | null;
      gameOver: boolean;
      rankings?: FinalRankingEntry[];
    };

export type PassTurnOutcome =
  | { ok: false; code: ErrorCode; messageKey: string }
  | {
      ok: true;
      actorId: number;
      reason: PassReason;
      generatedCardCode: number;
      nextTurnPlayerId: number;
    };

export type EliminateOutcome =
  | { ok: false; code: ErrorCode; messageKey: string }
  | {
      ok: true;
      playerId: number;
      reason: EliminationReason;
      rank: number;
      nextTurnPlayerId: number | null;
      gameOver: boolean;
      lastStandingWinnerId?: number;
      rankings?: FinalRankingEntry[];
    };

export class MatchEngine {
  readonly capacity: number;
  private seats: SeatState[] = [];
  private seatMap = new Map<number, SeatState>();
  private activeOrder: number[] = [];
  private turnIndex = 0;
  private tableCard: number | null = null;
  private tableCardWasWild = false;
  private phase: RoomPhase = 'waiting';
  private nextWinnerRank = 1;
  private nextLoserRank: number;

  constructor(capacity: number) {
    this.capacity = Math.max(2, Math.min(20, Math.floor(capacity)));
    this.nextLoserRank = this.capacity;
  }

  getPhase(): RoomPhase {
    return this.phase;
  }

  getTableCard(): number | null {
    return this.tableCard;
  }

  getTableCardWasWild(): boolean {
    return this.tableCardWasWild;
  }

  getPlayerCount(): number {
    return this.seats.length;
  }

  getActivePlayerIds(): readonly number[] {
    return this.activeOrder;
  }

  getCurrentTurnPlayerId(): number | null {
    if (this.phase !== 'playing' || this.activeOrder.length === 0) {
      return null;
    }
    return this.activeOrder[this.turnIndex] ?? null;
  }

  hasPlayer(playerId: number): boolean {
    return this.seatMap.has(playerId);
  }

  getHand(playerId: number): readonly number[] {
    return this.seatMap.get(playerId)?.hand ?? [];
  }

  getSeat(playerId: number): SeatState | undefined {
    return this.seatMap.get(playerId);
  }

  getSeats(): readonly SeatState[] {
    return this.seats;
  }

  setNickname(playerId: number, nickname: string | null): boolean {
    if (this.phase !== 'waiting') return false;
    const seat = this.seatMap.get(playerId);
    if (!seat) return false;
    seat.nickname = nickname;
    return true;
  }

  /**
   * Adds a player during the waiting phase.
   * Returns whether adding this player filled the room (caller should then invoke startGame).
   */
  addWaitingPlayer(
    playerId: number,
    nickname: string | null,
    options?: { isBot?: boolean; botIndex?: number | null },
  ): { ok: true; readyToStart: boolean } | { ok: false; code: ErrorCode; messageKey: string } {
    if (this.phase !== 'waiting') {
      return { ok: false, code: 'ROOM_FULL', messageKey: 'errors.roomFull' };
    }
    if (this.seatMap.has(playerId)) {
      return { ok: false, code: 'INVALID_STATE', messageKey: 'errors.alreadyInRoom' };
    }
    if (this.seats.length >= this.capacity) {
      return { ok: false, code: 'ROOM_FULL', messageKey: 'errors.roomFull' };
    }

    const seat: SeatState = {
      id: playerId,
      nickname,
      hand: [],
      status: 'waiting',
      rank: null,
      isBot: Boolean(options?.isBot),
      botIndex: options?.botIndex ?? null,
    };
    this.seats.push(seat);
    this.seatMap.set(playerId, seat);

    return { ok: true, readyToStart: this.seats.length === this.capacity };
  }

  removeWaitingPlayer(playerId: number): boolean {
    if (this.phase !== 'waiting') return false;
    if (!this.seatMap.has(playerId)) return false;
    this.seatMap.delete(playerId);
    this.seats = this.seats.filter((s) => s.id !== playerId);
    return true;
  }

  /**
   * Transitions the match from 'waiting' to 'playing', deals 4 cards per player,
   * and randomly picks the starting player.
   */
  startGame(rngInt: RngIntFn = defaultRngInt): boolean {
    if (this.phase !== 'waiting' || this.seats.length !== this.capacity) {
      return false;
    }

    this.phase = 'playing';
    this.tableCard = null;
    this.tableCardWasWild = false;
    this.nextWinnerRank = 1;
    this.nextLoserRank = this.seats.length;
    this.activeOrder = this.seats.map((s) => s.id);
    this.turnIndex = rngInt(this.activeOrder.length);

    for (const seat of this.seats) {
      seat.status = 'playing';
      seat.rank = null;
      seat.hand = [
        drawRandomCard(rngInt),
        drawRandomCard(rngInt),
        drawRandomCard(rngInt),
        drawRandomCard(rngInt),
      ];
    }

    return true;
  }

  /**
   * Evaluates and applies a card play atomically.
   */
  playCard(
    actorId: number,
    handCardCode: number,
    declaredCardCode?: number,
    rngInt: RngIntFn = defaultRngInt,
  ): PlayCardOutcome {
    if (this.phase !== 'playing') {
      return { ok: false, code: 'INVALID_STATE', messageKey: 'errors.notPlaying' };
    }

    const seat = this.seatMap.get(actorId);
    const activeIdx = this.activeOrder.indexOf(actorId);
    if (!seat || activeIdx === -1 || seat.status !== 'playing') {
      return { ok: false, code: 'INVALID_STATE', messageKey: 'errors.notActivePlayer' };
    }

    const wasWild = isWildCard(handCardCode);
    let effectiveContent: number;
    if (wasWild) {
      if (declaredCardCode === undefined || !isRegularCard(declaredCardCode)) {
        return {
          ok: false,
          code: 'WILD_DECLARATION_REQUIRED',
          messageKey: 'errors.wildDeclarationRequired',
        };
      }
      effectiveContent = declaredCardCode;
    } else {
      if (!isRegularCard(handCardCode)) {
        return { ok: false, code: 'INVALID_CARD', messageKey: 'errors.invalidCard' };
      }
      effectiveContent = handCardCode;
    }

    // Check hand ownership (all WILD cards in hand are interchangeable)
    const handIdx = seat.hand.findIndex((c) =>
      wasWild ? isWildCard(c) : c === handCardCode,
    );
    if (handIdx === -1) {
      return { ok: false, code: 'CARD_NOT_IN_HAND', messageKey: 'errors.cardNotInHand' };
    }

    const previousTurnPlayerId = this.getCurrentTurnPlayerId();
    const isActorsTurn = previousTurnPlayerId === actorId;
    const relation = getCardRelation(this.tableCard, effectiveContent);

    let action: PlayActionKind;
    let interceptedPlayerId: number | null = null;

    if (this.tableCard === null) {
      if (!isActorsTurn) {
        return { ok: false, code: 'INVALID_TURN', messageKey: 'errors.invalidTurn' };
      }
      action = 'match';
    } else if (relation === 'cut') {
      action = 'cut';
      interceptedPlayerId = previousTurnPlayerId;
    } else if (!isActorsTurn) {
      return { ok: false, code: 'INVALID_TURN', messageKey: 'errors.invalidTurn' };
    } else if (relation === 'match') {
      action = 'match';
    } else if (relation === 'half_match') {
      action = 'half_match';
    } else {
      return { ok: false, code: 'INVALID_CARD', messageKey: 'errors.invalidCard' };
    }

    // Apply card removal
    seat.hand.splice(handIdx, 1);

    // Apply Half-match draw BEFORE win check (last-card Half-match does NOT win)
    let drawnCardCode: number | undefined;
    if (action === 'half_match') {
      drawnCardCode = drawRandomCard(rngInt);
      seat.hand.push(drawnCardCode);
    }

    // Update table card
    this.tableCard = effectiveContent;
    this.tableCardWasWild = wasWild;

    // Advance turn anchor
    if (seat.hand.length === 0) {
      // Winner! Remove actor from activeOrder; next counterclockwise player takes activeIdx % newLen
      const winnerRank = this.nextWinnerRank++;
      seat.status = 'won';
      seat.rank = winnerRank;
      this.activeOrder.splice(activeIdx, 1);

      if (this.activeOrder.length <= 1) {
        // Remaining 1 player is last-place loser
        if (this.activeOrder.length === 1) {
          const loserId = this.activeOrder[0]!;
          const loserSeat = this.seatMap.get(loserId)!;
          loserSeat.status = 'lost';
          loserSeat.rank = this.nextLoserRank;
          this.activeOrder = [];
        }
        this.phase = 'finished';
        this.turnIndex = 0;
        return {
          ok: true,
          actorId,
          action,
          playedCardCode: effectiveContent,
          wasWild,
          actorCardCount: 0,
          nextTurnPlayerId: null,
          winnerRank,
          interceptedPlayerId,
          gameOver: true,
          rankings: this.buildRankings(),
        };
      }

      this.turnIndex = activeIdx % this.activeOrder.length;
      return {
        ok: true,
        actorId,
        action,
        playedCardCode: effectiveContent,
        wasWild,
        actorCardCount: 0,
        nextTurnPlayerId: this.getCurrentTurnPlayerId(),
        winnerRank,
        interceptedPlayerId,
        gameOver: false,
      };
    }

    // Actor still has cards: turn moves to next counterclockwise player after actor
    this.turnIndex = (activeIdx + 1) % this.activeOrder.length;

    return {
      ok: true,
      actorId,
      action,
      playedCardCode: effectiveContent,
      wasWild,
      actorCardCount: seat.hand.length,
      drawnCardCode,
      nextTurnPlayerId: this.getCurrentTurnPlayerId(),
      interceptedPlayerId,
      gameOver: false,
    };
  }

  /**
   * Executes manual or timeout Pass on behalf of the current turn player.
   * System generates a strictly regular non-wild card (0..63).
   */
  passTurn(
    actorId: number,
    reason: PassReason,
    rngInt: RngIntFn = defaultRngInt,
  ): PassTurnOutcome {
    if (this.phase !== 'playing') {
      return { ok: false, code: 'INVALID_STATE', messageKey: 'errors.notPlaying' };
    }
    if (this.getCurrentTurnPlayerId() !== actorId) {
      return { ok: false, code: 'INVALID_TURN', messageKey: 'errors.invalidPass' };
    }

    const generatedCardCode = drawRandomRegularCard(rngInt);
    this.tableCard = generatedCardCode;
    this.tableCardWasWild = false;
    this.turnIndex = (this.turnIndex + 1) % this.activeOrder.length;

    return {
      ok: true,
      actorId,
      reason,
      generatedCardCode,
      nextTurnPlayerId: this.getCurrentTurnPlayerId()!,
    };
  }

  /**
   * Eliminates an active player due to voluntary surrender or abnormal disconnect.
   */
  eliminatePlayer(playerId: number, reason: EliminationReason): EliminateOutcome {
    if (this.phase !== 'playing') {
      return { ok: false, code: 'INVALID_STATE', messageKey: 'errors.notPlaying' };
    }
    const activeIdx = this.activeOrder.indexOf(playerId);
    const seat = this.seatMap.get(playerId);
    if (!seat || activeIdx === -1 || seat.status !== 'playing') {
      return { ok: false, code: 'INVALID_STATE', messageKey: 'errors.notActivePlayer' };
    }

    const rank = this.nextLoserRank--;
    seat.status = 'forfeited';
    seat.rank = rank;
    this.activeOrder.splice(activeIdx, 1);

    // Adjust turnIndex safely
    if (this.activeOrder.length > 0) {
      if (this.turnIndex > activeIdx) {
        this.turnIndex -= 1;
      } else if (this.turnIndex === activeIdx) {
        this.turnIndex = activeIdx % this.activeOrder.length;
      }
    }

    if (this.activeOrder.length === 1) {
      const winnerId = this.activeOrder[0]!;
      const winnerSeat = this.seatMap.get(winnerId)!;
      winnerSeat.status = 'won';
      winnerSeat.rank = this.nextWinnerRank++;
      this.activeOrder = [];
      this.phase = 'finished';
      this.turnIndex = 0;

      return {
        ok: true,
        playerId,
        reason,
        rank,
        nextTurnPlayerId: null,
        gameOver: true,
        lastStandingWinnerId: winnerId,
        rankings: this.buildRankings(),
      };
    }

    return {
      ok: true,
      playerId,
      reason,
      rank,
      nextTurnPlayerId: this.getCurrentTurnPlayerId(),
      gameOver: false,
    };
  }

  buildPublicPlayers(): PublicPlayerInfo[] {
    return this.seats.map((s) => ({
      id: s.id,
      nickname: s.nickname,
      cardCount: s.status === 'playing' ? s.hand.length : 0,
      status: s.status,
      rank: s.rank,
      ...(s.isBot ? { isBot: true, botIndex: s.botIndex ?? undefined } : {}),
    }));
  }

  buildRankings(): FinalRankingEntry[] {
    return this.seats
      .filter((s) => s.rank !== null)
      .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999))
      .map((s) => ({
        playerId: s.id,
        nickname: s.nickname,
        rank: s.rank!,
        outcome: s.status === 'won' ? 'won' : s.status === 'forfeited' ? 'forfeited' : 'lost',
        ...(s.isBot ? { isBot: true, botIndex: s.botIndex ?? undefined } : {}),
      }));
  }

  toSnapshot(
    roomName: string,
    hasPassword: boolean,
    turnDeadlineMs: number | null,
    turnDurationMs: number,
    botVote?: BotFillVoteState,
  ): RoomSnapshot {
    return {
      roomName,
      capacity: this.capacity,
      hasPassword,
      phase: this.phase,
      ...(botVote ? { botVote } : {}),
      players: this.buildPublicPlayers(),
      tableCard: this.tableCard,
      tableCardWasWild: this.tableCardWasWild,
      currentTurnPlayerId: this.getCurrentTurnPlayerId(),
      turnDeadlineMs: this.phase === 'playing' ? turnDeadlineMs : null,
      turnDurationMs,
    };
  }
}

export { WILD_HAND_CODE };
