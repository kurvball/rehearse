import { defineConfig } from 'vitest/config';
import { NOT_YET_ON_WINDOWS } from './test/not-yet-on-windows.ts';

const literally = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const notYetOnWindows = new RegExp(
  `^(?!(?:${Object.values(NOT_YET_ON_WINDOWS).flat().map(literally).join('|')})$)`,
);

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
    ...(process.platform === 'win32' && { testNamePattern: notYetOnWindows }),
  },
});
