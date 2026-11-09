import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC is needed so Nest's decorator metadata (emitDecoratorMetadata) works under Vitest.
const plugins = [swc.vite({ module: { type: 'es6' } })];

export default defineConfig({
  test: {
    projects: [
      {
        plugins,
        test: { name: 'unit', include: ['src/**/*.spec.ts'], environment: 'node' },
      },
      {
        plugins,
        test: {
          name: 'integration',
          include: ['test/**/*.int.ts'],
          environment: 'node',
          globalSetup: ['test/global-setup.ts'],
          // Set before any module is imported (app.module reads LOG_LEVEL at import time).
          env: { NODE_ENV: 'test', LOG_LEVEL: 'error', OUTBOX_WORKER: 'off' },
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
