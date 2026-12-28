#!/usr/bin/env node
/**
 * Adds the Bunora API to the website's Vercel build output, so the whole
 * system deploys as ONE Vercel project.
 *
 * Run after `nuxt build` has written apps/web/.vercel/output (Nitro's Vercel
 * preset). It:
 *   1. traces every file the compiled API needs (apps/api/api/index.js and
 *      what it requires, including node_modules and native binaries);
 *   2. copies them into a function folder `functions/__bunora_api.func`, keeping
 *      their paths relative to the repository root;
 *   3. routes /api/* to that function, ahead of the website's own routes.
 *
 * The function receives the original request URL, so the Nest app sees
 * /api/... exactly as it does locally.
 */
import { nodeFileTrace } from '@vercel/nft';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'apps/web/.vercel/output');
const entry = 'apps/api/api/index.js';
const funcName = '__bunora_api';
const funcDir = path.join(output, 'functions', `${funcName}.func`);

if (!existsSync(path.join(output, 'config.json'))) {
  throw new Error(`No Vercel build output at ${output}. Run the Nuxt build with the Vercel preset first.`);
}
if (!existsSync(path.join(root, 'apps/api/dist/serverless.js'))) {
  throw new Error('apps/api/dist is missing. Build the API first (npm run build -w @bunora/api).');
}

// 1. Trace
const { fileList, warnings } = await nodeFileTrace([path.join(root, entry)], { base: root, processCwd: path.join(root, 'apps/api') });
for (const w of warnings) {
  // Optional Nest integrations (microservices, websockets, class-validator…) are not installed; that is expected.
  if (!/Cannot find module/.test(String(w.message))) console.warn('[trace]', w.message);
}

// 2. Copy (workspace symlinks such as node_modules/@bunora/shared become real folders)
rmSync(funcDir, { recursive: true, force: true });
let count = 0;
for (const rel of fileList) {
  const src = path.join(root, rel);
  const dest = path.join(funcDir, rel);
  const stat = lstatSync(src);
  mkdirSync(path.dirname(dest), { recursive: true });
  if (stat.isSymbolicLink()) cpSync(src, dest, { recursive: true, dereference: true });
  else if (stat.isFile()) cpSync(src, dest);
  else continue;
  count++;
}
writeFileSync(
  path.join(funcDir, '.vc-config.json'),
  JSON.stringify(
    {
      runtime: 'nodejs22.x',
      handler: entry,
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      maxDuration: 60,
      regions: ['fra1'],
    },
    null,
    2,
  ),
);

// 3. Route /api/* to the API function before anything else handles it
const configPath = path.join(output, 'config.json');
const config = JSON.parse(readFileSync(configPath, 'utf8'));
const route = { src: '^/api(?:/.*)?$', dest: `/${funcName}` };
config.routes = (config.routes ?? []).filter((r) => r.dest !== route.dest);
const firstStop = config.routes.findIndex((r) => !r.continue);
config.routes.splice(firstStop === -1 ? config.routes.length : firstStop, 0, route);
writeFileSync(configPath, JSON.stringify(config, null, 2));

console.log(`Bunora API function: ${count} files traced into functions/${funcName}.func; /api/* routed to it.`);
