import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load .env from the server folder or the repo root (local dev). In production the host sets env vars.
for (const path of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(path)) dotenv.config({ path, quiet: true });
}

const emptyToUndefined = (v: unknown) => (v === '' ? undefined : v);
const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  WEB_ORIGIN: z.string().url(),
  SERVER_PUBLIC_URL: z.string().url(),
  RESEND_API_KEY: optionalString,
  EMAIL_FROM: z.string().default('CoNote <onboarding@resend.dev>'),
  SUPABASE_URL: optionalString,
  SUPABASE_SERVICE_KEY: optionalString,
  STORAGE_BUCKET: z.string().default('attachments'),
  COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),
  /** Requests per 15 minutes per IP for login/signup/forgot. Raised in tests. */
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  /** Requests per minute per user for the rest of the API. */
  API_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
  /** Random id for this server instance (Redis pub/sub). Generated if not set. */
  INSTANCE_ID: optionalString,
  /** Set to "1" to expose /api/debug/metrics (used by the load test). */
  ENABLE_DEBUG_METRICS: z.preprocess(emptyToUndefined, z.enum(['0', '1']).default('0')),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // On Render, the service's public URL is provided as RENDER_EXTERNAL_URL.
  const parsed = envSchema.safeParse({ ...env, SERVER_PUBLIC_URL: env.SERVER_PUBLIC_URL || env.RENDER_EXTERNAL_URL });
  if (!parsed.success) {
    // Print only the names of the problem variables, never their values.
    const problems = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid server configuration:\n${problems.join('\n')}`);
  }
  return parsed.data;
}
