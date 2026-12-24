// Runs before every test file: points the API at the disposable TEST database.
import { config } from 'dotenv';
import { resolve } from 'node:path';
import { randomBytes } from 'node:crypto';

config({ path: resolve(__dirname, '../../../.env') });
if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL must be set (it will be wiped by the tests)');
if (process.env.TEST_DATABASE_URL === process.env.DATABASE_URL) throw new Error('TEST_DATABASE_URL must differ from DATABASE_URL');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.NODE_ENV = 'test';
process.env.DISABLE_RATE_LIMIT = 'true';
process.env.MAIL_DRIVER = 'preview';
process.env.SMS_DRIVER = 'sandbox';
process.env.STORAGE_LOCAL_ROOT = './storage-test';
process.env.BACKUP_DIR = './backups-test';
process.env.JWT_ACCESS_SECRET ||= randomBytes(48).toString('base64url');
process.env.SIGNING_SECRET ||= randomBytes(48).toString('base64url');
process.env.FIELD_ENCRYPTION_KEY ||= randomBytes(32).toString('base64');
process.env.BACKUP_ENCRYPTION_PASSPHRASE ||= randomBytes(16).toString('hex');
