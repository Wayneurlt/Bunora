import path from 'node:path';
import os from 'node:os';

/**
 * Tests ALWAYS run against TEST_DATABASE_URL (default: the local dev server's
 * bunora_test database) — never the DATABASE_URL in .env — because every test
 * file truncates all tables.
 */
const url = process.env.TEST_DATABASE_URL ?? 'postgresql://bunora:bunora@localhost:54329/bunora_test?schema=public';
if (!/test/i.test(new URL(url).pathname)) {
  throw new Error(`Refusing to run tests: database name in TEST_DATABASE_URL must contain "test" (${new URL(url).pathname}).`);
}
process.env.DATABASE_URL = url;
process.env.NODE_ENV = 'test';
process.env.UPLOAD_DIR = path.join(os.tmpdir(), 'bunora-test-uploads');
process.env.LOGIN_MAX_ATTEMPTS = '5';
