import { describe, expect, it } from 'vitest';
import { ConnectionRateLimiter, TokenBucket } from './rateLimiter';

describe('TokenBucket', () => {
  it('allows a burst up to capacity, then refills over time', () => {
    const bucket = new TokenBucket(60, 60, 0);
    let allowed = 0;
    for (let i = 0; i < 100; i++) if (bucket.take(0)) allowed++;
    expect(allowed).toBe(60);
    expect(bucket.take(0)).toBe(false);
    // Half a second later, 30 tokens are back.
    let later = 0;
    for (let i = 0; i < 100; i++) if (bucket.take(500)) later++;
    expect(later).toBe(30);
  });

  it('never exceeds capacity after a long idle period', () => {
    const bucket = new TokenBucket(5, 5, 0);
    let allowed = 0;
    for (let i = 0; i < 20; i++) if (bucket.take(60_000)) allowed++;
    expect(allowed).toBe(5);
  });
});

describe('ConnectionRateLimiter', () => {
  it('limits, and disconnects after 10 seconds of continuous flooding', () => {
    const limiter = new ConnectionRateLimiter(60, 10_000, 0);
    const decisions = new Set<string>();
    // 200 messages per second for 11 seconds.
    let disconnectedAt: number | null = null;
    for (let t = 0; t <= 11_000 && disconnectedAt === null; t += 5) {
      const d = limiter.check(t);
      decisions.add(d);
      if (d === 'disconnect') disconnectedAt = t;
    }
    expect(decisions.has('limited')).toBe(true);
    expect(disconnectedAt).not.toBeNull();
    expect(disconnectedAt!).toBeGreaterThanOrEqual(10_000);
  });

  it('forgives a short burst once the client slows down', () => {
    const limiter = new ConnectionRateLimiter(60, 10_000, 0);
    for (let i = 0; i < 100; i++) limiter.check(0); // burst → limited
    // Then a calm 10 messages per second for 15 seconds: never disconnected.
    for (let t = 2000; t < 17_000; t += 100) expect(limiter.check(t)).toBe('ok');
  });
});
