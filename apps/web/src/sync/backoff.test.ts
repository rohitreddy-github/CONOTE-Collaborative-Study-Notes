import { describe, expect, it } from 'vitest';
import { backoffDelay } from './backoff';

describe('backoffDelay', () => {
  it('doubles from 0.5 s without jitter', () => {
    const mid = () => 0.5; // jitter of zero
    expect([0, 1, 2, 3, 4].map((a) => backoffDelay(a, mid))).toEqual([500, 1000, 2000, 4000, 8000]);
  });

  it('caps at 30 s even with positive jitter', () => {
    expect(backoffDelay(6, () => 0.5)).toBe(30_000);
    expect(backoffDelay(20, () => 1)).toBe(30_000);
  });

  it('applies ±25% jitter', () => {
    expect(backoffDelay(2, () => 0)).toBe(1500);
    expect(backoffDelay(2, () => 1)).toBe(2500);
    for (let i = 0; i < 100; i++) {
      const d = backoffDelay(3);
      expect(d).toBeGreaterThanOrEqual(3000);
      expect(d).toBeLessThanOrEqual(5000);
    }
  });
});
