import { defineConfig, devices } from '@playwright/test';

/**
 * Default: starts a dedicated API server (database conote_e2e, Redis db 2) and the production web
 * build (vite preview, which proxies /api, /sync and /user-events to that server).
 *
 * E2E_MULTI=1: runs against `docker compose -f docker-compose.multi.yml up` instead. Nginx serves the
 * web app on :8080 (round robin) and pins :8081 to server 1 and :8082 to server 2, so the @multi test
 * can put its two users on different instances.
 */
const multi = process.env.E2E_MULTI === '1';
const API_PORT = 4100;
const WEB_PORT = 4173;
const E2E_DB = 'postgresql://conote:conote@localhost:5432/conote_e2e';

const serverEnv = {
  NODE_ENV: 'test',
  PORT: String(API_PORT),
  DATABASE_URL: E2E_DB,
  DIRECT_DATABASE_URL: E2E_DB,
  REDIS_URL: 'redis://localhost:6379/2',
  JWT_SECRET: 'e2e-only-secret-not-used-anywhere-else-0123456789',
  WEB_ORIGIN: `http://localhost:${WEB_PORT}`,
  SERVER_PUBLIC_URL: `http://localhost:${API_PORT}`,
  AUTH_RATE_LIMIT_MAX: '100000',
  API_RATE_LIMIT_MAX: '100000',
  LOG_LEVEL: 'warn',
};

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000, toHaveScreenshot: { maxDiffPixelRatio: 0.02 } },
  fullyParallel: false,
  workers: process.env.CI ? 1 : 2,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
  use: {
    baseURL: multi ? 'http://localhost:8080' : `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    viewport: { width: 1280, height: 860 },
    locale: 'en-GB',
    timezoneId: 'UTC',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 860 } } }],
  webServer: multi
    ? undefined
    : [
        {
          command: 'pnpm --filter @conote/server exec prisma migrate deploy && pnpm --filter @conote/server exec tsx src/index.ts',
          url: `http://localhost:${API_PORT}/api/health`,
          env: serverEnv,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
        {
          command: `pnpm --filter @conote/web build && pnpm --filter @conote/web exec vite preview --port ${WEB_PORT} --strictPort`,
          url: `http://localhost:${WEB_PORT}`,
          env: { VITE_DEV_API_TARGET: `http://localhost:${API_PORT}` },
          reuseExistingServer: !process.env.CI,
          timeout: 240_000,
        },
      ],
});
