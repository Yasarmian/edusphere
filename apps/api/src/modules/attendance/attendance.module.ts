import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AttendanceStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  attendanceCorrectionSchema, AttendancePolicy, attendanceSummary, DEFAULT_ATTENDANCE_POLICY, employeeAttendanceSchema, isoDate, isWorkingDay, markAttendanceSchema, uuid, WeekdayCode,
} from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService, SettingsService } from '../../common/platform.services';
import { NotifyService } from '../../common/messaging.service';
import { ExportService } from '../../common/export.service';
import { conflict, dateOnly, DomainError, forbidden, notFound, todayPk, ymd, ZodPipe } from '../../common/http';

@Injectable()
export class AttendanceService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private audit: AuditService,
    private settings: SettingsService,
    private notify: NotifyService,
    private exporter: ExportService,
  ) {}

  async policy(institutionId: string): Promise<AttendancePolicy & { offDays: WeekdayCode[] }> {
    const [min, excluded, offDays] = await Promise.all([
      this.settings.get(institutionId, 'attendance.minimumPercent'),
      this.settings.get(institutionId, 'attendance.excludedStatuses'),
      this.settings.get(institutionId, 'attendance.weeklyOffDays'),
    ]);
    return { ...DEFAULT_ATTENDANCE_POLICY, minimumPercent: Number(min), excluded: excluded as unknown as AttendanceStatus[], offDays: offDays as unknown as WeekdayCode[] };
  }

  private scopeKey(scope: string, subjectId?: string | null, periodNo?: number | null) {
    if (scope === 'SUBJECT') { if (!subjectId) throw new DomainError('SUBJECT_REQUIRED', 'Choose a subject'); return `SUBJ:${subjectId}`; }
    if (scope === 'PERIOD') { if (!periodNo) throw new DomainError('PERIOD_REQUIRED', 'Choose a period'); return `PER:${periodNo}${subjectId ? ':' + subjectId : ''}`; }
    return 'DAILY';
  }

  private async holidayOn(institutionId: string, campusId: string, date: Date) {
    return this.prisma.holiday.findFirst({ where: { session: { institutionId }, startDate: { lte: date }, endDate: { gte: date }, OR: [{ campusId: null }, { campusId }] } });
  }

  async sheet(ctx: AccessContext, q: { sectionId: string; date: string; scope: 'DAILY' | 'SUBJECT' | 'PERIOD'; subjectId?: string; periodNo?: number }) {
    const section = await this.access.assertSection(ctx, q.sectionId, { subjectId: q.subjectId });
    const date = dateOnly(q.date);
    const key = this.scopeKey(q.scope, q.subjectId, q.periodNo);
    const policy = await this.policy(ctx.institutionId);
    const [enrollments, session, holiday] = await Promise.all([
      this.prisma.enrollment.findMany({
        where: { sectionId: q.sectionId, status: 'ACTIVE', startDate: { lte: date } }, orderBy: { rollNo: 'asc' },
        select: { rollNo: true, student: { select: { id: true, registrationNo: true, firstName: true, lastName: true, photoFileId: true, status: true } } },
      }),
      this.prisma.attendanceSession.findUnique({ where: { sectionId_date_scopeKey: { sectionId: q.sectionId, date, scopeKey: key } }, include: { records: true } }),
      this.holidayOn(ctx.institutionId, section.campusId, date),
    ]);
    const marked = new Map(session?.records.map((r) => [r.studentId, r]) ?? []);
    // approved student leave (HR → Leave, applied by the student, a parent or staff) is pre-filled as LEAVE
    const leaves = await this.prisma.leaveApplication.findMany({ where: { studentId: { in: enrollments.map((e) => e.student.id) }, status: 'APPROVED', fromDate: { lte: date }, toDate: { gte: date } }, select: { studentId: true } });
    const onLeave = new Set(leaves.map((l) => l.studentId!));
    return {
      date: q.date, scopeKey: key, sessionId: session?.id ?? null, holiday: holiday?.name ?? null,
      isWorkingDay: !holiday && isWorkingDay(date, policy.offDays, []),
      students: enrollments.filter((e) => e.student.status === 'ACTIVE').map((e) => ({ ...e.student, rollNo: e.rollNo, status: marked.get(e.student.id)?.status ?? null, remarks: marked.get(e.student.id)?.remarks ?? null, recordId: marked.get(e.student.id)?.id ?? null, onApprovedLeave: onLeave.has(e.student.id) })),
    };
  }

  /** Marks or updates attendance. One session per (section, date, scope) - duplicates are impossible. */
  async mark(ctx: AccessContext, b: z.infer<typeof markAttendanceSchema>) {
    const section = await this.access.assertSection(ctx, b.sectionId, { subjectId: b.subjectId, write: true });
    const date = dateOnly(b.date);
    const today = todayPk();
    if (date > today) throw new DomainError('FUTURE_DATE', 'Attendance cannot be marked for a future date');
    const policy = await this.policy(ctx.institutionId);
    const holiday = await this.holidayOn(ctx.institutionId, section.campusId, date);
    if ((holiday || !isWorkingDay(date, policy.offDays, [])) && b.records.some((r) => r.status !== 'HOLIDAY')) {
      throw new DomainError('NON_WORKING_DAY', holiday ? `${ymd(date)} is a holiday (${holiday.name})` : `${ymd(date)} is a weekly off day`);
    }
    const key = this.scopeKey(b.scope, b.subjectId, b.periodNo);
    const enrolled = new Set((await this.prisma.enrollment.findMany({ where: { sectionId: b.sectionId, status: 'ACTIVE' }, select: { studentId: true } })).map((e) => e.studentId));
    const outsiders = b.records.filter((r) => !enrolled.has(r.studentId));
    if (outsiders.length) throw new DomainError('NOT_IN_SECTION', `${outsiders.length} student(s) are not enrolled in this section`);
    if (new Set(b.records.map((r) => r.studentId)).size !== b.records.length) throw new DomainError('DUPLICATE_STUDENT', 'A student appears twice in the submission');

    const existing = await this.prisma.attendanceSession.findUnique({ where: { sectionId_date_scopeKey: { sectionId: b.sectionId, date, scopeKey: key } } });
    // Teachers may change attendance only on the same day; afterwards a correction request is needed.
    if (existing && ctx.scope === 'OWN_CLASSES' && date < today) throw new DomainError('USE_CORRECTION', 'Attendance for a past date can only be changed through a correction request');

    const result = await this.prisma.tx(async (tx) => {
      const s = await tx.attendanceSession.upsert({
        where: { sectionId_date_scopeKey: { sectionId: b.sectionId, date, scopeKey: key } },
        create: { campusId: section.campusId, sectionId: b.sectionId, date, scope: b.scope, subjectId: b.subjectId ?? null, periodNo: b.periodNo ?? null, scopeKey: key, takenById: ctx.userId },
        update: { takenById: ctx.userId },
      });
      const before = await tx.studentAttendance.findMany({ where: { sessionId: s.id } });
      for (const r of b.records) {
        await tx.studentAttendance.upsert({
          where: { sessionId_studentId: { sessionId: s.id, studentId: r.studentId } },
          create: { sessionId: s.id, studentId: r.studentId, status: r.status, remarks: r.remarks },
          update: { status: r.status, remarks: r.remarks },
        });
      }
      return { session: s, before };
    });
    const counts = b.records.reduce<Record<string, number>>((a, r) => ((a[r.status] = (a[r.status] ?? 0) + 1), a), {});
    await this.audit.log(ctx, { action: existing ? 'ATTENDANCE_UPDATE' : 'ATTENDANCE_MARK', module: 'attendance', recordId: result.session.id, campusId: section.campusId, newValues: { date: b.date, scopeKey: key, counts } });

    // absence alerts (daily scope only, only for newly-absent students)
    let notified = 0;
    if (b.notifyParents && b.scope === 'DAILY') {
      const wasAbsent = new Set(result.before.filter((r) => r.status === 'ABSENT').map((r) => r.studentId));
      const absent = b.records.filter((r) => r.status === 'ABSENT' && !wasAbsent.has(r.studentId)).map((r) => r.studentId);
      if (absent.length) notified = await this.notifyAbsent(ctx.institutionId, absent, date, result.session.id);
    }
    return { sessionId: result.session.id, marked: b.records.length, counts, parentsNotified: notified };
  }

  private async notifyAbsent(institutionId: string, studentIds: string[], date: Date, sessionId: string) {
    const students = await this.prisma.student.findMany({
      where: { id: { in: studentIds } },
      select: { id: true, firstName: true, lastName: true, guardians: { select: { guardian: { select: { userId: true, phone: true } } } } },
    });
    let n = 0;
    for (const s of students) {
      for (const g of s.guardians) {
        const vars = { student: `${s.firstName} ${s.lastName}`, date: ymd(date) };
        if (g.guardian.userId) {
          await this.notify.toUser(institutionId, g.guardian.userId, 'STUDENT_ABSENT', vars, { channels: ['IN_APP', 'SMS'], link: '/portal/attendance', fallbackTitle: 'Absence alert', fallbackBody: '{{student}} was marked absent on {{date}}.' });
        } else {
          await this.notify.queue(institutionId, [{ channel: 'SMS', recipient: g.guardian.phone, body: `${vars.student} was marked absent on ${vars.date}.` }]);
        }
        n++;
      }
    }
    await this.prisma.studentAttendance.updateMany({ where: { sessionId, studentId: { in: studentIds } }, data: { notifiedAt: new Date() } });
    return n;
  }

  /** QR identification: a teacher scans the student's ID card to mark them present for today. */
  async markByQr(ctx: AccessContext, b: { qrToken: string; sectionId: string }) {
    const s = await this.prisma.student.findUnique({ where: { qrToken: b.qrToken }, select: { id: true, firstName: true, lastName: true, enrollments: { where: { status: 'ACTIVE', sectionId: b.sectionId }, select: { id: true } } } });
    if (!s || !s.enrollments.length) throw notFound('Student in this section');
    await this.mark(ctx, { sectionId: b.sectionId, date: ymd(todayPk()), scope: 'DAILY', records: [{ studentId: s.id, status: 'PRESENT' }], notifyParents: false } as never).catch(async (e) => {
      if ((e as DomainError).getResponse?.() && ((e as DomainError).getResponse() as { code: string }).code === 'USE_CORRECTION') throw e;
      throw e;
    });
    return { studentId: s.id, name: `${s.firstName} ${s.lastName}`, status: 'PRESENT' };
  }

  async requestCorrection(ctx: AccessContext, b: z.infer<typeof attendanceCorrectionSchema>) {
    const rec = await this.prisma.studentAttendance.findUnique({ where: { id: b.studentAttendanceId }, include: { session: true } });
    if (!rec) throw notFound('Attendance record');
    await this.access.assertSection(ctx, rec.session.sectionId);
    if (rec.status === b.requestedStatus) throw new DomainError('NO_CHANGE', 'The record already has this status');
    const pending = await this.prisma.attendanceCorrection.count({ where: { studentAttendanceId: rec.id, status: 'PENDING' } });
    if (pending) throw conflict('A correction request for this record is already pending');
    return this.prisma.attendanceCorrection.create({ data: { studentAttendanceId: rec.id, requestedStatus: b.requestedStatus, reason: b.reason, requestedById: ctx.userId } });
  }

  async corrections(ctx: AccessContext, status = 'PENDING') {
    const rows = await this.prisma.attendanceCorrection.findMany({
      where: { status: status as never, record: { session: this.access.campusWhere(ctx) as Prisma.AttendanceSessionWhereInput } },
      include: { record: { include: { session: { select: { date: true, scopeKey: true, sectionId: true } }, student: { select: { firstName: true, lastName: true, registrationNo: true } } } } },
      orderBy: { createdAt: 'desc' }, take: 200,
    });
    return rows;
  }

  async decideCorrection(ctx: AccessContext, id: string, approve: boolean) {
    const c = await this.prisma.attendanceCorrection.findUnique({ where: { id }, include: { record: { include: { session: true } } } });
    if (!c) throw notFound('Correction');
    this.access.assertCampus(ctx, c.record.session.campusId);
    if (c.status !== 'PENDING') throw conflict('Already decided');
    if (c.requestedById === ctx.userId) throw forbidden('You cannot approve your own correction request');
    const r = await this.prisma.$transaction(async (tx) => {
      if (approve) await tx.studentAttendance.update({ where: { id: c.studentAttendanceId }, data: { status: c.requestedStatus, remarks: `Corrected: ${c.reason}`.slice(0, 200) } });
      return tx.attendanceCorrection.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED', reviewedById: ctx.userId, reviewedAt: new Date() } });
    });
    await this.audit.log(ctx, { action: approve ? 'ATTENDANCE_CORRECTION_APPROVED' : 'ATTENDANCE_CORRECTION_REJECTED', module: 'attendance', recordId: c.studentAttendanceId, oldValues: { status: c.record.status }, newValues: { status: c.requestedStatus } });
    return r;
  }

  // ------------------------------------------------------------- employees
  async markEmployees(ctx: AccessContext, b: z.infer<typeof employeeAttendanceSchema>) {
    const ids = b.records.map((r) => r.employeeId);
    const emps = await this.prisma.employee.findMany({ where: { id: { in: ids }, institutionId: ctx.institutionId } });
    if (emps.length !== new Set(ids).size) throw new DomainError('UNKNOWN_EMPLOYEE', 'Unknown employee in submission');
    for (const e of emps) this.access.assertCampus(ctx, e.campusId);
    const date = dateOnly(b.date);
    if (date > todayPk()) throw new DomainError('FUTURE_DATE', 'Attendance cannot be marked for a future date');
    await this.prisma.$transaction(b.records.map((r) => this.prisma.employeeAttendance.upsert({
      where: { employeeId_date: { employeeId: r.employeeId, date } },
      create: { employeeId: r.employeeId, date, status: r.status, checkIn: r.checkIn ? new Date(r.checkIn) : null, checkOut: r.checkOut ? new Date(r.checkOut) : null, source: b.source, markedById: ctx.userId },
      update: { status: r.status, checkIn: r.checkIn ? new Date(r.checkIn) : undefined, checkOut: r.checkOut ? new Date(r.checkOut) : undefined, source: b.source, markedById: ctx.userId },
    })));
    await this.audit.log(ctx, { action: 'EMPLOYEE_ATTENDANCE', module: 'attendance', newValues: { date: b.date, count: b.records.length } });
    return { marked: b.records.length };
  }

  async employeeSheet(ctx: AccessContext, campusId: string, date: string) {
    this.access.assertCampus(ctx, campusId);
    const d = dateOnly(date);
    const emps = await this.prisma.employee.findMany({ where: { campusId, status: { in: ['ACTIVE', 'ON_LEAVE'] }, deletedAt: null }, orderBy: { employeeNo: 'asc' }, select: { id: true, employeeNo: true, firstName: true, lastName: true, type: true, attendance: { where: { date: d } } } });
    const leaves = await this.prisma.leaveApplication.findMany({ where: { employeeId: { in: emps.map((e) => e.id) }, status: 'APPROVED', fromDate: { lte: d }, toDate: { gte: d } } });
    return emps.map((e) => ({ id: e.id, employeeNo: e.employeeNo, name: `${e.firstName} ${e.lastName}`, type: e.type, status: e.attendance[0]?.status ?? (leaves.some((l) => l.employeeId === e.id) ? 'LEAVE' : null), checkIn: e.attendance[0]?.checkIn ?? null, checkOut: e.attendance[0]?.checkOut ?? null }));
  }

  /**
   * Biometric / RFID device interface. Devices (or a sync agent) post punches;
   * first punch of the day = check-in, last = check-out. Late threshold is
   * compared with the shift start time.
   */
  async biometricPunches(ctx: AccessContext, punches: Array<{ employeeNo: string; timestamp: string }>) {
    const results = { processed: 0, unknown: [] as string[] };
    for (const p of punches) {
      const e = await this.prisma.employee.findFirst({ where: { institutionId: ctx.institutionId, employeeNo: p.employeeNo } });
      if (!e) { results.unknown.push(p.employeeNo); continue; }
      this.access.assertCampus(ctx, e.campusId);
      const ts = new Date(p.timestamp);
      const date = dateOnly(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(ts));
      const cur = await this.prisma.employeeAttendance.findUnique({ where: { employeeId_date: { employeeId: e.id, date } } });
      const shift = await this.prisma.shift.findFirst({ where: { campusId: e.campusId }, orderBy: { startTime: 'asc' } });
      const local = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hour12: false }).format(ts);
      const late = shift ? local > shift.startTime : false;
      if (!cur) await this.prisma.employeeAttendance.create({ data: { employeeId: e.id, date, status: late ? 'LATE' : 'PRESENT', checkIn: ts, source: 'BIOMETRIC' } });
      else await this.prisma.employeeAttendance.update({ where: { id: cur.id }, data: { checkIn: !cur.checkIn || ts < cur.checkIn ? ts : cur.checkIn, checkOut: !cur.checkOut || ts > cur.checkOut ? ts : cur.checkOut } });
      results.processed++;
    }
    return results;
  }

  // ------------------------------------------------------------- reports
  async studentSummary(ctx: AccessContext, studentId: string, from?: string, to?: string) {
    await this.access.assertStudent(ctx, studentId);
    const policy = await this.policy(ctx.institutionId);
    const recs = await this.prisma.studentAttendance.findMany({
      where: { studentId, session: { scope: 'DAILY', ...(from || to ? { date: { ...(from ? { gte: dateOnly(from) } : {}), ...(to ? { lte: dateOnly(to) } : {}) } } : {}) } },
      include: { session: { select: { date: true } } }, orderBy: { session: { date: 'asc' } },
    });
    const sum = attendanceSummary(recs.map((r) => r.status), policy);
    const monthly: Record<string, AttendanceStatus[]> = {};
    for (const r of recs) (monthly[ymd(r.session.date).slice(0, 7)] ??= []).push(r.status);
    return {
      percent: sum.percent.toFixed(2), workingDays: sum.workingDays, counts: sum.counts, isShort: sum.isShort, minimumPercent: policy.minimumPercent,
      monthly: Object.entries(monthly).map(([month, st]) => ({ month, percent: attendanceSummary(st, policy).percent.toFixed(2), ...attendanceSummary(st, policy).counts })),
      records: recs.map((r) => ({ id: r.id, date: r.session.date, status: r.status, remarks: r.remarks })),
    };
  }

  async monthlySection(ctx: AccessContext, sectionId: string, month: string, format?: 'csv' | 'xlsx' | 'pdf') {
    await this.access.assertSection(ctx, sectionId);
    const [y, m] = month.split('-').map(Number);
    const from = new Date(Date.UTC(y, m - 1, 1));
    const to = new Date(Date.UTC(y, m, 0));
    const policy = await this.policy(ctx.institutionId);
    const [enr, sessions] = await Promise.all([
      this.prisma.enrollment.findMany({ where: { sectionId, status: 'ACTIVE' }, orderBy: { rollNo: 'asc' }, select: { rollNo: true, student: { select: { id: true, firstName: true, lastName: true, registrationNo: true } } } }),
      this.prisma.attendanceSession.findMany({ where: { sectionId, scope: 'DAILY', date: { gte: from, lte: to } }, include: { records: true }, orderBy: { date: 'asc' } }),
    ]);
    const code: Record<string, string> = { PRESENT: 'P', ABSENT: 'A', LATE: 'L', EXCUSED: 'E', LEAVE: 'LV', HALF_DAY: 'H', HOLIDAY: '-' };
    const rows = enr.map((e) => {
      const statuses = sessions.map((s) => s.records.find((r) => r.studentId === e.student.id)?.status);
      const sum = attendanceSummary(statuses.filter(Boolean) as AttendanceStatus[], policy);
      const row: Record<string, unknown> = { rollNo: e.rollNo, registrationNo: e.student.registrationNo, name: `${e.student.firstName} ${e.student.lastName}`, percent: sum.percent.toFixed(2), short: sum.isShort ? 'YES' : '' };
      sessions.forEach((s, i) => (row[ymd(s.date).slice(8)] = statuses[i] ? code[statuses[i]!] : ''));
      return row;
    });
    if (!format) return { month, days: sessions.map((s) => ymd(s.date)), rows, minimumPercent: policy.minimumPercent };
    return this.exporter.export(format, `Attendance ${month}`, [
      { key: 'rollNo', header: 'Roll', width: 5 }, { key: 'name', header: 'Student', width: 18 },
      ...sessions.map((s) => ({ key: ymd(s.date).slice(8), header: ymd(s.date).slice(8), width: 3, align: 'center' as const })),
      { key: 'percent', header: '%', width: 6, align: 'right' as const },
    ], rows, ctx.institutionId, `Section report for ${month}`);
  }

  async shortage(ctx: AccessContext, q: { campusId?: string; sessionId?: string }) {
    const policy = await this.policy(ctx.institutionId);
    const sessionId = q.sessionId ?? (await this.access.currentSessionId(ctx.institutionId));
    const enr = await this.prisma.enrollment.findMany({
      where: { sessionId: sessionId ?? undefined, status: 'ACTIVE', ...(q.campusId ? { campusId: q.campusId } : this.access.campusWhere(ctx)), ...(ctx.scope === 'OWN_CLASSES' ? { sectionId: { in: await this.access.teacherSectionIds(ctx) } } : {}) },
      select: { studentId: true, sectionId: true, student: { select: { firstName: true, lastName: true, registrationNo: true } }, class: { select: { name: true } }, section: { select: { name: true } } },
    });
    const recs = await this.prisma.studentAttendance.findMany({ where: { studentId: { in: enr.map((e) => e.studentId) }, session: { scope: 'DAILY', sectionId: { in: enr.map((e) => e.sectionId) } } }, select: { studentId: true, status: true } });
    const by = new Map<string, AttendanceStatus[]>();
    for (const r of recs) (by.get(r.studentId) ?? by.set(r.studentId, []).get(r.studentId)!).push(r.status);
    return enr
      .map((e) => ({ studentId: e.studentId, name: `${e.student.firstName} ${e.student.lastName}`, registrationNo: e.student.registrationNo, class: `${e.class.name} ${e.section.name}`, ...(() => { const s = attendanceSummary(by.get(e.studentId) ?? [], policy); return { percent: s.percent.toFixed(2), workingDays: s.workingDays, isShort: s.isShort }; })() }))
      .filter((r) => r.isShort)
      .sort((a, b) => Number(a.percent) - Number(b.percent));
  }

  async daily(ctx: AccessContext, date: string, campusId?: string) {
    const d = dateOnly(date);
    const rows = await this.prisma.studentAttendance.groupBy({
      by: ['status'], where: { session: { date: d, scope: 'DAILY', ...(campusId ? { campusId } : this.access.campusWhere(ctx)) } }, _count: { _all: true },
    });
    const emp = await this.prisma.employeeAttendance.groupBy({ by: ['status'], where: { date: d, employee: { institutionId: ctx.institutionId, ...(campusId ? { campusId } : this.access.campusWhere(ctx)) } }, _count: { _all: true } });
    return { date, students: Object.fromEntries(rows.map((r) => [r.status, r._count._all])), employees: Object.fromEntries(emp.map((r) => [r.status, r._count._all])) };
  }
}

const sheetQ = z.object({ sectionId: uuid, date: isoDate, scope: z.enum(['DAILY', 'SUBJECT', 'PERIOD']).default('DAILY'), subjectId: uuid.optional(), periodNo: z.coerce.number().int().min(1).max(16).optional() });

@ApiTags('Attendance')
@Controller('attendance')
export class AttendanceController {
  constructor(private svc: AttendanceService) {}

  @Get('sheet') @Permissions('attendance:read')
  sheet(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(sheetQ)) q: z.infer<typeof sheetQ>) { return this.svc.sheet(ctx, q); }

  @Post('mark') @Permissions('attendance:create')
  @ApiOperation({ summary: 'Bulk mark (or update same-day) attendance for a section. Parents of newly-absent students are notified.' })
  mark(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(markAttendanceSchema)) b: z.infer<typeof markAttendanceSchema>) { return this.svc.mark(ctx, b); }

  @Post('qr') @Permissions('attendance:create')
  qr(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ qrToken: uuid, sectionId: uuid }))) b: { qrToken: string; sectionId: string }) { return this.svc.markByQr(ctx, b); }

  @Post('corrections') @Permissions('attendance:create')
  correction(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(attendanceCorrectionSchema)) b: z.infer<typeof attendanceCorrectionSchema>) { return this.svc.requestCorrection(ctx, b); }

  @Get('corrections') @Permissions('attendance:approve')
  corrections(@CurrentUser() ctx: AccessContext, @Query('status') status?: string) { return this.svc.corrections(ctx, status); }

  @Post('corrections/:id/decision') @Permissions('attendance:approve')
  decide(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ approve: z.boolean() }))) b: { approve: boolean }) { return this.svc.decideCorrection(ctx, id, b.approve); }

  @Get('employees/sheet') @Permissions('attendance:read', 'employees:read')
  empSheet(@CurrentUser() ctx: AccessContext, @Query('campusId', ParseUUIDPipe) campusId: string, @Query('date', new ZodPipe(isoDate)) date: string) { return this.svc.employeeSheet(ctx, campusId, date); }

  @Post('employees') @Permissions('attendance:create', 'employees:read')
  markEmployees(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(employeeAttendanceSchema)) b: z.infer<typeof employeeAttendanceSchema>) { return this.svc.markEmployees(ctx, b); }

  @Post('biometric/punches') @Permissions('attendance:import')
  @ApiOperation({ summary: 'Biometric/RFID device interface: post raw punches; first = check-in, last = check-out.' })
  punches(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ punches: z.array(z.object({ employeeNo: z.string().min(1).max(30), timestamp: z.string().datetime({ offset: true }) })).min(1).max(5000) }))) b: { punches: Array<{ employeeNo: string; timestamp: string }> }) {
    return this.svc.biometricPunches(ctx, b.punches);
  }

  @Get('students/:id/summary') @Permissions('attendance:read')
  student(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Query('from') from?: string, @Query('to') to?: string) { return this.svc.studentSummary(ctx, id, from, to); }

  @Get('reports/monthly') @Permissions('attendance:read')
  monthly(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(z.object({ sectionId: uuid, month: z.string().regex(/^\d{4}-\d{2}$/), format: z.enum(['csv', 'xlsx', 'pdf']).optional() }))) q: { sectionId: string; month: string; format?: 'csv' | 'xlsx' | 'pdf' }) {
    return this.svc.monthlySection(ctx, q.sectionId, q.month, q.format);
  }

  @Get('reports/shortage') @Permissions('attendance:read')
  shortage(@CurrentUser() ctx: AccessContext, @Query('campusId') campusId?: string, @Query('sessionId') sessionId?: string) { return this.svc.shortage(ctx, { campusId, sessionId }); }

  @Get('reports/daily') @Permissions('attendance:read')
  daily(@CurrentUser() ctx: AccessContext, @Query('date', new ZodPipe(isoDate)) date: string, @Query('campusId') campusId?: string) { return this.svc.daily(ctx, date, campusId); }
}

@Module({ controllers: [AttendanceController], providers: [AttendanceService], exports: [AttendanceService] })
export class AttendanceModule {}
