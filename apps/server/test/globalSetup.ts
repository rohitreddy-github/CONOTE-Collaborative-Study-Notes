import { execSync } from 'node:child_process';

/** Applies migrations to the test database once before the integration suite. */
export default function setup(): void {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://conote:conote@localhost:5432/conote_test';
  execSync('npx prisma migrate deploy', {
    stdio: 'pipe',
    env: { ...process.env, DATABASE_URL: url, DIRECT_DATABASE_URL: url },
  });
}
