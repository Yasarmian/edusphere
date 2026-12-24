import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { formatNumber } from '@edusphere/validation';
import { PrismaService, Tx } from '../prisma/prisma.service';
import type { AccessContext } from './access.service';

const SENSITIVE_KEYS = /password|hash|secret|token|cnic|bform|b_form|notesEnc|otp/i;

/** Removes secrets and personal identifiers before values are written to the audit log. */
export function sanitizeForAudit(v: unknown, depth = 0): unknown {
  if (v == null || depth > 4) return v ?? null;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => sanitizeForAudit(x, depth + 1));
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if (Prisma.Decimal.isDecimal(v)) return (v as Prisma.Decimal).toString();
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEYS.test(k) ? '[REDACTED]' : sanitizeForAudit(val, depth + 1);
    }
    return out;
  }
  if (typeof v === 'string' && v.length > 2000) return v.slice(0, 2000) + '…';
  return v;
}

export interface AuditInput {
  action: string;
  module: string;
  recordId?: string | null;
  oldValues?: unknown;
  newValues?: unknown;
  campusId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');
  constructor(private prisma: PrismaService) {}

  async log(ctx: Pick<AccessContext, 'userId' | 'institutionId'> | null, input: AuditInput, tx?: Tx) {
    const db = tx ?? this.prisma;
    try {
      await db.auditLog.create({
        data: {
          institutionId: ctx?.institutionId ?? null,
          userId: ctx?.userId ?? null,
          campusId: input.campusId ?? null,
          action: input.action,
          module: input.module,
          recordId: input.recordId ?? null,
          oldValues: (sanitizeForAudit(input.oldValues) ?? undefined) as Prisma.InputJsonValue | undefined,
          newValues: (sanitizeForAudit(input.newValues) ?? undefined) as Prisma.InputJsonValue | undefined,
          ipAddress: input.ip ?? null,
          userAgent: input.userAgent ?? null,
        },
      });
    } catch (e) {
      if (tx) throw e;
      this.logger.error(`Failed to write audit log: ${(e as Error).message}`);
    }
  }
}

/** Gap-free, concurrency-safe document numbers (row lock on id_sequences). */
@Injectable()
export class SequenceService {
  constructor(private prisma: PrismaService) {}

  async next(tx: Tx, institutionId: string, scope: string): Promise<number> {
    const rows = await tx.$queryRaw<Array<{ next_value: number }>>`
      INSERT INTO id_sequences (id, institution_id, scope, next_value, updated_at)
      VALUES (gen_random_uuid(), ${institutionId}::uuid, ${scope}, 2, now())
      ON CONFLICT (institution_id, scope)
      DO UPDATE SET next_value = id_sequences.next_value + 1, updated_at = now()
      RETURNING next_value`;
    return Number(rows[0].next_value) - 1;
  }

  async format(
    tx: Tx,
    institutionId: string,
    scope: string,
    pattern: string,
    values: { date?: Date; campus?: string; program?: string; class?: string } = {},
  ): Promise<string> {
    const date = values.date ?? new Date();
    // The counter is keyed on the rendered prefix (every token except {SEQ}), so numbers are
    // unique for ANY configured pattern: "SCH-{YYYY}-{SEQ:4}" shares one counter per year,
    // "FA{YY}-{PROGRAM}-{SEQ:3}" gets one counter per program and year.
    const prefix = formatNumber(pattern.replace(/\{SEQ(?::\d+)?\}/g, '#'), { ...values, seq: 0, date });
    const seq = await this.next(tx, institutionId, `${scope}|${prefix}`);
    return formatNumber(pattern, { ...values, seq, date });
  }
}

/** Re-draws a number until `taken` reports it unused (protects against manually entered / imported numbers). */
export async function uniqueNumber(draw: () => Promise<string>, taken: (v: string) => Promise<boolean>, attempts = 50): Promise<string> {
  for (let i = 0; i < attempts; i++) {
    const v = await draw();
    if (!(await taken(v))) return v;
  }
  throw new Error('Could not allocate a unique number; check the numbering pattern');
}

/** Typed institution settings with defaults (stored in the settings table as JSON). */
export const SETTING_DEFAULTS = {
  'numbering.studentRegNo': 'SCH-{YYYY}-{SEQ:4}',
  'numbering.collegeRegNo': 'COL-{YYYY}-{SEQ:4}',
  'numbering.employeeNo': 'EMP-{SEQ:4}',
  'numbering.applicationNo': 'APP-{YYYY}-{SEQ:5}',
  'numbering.challanNo': 'CH-{YY}{MM}-{SEQ:6}',
  'numbering.receiptNo': 'RCP-{YY}{MM}-{SEQ:6}',
  'numbering.journalNo': 'JV-{YYYY}-{SEQ:6}',
  'numbering.certificateNo': 'CERT-{YYYY}-{SEQ:5}',
  'numbering.ticketNo': 'TKT-{YY}{MM}-{SEQ:5}',
  'attendance.minimumPercent': 75,
  'attendance.weeklyOffDays': ['SUN'],
  'attendance.excludedStatuses': ['HOLIDAY', 'EXCUSED'],
  'fees.lateFine': { graceDays: 0, perDay: '50.00', maxFine: '1000.00' },
  'fees.challanBankNote': 'Payable at any branch of the banks listed below.',
  'library.finePerDay': '10.00',
  'library.maxFine': '500.00',
  'exams.maxSupplementarySubjects': 2,
  'security.maxFailedLogins': 5,
  'security.lockMinutes': 15,
  'security.sessionIdleDays': 14,
  'retention.auditLogDays': 1825,
  'retention.loginAttemptsDays': 90,
} as const;
export type SettingKey = keyof typeof SETTING_DEFAULTS;

@Injectable()
export class SettingsService {
  constructor(private prisma: PrismaService) {}

  async get<K extends SettingKey>(institutionId: string, key: K, campusId?: string | null): Promise<(typeof SETTING_DEFAULTS)[K]> {
    const rows = await this.prisma.setting.findMany({
      where: { institutionId, key, OR: [{ campusId: null }, ...(campusId ? [{ campusId }] : [])] },
    });
    const campus = rows.find((r) => r.campusId === campusId && campusId);
    const inst = rows.find((r) => r.campusId === null);
    return ((campus ?? inst)?.value ?? SETTING_DEFAULTS[key]) as (typeof SETTING_DEFAULTS)[K];
  }

  async all(institutionId: string) {
    const rows = await this.prisma.setting.findMany({ where: { institutionId, campusId: null } });
    const out: Record<string, unknown> = { ...SETTING_DEFAULTS };
    for (const r of rows) out[r.key] = r.value;
    return out;
  }

  async set(institutionId: string, key: string, value: unknown, userId?: string, campusId: string | null = null) {
    const existing = await this.prisma.setting.findFirst({ where: { institutionId, key, campusId } });
    if (existing) {
      return this.prisma.setting.update({ where: { id: existing.id }, data: { value: value as Prisma.InputJsonValue, updatedById: userId } });
    }
    return this.prisma.setting.create({ data: { institutionId, key, campusId, value: value as Prisma.InputJsonValue, updatedById: userId } });
  }
}

@Global()
@Module({ providers: [AuditService, SequenceService, SettingsService], exports: [AuditService, SequenceService, SettingsService] })
export class PlatformModule {}
