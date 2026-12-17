import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packs/*/key/**/*.test.ts', 'packages/*/src/**/*.test.ts', 'packs/*/tests/**/*.test.ts', 'apps/web/src/**/*.test.ts'],
    testTimeout: 120_000,
  },
});
