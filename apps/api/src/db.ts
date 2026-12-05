import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

/**
 * Prisma 7 reaches Postgres through the pg driver, which does not know Prisma's `?schema=` URL
 * parameter. The adapter gets the schema for Prisma's own queries, and the connection's search_path
 * gets it for raw SQL, as the old `?schema=` did for both.
 */
export function prismaOptions(url = process.env.DATABASE_URL ?? '') {
  const parsed = new URL(url);
  const schema = parsed.searchParams.get('schema') ?? undefined;
  parsed.searchParams.delete('schema');
  // JIT compiles any query the planner costs high, and on our small tables that compile is most of the time: a
  // per-project customer count ran 1 s with it and 7 ms without on production.
  const options = [parsed.searchParams.get('options'), schema && `-c search_path=${schema}`, '-c jit=off'].filter(Boolean).join(' ');
  parsed.searchParams.set('options', options);
  return { adapter: new PrismaPg({ connectionString: parsed.toString() }, { schema }) };
}

export const newPrisma = (url?: string) => new PrismaClient(prismaOptions(url));
