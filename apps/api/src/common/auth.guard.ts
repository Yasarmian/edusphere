import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { AccessService, AccessContext } from './access.service';
import { IS_PUBLIC, PERMISSIONS } from './auth.decorators';
import { DomainError, forbidden } from './http';

export const ACCESS_COOKIE = 'es_at';
export const REFRESH_COOKIE = 'es_rt';
export const CSRF_COOKIE = 'es_csrf';

interface JwtPayload {
  sub: string;
  sid: string;
  typ: 'access';
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Global guard:
 *  1. authenticates the access token (Authorization: Bearer or HTTP-only cookie)
 *  2. verifies the server-side session is still active (logout / revocation is immediate)
 *  3. enforces CSRF double-submit for cookie-authenticated state-changing requests
 *  4. enforces @Permissions() metadata
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private jwt: JwtService,
    private prisma: PrismaService,
    private access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    const req = context.switchToHttp().getRequest<Request & { user?: AccessContext }>();
    if (isPublic) return true;

    const header = req.headers.authorization;
    const bearer = header?.startsWith('Bearer ') ? header.slice(7) : null;
    const token = bearer ?? (req.cookies?.[ACCESS_COOKIE] as string | undefined) ?? null;
    if (!token) throw new DomainError('UNAUTHENTICATED', 'Authentication required', HttpStatus.UNAUTHORIZED);

    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(token, { secret: env().JWT_ACCESS_SECRET, algorithms: ['HS256'] });
    } catch {
      throw new DomainError('TOKEN_INVALID', 'Session expired, please sign in again', HttpStatus.UNAUTHORIZED);
    }
    if (payload.typ !== 'access') throw new DomainError('TOKEN_INVALID', 'Invalid token', HttpStatus.UNAUTHORIZED);

    if (!bearer && !SAFE_METHODS.has(req.method)) {
      const headerToken = req.headers['x-csrf-token'];
      const cookieToken = req.cookies?.[CSRF_COOKIE];
      if (!headerToken || !cookieToken || headerToken !== cookieToken) {
        throw new DomainError('CSRF_FAILED', 'Missing or invalid CSRF token', HttpStatus.FORBIDDEN);
      }
    }

    const session = await this.prisma.session.findUnique({ where: { id: payload.sid }, select: { revokedAt: true, expiresAt: true, userId: true } });
    if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== payload.sub) {
      throw new DomainError('SESSION_REVOKED', 'Session has ended, please sign in again', HttpStatus.UNAUTHORIZED);
    }

    const ctx = await this.access.buildContext(payload.sub, payload.sid);
    if (!ctx) throw new DomainError('ACCOUNT_DISABLED', 'Account is disabled', HttpStatus.UNAUTHORIZED);
    req.user = ctx;

    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS, [context.getHandler(), context.getClass()]) ?? [];
    const missing = required.filter((p) => !ctx.permissions.has(p));
    if (missing.length) throw forbidden(`Missing permission: ${missing.join(', ')}`);
    return true;
  }
}
