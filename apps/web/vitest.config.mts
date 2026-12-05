import { defineConfig } from 'vitest/config';

// Next compiles JSX itself (tsconfig "preserve"); the tests need it compiled for them.
export default defineConfig({ oxc: { jsx: { runtime: 'automatic' } }, test: { include: ['src/**/*.test.ts'] } });
