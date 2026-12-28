import 'dotenv/config';
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'ts-node --transpile-only prisma/seed.ts',
  },
  datasource: {
    // `prisma generate` (run during builds) never connects, so a missing
    // DATABASE_URL must not fail it. Commands that do connect (migrate,
    // studio) report the empty URL themselves.
    url: process.env.DATABASE_URL ?? '',
  },
});
