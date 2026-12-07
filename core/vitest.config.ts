import { defineConfig } from 'vitest/config';
import { loadEnv } from 'vite'

export default defineConfig((c) => {
  const env = loadEnv(c.mode as string ?? 'test', process.cwd(), '')
  return {
    test: {
      include: ['src/**/*.test.ts'],
      setupFiles: ['./vitest.setup.ts'],
      testTimeout: 15_000,
      env,
    }
  }
});
