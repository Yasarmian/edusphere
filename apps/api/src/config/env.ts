import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

// Load the monorepo root .env (apps/api is two levels below the root).
loadDotenv({ path: resolve(__dirname, '../../../../.env') });
loadDotenv({ path: resolve(process.cwd(), '.env') });
loadDotenv({ path: resolve(process.cwd(), '../../.env') });

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => v === true || v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  API_PORT: z.coerce.number().default(4000),
  API_PUBLIC_URL: z.string().default('http://localhost:4000'),
  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:3001'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().default(14),
  FIELD_ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, 'base64').length === 32, 'FIELD_ENCRYPTION_KEY must be 32 bytes, base64-encoded'),
  SIGNING_SECRET: z.string().min(32),
  COOKIE_DOMAIN: z.string().optional(),
  COOKIE_SECURE: bool.default(false),
  NEXT_PUBLIC_WEBSITE_URL: z.string().default('http://localhost:3000'),
  NEXT_PUBLIC_DASHBOARD_URL: z.string().default('http://localhost:3001'),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  STORAGE_LOCAL_ROOT: z.string().default('./storage'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().optional(),
  S3_BUCKET: z.string().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  MAX_UPLOAD_MB: z.coerce.number().default(10),
  MAIL_DRIVER: z.enum(['preview', 'smtp']).default('preview'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('EduSphere <no-reply@example.com>'),
  SMS_DRIVER: z.enum(['sandbox', 'http']).default('sandbox'),
  SMS_API_URL: z.string().optional(),
  SMS_API_KEY: z.string().optional(),
  WHATSAPP_DRIVER: z.enum(['sandbox', 'cloud']).default('sandbox'),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  JAZZCASH_MERCHANT_ID: z.string().optional(),
  JAZZCASH_PASSWORD: z.string().optional(),
  JAZZCASH_INTEGRITY_SALT: z.string().optional(),
  JAZZCASH_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  EASYPAISA_STORE_ID: z.string().optional(),
  EASYPAISA_HASH_KEY: z.string().optional(),
  EASYPAISA_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  BACKUP_DIR: z.string().default('./backups'),
  BACKUP_RETENTION_DAYS: z.coerce.number().default(14),
  BACKUP_ENCRYPTION_PASSPHRASE: z.string().optional(),
  DISABLE_RATE_LIMIT: bool.default(false),
  // Web Push (browser notifications). Generate with: npx web-push generate-vapid-keys
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:admin@example.com'),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${msg}\nSee .env.example`);
  }
  if (parsed.data.NODE_ENV === 'production') assertProductionSafe(parsed.data);
  cached = parsed.data;
  return cached;
}

/**
 * Refuses to start in production with placeholder or weak secrets, or with protections switched off.
 * (Random secrets are not scanned for words: a random string can contain "dev" by chance.)
 */
export function assertProductionSafe(e: Env) {
  const problems: string[] = [];
  for (const k of ['JWT_ACCESS_SECRET', 'SIGNING_SECRET'] as const) {
    if (/CHANGE_ME/i.test(e[k]) || e[k].length < 32) problems.push(`${k} must be a random value of at least 32 characters`);
  }
  if (/CHANGE_ME/i.test(e.FIELD_ENCRYPTION_KEY)) problems.push('FIELD_ENCRYPTION_KEY is still the placeholder');
  if (!e.BACKUP_ENCRYPTION_PASSPHRASE || /CHANGE_ME/i.test(e.BACKUP_ENCRYPTION_PASSPHRASE)) problems.push('BACKUP_ENCRYPTION_PASSPHRASE must be set (backups are always encrypted in production)');
  if (e.DISABLE_RATE_LIMIT) problems.push('DISABLE_RATE_LIMIT must not be true in production');
  if (/CHANGE_ME/i.test(e.DATABASE_URL)) problems.push('DATABASE_URL still contains the placeholder password');
  if (problems.length) throw new Error(`Unsafe production configuration:\n  - ${problems.join('\n  - ')}`);
}

export function resetEnvCache() {
  cached = null;
}
