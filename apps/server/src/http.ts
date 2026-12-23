import type { FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { HttpError } from './lib/errors';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string | null;
    authError: 'expired' | 'invalid' | null;
  }
}

/** Validates input with a zod schema from packages/shared. Throws a 400 with the first problem. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.length ? `${issue.path.join('.')}: ` : '';
    throw new HttpError('VALIDATION_ERROR', `${where}${issue?.message ?? 'Invalid input'}`);
  }
  return result.data;
}

/** Validates an outgoing body against its shared schema before sending it. */
export function out<S extends z.ZodType>(schema: S, data: z.input<S>): z.output<S> {
  return schema.parse(data);
}

/** The logged-in user's id, or a 401. */
export function userIdOf(req: FastifyRequest): string {
  if (req.userId) return req.userId;
  if (req.authError === 'expired') throw new HttpError('TOKEN_EXPIRED', 'Access token expired');
  throw new HttpError('UNAUTHORIZED', 'Please log in');
}

export async function requireAuth(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  userIdOf(req);
}

export type IdParams = { id: string };
