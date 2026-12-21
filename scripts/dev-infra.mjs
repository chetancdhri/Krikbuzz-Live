#!/usr/bin/env node
/**
 * Local infrastructure without Docker: starts a real PostgreSQL (via the
 * embedded-postgres package) and a real redis-server, for development and
 * integration tests. With Docker available, prefer `docker compose up`.
 *
 *   PG_PORT (5433) REDIS_PORT (6380) REDIS_SERVER_BIN (auto-detected)
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PG_PORT = Number(process.env.PG_PORT ?? 5433);
const REDIS_PORT = Number(process.env.REDIS_PORT ?? 6380);
const dataDir = path.join(root, '.data');
mkdirSync(dataDir, { recursive: true });

function findRedis() {
  if (process.env.REDIS_SERVER_BIN) return process.env.REDIS_SERVER_BIN;
  const tools = path.join(root, '.tools');
  if (existsSync(tools)) {
    for (const d of readdirSync(tools)) {
      const p = path.join(tools, d, 'src', 'redis-server');
      if (d.startsWith('redis-') && existsSync(p)) return p;
    }
  }
  return 'redis-server';
}

const { default: EmbeddedPostgres } = await import('embedded-postgres');
const pgDir = path.join(dataDir, 'pg');
const pg = new EmbeddedPostgres({
  databaseDir: pgDir,
  user: 'postgres',
  password: 'postgres',
  port: PG_PORT,
  persistent: true,
  onLog: () => {},
});
if (!existsSync(path.join(pgDir, 'PG_VERSION'))) await pg.initialise();
await pg.start();
for (const db of ['krikbuzz', 'krikbuzz_test']) {
  try { await pg.createDatabase(db); } catch { /* exists */ }
}
console.log(`[infra] PostgreSQL ready  postgresql://postgres:postgres@localhost:${PG_PORT}/krikbuzz`);

const redis = spawn(findRedis(), ['--port', String(REDIS_PORT), '--save', '', '--appendonly', 'no'], { stdio: ['ignore', 'pipe', 'inherit'] });
redis.stdout.on('data', (b) => { if (String(b).includes('Ready to accept')) console.log(`[infra] Redis ready       redis://localhost:${REDIS_PORT}`); });
redis.on('exit', (c) => { console.log('[infra] redis exited', c); });

let stopping = false;
async function stop() {
  if (stopping) return; stopping = true;
  console.log('[infra] stopping…');
  redis.kill('SIGTERM');
  await pg.stop().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
