import { Global, Injectable, Module } from '@nestjs/common';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { env } from '../config/env';
import { CryptoService } from './crypto.service';
import { DomainError } from './http';

export type Visibility = 'PUBLIC' | 'PRIVATE';

const SIGNATURES: Array<{ mime: string; ext: string; test: (b: Buffer) => boolean }> = [
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/gif', ext: 'gif', test: (b) => b.subarray(0, 4).toString('latin1') === 'GIF8' },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'application/zip', ext: 'zip', test: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04 },
];

const OFFICE: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
export const DOCUMENT_TYPES = [...IMAGE_TYPES, 'application/pdf', ...Object.values(OFFICE)];

/** Detects the real file type from its bytes (never trusts the client's Content-Type or extension). */
export function sniffFile(buf: Buffer, originalName: string): { mime: string; ext: string } | null {
  const sig = SIGNATURES.find((s) => s.test(buf));
  if (!sig) return null;
  if (sig.mime === 'application/zip') {
    const ext = originalName.split('.').pop()?.toLowerCase() ?? '';
    if (OFFICE[ext]) return { mime: OFFICE[ext], ext };
    return null;
  }
  return sig;
}

export function imageSize(buf: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === 'image/png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (mime === 'image/gif') return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    if (mime === 'image/jpeg') {
      let i = 2;
      while (i < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
  } catch {
    return null;
  }
  return null;
}

@Injectable()
export class StorageService {
  private s3: S3Client | null = null;
  private root = resolve(process.cwd().endsWith(`apps${sep}api`) ? join(process.cwd(), '..', '..') : process.cwd(), env().STORAGE_LOCAL_ROOT);

  constructor(private crypto: CryptoService) {
    if (env().STORAGE_DRIVER === 's3') {
      this.s3 = new S3Client({
        region: env().S3_REGION ?? 'auto',
        endpoint: env().S3_ENDPOINT || undefined,
        forcePathStyle: !!env().S3_ENDPOINT,
        credentials: { accessKeyId: env().S3_ACCESS_KEY_ID ?? '', secretAccessKey: env().S3_SECRET_ACCESS_KEY ?? '' },
      });
    }
  }

  get localRoot() {
    return this.root;
  }

  validate(buf: Buffer, originalName: string, allowed: string[]) {
    const maxBytes = env().MAX_UPLOAD_MB * 1024 * 1024;
    if (buf.length === 0) throw new DomainError('FILE_EMPTY', 'The file is empty');
    if (buf.length > maxBytes) throw new DomainError('FILE_TOO_LARGE', `Files must be smaller than ${env().MAX_UPLOAD_MB} MB`);
    const t = sniffFile(buf, originalName);
    if (!t || !allowed.includes(t.mime)) throw new DomainError('FILE_TYPE', `File type not allowed. Allowed: ${allowed.map((m) => m.split('/').pop()).join(', ')}`);
    return t;
  }

  async put(buf: Buffer, opts: { folder: string; ext: string; mime: string; visibility: Visibility }) {
    const key = `${opts.folder.replace(/[^a-z0-9/_-]/gi, '')}/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.${opts.ext}`;
    const fullKey = `${opts.visibility === 'PUBLIC' ? 'public' : 'private'}/${key}`;
    if (this.s3) {
      await this.s3.send(new PutObjectCommand({ Bucket: env().S3_BUCKET, Key: fullKey, Body: buf, ContentType: opts.mime }));
    } else {
      const path = this.safePath(fullKey);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, buf);
    }
    return { key: fullKey, checksum: createHash('sha256').update(buf).digest('hex') };
  }

  publicUrl(key: string): string {
    if (!key.startsWith('public/')) throw new Error('Not a public key');
    if (this.s3) return `${env().S3_ENDPOINT?.replace(/\/$/, '')}/${env().S3_BUCKET}/${key}`;
    return `${env().API_PUBLIC_URL}/files/${key}`;
  }

  /** Time-limited URL for private documents. */
  async signedUrl(key: string, ttlSeconds = 300): Promise<string> {
    if (key.startsWith('public/')) return this.publicUrl(key);
    if (this.s3) return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: env().S3_BUCKET, Key: key }), { expiresIn: ttlSeconds });
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = this.crypto.sign(`${key}:${exp}`);
    return `${env().API_PUBLIC_URL}/api/v1/files/private?key=${encodeURIComponent(key)}&exp=${exp}&sig=${sig}`;
  }

  verifySigned(key: string, exp: number, sig: string) {
    return exp > Date.now() / 1000 && this.crypto.verify(`${key}:${exp}`, sig);
  }

  async read(key: string): Promise<Buffer> {
    if (this.s3) {
      const r = await this.s3.send(new GetObjectCommand({ Bucket: env().S3_BUCKET, Key: key }));
      return Buffer.from(await r.Body!.transformToByteArray());
    }
    return readFile(this.safePath(key));
  }

  async remove(key: string): Promise<void> {
    if (this.s3) { await this.s3.send(new DeleteObjectCommand({ Bucket: env().S3_BUCKET, Key: key })); return; }
    await rm(this.safePath(key), { force: true });
  }

  private safePath(key: string) {
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new DomainError('BAD_KEY', 'Invalid file key');
    return p;
  }
}

@Global()
@Module({ providers: [StorageService], exports: [StorageService] })
export class StorageModule {}
