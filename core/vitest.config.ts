import { defineConfig } from 'vitest/config';

export default defineConfig((c) => {
  return {
    test: {
      include: ['src/**/*.test.ts'],
      setupFiles: ['./vitest.setup.ts'],
      testTimeout: 15_000,
      hookTimeout: 30_000,
      maxWorkers: 2,
    },
  }
});
