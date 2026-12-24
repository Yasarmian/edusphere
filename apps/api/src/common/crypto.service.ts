import { Global, Injectable, Module } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env';

/**
 * Field-level encryption (AES-256-GCM) for sensitive values: CNIC / B-Form,
 * medical notes and 2FA secrets. A keyed HMAC "blind index" allows uniqueness
 * checks and exact-match lookups without decrypting.
 */
@Injectable()
export class CryptoService {
  private key = Buffer.from(env().FIELD_ENCRYPTION_KEY, 'base64');
  private signKey = Buffer.from(env().SIGNING_SECRET);

  encrypt(plain: string | null | undefined): string | null {
    if (plain == null || plain === '') return null;
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.');
  }

  decrypt(token: string | null | undefined): string | null {
    if (!token) return null;
    const [v, iv, tag, data] = token.split('.');
    if (v !== 'v1') throw new Error('Unknown ciphertext version');
    const d = createDecipheriv('aes-256-gcm', this.key, Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(data, 'base64url')), d.final()]).toString('utf8');
  }

  blindIndex(value: string | null | undefined, purpose = 'id'): string | null {
    if (!value) return null;
    return createHmac('sha256', this.key).update(`${purpose}:${value}`).digest('hex');
  }

  sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }

  randomDigits(n: number): string {
    let out = '';
    while (out.length < n) out += (randomBytes(1)[0] % 10).toString();
    return out;
  }

  /** HMAC signature for signed URLs / verification links. */
  sign(payload: string): string {
    return createHmac('sha256', this.signKey).update(payload).digest('base64url');
  }

  verify(payload: string, signature: string): boolean {
    const expected = Buffer.from(this.sign(payload));
    const got = Buffer.from(signature);
    return expected.length === got.length && timingSafeEqual(expected, got);
  }
}

@Global()
@Module({ providers: [CryptoService], exports: [CryptoService] })
export class CryptoModule {}
