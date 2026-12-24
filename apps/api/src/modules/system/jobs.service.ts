import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { PrismaService } from '../../prisma/prisma.service';
import { ChannelAdapters, NotifyService } from '../../common/messaging.service';
import { SettingsService } from '../../common/platform.services';
import { FeesService } from '../finance/fees.service';
import { BackupService } from './backup.service';
import { todayPk, ymd } from '../../common/http';

/**
 * Background jobs. They are registered only in the worker process
 * (apps/api/src/worker.ts) unless RUN_JOBS_IN_API=true. Each job takes a
 * PostgreSQL advisory lock so that only one worker runs it at a time.
 */
@Injectable()
export class JobsService {
  private readonly logger = new Logger('Jobs');
  private last: Record<string, { at: string; result: unknown }> = {};
  private readonly enabled = process.env.EDUSPHERE_WORKER === '1' || process.env.RUN_JOBS_IN_API === 'true';

  constructor(
    private prisma: PrismaService,
    private channels: ChannelAdapters,
    private notify: NotifyService,
    private settings: SettingsService,
    private fees: FeesService,
    private backups: BackupService,
  ) {}

  status() {
    return { enabledInThisProcess: this.enabled, lastRuns: this.last };
  }

  private async locked<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
    if (!this.enabled) return null;
    const key = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
    const [{ ok }] = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`SELECT pg_try_advisory_lock(${key}) AS ok`;
    if (!ok) return null;
    try {
      const result = await fn();
      this.last[name] = { at: new Date().toISOString(), result };
      return result;
    } catch (e) {
      this.logger.error(`${name} failed: ${(e as Error).message}`);
      this.last[name] = { at: new Date().toISOString(), result: { error: (e as Error).message } };
      return null;
    } finally {
      await this.prisma.$queryRaw`SELECT pg_advisory_unlock(${key})`;
    }
  }

  /** Delivers queued email / SMS / WhatsApp with exponential back-off retries. */
  @Cron(CronExpression.EVERY_30_SECONDS)
  async deliverMessages() {
    return this.locked('deliverMessages', async () => this.deliverBatch(200));
  }

  async deliverBatch(limit: number) {
    const claimed = await this.prisma.$queryRaw<Array<{ id: string }>>`
      UPDATE messages SET status = 'SENDING', attempts = attempts + 1
       WHERE id IN (SELECT id FROM messages WHERE status = 'QUEUED' AND scheduled_at <= now() ORDER BY scheduled_at LIMIT ${limit} FOR UPDATE SKIP LOCKED)
       RETURNING id`;
    let sent = 0;
    let failed = 0;
    for (const { id } of claimed) {
      const m = await this.prisma.message.findUniqueOrThrow({ where: { id } });
      const r = await this.channels.send({ channel: m.channel, recipient: m.recipient, subject: m.subject, body: m.body, userId: m.userId });
      if (r.ok) {
        await this.prisma.message.update({ where: { id }, data: { status: 'SENT', sentAt: new Date(), providerRef: r.providerRef?.slice(0, 200), lastError: null } });
        sent++;
      } else {
        const retry = m.attempts < m.maxAttempts;
        await this.prisma.message.update({ where: { id }, data: { status: retry ? 'QUEUED' : 'FAILED', lastError: r.error?.slice(0, 500), scheduledAt: new Date(Date.now() + 2 ** m.attempts * 60_000) } });
        failed++;
      }
    }
    return { claimed: claimed.length, sent, failed };
  }

  /** Daily at 00:30 PKT: late fines on overdue challans. */
  @Cron('30 0 * * *', { timeZone: 'Asia/Karachi' })
  async lateFines() {
    return this.locked('lateFines', async () => {
      const insts = await this.prisma.institution.findMany({ select: { id: true } });
      const out = [];
      for (const i of insts) out.push(await this.fees.applyLateFines(i.id, todayPk()));
      return out;
    });
  }

  /** Daily at 02:00 PKT: encrypted database backup + retention pruning. */
  @Cron('0 2 * * *', { timeZone: 'Asia/Karachi' })
  async nightlyBackup() {
    return this.locked('nightlyBackup', async () => {
      const r = await this.backups.create('SCHEDULED');
      return { id: r.id, size: r.sizeBytes };
    });
  }

  /** Daily at 09:00 PKT: fee-overdue reminders, assignment deadlines, transport document expiry. */
  @Cron('0 9 * * *', { timeZone: 'Asia/Karachi' })
  async reminders() {
    return this.locked('reminders', async () => {
      const today = todayPk();
      let fee = 0;
      const overdue = await this.prisma.invoice.findMany({
        where: { status: { in: ['UNPAID', 'PARTIAL'] }, dueDate: { in: [new Date(today.getTime() - 86_400_000), new Date(today.getTime() - 7 * 86_400_000)] } },
        select: { institutionId: true, challanNo: true, total: true, paidAmount: true, student: { select: { firstName: true, guardians: { select: { guardian: { select: { userId: true } } } } } } },
      });
      for (const i of overdue) for (const g of i.student.guardians) if (g.guardian.userId) {
        await this.notify.toUser(i.institutionId, g.guardian.userId, 'FEE_OVERDUE', { student: i.student.firstName, challan: i.challanNo }, { channels: ['IN_APP', 'SMS'], fallbackTitle: 'Fee overdue', fallbackBody: 'Fee challan {{challan}} for {{student}} is overdue. Please pay to avoid further fines.' });
        fee++;
      }
      const tomorrow = new Date(Date.now() + 86_400_000);
      const due = await this.prisma.assignment.findMany({ where: { dueAt: { gte: new Date(), lte: tomorrow }, isPublished: true }, include: { course: true, submissions: { select: { studentId: true } } } });
      let asg = 0;
      for (const a of due) {
        const students = await this.prisma.student.findMany({ where: { enrollments: { some: { sectionId: a.course.sectionId, status: 'ACTIVE' } }, userId: { not: null }, id: { notIn: a.submissions.map((s) => s.studentId) } }, select: { userId: true, institutionId: true } });
        for (const s of students) { await this.notify.toUser(s.institutionId, s.userId!, 'ASSIGNMENT_DEADLINE', { title: a.title }, { channels: ['IN_APP'], fallbackTitle: 'Assignment due soon', fallbackBody: '"{{title}}" is due within 24 hours.' }); asg++; }
      }
      return { feeReminders: fee, assignmentReminders: asg, date: ymd(today) };
    });
  }

  /** Weekly: data retention (login attempts, delivered message bodies, expired tokens). Audit logs are kept per policy. */
  @Cron('0 3 * * 0', { timeZone: 'Asia/Karachi' })
  async retention() {
    return this.locked('retention', async () => {
      const insts = await this.prisma.institution.findMany({ select: { id: true } });
      let attempts = 0;
      for (const i of insts) {
        const days = Number(await this.settings.get(i.id, 'retention.loginAttemptsDays'));
        attempts += (await this.prisma.loginAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - days * 86_400_000) } } })).count;
      }
      const tokens = (await this.prisma.refreshToken.deleteMany({ where: { expiresAt: { lt: new Date() } } })).count;
      const resets = (await this.prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: new Date() } } })).count;
      const sessions = (await this.prisma.session.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 30 * 86_400_000) } } })).count;
      const msgs = (await this.prisma.message.updateMany({ where: { status: 'SENT', sentAt: { lt: new Date(Date.now() - 90 * 86_400_000) } }, data: { body: '[purged]' } })).count;
      return { attempts, tokens, resets, sessions, purgedMessageBodies: msgs };
    });
  }
}
