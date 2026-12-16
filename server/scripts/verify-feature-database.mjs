import 'dotenv/config';
import pg from 'pg';
import { spawnSync } from 'node:child_process';
const source = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1'].includes(source.hostname))
  throw new Error('Local test database required');
const database = 'space_sync_features_20261216';
const client = new pg.Client({ connectionString: source.toString() });
await client.connect();
if (
  !(
    await client.query('SELECT 1 FROM pg_database WHERE datname=$1', [database])
  ).rowCount
)
  await client.query(`CREATE DATABASE "${database}"`);
await client.end();
source.pathname = `/${database}`;
const env = { ...process.env, DATABASE_URL: source.toString() };
for (const args of [
  ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
  ['node_modules/vitest/vitest.mjs', 'run', '--config', 'vitest.config.e2e.ts'],
]) {
  const result = spawnSync(process.execPath, args, { env, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
