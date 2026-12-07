import { defineConfig } from 'vitest/config';

export default defineConfig((c) => {
  return {
    test: {
      include: ['src/**/*.test.ts'],
      setupFiles: ['./vitest.setup.ts'],
      testTimeout: 15_000,
    },
  }
});
