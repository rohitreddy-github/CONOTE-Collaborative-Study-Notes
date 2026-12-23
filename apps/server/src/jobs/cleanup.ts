import { TIMINGS } from '@conote/shared';
import type { AppContext } from '../context';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Hourly in-process maintenance. A Redis lock makes sure only one instance runs each round.
 * - Pages in the trash for more than 30 days are deleted forever.
 * - Automatic versions older than 30 days are removed (named/manual and restore versions are kept).
 * - Expired refresh tokens, password resets and stale presence entries are cleaned up.
 */
export async function runCleanup(ctx: AppContext, now = new Date()): Promise<void> {
  const { db } = ctx;
  const trashCutoff = new Date(now.getTime() - TIMINGS.trashRetentionDays * DAY_MS);
  const versionCutoff = new Date(now.getTime() - TIMINGS.autoVersionRetentionDays * DAY_MS);
  await db.page.deleteMany({ where: { deletedAt: { lt: trashCutoff } } });
  await db.pageVersion.deleteMany({ where: { kind: 'auto', name: null, createdAt: { lt: versionCutoff } } });
  await db.refreshToken.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.passwordReset.deleteMany({ where: { expiresAt: { lt: now } } });
  await ctx.presence.prune();
}

export function startJobs(ctx: AppContext): () => void {
  const tick = async () => {
    const lock = await ctx.redis.set('jobs:cleanup', ctx.instanceId, 'PX', HOUR_MS - 60_000, 'NX');
    if (!lock) return;
    await runCleanup(ctx).catch((err) => ctx.log.error({ err }, 'Cleanup job failed'));
  };
  const timer = setInterval(() => void tick(), HOUR_MS);
  timer.unref();
  const first = setTimeout(() => void tick(), 30_000);
  first.unref();
  return () => {
    clearInterval(timer);
    clearTimeout(first);
  };
}
