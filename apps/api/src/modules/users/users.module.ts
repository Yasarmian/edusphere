import { Body, Controller, Delete, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { MODULES, PERMISSION_ACTIONS } from '@edusphere/types';
import { paginationQuery, roleSchema, userCreateSchema, userUpdateSchema } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService } from '../../common/platform.services';
import { CryptoService } from '../../common/crypto.service';
import { conflict, DomainError, forbidden, notFound, paged, ZodPipe } from '../../common/http';
import { hashPassword } from '../auth/auth.service';
import { NotifyService } from '../../common/messaging.service';

const USER_SELECT = {
  id: true, email: true, fullName: true, phone: true, status: true, lastLoginAt: true, createdAt: true, twoFactorEnabled: true,
  emailVerifiedAt: true, roles: { select: { campusId: true, role: { select: { id: true, code: true, name: true } } } },
} as const;

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService, private access: AccessService, private audit: AuditService, private crypto: CryptoService, private notify: NotifyService) {}

  private assertRoleCampuses(ctx: AccessContext, roles: Array<{ roleId: string; campusId?: string | null }>) {
    for (const r of roles) {
      if (ctx.campusIds !== 'ALL' && !r.campusId) throw forbidden('Campus-limited administrators must assign a specific campus');
      if (r.campusId) this.access.assertCampus(ctx, r.campusId);
    }
  }

  private async assertAssignableRoles(ctx: AccessContext, roleIds: string[]) {
    const roles = await this.prisma.role.findMany({ where: { id: { in: roleIds }, institutionId: ctx.institutionId }, include: { permissions: { include: { permission: true } } } });
    if (roles.length !== new Set(roleIds).size) throw new DomainError('INVALID_ROLE', 'One or more roles are invalid');
    // privilege-escalation guard: cannot grant permissions you do not hold yourself
    for (const r of roles) for (const p of r.permissions) if (!ctx.permissions.has(p.permission.code)) throw forbidden(`You cannot assign role ${r.name} because it grants ${p.permission.code}`);
  }

  /**
   * A user may only be changed by an administrator who covers all of that user's campuses
   * and holds every permission the user has (no acting on more privileged accounts).
   */
  private async assertManageable(ctx: AccessContext, id: string) {
    const u = await this.prisma.user.findFirst({
      where: { id, institutionId: ctx.institutionId, deletedAt: null },
      include: { roles: { include: { role: { include: { permissions: { include: { permission: { select: { code: true } } } } } } } } },
    });
    if (!u) throw notFound('User');
    if (ctx.campusIds !== 'ALL') {
      const allowed = ctx.campusIds;
      if (u.roles.some((r) => !r.campusId || !allowed.includes(r.campusId))) throw forbidden('This user has roles outside your campuses');
    }
    for (const r of u.roles) for (const p of r.role.permissions) if (!ctx.permissions.has(p.permission.code)) throw forbidden(`This user holds ${p.permission.code}, which you do not have`);
    return u;
  }

  async staffLookup(ctx: AccessContext, q: z.infer<typeof paginationQuery>) {
    // used to pick who handles a complaint: administrators only, and campus staff only see their campuses
    if (ctx.scope !== 'ALL' && ctx.scope !== 'CAMPUS') throw forbidden();
    const where: Prisma.UserWhereInput = {
      institutionId: ctx.institutionId, status: 'ACTIVE', deletedAt: null,
      roles: { some: { role: { code: { notIn: ['STUDENT', 'PARENT'] } }, ...(ctx.campusIds === 'ALL' ? {} : { OR: [{ campusId: null }, { campusId: { in: ctx.campusIds } }] }) } },
      ...(q.search ? { fullName: { contains: q.search, mode: 'insensitive' } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, select: { id: true, fullName: true }, orderBy: { fullName: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.user.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async list(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { roleCode?: string; status?: string }) {
    const where = {
      institutionId: ctx.institutionId,
      deletedAt: null,
      ...(q.search ? { OR: [{ fullName: { contains: q.search, mode: 'insensitive' as const } }, { email: { contains: q.search, mode: 'insensitive' as const } }] } : {}),
      ...(q.status ? { status: q.status as never } : {}),
      AND: [
        ...(q.roleCode ? [{ roles: { some: { role: { code: q.roleCode } } } }] : []),
        ...(ctx.campusIds === 'ALL' ? [] : [{ roles: { some: { campusId: { in: ctx.campusIds } } } }]),
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.user.findMany({ where, select: USER_SELECT, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.user.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async create(ctx: AccessContext, b: z.infer<typeof userCreateSchema>) {
    this.assertRoleCampuses(ctx, b.roles);
    await this.assertAssignableRoles(ctx, b.roles.map((r) => r.roleId));
    const exists = await this.prisma.user.count({ where: { institutionId: ctx.institutionId, email: b.email } });
    if (exists) throw conflict('A user with this email already exists');
    const temp = b.password ?? `Es-${this.crypto.randomToken(9)}9a`;
    const user = await this.prisma.user.create({
      data: {
        institutionId: ctx.institutionId, email: b.email, fullName: b.fullName, phone: b.phone, passwordHash: await hashPassword(temp),
        mustChangePassword: !b.password, roles: { create: b.roles.map((r) => ({ roleId: r.roleId, campusId: r.campusId ?? null })) },
      },
      select: USER_SELECT,
    });
    if (!b.password) {
      await this.notify.toUser(ctx.institutionId, user.id, 'ACCOUNT_CREATED', { name: user.fullName, email: user.email, password: temp }, {
        channels: ['EMAIL'], fallbackTitle: 'Your EduSphere account',
        fallbackBody: '<p>Dear {{name}},</p><p>An account has been created for you.</p><p>Login: {{email}}<br>Temporary password: {{password}}</p><p>You will be asked to change it on first sign-in.</p>',
      });
    }
    await this.audit.log(ctx, { action: 'CREATE', module: 'users', recordId: user.id, newValues: { email: user.email, roles: b.roles } });
    // the generated password is returned once so the administrator can hand it over if email is not configured
    return b.password ? user : { ...user, temporaryPassword: temp };
  }

  async update(ctx: AccessContext, id: string, b: z.infer<typeof userUpdateSchema>) {
    if (id !== ctx.userId) await this.assertManageable(ctx, id);
    const old = await this.prisma.user.findFirst({ where: { id, institutionId: ctx.institutionId }, select: USER_SELECT });
    if (!old) throw notFound('User');
    if (id === ctx.userId && b.roles) throw forbidden('You cannot change your own roles');
    if (id === ctx.userId && b.status && b.status !== 'ACTIVE') throw new DomainError('SELF_LOCKOUT', 'You cannot disable your own account');
    if (b.roles) {
      this.assertRoleCampuses(ctx, b.roles);
      await this.assertAssignableRoles(ctx, b.roles.map((r) => r.roleId));
    }
    const user = await this.prisma.$transaction(async (tx) => {
      if (b.roles) {
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: b.roles.map((r) => ({ userId: id, roleId: r.roleId, campusId: r.campusId ?? null })) });
      }
      if (b.status && b.status !== 'ACTIVE') await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      return tx.user.update({ where: { id }, data: { fullName: b.fullName, phone: b.phone, status: b.status }, select: USER_SELECT });
    });
    await this.audit.log(ctx, { action: b.roles ? 'PERMISSION_CHANGE' : 'UPDATE', module: 'users', recordId: id, oldValues: old, newValues: b });
    return user;
  }

  async remove(ctx: AccessContext, id: string) {
    if (id === ctx.userId) throw new DomainError('SELF_DELETE', 'You cannot delete your own account');
    const u = await this.assertManageable(ctx, id);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { deletedAt: new Date(), status: 'DISABLED', email: `deleted+${id}@deleted.invalid` } }),
      this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log(ctx, { action: 'DELETE', module: 'users', recordId: id, oldValues: { email: u.email } });
    return { deleted: true };
  }

  async resetPassword(ctx: AccessContext, id: string) {
    if (id === ctx.userId) throw new DomainError('SELF_RESET', 'Use your profile page to change your own password');
    await this.assertManageable(ctx, id);
    const temp = `Es-${this.crypto.randomToken(9)}9a`;
    await this.prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(temp), mustChangePassword: true, failedLoginCount: 0, lockedUntil: null } });
    await this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log(ctx, { action: 'ADMIN_PASSWORD_RESET', module: 'users', recordId: id });
    return { temporaryPassword: temp };
  }

  // ---------------- roles
  roles(ctx: AccessContext) {
    return this.prisma.role.findMany({
      where: { institutionId: ctx.institutionId },
      include: { permissions: { include: { permission: { select: { code: true } } } }, _count: { select: { users: true } } },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    }).then((rs) => rs.map((r) => ({ ...r, permissions: r.permissions.map((p) => p.permission.code) })));
  }

  permissionCatalog() {
    return { modules: MODULES, actions: PERMISSION_ACTIONS };
  }

  async saveRole(ctx: AccessContext, b: z.infer<typeof roleSchema>, id?: string) {
    for (const p of b.permissions) if (!ctx.permissions.has(p)) throw forbidden(`You cannot grant ${p}`);
    const perms = await this.prisma.permission.findMany({ where: { code: { in: b.permissions } } });
    if (perms.length !== new Set(b.permissions).size) throw new DomainError('INVALID_PERMISSION', 'Unknown permission code');
    const role = await this.prisma.$transaction(async (tx) => {
      let r;
      if (id) {
        const old = await tx.role.findFirst({ where: { id, institutionId: ctx.institutionId } });
        if (!old) throw notFound('Role');
        if (old.isSystem && old.code === 'SUPER_ADMIN') throw new DomainError('SYSTEM_ROLE', 'The Super Administrator role cannot be modified');
        r = await tx.role.update({ where: { id }, data: { name: b.name, description: b.description, dataScope: b.dataScope, ...(old.isSystem ? {} : { code: b.code }) } });
        await tx.rolePermission.deleteMany({ where: { roleId: id } });
      } else {
        r = await tx.role.create({ data: { institutionId: ctx.institutionId, code: b.code, name: b.name, description: b.description, dataScope: b.dataScope } });
      }
      await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId: r.id, permissionId: p.id })) });
      return r;
    });
    await this.audit.log(ctx, { action: 'PERMISSION_CHANGE', module: 'roles', recordId: role.id, newValues: b });
    return role;
  }

  async deleteRole(ctx: AccessContext, id: string) {
    const r = await this.prisma.role.findFirst({ where: { id, institutionId: ctx.institutionId }, include: { _count: { select: { users: true } } } });
    if (!r) throw notFound('Role');
    if (r.isSystem) throw new DomainError('SYSTEM_ROLE', 'System roles cannot be deleted');
    if (r._count.users) throw conflict('Remove this role from all users before deleting it');
    await this.prisma.role.delete({ where: { id } });
    await this.audit.log(ctx, { action: 'DELETE', module: 'roles', recordId: id, oldValues: r });
    return { deleted: true };
  }
}

const listQ = paginationQuery.extend({ roleCode: z.string().optional(), status: z.string().optional() });

@ApiTags('Users & Roles')
@Controller()
export class UsersController {
  constructor(private svc: UsersService) {}

  /** Minimal staff directory (id + name) for assignee pickers; available to any staff member, never to students/parents. */
  @Get('users/staff-lookup')
  staffLookup(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery)) q: z.infer<typeof paginationQuery>) { return this.svc.staffLookup(ctx, q); }

  @Get('users') @Permissions('users:read')
  list(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(listQ)) q: z.infer<typeof listQ>) { return this.svc.list(ctx, q); }

  @Post('users') @Permissions('users:create')
  create(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(userCreateSchema)) b: z.infer<typeof userCreateSchema>) { return this.svc.create(ctx, b); }

  @Patch('users/:id') @Permissions('users:update')
  update(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(userUpdateSchema)) b: z.infer<typeof userUpdateSchema>) { return this.svc.update(ctx, id, b); }

  @Delete('users/:id') @Permissions('users:delete')
  remove(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.remove(ctx, id); }

  @Post('users/:id/reset-password') @Permissions('users:update')
  reset(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.resetPassword(ctx, id); }

  @Get('roles') @Permissions('roles:read')
  roles(@CurrentUser() ctx: AccessContext) { return this.svc.roles(ctx); }

  @Get('roles/permissions') @Permissions('roles:read')
  catalog() { return this.svc.permissionCatalog(); }

  @Post('roles') @Permissions('roles:create')
  createRole(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(roleSchema)) b: z.infer<typeof roleSchema>) { return this.svc.saveRole(ctx, b); }

  @Put('roles/:id') @Permissions('roles:update')
  updateRole(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(roleSchema)) b: z.infer<typeof roleSchema>) { return this.svc.saveRole(ctx, b, id); }

  @Delete('roles/:id') @Permissions('roles:delete')
  deleteRole(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.deleteRole(ctx, id); }
}

@Module({ controllers: [UsersController], providers: [UsersService], exports: [UsersService] })
export class UsersModule {}
