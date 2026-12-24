import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';
import { diagnoseDbError } from '../../common/db-diagnosis';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/auth.decorators';
import { PrismaService } from '../../prisma/prisma.service';

@ApiTags('System')
@Controller('health')
export class HealthController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @Get()
  async health(@Res({ passthrough: true }) res: Response) {
    const started = Date.now();
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      const [{ count }] = await this.prisma.$queryRaw<Array<{ count: bigint }>>`SELECT COUNT(*) AS count FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`;
      const institutions = await this.prisma.institution.count();
      return {
        status: institutions ? 'ok' : 'needs-setup', database: 'up', dbLatencyMs: Date.now() - started, migrations: Number(count),
        ...(institutions ? {} : { fix: 'The database is empty. Run pnpm db:seed (demo data) or pnpm db:bootstrap (real school).' }),
        uptimeSeconds: Math.round(process.uptime()), version: process.env.npm_package_version ?? '0.1.0',
      };
    } catch (e) {
      const d = diagnoseDbError(e);
      if (!d) throw e;
      res.status(503);
      return { status: 'error', database: 'down', ...d };
    }
  }
}
