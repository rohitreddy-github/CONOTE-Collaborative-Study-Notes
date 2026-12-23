export const BACKOFF_BASE_MS = 500;
export const BACKOFF_MAX_MS = 30_000;

/**
 * Exponential backoff with jitter: 0.5 s, 1 s, 2 s, 4 s … capped at 30 s, each ±25% at random so a
 * classroom of clients doesn't reconnect in lockstep after a server restart.
 */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempt));
  const jitter = base * 0.25 * (random() * 2 - 1);
  return Math.round(Math.min(BACKOFF_MAX_MS, Math.max(BACKOFF_BASE_MS / 2, base + jitter)));
}
