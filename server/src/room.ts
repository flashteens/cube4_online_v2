/**
 * Cube4 Online — Authoritative GameRoom Wrapper
 * Combines @cube4/shared MatchEngine with salted password auth & server-authoritative timers.
 * Author: FlashTeens
 */
import crypto from 'node:crypto';
import {
  MatchEngine,
  type BotFillVoteState,
  type RngIntFn,
  type RoomSnapshot,
} from '@cube4/shared';

const cryptoRngInt: RngIntFn = (maxExclusive: number): number =>
  crypto.randomInt(0, maxExclusive);

export interface PasswordHash {
  salt: Buffer;
  digest: Buffer;
}

function hashPassword(password: string): PasswordHash {
  const salt = crypto.randomBytes(16);
  const digest = crypto.createHash('sha256').update(salt).update(password, 'utf-8').digest();
  return { salt, digest };
}

function verifyPasswordHash(password: string, stored: PasswordHash): boolean {
  const candidate = crypto
    .createHash('sha256')
    .update(stored.salt)
    .update(password, 'utf-8')
    .digest();
  return crypto.timingSafeEqual(candidate, stored.digest);
}

export class GameRoom {
  readonly name: string;
  readonly createdAt: number;
  readonly turnDurationMs: number;
  readonly engine: MatchEngine;
  readonly rngInt: RngIntFn;

  private readonly passwordHash: PasswordHash | null;
  private turnTimer: NodeJS.Timeout | null = null;
  private turnEpoch = 0;
  private turnDeadlineMs: number | null = null;
  private botTimers = new Map<number, NodeJS.Timeout>();
  private botVoteActive = false;
  private botVoteAgreedIds = new Set<number>();
  private botVoteTotalTimer: NodeJS.Timeout | null = null;
  private botVoteIdleTimer: NodeJS.Timeout | null = null;

  constructor(
    name: string,
    capacity: number,
    password: string | undefined,
    turnDurationMs: number,
    rngInt: RngIntFn = cryptoRngInt,
  ) {
    this.name = name;
    this.createdAt = Date.now();
    this.turnDurationMs = turnDurationMs;
    this.engine = new MatchEngine(capacity);
    this.passwordHash = password ? hashPassword(password) : null;
    this.rngInt = rngInt;
  }

  startBotVoteTimers(maxWaitMs: number, idleJoinMs: number, onOpen: () => void): void {
    this.clearBotVoteTimers();
    if (this.botVoteActive || this.engine.getPhase() !== 'waiting') return;

    this.botVoteTotalTimer = setTimeout(() => {
      this.botVoteTotalTimer = null;
      onOpen();
    }, maxWaitMs);

    this.botVoteIdleTimer = setTimeout(() => {
      this.botVoteIdleTimer = null;
      onOpen();
    }, idleJoinMs);
  }

  resetBotVoteIdleTimer(idleJoinMs: number, onOpen: () => void): void {
    if (this.botVoteActive || this.engine.getPhase() !== 'waiting') return;
    if (this.botVoteIdleTimer !== null) {
      clearTimeout(this.botVoteIdleTimer);
      this.botVoteIdleTimer = null;
    }
    this.botVoteIdleTimer = setTimeout(() => {
      this.botVoteIdleTimer = null;
      onOpen();
    }, idleJoinMs);
  }

  clearBotVoteTimers(): void {
    if (this.botVoteTotalTimer !== null) {
      clearTimeout(this.botVoteTotalTimer);
      this.botVoteTotalTimer = null;
    }
    if (this.botVoteIdleTimer !== null) {
      clearTimeout(this.botVoteIdleTimer);
      this.botVoteIdleTimer = null;
    }
  }

  openBotVote(): boolean {
    if (this.botVoteActive || this.engine.getPhase() !== 'waiting') return false;
    this.botVoteActive = true;
    this.clearBotVoteTimers();
    return true;
  }

  isBotVoteActive(): boolean {
    return this.botVoteActive;
  }

  addBotVote(playerId: number): boolean {
    if (!this.botVoteActive) return false;
    if (this.botVoteAgreedIds.has(playerId)) return false;
    this.botVoteAgreedIds.add(playerId);
    return true;
  }

  removeBotVote(playerId: number): void {
    this.botVoteAgreedIds.delete(playerId);
  }

  hasUnanimousBotVote(): boolean {
    const count = this.engine.getPlayerCount();
    return this.botVoteActive && count > 0 && this.botVoteAgreedIds.size >= count;
  }

  getBotVoteState(): BotFillVoteState {
    return {
      active: this.botVoteActive,
      agreedPlayerIds: [...this.botVoteAgreedIds],
    };
  }

  hasPassword(): boolean {
    return this.passwordHash !== null;
  }

  verifyPassword(password: string | undefined): 'ok' | 'required' | 'invalid' {
    if (!this.passwordHash) return 'ok';
    if (password === undefined || password === '') return 'required';
    return verifyPasswordHash(password, this.passwordHash) ? 'ok' : 'invalid';
  }

  getTurnDeadlineMs(): number | null {
    return this.turnDeadlineMs;
  }

  scheduleTurnTimer(onTimeout: () => void): number {
    this.clearTurnTimer();
    this.turnEpoch += 1;
    const expectedEpoch = this.turnEpoch;
    this.turnDeadlineMs = Date.now() + this.turnDurationMs;

    this.turnTimer = setTimeout(() => {
      this.turnTimer = null;
      if (this.engine.getPhase() !== 'playing' || this.turnEpoch !== expectedEpoch) {
        return;
      }
      onTimeout();
    }, this.turnDurationMs);

    return this.turnDeadlineMs;
  }

  clearTurnTimer(): void {
    if (this.turnTimer !== null) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
    this.turnEpoch += 1;
    this.turnDeadlineMs = null;
  }

  scheduleBotTimer(botId: number, delayMs: number, onFire: () => void): void {
    this.clearBotTimer(botId);
    const timer = setTimeout(() => {
      this.botTimers.delete(botId);
      onFire();
    }, delayMs);
    this.botTimers.set(botId, timer);
  }

  clearBotTimer(botId: number): void {
    const existing = this.botTimers.get(botId);
    if (existing) {
      clearTimeout(existing);
      this.botTimers.delete(botId);
    }
  }

  clearAllBotTimers(): void {
    for (const timer of this.botTimers.values()) {
      clearTimeout(timer);
    }
    this.botTimers.clear();
  }

  clearAllTimers(): void {
    this.clearTurnTimer();
    this.clearAllBotTimers();
    this.clearBotVoteTimers();
  }

  toSnapshot(): RoomSnapshot {
    return this.engine.toSnapshot(
      this.name,
      this.hasPassword(),
      this.turnDeadlineMs,
      this.turnDurationMs,
      this.engine.getPhase() === 'waiting' ? this.getBotVoteState() : undefined,
    );
  }
}
