/**
 * Per-socket token-bucket rate limiter.
 * Author: FlashTeens
 */

export class TokenBucketRateLimiter {
  private tokens: number;
  private lastRefillMs: number;
  private consecutiveViolations = 0;

  constructor(
    private readonly capacity = 20,
    private readonly refillPerSecond = 10,
    private readonly maxViolationsBeforeClose = 3,
  ) {
    this.tokens = capacity;
    this.lastRefillMs = Date.now();
  }

  consume(nowMs = Date.now()): { allowed: boolean; shouldClose: boolean } {
    const elapsedSec = Math.max(0, (nowMs - this.lastRefillMs) / 1000);
    if (elapsedSec > 0) {
      this.tokens = Math.min(this.capacity, this.tokens + elapsedSec * this.refillPerSecond);
      this.lastRefillMs = nowMs;
    }

    if (this.tokens >= 1) {
      this.tokens -= 1;
      this.consecutiveViolations = 0;
      return { allowed: true, shouldClose: false };
    }

    this.consecutiveViolations += 1;
    return {
      allowed: false,
      shouldClose: this.consecutiveViolations >= this.maxViolationsBeforeClose,
    };
  }
}
