/** Backup → encryption → integrity verification → actual restore into a scratch database. */
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { createWorld, World } from './helpers';
import { BackupService, pgEnv } from '../src/modules/system/backup.service';

let w: World;
const scratch = 'edusphere_restore_check';

beforeAll(async () => {
  w = await createWorld();
}, 120_000);

afterAll(async () => {
  await w?.app.close();
  try { execFileSync('dropdb', ['--if-exists', scratch], { env: { ...process.env, ...pgEnv(process.env.DATABASE_URL!) } }); } catch { /* ignore */ }
  rmSync(join(process.cwd(), '..', '..', 'backups-test'), { recursive: true, force: true });
});

test('encrypted backup can be verified and restored', async () => {
  const admin = await w.login('admin');
  const created = await admin.post('/api/v1/system/backups');
  expect(created.status).toBe(201);
  expect(created.body.data.status).toBe('SUCCEEDED');
  expect(created.body.data.encrypted).toBe(true);
  const verify = await admin.post(`/api/v1/system/backups/${created.body.data.id}/verify`);
  expect(verify.status).toBe(201);
  expect(verify.body.data.verified).toBe(true);
  expect(verify.body.data.tablesWithData).toBeGreaterThan(10);

  // restore into a scratch database and compare row counts
  const svc = w.app.get(BackupService);
  const enc = join(svc.dir, created.body.data.fileName);
  const plain = join(svc.dir, 'restore-test.dump');
  await svc.decryptFile(enc, plain);
  const envs = { ...process.env, ...pgEnv(process.env.DATABASE_URL!) };
  execFileSync('dropdb', ['--if-exists', scratch], { env: envs });
  execFileSync('createdb', [scratch], { env: envs });
  execFileSync('pg_restore', ['--no-owner', '--no-privileges', '-d', scratch, plain], { env: envs });
  const url = new URL(process.env.DATABASE_URL!.replace(/\?.*$/, ''));
  url.pathname = `/${scratch}`;
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  const restored = await client.query('SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM permissions) AS perms, (SELECT COUNT(*) FROM "_prisma_migrations") AS migs');
  await client.end();
  const users = await w.prisma.user.count();
  const perms = await w.prisma.permission.count();
  expect(Number(restored.rows[0].users)).toBe(users);
  expect(Number(restored.rows[0].perms)).toBe(perms);
  const fsm = await import('node:fs');
  const pathm = await import('node:path');
  const migrationCount = fsm.readdirSync(pathm.join(__dirname, '../../../prisma/migrations')).filter((d) => /^\d{14}_/.test(d)).length;
  expect(Number(restored.rows[0].migs)).toBe(migrationCount);

  // tampering is detected by the GCM authentication tag
  const fs = await import('node:fs');
  const buf = fs.readFileSync(enc);
  buf[buf.length - 40] ^= 0xff;
  fs.writeFileSync(enc, buf);
  await expect(svc.decryptFile(enc, plain)).rejects.toThrow();
}, 120_000);
