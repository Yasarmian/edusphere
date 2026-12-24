import { Controller, Get, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { paginationQuery } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService } from '../../common/platform.services';
import { dateOnly, forbidden, paged, ZodPipe } from '../../common/http';
import { BackupService } from './backup.service';
import { JobsService } from './jobs.service';
import { FinanceModule } from '../finance/finance.module';

const auditQ = paginationQuery.extend({ module: z.string().max(40).optional(), action: z.string().max(60).optional(), userId: z.string().uuid().optional(), recordId: z.string().max(80).optional() });

@ApiTags('System')
@Controller('system')
export class SystemController {
  constructor(private prisma: PrismaService, private backups: BackupService, private audit: AuditService, private jobs: JobsService) {}

  @Get('audit-logs') @Permissions('audit:read')
  async auditLogs(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(auditQ)) q: z.infer<typeof auditQ>) {
    const where: Prisma.AuditLogWhereInput = {
      institutionId: ctx.institutionId,
      ...(ctx.campusIds === 'ALL' ? {} : { OR: [{ campusId: { in: ctx.campusIds } }, { userId: ctx.userId }] }),
      ...(q.module ? { module: q.module } : {}), ...(q.action ? { action: { contains: q.action, mode: 'insensitive' } } : {}), ...(q.userId ? { userId: q.userId } : {}), ...(q.recordId ? { recordId: q.recordId } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lt: new Date(dateOnly(q.to).getTime() + 86_400_000) } : {}) } } : {}),
    };
    const [items, total] = await Promise.all([this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.auditLog.count({ where })]);
    const users = await this.prisma.user.findMany({ where: { id: { in: items.map((i) => i.userId).filter(Boolean) as string[] } }, select: { id: true, fullName: true, email: true } });
    return paged(items.map((i) => ({ ...i, user: users.find((u) => u.id === i.userId) ?? null })), total, q.page, q.pageSize);
  }

  @Get('backups') @Permissions('backup:read')
  list() { return this.backups.list(); }

  @Post('backups') @Permissions('backup:create')
  async create(@CurrentUser() ctx: AccessContext) {
    const r = await this.backups.create('MANUAL', ctx.userId);
    await this.audit.log(ctx, { action: 'BACKUP_CREATED', module: 'backup', recordId: r.id });
    return r;
  }

  @Post('backups/:id/verify') @Permissions('backup:read')
  verify(@Param('id', ParseUUIDPipe) id: string) { return this.backups.verify(id); }

  @Get('jobs/status') @Permissions('settings:read')
  jobsStatus() { return this.jobs.status(); }

  @Get('messages/stats') @Permissions('communication:read')
  async messageStats(@CurrentUser() ctx: AccessContext) {
    // delivery statistics describe the whole institution's messaging, so only administrators see them
    if (ctx.scope !== 'ALL' && ctx.scope !== 'CAMPUS') throw forbidden();
    const rows = await this.prisma.message.groupBy({ by: ['status', 'channel'], where: { institutionId: ctx.institutionId, ...(ctx.scope === 'CAMPUS' && ctx.campusIds !== 'ALL' ? { batch: { createdBy: { roles: { some: { campusId: { in: ctx.campusIds } } } } } } : {}) }, _count: { _all: true } });
    return rows.map((r) => ({ status: r.status, channel: r.channel, count: r._count._all }));
  }
}

@Module({ imports: [FinanceModule], controllers: [SystemController], providers: [BackupService, JobsService], exports: [BackupService, JobsService] })
export class SystemModule {}
