import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { AccessContext } from './access.service';

export const IS_PUBLIC = 'isPublic';
export const PERMISSIONS = 'permissions';

/** Route needs no authentication. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Route requires ALL listed permissions (e.g. "students:read"). */
export const Permissions = (...perms: string[]) => SetMetadata(PERMISSIONS, perms);

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AccessContext => {
  const req = ctx.switchToHttp().getRequest<Request & { user?: AccessContext }>();
  return req.user as AccessContext;
});

export const ClientInfo = createParamDecorator((_d: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return { ip: req.ip ?? null, userAgent: (req.headers['user-agent'] as string | undefined)?.slice(0, 300) ?? null };
});

export interface ClientMeta {
  ip: string | null;
  userAgent: string | null;
}
