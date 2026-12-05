import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env by itself. Locally it is there; in production the variables are set
// directly and there is no file. `generate` needs no database, so an empty URL is fine for it.
try {
  process.loadEnvFile();
} catch {}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.DATABASE_URL ?? '' },
});
