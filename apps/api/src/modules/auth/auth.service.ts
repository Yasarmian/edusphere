import { HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { CryptoService } from '../../common/crypto.service';
import { AuditService, SettingsService } from '../../common/platform.services';
import { NotifyService } from '../../common/messaging.service';
import { DomainError } from '../../common/http';
import type { AccessContext } from '../../common/access.service';
import type { ClientMeta } from '../../common/auth.decorators';

export const ARGON2_OPTIONS: argon2.HashOptions & { raw?: false } = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB (OWASP recommendation)
  timeCost: 2,
  parallelism: 1,
};

/** Argon2id hash (encoded string form). */
export async function hashPassword(pw: string): Promise<string> {
  return argon2.hash(pw, ARGON2_OPTIONS);
}

// A real hash of a random value, used to keep timing constant for unknown users.
let dummyHash: string | null = null;

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private crypto: CryptoService,
    private audit: AuditService,
    private settings: SettingsService,
    private notify: NotifyService,
  ) {}

  async login(identifier: string, password: string, otp: string | undefined, meta: ClientMeta): Promise<IssuedTokens & { userId: string }> {
    const ident = identifier.trim().toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: ident }, { username: ident }], deletedAt: null },
    });
    const fail = async (reason: string, status = HttpStatus.UNAUTHORIZED, code = 'INVALID_CREDENTIALS', message = 'Invalid email or password') => {
      await this.prisma.loginAttempt.create({ data: { identifier: ident.slice(0, 200), ipAddress: meta.ip, success: false, reason } });
      await this.audit.log(user ? { userId: user.id, institutionId: user.institutionId } : null, {
        action: 'LOGIN_FAILED', module: 'auth', recordId: user?.id, newValues: { reason }, ip: meta.ip, userAgent: meta.userAgent,
      });
      throw new DomainError(code, message, status);
    };

    if (!user) {
      dummyHash ??= await hashPassword(this.crypto.randomToken());
      await argon2.verify(dummyHash as string, password).catch(() => false);
      return fail('unknown_user');
    }
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      return fail('locked', HttpStatus.TOO_MANY_REQUESTS, 'ACCOUNT_LOCKED', 'Too many failed attempts. Try again later.');
    }
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) {
      const max = Number(await this.settings.get(user.institutionId, 'security.maxFailedLogins'));
      const lockMin = Number(await this.settings.get(user.institutionId, 'security.lockMinutes'));
      const count = user.failedLoginCount + 1;
      await this.prisma.user.update({
        where: { id: user.id },
        data: { failedLoginCount: count, lockedUntil: count >= max ? new Date(Date.now() + lockMin * 60_000) : null },
      });
      return fail('bad_password');
    }
    if (user.status !== 'ACTIVE') return fail('inactive', HttpStatus.FORBIDDEN, 'ACCOUNT_DISABLED', 'This account is not active');
    if (user.twoFactorEnabled) {
      if (!otp) throw new DomainError('OTP_REQUIRED', 'Enter the 6-digit code from your authenticator app', HttpStatus.UNAUTHORIZED);
      const secret = this.crypto.decrypt(user.twoFactorSecretEnc);
      if (!secret || !authenticator.verify({ token: otp, secret })) return fail('bad_otp', HttpStatus.UNAUTHORIZED, 'OTP_INVALID', 'Invalid authentication code');
    }
    if (argon2.needsRehash(user.passwordHash, ARGON2_OPTIONS)) {
      await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(password) } });
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await this.prisma.loginAttempt.create({ data: { identifier: ident.slice(0, 200), ipAddress: meta.ip, success: true } });

    const days = env().REFRESH_TOKEN_TTL_DAYS;
    const session = await this.prisma.session.create({
      data: { userId: user.id, ipAddress: meta.ip, userAgent: meta.userAgent, expiresAt: new Date(Date.now() + days * 86_400_000) },
    });
    await this.audit.log({ userId: user.id, institutionId: user.institutionId }, { action: 'LOGIN', module: 'auth', recordId: user.id, ip: meta.ip, userAgent: meta.userAgent });
    return { ...(await this.issue(user.id, session.id)), userId: user.id };
  }

  private async issue(userId: string, sessionId: string): Promise<IssuedTokens> {
    const ttl = env().JWT_ACCESS_TTL_SECONDS;
    const accessToken = await this.jwt.signAsync({ sub: userId, sid: sessionId, typ: 'access' }, { secret: env().JWT_ACCESS_SECRET, expiresIn: ttl, algorithm: 'HS256' });
    const refreshToken = this.crypto.randomToken(48);
    const refreshExpiresAt = new Date(Date.now() + env().REFRESH_TOKEN_TTL_DAYS * 86_400_000);
    await this.prisma.refreshToken.create({ data: { sessionId, tokenHash: this.crypto.sha256(refreshToken), expiresAt: refreshExpiresAt } });
    return { accessToken, refreshToken, csrfToken: this.crypto.randomToken(24), accessExpiresAt: new Date(Date.now() + ttl * 1000), refreshExpiresAt };
  }

  /** Rotates the refresh token. Re-use of an already rotated token revokes the whole session. */
  async refresh(refreshToken: string | undefined, meta: ClientMeta): Promise<IssuedTokens> {
    if (!refreshToken) throw new DomainError('NO_REFRESH', 'Not signed in', HttpStatus.UNAUTHORIZED);
    const hash = this.crypto.sha256(refreshToken);
    const rt = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hash }, include: { session: { include: { user: true } } } });
    if (!rt) throw new DomainError('REFRESH_INVALID', 'Session expired, please sign in again', HttpStatus.UNAUTHORIZED);
    const s = rt.session;
    if (rt.rotatedAt || rt.revokedAt) {
      await this.prisma.session.update({ where: { id: s.id }, data: { revokedAt: new Date() } });
      await this.prisma.refreshToken.updateMany({ where: { sessionId: s.id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ userId: s.userId, institutionId: s.user.institutionId }, {
        action: 'REFRESH_TOKEN_REUSE', module: 'auth', recordId: s.id, ip: meta.ip, userAgent: meta.userAgent,
      });
      throw new DomainError('REFRESH_REUSED', 'Session ended for security reasons, please sign in again', HttpStatus.UNAUTHORIZED);
    }
    if (rt.expiresAt < new Date() || s.revokedAt || s.expiresAt < new Date() || s.user.status !== 'ACTIVE' || s.user.deletedAt) {
      throw new DomainError('REFRESH_INVALID', 'Session expired, please sign in again', HttpStatus.UNAUTHORIZED);
    }
    // Atomic claim: only one concurrent refresh can rotate this token.
    const claimed = await this.prisma.refreshToken.updateMany({ where: { id: rt.id, rotatedAt: null }, data: { rotatedAt: new Date() } });
    if (claimed.count !== 1) throw new DomainError('REFRESH_RACE', 'Please retry', HttpStatus.CONFLICT);
    await this.prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date() } });
    return this.issue(s.userId, s.id);
  }

  async logout(ctx: AccessContext | null, refreshToken: string | undefined, meta: ClientMeta) {
    let sessionId = ctx?.sessionId;
    if (!sessionId && refreshToken) {
      const rt = await this.prisma.refreshToken.findUnique({ where: { tokenHash: this.crypto.sha256(refreshToken) } });
      sessionId = rt?.sessionId;
    }
    if (sessionId) {
      await this.prisma.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.prisma.refreshToken.updateMany({ where: { sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    if (ctx) await this.audit.log(ctx, { action: 'LOGOUT', module: 'auth', recordId: ctx.userId, ip: meta.ip, userAgent: meta.userAgent });
  }

  async me(ctx: AccessContext) {
    const [user, campuses, session] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: ctx.userId }, select: { id: true, email: true, fullName: true, phone: true, emailVerifiedAt: true, mustChangePassword: true, avatarFileId: true } }),
      this.prisma.campus.findMany({
        where: { institutionId: ctx.institutionId, isActive: true, ...(ctx.campusIds === 'ALL' ? {} : { id: { in: ctx.campusIds } }) },
        select: { id: true, name: true, code: true },
        orderBy: { name: 'asc' },
      }),
      this.prisma.academicSession.findMany({ where: { institutionId: ctx.institutionId }, select: { id: true, name: true, isCurrent: true }, orderBy: { startDate: 'desc' } }),
    ]);
    return {
      ...user,
      institutionId: ctx.institutionId,
      roles: ctx.roles,
      permissions: [...ctx.permissions].sort(),
      dataScope: ctx.scope,
      campusIds: ctx.campusIds,
      campuses,
      sessions: session,
      studentId: ctx.studentId,
      guardianId: ctx.guardianId,
      employeeId: ctx.employeeId,
      teacherId: ctx.teacherId,
      childStudentIds: ctx.childStudentIds,
      twoFactorEnabled: ctx.twoFactorEnabled,
      locale: ctx.locale,
    };
  }

  async changePassword(ctx: AccessContext, current: string, next: string, meta: ClientMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    if (!(await argon2.verify(user.passwordHash, current).catch(() => false))) {
      throw new DomainError('INVALID_PASSWORD', 'Current password is incorrect', HttpStatus.BAD_REQUEST);
    }
    await this.prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } });
    // revoke every other session
    await this.prisma.session.updateMany({ where: { userId: user.id, id: { not: ctx.sessionId }, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log(ctx, { action: 'PASSWORD_CHANGED', module: 'auth', recordId: user.id, ip: meta.ip });
  }

  /** Always returns success to avoid account enumeration. */
  async forgotPassword(email: string, meta: ClientMeta) {
    const user = await this.prisma.user.findFirst({ where: { email: email.toLowerCase(), deletedAt: null, status: 'ACTIVE' } });
    if (!user) return;
    const token = this.crypto.randomToken(32);
    await this.prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: this.crypto.sha256(token), expiresAt: new Date(Date.now() + 30 * 60_000) },
    });
    const link = `${env().NEXT_PUBLIC_DASHBOARD_URL}/reset-password?token=${token}`;
    await this.notify.toUser(user.institutionId, user.id, 'PASSWORD_RESET', { name: user.fullName, link }, {
      channels: ['EMAIL'],
      fallbackTitle: 'Reset your EduSphere password',
      fallbackBody: `<p>Dear {{name}},</p><p>Use this link within 30 minutes to reset your password:</p><p><a href="{{link}}">{{link}}</a></p><p>If you did not request this, ignore this email.</p>`,
    });
    await this.audit.log({ userId: user.id, institutionId: user.institutionId }, { action: 'PASSWORD_RESET_REQUESTED', module: 'auth', recordId: user.id, ip: meta.ip });
  }

  async resetPassword(token: string, password: string, meta: ClientMeta) {
    const t = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash: this.crypto.sha256(token) }, include: { user: true } });
    if (!t || t.usedAt || t.expiresAt < new Date()) throw new DomainError('TOKEN_INVALID', 'This reset link is invalid or has expired', HttpStatus.BAD_REQUEST);
    await this.prisma.$transaction([
      this.prisma.passwordResetToken.update({ where: { id: t.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: t.userId }, data: { passwordHash: await hashPassword(password), failedLoginCount: 0, lockedUntil: null, mustChangePassword: false } }),
      this.prisma.session.updateMany({ where: { userId: t.userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log({ userId: t.userId, institutionId: t.user.institutionId }, { action: 'PASSWORD_RESET', module: 'auth', recordId: t.userId, ip: meta.ip });
  }

  async sendVerification(ctx: AccessContext) {
    const token = this.crypto.randomToken(32);
    await this.prisma.emailVerificationToken.create({ data: { userId: ctx.userId, tokenHash: this.crypto.sha256(token), expiresAt: new Date(Date.now() + 24 * 3_600_000) } });
    const link = `${env().NEXT_PUBLIC_DASHBOARD_URL}/verify-email?token=${token}`;
    await this.notify.toUser(ctx.institutionId, ctx.userId, 'VERIFY_EMAIL', { name: ctx.fullName, link }, {
      channels: ['EMAIL'],
      fallbackTitle: 'Verify your email address',
      fallbackBody: '<p>Dear {{name}},</p><p>Please confirm your email address: <a href="{{link}}">{{link}}</a></p>',
    });
  }

  async verifyEmail(token: string) {
    const t = await this.prisma.emailVerificationToken.findUnique({ where: { tokenHash: this.crypto.sha256(token) } });
    if (!t || t.usedAt || t.expiresAt < new Date()) throw new DomainError('TOKEN_INVALID', 'This verification link is invalid or has expired', HttpStatus.BAD_REQUEST);
    await this.prisma.$transaction([
      this.prisma.emailVerificationToken.update({ where: { id: t.id }, data: { usedAt: new Date() } }),
      this.prisma.user.update({ where: { id: t.userId }, data: { emailVerifiedAt: new Date() } }),
    ]);
  }

  async setupTwoFactor(ctx: AccessContext) {
    const secret = authenticator.generateSecret();
    await this.prisma.user.update({ where: { id: ctx.userId }, data: { twoFactorSecretEnc: this.crypto.encrypt(secret), twoFactorEnabled: false } });
    const uri = authenticator.keyuri(ctx.email, 'EduSphere', secret);
    return { otpauthUrl: uri, qrDataUrl: await QRCode.toDataURL(uri), secret };
  }

  async enableTwoFactor(ctx: AccessContext, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    const secret = this.crypto.decrypt(user.twoFactorSecretEnc);
    if (!secret || !authenticator.verify({ token: code, secret })) throw new DomainError('OTP_INVALID', 'Invalid code', HttpStatus.BAD_REQUEST);
    await this.prisma.user.update({ where: { id: ctx.userId }, data: { twoFactorEnabled: true } });
    await this.audit.log(ctx, { action: '2FA_ENABLED', module: 'auth', recordId: ctx.userId });
  }

  async disableTwoFactor(ctx: AccessContext, code: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: ctx.userId } });
    const secret = this.crypto.decrypt(user.twoFactorSecretEnc);
    if (!secret || !authenticator.verify({ token: code, secret })) throw new DomainError('OTP_INVALID', 'Invalid code', HttpStatus.BAD_REQUEST);
    await this.prisma.user.update({ where: { id: ctx.userId }, data: { twoFactorEnabled: false, twoFactorSecretEnc: null } });
    await this.audit.log(ctx, { action: '2FA_DISABLED', module: 'auth', recordId: ctx.userId });
  }

  async sessions(ctx: AccessContext) {
    const rows = await this.prisma.session.findMany({
      where: { userId: ctx.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: 'desc' },
      select: { id: true, ipAddress: true, userAgent: true, createdAt: true, lastSeenAt: true },
    });
    return rows.map((r) => ({ ...r, current: r.id === ctx.sessionId }));
  }

  async revokeSession(ctx: AccessContext, id: string) {
    await this.prisma.session.updateMany({ where: { id, userId: ctx.userId }, data: { revokedAt: new Date() } });
    await this.prisma.refreshToken.updateMany({ where: { sessionId: id, revokedAt: null }, data: { revokedAt: new Date() } });
  }
}
