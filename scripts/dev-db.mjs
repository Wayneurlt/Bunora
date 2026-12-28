/**
 * Local development PostgreSQL without Docker or a system install.
 * Runs a real PostgreSQL 17 server (embedded-postgres binaries) on port 54329,
 * persisting data in ./.dev-db. Creates the `bunora` and `bunora_test` databases.
 *
 *   npm run db:start      (leave running; Ctrl+C to stop)
 *
 * For production use a managed PostgreSQL or docker-compose.yml instead.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import EmbeddedPostgres from 'embedded-postgres';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, '.dev-db');
const port = Number(process.env.DEV_DB_PORT ?? 54329);

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'bunora',
  password: 'bunora',
  port,
  persistent: true,
  // Match production: UTF-8 regardless of the Windows code page.
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  onLog: () => {},
});

const fresh = !fs.existsSync(path.join(dataDir, 'PG_VERSION'));
if (fresh) await pg.initialise();
await pg.start();
const admin = pg.getPgClient();
await admin.connect();
for (const db of ['bunora', 'bunora_test']) {
  const { rows } = await admin.query('SELECT pg_encoding_to_char(encoding) AS enc FROM pg_database WHERE datname = $1', [db]);
  if (rows.length === 0) {
    await admin.query(`CREATE DATABASE ${db} ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C' TEMPLATE template0`);
    console.log(`created database ${db}`);
  } else if (rows[0].enc !== 'UTF8') {
    console.warn(`warning: database ${db} uses ${rows[0].enc}; Bunora needs UTF8. Drop it and restart this script to recreate it.`);
  }
}
await admin.end();
console.log(`PostgreSQL ready on postgresql://bunora:bunora@localhost:${port}/bunora`);

const shutdown = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
setInterval(() => {}, 1 << 30);
