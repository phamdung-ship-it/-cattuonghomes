import { workerUrl } from './global-setup';

// Runs in each worker before its test files load, so every Prisma client there reaches that worker's own copy.
process.env.DATABASE_URL = workerUrl(process.env.TEST_DATABASE_URL ?? '', process.env.VITEST_POOL_ID ?? '1');
