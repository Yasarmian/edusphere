import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readdir, rm, stat, open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { DomainError, notFound } from '../../common/http';

const MAGIC = Buffer.from('ESBK1');

function run(cmd: string, args: string[], env2?: NodeJS.ProcessEnv): Promise<{ code: number; stderr: string; stdout: string }> {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { env: { ...process.env, ...env2 } });
    let stderr = '';
    let stdout = '';
    p.stderr.on('data', (d) => (stderr += d.toString()));
    p.stdout.on('data', (d) => (stdout += d.toString().slice(0, 200_000)));
    p.on('error', rej);
    p.on('close', (code) => res({ code: code ?? 1, stderr, stdout }));
  });
}

/** Parses a postgres URL into libpq environment variables (keeps the password out of argv). */
export function pgEnv(url: string): NodeJS.ProcessEnv {
  const u = new URL(url.replace(/^postgres(ql)?:/, 'http:'));
  return { PGHOST: u.hostname, PGPORT: u.port || '5432', PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password), PGDATABASE: u.pathname.slice(1).split('?')[0] };
}

/**
 * Encrypted logical backups.
 * File format: "ESBK1" | salt(16) | iv(12) | AES-256-GCM ciphertext of pg_dump -Fc | tag(16)
 * Key = scrypt(BACKUP_ENCRYPTION_PASSPHRASE, salt). Without a passphrase backups are refused in production.
 */
@Injectable()
export class BackupService {
  private readonly logger = new Logger('Backup');
  constructor(private prisma: PrismaService) {}

  get dir() {
    return resolve(process.cwd().endsWith('api') ? join(process.cwd(), '..', '..') : process.cwd(), env().BACKUP_DIR);
  }

  private key(salt: Buffer) {
    const pass = env().BACKUP_ENCRYPTION_PASSPHRASE;
    if (!pass) throw new DomainError('NO_BACKUP_KEY', 'Set BACKUP_ENCRYPTION_PASSPHRASE to enable encrypted backups');
    return scryptSync(pass, salt, 32);
  }

  async create(trigger: 'MANUAL' | 'SCHEDULED', userId?: string) {
    if (!env().BACKUP_ENCRYPTION_PASSPHRASE && env().NODE_ENV === 'production') throw new DomainError('NO_BACKUP_KEY', 'Backups must be encrypted in production');
    await mkdir(this.dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const plain = join(this.dir, `.tmp-${stamp}.dump`);
    const fileName = `edusphere-${stamp}.dump${env().BACKUP_ENCRYPTION_PASSPHRASE ? '.enc' : ''}`;
    const rec = await this.prisma.backupRecord.create({ data: { fileName, trigger, createdById: userId, encrypted: !!env().BACKUP_ENCRYPTION_PASSPHRASE } });
    try {
      const r = await run('pg_dump', ['-Fc', '--no-owner', '--no-privileges', '-f', plain], pgEnv(env().DATABASE_URL));
      if (r.code !== 0) throw new Error(`pg_dump failed: ${r.stderr.slice(0, 500)}`);
      const out = join(this.dir, fileName);
      if (env().BACKUP_ENCRYPTION_PASSPHRASE) await this.encryptFile(plain, out);
      else await pipeline(createReadStream(plain), createWriteStream(out));
      await rm(plain, { force: true });
      const checksum = await this.sha256(out);
      const size = (await stat(out)).size;
      const done = await this.prisma.backupRecord.update({ where: { id: rec.id }, data: { status: 'SUCCEEDED', finishedAt: new Date(), sizeBytes: BigInt(size), checksum } });
      await this.prune();
      return { ...done, sizeBytes: size };
    } catch (e) {
      await rm(plain, { force: true });
      await this.prisma.backupRecord.update({ where: { id: rec.id }, data: { status: 'FAILED', finishedAt: new Date(), error: (e as Error).message.slice(0, 1000) } });
      this.logger.error((e as Error).message);
      throw new DomainError('BACKUP_FAILED', 'Backup failed. Check that pg_dump is installed and the database is reachable.', 500);
    }
  }

  async encryptFile(src: string, dst: string) {
    const salt = randomBytes(16);
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(salt), iv);
    const out = createWriteStream(dst);
    out.write(Buffer.concat([MAGIC, salt, iv]));
    await new Promise<void>((res, rej) => {
      const input = createReadStream(src);
      input.on('error', rej);
      cipher.on('error', rej);
      out.on('error', rej);
      cipher.on('data', (chunk: Buffer) => {
        if (!out.write(chunk)) { input.pause(); out.once('drain', () => input.resume()); }
      });
      cipher.on('end', () => out.end(cipher.getAuthTag(), () => res()));
      input.pipe(cipher);
    });
  }

  async decryptFile(src: string, dst: string) {
    const fh = await open(src, 'r');
    const { size } = await fh.stat();
    const header = Buffer.alloc(MAGIC.length + 28);
    await fh.read(header, 0, header.length, 0);
    const tag = Buffer.alloc(16);
    await fh.read(tag, 0, 16, size - 16);
    await fh.close();
    if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Not an EduSphere encrypted backup');
    const salt = header.subarray(MAGIC.length, MAGIC.length + 16);
    const iv = header.subarray(MAGIC.length + 16, MAGIC.length + 28);
    const d = createDecipheriv('aes-256-gcm', this.key(salt), iv);
    d.setAuthTag(tag);
    await pipeline(createReadStream(src, { start: header.length, end: size - 17 }), d, createWriteStream(dst));
  }

  private async sha256(path: string) {
    const h = createHash('sha256');
    await pipeline(createReadStream(path), new Transform({ transform(chunk, _e, cb) { h.update(chunk); cb(); } }));
    return h.digest('hex');
  }

  /** Integrity verification: checksum, decryption (GCM auth tag) and pg_restore --list on the archive. */
  async verify(id: string) {
    const rec = await this.prisma.backupRecord.findUnique({ where: { id } });
    if (!rec || rec.status !== 'SUCCEEDED') throw notFound('Successful backup');
    const path = join(this.dir, rec.fileName);
    const checksum = await this.sha256(path);
    if (checksum !== rec.checksum) throw new DomainError('CHECKSUM_MISMATCH', 'Backup file checksum does not match the recorded value');
    let archive = path;
    const tmp = join(this.dir, `.verify-${id}.dump`);
    if (rec.encrypted) { await this.decryptFile(path, tmp); archive = tmp; }
    const r = await run('pg_restore', ['--list', archive]);
    await rm(tmp, { force: true });
    if (r.code !== 0) throw new DomainError('ARCHIVE_INVALID', 'pg_restore could not read the archive');
    const tables = (r.stdout.match(/ TABLE DATA /g) ?? []).length;
    await this.prisma.backupRecord.update({ where: { id }, data: { verifiedAt: new Date() } });
    return { verified: true, checksum, tablesWithData: tables };
  }

  async prune() {
    const days = env().BACKUP_RETENTION_DAYS;
    const cutoff = new Date(Date.now() - days * 86_400_000);
    const old = await this.prisma.backupRecord.findMany({ where: { startedAt: { lt: cutoff } } });
    for (const r of old) await rm(join(this.dir, r.fileName), { force: true });
    await this.prisma.backupRecord.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
    for (const f of await readdir(this.dir).catch(() => [] as string[])) if (f.startsWith('.tmp-') || f.startsWith('.verify-')) await rm(join(this.dir, f), { force: true });
    return old.length;
  }

  list() {
    return this.prisma.backupRecord.findMany({ orderBy: { startedAt: 'desc' }, take: 100 }).then((rows) => rows.map((r) => ({ ...r, sizeBytes: r.sizeBytes?.toString() ?? null })));
  }
}
