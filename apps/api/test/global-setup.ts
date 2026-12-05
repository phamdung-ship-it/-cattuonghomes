import { execSync } from 'child_process';
import { loadEnv } from 'vite';
import { newPrisma } from '../src/db';

/** The test database of one worker: the base name with `_w<n>`, so files run side by side without sharing tables. */
export function workerUrl(base: string, worker: string | number) {
  const u = new URL(base);
  u.pathname = `${u.pathname}_w${worker}`;
  return u.toString();
}

/**
 * Migrates the base test database once, then copies it for each worker. A copy from a template takes a fraction of a
 * second, where `prisma migrate deploy` in every file cost two to three seconds each, 180 times over.
 */
export default async function setup() {
  // The config's `env` reaches the workers only; this runs before them, in the main process.
  const env = loadEnv('', `${__dirname}/..`, '');
  const base = env.TEST_DATABASE_URL;
  if (!base) throw new Error('TEST_DATABASE_URL must be set; see vitest.config.mts');
  execSync('npx prisma migrate deploy', { cwd: `${__dirname}/..`, env: { ...process.env, DATABASE_URL: base }, stdio: 'ignore' });
  const admin = new URL(base);
  const name = admin.pathname.slice(1);
  admin.pathname = '/postgres';
  const db = newPrisma(admin.toString());
  try {
    for (let w = 1; w <= Number(env.TEST_WORKERS ?? 2); w++) {
      await db.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}_w${w}" WITH (FORCE)`);
      await db.$executeRawUnsafe(`CREATE DATABASE "${name}_w${w}" TEMPLATE "${name}"`);
    }
  } finally {
    await db.$disconnect();
  }
}
