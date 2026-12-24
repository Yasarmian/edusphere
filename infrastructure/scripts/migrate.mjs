#!/usr/bin/env node
// Offline-capable migration runner.
// Applies prisma/migrations/*/migration.sql in order and records them in the
// standard `_prisma_migrations` table using Prisma's checksum format, so the
// regular `prisma migrate deploy` / `migrate status` commands remain compatible.
//
// Use it when the Prisma schema-engine binary cannot be downloaded
// (air-gapped servers, restricted proxies). Normal installs can use
// `pnpm db:deploy` instead.
//
//   node infrastructure/scripts/migrate.mjs            # uses DATABASE_URL
//   node infrastructure/scripts/migrate.mjs --url <postgres-url>
//   node infrastructure/scripts/migrate.mjs --reset    # DROP + recreate public schema (dev/test only)
import 'dotenv/config';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const urlIdx = args.indexOf('--url');
const url = urlIdx >= 0 ? args[urlIdx + 1] : process.env.DATABASE_URL;
const reset = args.includes('--reset');
if (!url) {
  console.error('DATABASE_URL is not set');
  process.exit(1);
}
if (reset && process.env.NODE_ENV === 'production') {
  console.error('Refusing to --reset when NODE_ENV=production');
  process.exit(1);
}

const migrationsDir = join(root, 'prisma', 'migrations');
const migrations = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(migrationsDir, d.name, 'migration.sql')))
  .map((d) => d.name)
  .sort();

const client = new pg.Client({ connectionString: url.replace(/\?schema=\w+/, '') });
await client.connect();
try {
  if (reset) {
    await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    console.log('Schema reset.');
  }
  await client.query(`CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
    "id" VARCHAR(36) PRIMARY KEY NOT NULL,
    "checksum" VARCHAR(64) NOT NULL,
    "finished_at" TIMESTAMPTZ,
    "migration_name" VARCHAR(255) NOT NULL,
    "logs" TEXT,
    "rolled_back_at" TIMESTAMPTZ,
    "started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "applied_steps_count" INTEGER NOT NULL DEFAULT 0)`);
  const { rows } = await client.query(
    'SELECT migration_name, checksum FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
  );
  const applied = new Map(rows.map((r) => [r.migration_name, r.checksum]));
  let count = 0;
  for (const name of migrations) {
    const sql = readFileSync(join(migrationsDir, name, 'migration.sql'), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    if (applied.has(name)) {
      if (applied.get(name) !== checksum) {
        console.warn(`WARNING: migration ${name} was modified after being applied.`);
      }
      continue;
    }
    const id = randomUUID();
    process.stdout.write(`Applying ${name} ... `);
    await client.query('BEGIN');
    try {
      await client.query(
        'INSERT INTO "_prisma_migrations"(id, checksum, migration_name, started_at) VALUES ($1,$2,$3, now())',
        [id, checksum, name],
      );
      await client.query(sql);
      await client.query(
        'UPDATE "_prisma_migrations" SET finished_at = now(), applied_steps_count = 1 WHERE id = $1',
        [id],
      );
      await client.query('COMMIT');
      console.log('done');
      count++;
    } catch (err) {
      await client.query('ROLLBACK');
      console.log('FAILED');
      throw err;
    }
  }
  console.log(count ? `${count} migration(s) applied.` : 'Database is up to date.');
} finally {
  await client.end();
}
