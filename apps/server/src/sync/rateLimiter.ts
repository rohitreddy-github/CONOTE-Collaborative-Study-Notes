/** A classic token bucket: holds up to `capacity` tokens and refills `refillPerSecond` tokens per second. */
export class TokenBucket {
  private tokens: number;
  private last: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSecond: number,
    now: number = Date.now(),
  ) {
    this.tokens = capacity;
    this.last = now;
  }

  take(now: number = Date.now()): boolean {
    const elapsed = Math.max(0, now - this.last) / 1000;
    this.tokens = Math.min(this.capacity, this.tokens + elapsed * this.refillPerSecond);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export type RateDecision = 'ok' | 'limited' | 'disconnect';

/**
 * Per-connection limiter for document updates. Over the limit → 'limited' (the message is dropped).
 * If the client stays over the limit for `disconnectAfterMs` → 'disconnect'. Being "over the limit"
 * ends once a full second passes without a rejected message.
 */
export class ConnectionRateLimiter {
  private readonly bucket: TokenBucket;
  private limitedSince: number | null = null;
  private lastRejectedAt = 0;

  constructor(
    perSecond: number,
    private readonly disconnectAfterMs: number,
    now: number = Date.now(),
  ) {
    this.bucket = new TokenBucket(perSecond, perSecond, now);
  }

  check(now: number = Date.now()): RateDecision {
    if (this.bucket.take(now)) {
      if (this.limitedSince !== null && now - this.lastRejectedAt > 1000) this.limitedSince = null;
      return 'ok';
    }
    this.lastRejectedAt = now;
    this.limitedSince ??= now;
    return now - this.limitedSince >= this.disconnectAfterMs ? 'disconnect' : 'limited';
  }
}
