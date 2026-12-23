import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  CURSOR_COLORS,
  TIMINGS,
  authResponseSchema,
  changePasswordSchema,
  deleteAccountSchema,
  forgotSchema,
  loginSchema,
  resetSchema,
  signupSchema,
  updateMeSchema,
  userSchema,
} from '@conote/shared';
import type { AppContext } from '../context';
import { hashPassword, verifyPassword } from '../auth/password';
import { issueRefreshToken, revokeRefreshToken, rotateRefreshToken } from '../auth/refreshTokens';
import { out, parse, requireAuth, userIdOf } from '../http';
import { randomToken, sha256 } from '../lib/crypto';
import { HttpError, conflict, unauthorized } from '../lib/errors';
import { userDto } from '../services/mappers';

export const REFRESH_COOKIE = 'conote_rt';
const COOKIE_PATH = '/api/auth';
const DAY_S = 24 * 60 * 60;

// A real argon2 hash of a random string, used to keep login timing the same for unknown emails.
let dummyHash: Promise<string> | null = null;

export function authRoutes(api: FastifyInstance, ctx: AppContext): void {
  const { db, config } = ctx;
  const authLimit = {
    config: {
      rateLimit: { max: config.AUTH_RATE_LIMIT_MAX, timeWindow: '15 minutes', keyGenerator: (req: FastifyRequest) => req.ip },
    },
  };

  const setRefreshCookie = (reply: FastifyReply, token: string) => {
    reply.setCookie(REFRESH_COOKIE, token, {
      httpOnly: true,
      secure: config.NODE_ENV === 'production' || config.COOKIE_SAMESITE === 'none',
      sameSite: config.COOKIE_SAMESITE,
      path: COOKIE_PATH,
      maxAge: TIMINGS.refreshTokenDays * DAY_S,
    });
  };
  const clearRefreshCookie = (reply: FastifyReply) => reply.clearCookie(REFRESH_COOKIE, { path: COOKIE_PATH });

  const startSession = async (req: FastifyRequest, reply: FastifyReply, userId: string) => {
    const refresh = await issueRefreshToken(ctx.refreshStore, userId, { userAgent: req.headers['user-agent'] });
    setRefreshCookie(reply, refresh);
    return ctx.tokens.sign(userId);
  };

  api.post('/auth/signup', authLimit, async (req, reply) => {
    const input = parse(signupSchema, req.body);
    const existing = await db.user.findUnique({ where: { email: input.email } });
    if (existing) throw conflict('An account with this email already exists');
    const user = await db.user.create({
      data: {
        email: input.email,
        name: input.name,
        passwordHash: await hashPassword(input.password),
        cursorColor: CURSOR_COLORS[Math.floor(Math.random() * CURSOR_COLORS.length)]!,
      },
    });
    const accessToken = await startSession(req, reply, user.id);
    return reply.status(201).send(out(authResponseSchema, { accessToken, user: userDto(user) }));
  });

  api.post('/auth/login', authLimit, async (req, reply) => {
    const input = parse(loginSchema, req.body);
    const user = await db.user.findUnique({ where: { email: input.email } });
    if (!user || user.deletedAt) {
      dummyHash ??= hashPassword(randomToken());
      await verifyPassword(await dummyHash, input.password);
      throw unauthorized('Wrong email or password');
    }
    if (!(await verifyPassword(user.passwordHash, input.password))) throw unauthorized('Wrong email or password');
    const accessToken = await startSession(req, reply, user.id);
    return out(authResponseSchema, { accessToken, user: userDto(user) });
  });

  api.post('/auth/refresh', async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE];
    if (!token) throw unauthorized('No session');
    const result = await rotateRefreshToken(ctx.refreshStore, token, { userAgent: req.headers['user-agent'] });
    if (!result.ok) {
      clearRefreshCookie(reply);
      throw unauthorized(result.reason === 'reused' ? 'Session ended for security reasons' : 'Session expired');
    }
    const user = await db.user.findUnique({ where: { id: result.userId } });
    if (!user || user.deletedAt) {
      clearRefreshCookie(reply);
      throw unauthorized('Account not found');
    }
    setRefreshCookie(reply, result.token);
    return out(authResponseSchema, { accessToken: await ctx.tokens.sign(user.id), user: userDto(user) });
  });

  api.post('/auth/logout', async (req, reply) => {
    const token = req.cookies[REFRESH_COOKIE];
    if (token) await revokeRefreshToken(ctx.refreshStore, token);
    clearRefreshCookie(reply);
    return reply.status(204).send();
  });

  api.post('/auth/logout-all', { preHandler: requireAuth }, async (req, reply) => {
    await ctx.refreshStore.revokeAllForUser(userIdOf(req));
    clearRefreshCookie(reply);
    return reply.status(204).send();
  });

  api.post('/auth/forgot', authLimit, async (req, reply) => {
    const { email } = parse(forgotSchema, req.body);
    const user = await db.user.findUnique({ where: { email } });
    // Always answer the same way, so this can't be used to find out who has an account.
    if (user && !user.deletedAt) {
      const token = randomToken(32);
      await db.passwordReset.create({
        data: {
          userId: user.id,
          tokenHash: sha256(token),
          expiresAt: new Date(Date.now() + TIMINGS.passwordResetMinutes * 60_000),
        },
      });
      await ctx.mailer.send({
        to: user.email,
        subject: 'Reset your CoNote password',
        text: `Hi ${user.name},\n\nReset your password with this link (valid for 30 minutes, once):\n${config.WEB_ORIGIN}/reset-password?token=${token}\n\nIf you didn't ask for this, ignore this email.`,
      });
    }
    return reply.status(204).send();
  });

  api.post('/auth/reset', authLimit, async (req, reply) => {
    const input = parse(resetSchema, req.body);
    const reset = await db.passwordReset.findUnique({ where: { tokenHash: sha256(input.token) } });
    if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
      throw new HttpError('VALIDATION_ERROR', 'This reset link is invalid or has expired');
    }
    // Single use: only one request can flip used_at from null.
    const claimed = await db.passwordReset.updateMany({ where: { id: reset.id, usedAt: null }, data: { usedAt: new Date() } });
    if (claimed.count !== 1) throw new HttpError('VALIDATION_ERROR', 'This reset link was already used');
    await db.user.update({ where: { id: reset.userId }, data: { passwordHash: await hashPassword(input.password) } });
    await ctx.refreshStore.revokeAllForUser(reset.userId);
    return reply.status(204).send();
  });

  /* ---------- me ---------- */

  api.get('/me', { preHandler: requireAuth }, async (req) => {
    const user = await db.user.findUnique({ where: { id: userIdOf(req) } });
    if (!user || user.deletedAt) throw unauthorized('Account not found');
    return out(userSchema, userDto(user));
  });

  api.patch('/me', { preHandler: requireAuth }, async (req) => {
    const input = parse(updateMeSchema, req.body);
    const user = await db.user.update({ where: { id: userIdOf(req) }, data: input });
    return out(userSchema, userDto(user));
  });

  api.post('/me/password', { preHandler: requireAuth }, async (req, reply) => {
    const input = parse(changePasswordSchema, req.body);
    const userId = userIdOf(req);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw new HttpError('VALIDATION_ERROR', 'Current password is wrong');
    }
    await db.user.update({ where: { id: userId }, data: { passwordHash: await hashPassword(input.newPassword) } });
    // Sign out every other device; this one gets a fresh session.
    await ctx.refreshStore.revokeAllForUser(userId);
    const accessToken = await startSession(req, reply, userId);
    return { accessToken };
  });

  api.delete('/me', { preHandler: requireAuth }, async (req, reply) => {
    const input = parse(deleteAccountSchema, req.body);
    const userId = userIdOf(req);
    const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      throw new HttpError('VALIDATION_ERROR', 'Password is wrong');
    }
    const owned = await db.group.findMany({
      where: { ownerId: userId, deletedAt: null },
      select: { id: true, _count: { select: { members: true } } },
    });
    if (owned.some((g) => g._count.members > 1)) {
      throw conflict('Transfer ownership of your groups with other members first');
    }
    await db.$transaction([
      db.group.updateMany({ where: { ownerId: userId, deletedAt: null }, data: { deletedAt: new Date() } }),
      db.groupMember.deleteMany({ where: { userId } }),
      db.user.update({
        where: { id: userId },
        data: { deletedAt: new Date(), email: `deleted-${userId}@deleted.invalid`, name: 'Deleted user', passwordHash: '' },
      }),
    ]);
    await ctx.refreshStore.revokeAllForUser(userId);
    clearRefreshCookie(reply);
    return reply.status(204).send();
  });
}
