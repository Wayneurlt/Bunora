import { execSync } from 'node:child_process';
import path from 'node:path';
import { Client } from 'pg';

/** Applies migrations to the test database once per run, after checking it is a UTF-8 test database. */
export default async function globalSetup() {
  require('./env');
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const { rows } = await db.query<{ enc: string }>('SELECT pg_encoding_to_char(encoding) AS enc FROM pg_database WHERE datname = current_database()');
  await db.end();
  if (rows[0]?.enc !== 'UTF8') {
    throw new Error(`The test database uses ${rows[0]?.enc} encoding; Bunora needs UTF8 (as in production). Recreate it with ENCODING 'UTF8' TEMPLATE template0.`);
  }
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env },
    stdio: 'pipe',
  });
}
