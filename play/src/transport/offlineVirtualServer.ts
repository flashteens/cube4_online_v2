/**
 * Cube4 Online — Offline Virtual Server & Independent AI Runner
 * Uses the exact same @cube4/shared MatchEngine & AI rules as online mode,
 * with drift-free Pause/Resume support.
 * Author: FlashTeens
 */
import {
  DEFAULT_TURN_DURATION_MS,
  MatchEngine,
  PROTOCOL_VERSION,
  decideBotAction,
  sampleCutDelayMs,
  sampleTurnDelayMs,
  type ClientMessage,
  type ServerMessage,
} from '@cube4/shared';
import type { IGameTransport, TransportStatus } from './types';

interface PausableTimer {
  id: ReturnType<typeof setTimeout> | null;
  remainingMs: number;
  startedAtMs: number;
  callback: () => void;
}

export class OfflineVirtualServer implements IGameTransport {
  readonly mode = 'offline' as const;
  private readonly humanId = 0;
  private readonly turnDurationMs = DEFAULT_TURN_DURATION_MS;
  private engine: MatchEngine;
  private roomName: string;
  private paused = false;
  private destroyed = false;

  private turnTimer: PausableTimer | null = null;
  private turnDeadlineMs: number | null = null;
  private botTimers = new Map<number, PausableTimer>();

  private messageListeners = new Set<(msg: ServerMessage) => void>();
  private statusListeners = new Set<(status: TransportStatus, reason?: string) => void>();

  constructor(
    private readonly playerCount: number,
    private readonly humanNickname: string | null,
    private readonly formatBotName: (num: number) => string,
    roomName: string,
  ) {
    this.roomName = roomName;
    this.engine = new MatchEngine(playerCount);
  }

  start(): void {
    this.emitStatus('connected');

    this.emit({
      type: 'welcome',
      payload: {
        playerId: this.humanId,
        protocolVersion: PROTOCOL_VERSION,
        serverVersion: '2.0.0-offline',
        serverTimeMs: Date.now(),
        turnDurationMs: this.turnDurationMs,
        broadcasts: [],
      },
    });

    this.engine.addWaitingPlayer(this.humanId, this.humanNickname);
    for (let i = 1; i < this.playerCount; i++) {
      this.engine.addWaitingPlayer(i, this.formatBotName(i));
    }

    this.engine.startGame();
    this.scheduleTurnTimer();

    const snapshot = this.engine.toSnapshot(
      this.roomName,
      false,
      this.turnDeadlineMs,
      this.turnDurationMs,
    );

    this.emit({
      type: 'game_started',
      payload: {
        room: snapshot,
        yourHand: [...this.engine.getHand(this.humanId)],
        serverTimeMs: Date.now(),
      },
    });

    this.scheduleAllBotReactions();
  }

  send(message: ClientMessage): void {
    if (this.destroyed) return;
    if (this.paused && message.type !== 'give_up' && message.type !== 'leave_room') {
      return;
    }

    switch (message.type) {
      case 'play_card':
        this.handlePlay(
          this.humanId,
          message.payload.handCardCode,
          message.payload.declaredCardCode,
          message.requestId,
        );
        break;
      case 'pass_turn':
        this.handlePass(this.humanId, 'manual', message.requestId);
        break;
      case 'give_up':
        this.handleGiveUp(this.humanId, message.requestId);
        break;
      case 'leave_room':
        this.clearAllTimers();
        this.emit({ type: 'left_room', requestId: message.requestId, payload: {} });
        break;
      case 'request_sync':
        this.emit({
          type: 'state_sync',
          requestId: message.requestId,
          payload: {
            room: this.engine.toSnapshot(
              this.roomName,
              false,
              this.turnDeadlineMs,
              this.turnDurationMs,
            ),
            yourHand: [...this.engine.getHand(this.humanId)],
            serverTimeMs: Date.now(),
          },
        });
        break;
      default:
        break;
    }
  }

  setPaused(paused: boolean): void {
    if (this.destroyed || this.paused === paused) return;
    this.paused = paused;
    const now = Date.now();

    if (paused) {
      if (this.turnTimer && this.turnTimer.id !== null) {
        clearTimeout(this.turnTimer.id);
        this.turnTimer.id = null;
        this.turnTimer.remainingMs = Math.max(
          50,
          this.turnTimer.remainingMs - (now - this.turnTimer.startedAtMs),
        );
      }
      for (const t of this.botTimers.values()) {
        if (t.id !== null) {
          clearTimeout(t.id);
          t.id = null;
          t.remainingMs = Math.max(50, t.remainingMs - (now - t.startedAtMs));
        }
      }
    } else {
      if (this.turnTimer && this.engine.getPhase() === 'playing') {
        this.turnTimer.startedAtMs = now;
        this.turnDeadlineMs = now + this.turnTimer.remainingMs;
        this.turnTimer.id = setTimeout(this.turnTimer.callback, this.turnTimer.remainingMs);

        // Resync client countdown display with the resumed deadline
        this.emit({
          type: 'state_sync',
          payload: {
            room: this.engine.toSnapshot(
              this.roomName,
              false,
              this.turnDeadlineMs,
              this.turnDurationMs,
            ),
            yourHand: [...this.engine.getHand(this.humanId)],
            serverTimeMs: now,
          },
        });
      }
      for (const t of this.botTimers.values()) {
        if (this.engine.getPhase() === 'playing') {
          t.startedAtMs = now;
          t.id = setTimeout(t.callback, t.remainingMs);
        }
      }
    }
  }

  subscribe(onMessage: (msg: ServerMessage) => void): () => void {
    this.messageListeners.add(onMessage);
    return () => this.messageListeners.delete(onMessage);
  }

  onStatusChange(fn: (status: TransportStatus, reason?: string) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  disconnect(): void {
    this.destroyed = true;
    this.clearAllTimers();
    this.emitStatus('disconnected', 'user_closed');
  }

  // --- Match Actions ---

  private handlePlay(
    actorId: number,
    handCardCode: number,
    declaredCardCode?: number,
    requestId?: string,
  ): void {
    const outcome = this.engine.playCard(actorId, handCardCode, declaredCardCode);
    if (!outcome.ok) {
      if (actorId === this.humanId) {
        this.emit({
          type: 'error',
          requestId,
          payload: { code: outcome.code, messageKey: outcome.messageKey },
        });
      }
      return;
    }

    this.clearBotTimers();
    if (outcome.gameOver) {
      this.clearTurnTimer();
    } else {
      this.scheduleTurnTimer();
    }

    this.emit({
      type: 'card_played',
      requestId: actorId === this.humanId ? requestId : undefined,
      payload: {
        actorId: outcome.actorId,
        action: outcome.action,
        playedCardCode: outcome.playedCardCode,
        wasWild: outcome.wasWild,
        actorCardCount: outcome.actorCardCount,
        drawnCardCode: actorId === this.humanId ? outcome.drawnCardCode : undefined,
        nextTurnPlayerId: outcome.nextTurnPlayerId,
        turnDeadlineMs: this.turnDeadlineMs,
        winnerRank: outcome.winnerRank,
        interceptedPlayerId: outcome.interceptedPlayerId,
      },
    });

    if (outcome.gameOver && outcome.rankings) {
      this.emit({
        type: 'game_over',
        payload: { rankings: outcome.rankings },
      });
    } else {
      this.scheduleAllBotReactions();
    }
  }

  private handlePass(actorId: number, reason: 'manual' | 'timeout', requestId?: string): void {
    const outcome = this.engine.passTurn(actorId, reason);
    if (!outcome.ok) {
      if (actorId === this.humanId) {
        this.emit({
          type: 'error',
          requestId,
          payload: { code: outcome.code, messageKey: outcome.messageKey },
        });
      }
      return;
    }

    this.clearBotTimers();
    this.scheduleTurnTimer();

    this.emit({
      type: 'turn_passed',
      requestId: actorId === this.humanId ? requestId : undefined,
      payload: {
        actorId: outcome.actorId,
        reason: outcome.reason,
        generatedCardCode: outcome.generatedCardCode,
        nextTurnPlayerId: outcome.nextTurnPlayerId,
        turnDeadlineMs: this.turnDeadlineMs!,
      },
    });

    this.scheduleAllBotReactions();
  }

  private handleGiveUp(playerId: number, requestId?: string): void {
    const outcome = this.engine.eliminatePlayer(playerId, 'give_up');
    if (!outcome.ok) return;

    this.clearAllTimers();
    this.emit({
      type: 'player_eliminated',
      requestId,
      payload: {
        playerId: outcome.playerId,
        reason: outcome.reason,
        rank: outcome.rank,
        nextTurnPlayerId: outcome.nextTurnPlayerId,
        turnDeadlineMs: null,
      },
    });

    if (outcome.gameOver && outcome.rankings) {
      this.emit({
        type: 'game_over',
        payload: {
          rankings: outcome.rankings,
          lastStandingWinnerId: outcome.lastStandingWinnerId,
        },
      });
    }
  }

  // --- Independent Bot Timers ---

  private scheduleAllBotReactions(): void {
    if (this.destroyed || this.engine.getPhase() !== 'playing') return;

    const currentTurnId = this.engine.getCurrentTurnPlayerId();
    const tableCard = this.engine.getTableCard();

    for (const botId of this.engine.getActivePlayerIds()) {
      if (botId === this.humanId) continue;

      const isMyTurn = botId === currentTurnId;
      const hand = this.engine.getHand(botId);
      const decision = decideBotAction({ hand, tableCard, isMyTurn });
      if (!decision) continue;

      const delayMs = isMyTurn ? sampleTurnDelayMs() : sampleCutDelayMs();
      const snapshotTableCard = tableCard;
      const callback = () => {
        this.botTimers.delete(botId);
        if (this.destroyed || this.paused || this.engine.getPhase() !== 'playing') return;
        // Re-verify independent bot view right before acting
        const liveIsMyTurn = this.engine.getCurrentTurnPlayerId() === botId;
        const liveTable = this.engine.getTableCard();
        if (!liveIsMyTurn && liveTable !== snapshotTableCard) return;

        const liveDecision = decideBotAction({
          hand: this.engine.getHand(botId),
          tableCard: liveTable,
          isMyTurn: liveIsMyTurn,
        });
        if (!liveDecision) return;

        if (liveDecision.type === 'pass') {
          this.handlePass(botId, 'manual');
        } else {
          this.handlePlay(botId, liveDecision.handCardCode, liveDecision.declaredCardCode);
        }
      };

      const timer: PausableTimer = {
        id: this.paused ? null : setTimeout(callback, delayMs),
        remainingMs: delayMs,
        startedAtMs: Date.now(),
        callback,
      };
      this.botTimers.set(botId, timer);
    }
  }

  private scheduleTurnTimer(): void {
    this.clearTurnTimer();
    const now = Date.now();
    this.turnDeadlineMs = now + this.turnDurationMs;
    const callback = () => {
      this.turnTimer = null;
      if (this.destroyed || this.paused || this.engine.getPhase() !== 'playing') return;
      const current = this.engine.getCurrentTurnPlayerId();
      if (current !== null) {
        this.handlePass(current, 'timeout');
      }
    };

    this.turnTimer = {
      id: this.paused ? null : setTimeout(callback, this.turnDurationMs),
      remainingMs: this.turnDurationMs,
      startedAtMs: now,
      callback,
    };
  }

  private clearTurnTimer(): void {
    if (this.turnTimer?.id) {
      clearTimeout(this.turnTimer.id);
    }
    this.turnTimer = null;
    this.turnDeadlineMs = null;
  }

  private clearBotTimers(): void {
    for (const t of this.botTimers.values()) {
      if (t.id) clearTimeout(t.id);
    }
    this.botTimers.clear();
  }

  private clearAllTimers(): void {
    this.clearTurnTimer();
    this.clearBotTimers();
  }

  private emit(msg: ServerMessage): void {
    for (const fn of this.messageListeners) fn(msg);
  }

  private emitStatus(status: TransportStatus, reason?: string): void {
    for (const fn of this.statusListeners) fn(status, reason);
  }
}
