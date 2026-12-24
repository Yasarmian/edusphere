/**
 * Backup command line (run from the repository root after building the API):
 *   node infrastructure/scripts/backup.mjs create
 *   node infrastructure/scripts/backup.mjs list
 *   node infrastructure/scripts/backup.mjs verify <backup-id>
 *   node infrastructure/scripts/backup.mjs restore <file> --target-url <postgres-url> --yes
 *
 * Restore replaces every object in the target database. It is deliberately only available here,
 * on the server, and never through the web interface.
 */
import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { BackupService, pgEnv } from '../modules/system/backup.service';
import { env } from '../config/env';

async function main() {
  const [cmd, arg, ...rest] = process.argv.slice(2);
  const flag = (n: string) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
  if (!cmd || !['create', 'list', 'verify', 'restore'].includes(cmd)) {
    console.log('Usage: backup.mjs create | list | verify <id> | restore <file> --target-url <postgres-url> --yes');
    process.exit(cmd ? 1 : 0);
  }
  const { AppModule } = await import('../app.module');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  const svc = app.get(BackupService);
  try {
    if (cmd === 'create') {
      const r = await svc.create('MANUAL');
      console.log(`Backup ${r.status}: ${join(svc.dir, r.fileName)} (${(Number(r.sizeBytes) / 1048576).toFixed(2)} MB, sha256 ${r.checksum})`);
    } else if (cmd === 'list') {
      for (const b of await svc.list()) console.log(`${b.id}  ${b.startedAt.toISOString()}  ${b.status.padEnd(9)} ${b.fileName}${b.verifiedAt ? '  verified' : ''}`);
    } else if (cmd === 'verify') {
      if (!arg) throw new Error('Give the backup id (see "list")');
      console.log(JSON.stringify(await svc.verify(arg)));
    } else {
      if (!arg) throw new Error('Give the backup file to restore');
      const file = existsSync(arg) ? resolve(arg) : join(svc.dir, basename(arg));
      if (!existsSync(file)) throw new Error(`Backup file not found: ${file}`);
      const target = flag('--target-url') ?? env().DATABASE_URL;
      if (!rest.includes('--yes')) {
        console.log(`This will REPLACE all data in ${target.replace(/:[^:@/]+@/, ':***@')} with ${basename(file)}.`);
        console.log('Stop the API and worker first, take a fresh backup, then re-run with --yes.');
        process.exit(2);
      }
      const plain = join(svc.dir, `.restore-${Date.now()}.dump`);
      try {
        if (file.endsWith('.enc')) await svc.decryptFile(file, plain); else execFileSync('cp', [file, plain]);
        execFileSync('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-privileges', '--single-transaction', '-d', pgEnv(target).PGDATABASE!, plain], { env: { ...process.env, ...pgEnv(target) }, stdio: 'inherit' });
        console.log('Restore completed. Start the API; it applies any newer migrations on start-up.');
      } finally { rmSync(plain, { force: true }); }
    }
  } finally {
    await app.close();
  }
}

main().catch((e) => { console.error(`Error: ${(e as Error).message}`); process.exit(1); });
