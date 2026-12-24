import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import {
  changePasswordSchema, forgotPasswordSchema, loginSchema, resetPasswordSchema, twoFactorCodeSchema, verifyEmailSchema,
} from '@edusphere/validation';
import { z } from 'zod';
import { env } from '../../config/env';
import { ClientInfo, ClientMeta, CurrentUser, Public } from '../../common/auth.decorators';
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE } from '../../common/auth.guard';
import type { AccessContext } from '../../common/access.service';
import { ZodPipe } from '../../common/http';
import { AuthService, IssuedTokens } from './auth.service';

function cookieBase(): CookieOptions {
  return {
    secure: env().COOKIE_SECURE,
    sameSite: 'lax',
    domain: env().COOKIE_DOMAIN && env().COOKIE_DOMAIN !== 'localhost' ? env().COOKIE_DOMAIN : undefined,
  };
}

function setAuthCookies(res: Response, t: IssuedTokens) {
  res.cookie(ACCESS_COOKIE, t.accessToken, { ...cookieBase(), httpOnly: true, path: '/', expires: t.refreshExpiresAt });
  res.cookie(REFRESH_COOKIE, t.refreshToken, { ...cookieBase(), httpOnly: true, path: '/api/v1/auth', expires: t.refreshExpiresAt });
  // readable by the dashboard JS for the double-submit CSRF header
  res.cookie(CSRF_COOKIE, t.csrfToken, { ...cookieBase(), httpOnly: false, path: '/', expires: t.refreshExpiresAt });
}

const wantsBodyToken = (req: Request) => String(req.headers['x-token-delivery'] ?? '').toLowerCase() === 'body';

function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...cookieBase(), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...cookieBase(), path: '/api/v1/auth' });
  res.clearCookie(CSRF_COOKIE, { ...cookieBase(), path: '/' });
}

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in. Sets HTTP-only cookies. API clients (Postman, mobile) that send the header "X-Token-Delivery: body" also receive the access token in the response.' })
  async login(@Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>, @Req() req: Request, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    const t = await this.auth.login(body.email, body.password, body.otp, meta);
    setAuthCookies(res, t);
    // browsers get the token only as an HTTP-only cookie, so page scripts never see it
    return { ...(wantsBodyToken(req) ? { accessToken: t.accessToken } : {}), expiresAt: t.accessExpiresAt, csrfToken: t.csrfToken };
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Body() body: { refreshToken?: string }, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    try {
      const t = await this.auth.refresh(req.cookies?.[REFRESH_COOKIE] ?? body?.refreshToken, meta);
      setAuthCookies(res, t);
      const inBody = wantsBodyToken(req) || !req.cookies?.[REFRESH_COOKIE];
      return { ...(inBody ? { accessToken: t.accessToken, refreshToken: req.cookies?.[REFRESH_COOKIE] ? undefined : t.refreshToken } : {}), expiresAt: t.accessExpiresAt, csrfToken: t.csrfToken };
    } catch (e) {
      clearAuthCookies(res);
      throw e;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request & { user?: AccessContext }, @ClientInfo() meta: ClientMeta, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.user ?? null, req.cookies?.[REFRESH_COOKIE], meta);
    clearAuthCookies(res);
    return { loggedOut: true };
  }

  @Get('me')
  me(@CurrentUser() ctx: AccessContext) {
    return this.auth.me(ctx);
  }

  @Post('change-password')
  @HttpCode(200)
  async changePassword(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(changePasswordSchema)) b: z.infer<typeof changePasswordSchema>, @ClientInfo() meta: ClientMeta) {
    await this.auth.changePassword(ctx, b.currentPassword, b.newPassword, meta);
    return { changed: true };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('forgot-password')
  @HttpCode(200)
  async forgot(@Body(new ZodPipe(forgotPasswordSchema)) b: z.infer<typeof forgotPasswordSchema>, @ClientInfo() meta: ClientMeta) {
    await this.auth.forgotPassword(b.email, meta);
    return { message: 'If an account exists for that email, a reset link has been sent.' };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('reset-password')
  @HttpCode(200)
  async reset(@Body(new ZodPipe(resetPasswordSchema)) b: z.infer<typeof resetPasswordSchema>, @ClientInfo() meta: ClientMeta) {
    await this.auth.resetPassword(b.token, b.password, meta);
    return { reset: true };
  }

  @Post('send-verification')
  @HttpCode(200)
  async sendVerification(@CurrentUser() ctx: AccessContext) {
    await this.auth.sendVerification(ctx);
    return { sent: true };
  }

  @Public()
  @Post('verify-email')
  @HttpCode(200)
  async verifyEmail(@Body(new ZodPipe(verifyEmailSchema)) b: z.infer<typeof verifyEmailSchema>) {
    await this.auth.verifyEmail(b.token);
    return { verified: true };
  }

  @Post('2fa/setup')
  @HttpCode(200)
  setup2fa(@CurrentUser() ctx: AccessContext) {
    return this.auth.setupTwoFactor(ctx);
  }

  @Post('2fa/enable')
  @HttpCode(200)
  async enable2fa(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(twoFactorCodeSchema)) b: { code: string }) {
    await this.auth.enableTwoFactor(ctx, b.code);
    return { enabled: true };
  }

  @Post('2fa/disable')
  @HttpCode(200)
  async disable2fa(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(twoFactorCodeSchema)) b: { code: string }) {
    await this.auth.disableTwoFactor(ctx, b.code);
    return { enabled: false };
  }

  @Get('sessions')
  sessions(@CurrentUser() ctx: AccessContext) {
    return this.auth.sessions(ctx);
  }

  @Delete('sessions/:id')
  async revoke(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.auth.revokeSession(ctx, id);
    return { revoked: true };
  }
}
