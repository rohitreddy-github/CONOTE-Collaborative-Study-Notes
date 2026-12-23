import { defineConfig } from 'vitest/config';

/**
 * Integration tests: real Postgres + Redis (docker compose, or CI service containers).
 * They share one test database, so files run one at a time.
 */
const env = {
  NODE_ENV: 'test',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://conote:conote@localhost:5432/conote_test',
  DIRECT_DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://conote:conote@localhost:5432/conote_test',
  REDIS_URL: process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1',
  JWT_SECRET: 'test-secret-for-integration-tests-only-0123456789',
  WEB_ORIGIN: 'http://localhost:5173',
  SERVER_PUBLIC_URL: 'http://localhost:4000',
  AUTH_RATE_LIMIT_MAX: '100000',
  API_RATE_LIMIT_MAX: '100000',
  LOG_LEVEL: 'silent',
  RESEND_API_KEY: '',
  SUPABASE_URL: '',
  SUPABASE_SERVICE_KEY: '',
};

export default defineConfig({
  test: {
    include: ['test/**/*.int.test.ts'],
    environment: 'node',
    env,
    globalSetup: ['test/globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
