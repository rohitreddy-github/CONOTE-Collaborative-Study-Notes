import { defineConfig } from 'vitest/config';

// Unit tests: fast, no database or Redis.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
