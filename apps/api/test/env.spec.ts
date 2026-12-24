/** Production start-up refuses placeholder secrets and disabled protections, but accepts any random secret. */
import { randomBytes } from 'node:crypto';
import { assertProductionSafe, type Env } from '../src/config/env';

const good = (): Env => ({
  JWT_ACCESS_SECRET: randomBytes(48).toString('base64url'),
  SIGNING_SECRET: randomBytes(48).toString('base64url'),
  FIELD_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  BACKUP_ENCRYPTION_PASSPHRASE: randomBytes(24).toString('base64url'),
  DISABLE_RATE_LIMIT: false,
  DATABASE_URL: 'postgresql://edusphere:S3cure-pass@db:5432/edusphere',
} as unknown as Env);

test('accepts a well-formed production configuration', () => {
  expect(() => assertProductionSafe(good())).not.toThrow();
});

test('a random secret that happens to contain "dev" or "test" is accepted', () => {
  expect(() => assertProductionSafe({ ...good(), JWT_ACCESS_SECRET: `${randomBytes(20).toString('base64url')}devTEST${randomBytes(20).toString('base64url')}` })).not.toThrow();
});

test.each([
  ['placeholder JWT secret', { JWT_ACCESS_SECRET: 'CHANGE_ME_LONG_RANDOM' }],
  ['short signing secret', { SIGNING_SECRET: 'short-secret' }],
  ['missing backup passphrase', { BACKUP_ENCRYPTION_PASSPHRASE: undefined }],
  ['rate limiting disabled', { DISABLE_RATE_LIMIT: true }],
  ['placeholder database password', { DATABASE_URL: 'postgresql://edusphere:CHANGE_ME@db:5432/edusphere' }],
])('refuses %s', (_name, patch) => {
  expect(() => assertProductionSafe({ ...good(), ...patch } as Env)).toThrow(/Unsafe production configuration/);
});
