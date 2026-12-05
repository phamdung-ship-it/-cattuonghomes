import swc from 'unplugin-swc';
import { loadEnv } from 'vite';
import { defineConfig } from 'vitest/config';

const env = loadEnv('', import.meta.dirname, '');

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts', 'test/**/*.e2e.spec.ts'],
    // Set before any test file loads, so the Prisma client can never pick up the dev database
    // from .env: the e2e suite truncates every table it touches.
    env: { DATABASE_URL: env.TEST_DATABASE_URL ?? '', TEST_DATABASE_URL: env.TEST_DATABASE_URL ?? '', TEST_WORKERS: env.TEST_WORKERS ?? '2' },
    // Migrated once, then copied per worker (test/global-setup.ts), so files run side by side on their own database.
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/worker-env.ts'],
    pool: 'forks',
    // Each worker holds a Nest app and a Prisma pool; TEST_WORKERS raises it on a machine with room.
    maxWorkers: Number(env.TEST_WORKERS ?? 2),
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
  // Nest needs decorator metadata, which esbuild does not emit.
  plugins: [swc.vite({ module: { type: 'es6' } })],
});
