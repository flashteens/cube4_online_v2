/**
 * Cube4 Online — Authoritative GameRoom Wrapper
 * Combines @cube4/shared MatchEngine with salted password auth & server-authoritative timers.
 * Author: FlashTeens
 */
import crypto from 'node:crypto';
import { MatchEngine, type RngIntFn, type RoomSnapshot } from '@cube4/shared';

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

  toSnapshot(): RoomSnapshot {
    return this.engine.toSnapshot(
      this.name,
      this.hasPassword(),
      this.turnDeadlineMs,
      this.turnDurationMs,
    );
  }
}
