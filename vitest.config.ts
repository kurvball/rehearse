import { defineConfig } from 'vitest/config';

// One worker, one file at a time: the machine is shared, and browser tests are heavy.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    minWorkers: 1,
    pool: 'forks',
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
