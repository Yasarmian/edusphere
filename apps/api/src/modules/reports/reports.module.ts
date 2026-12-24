import { Controller, Get, Injectable, Module, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { D, isoDate, uuid } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService } from '../../common/platform.services';
import { ExportColumn, ExportService } from '../../common/export.service';
import { dateOnly, DomainError, forbidden, notFound, todayPk, ymd, ZodPipe } from '../../common/http';
import { ACC } from '../finance/ledger.service';

const filtersSchema = z.object({
  campusId: uuid.optional(), sessionId: uuid.optional(), classId: uuid.optional(), sectionId: uuid.optional(), programId: uuid.optional(), departmentId: uuid.optional(),
  from: isoDate.optional(), to: isoDate.optional(),
});
type Filters = z.infer<typeof filtersSchema>;

@Injectable()
export class DashboardService {
  constructor(private prisma: PrismaService, private access: AccessService) {}

  private campusSql(ctx: AccessContext, f: Filters, alias: string) {
    if (f.campusId) { this.access.assertCampus(ctx, f.campusId); return Prisma.sql`AND ${Prisma.raw(alias)}.campus_id = ${f.campusId}::uuid`; }
    if (ctx.campusIds === 'ALL') return Prisma.empty;
    return Prisma.sql`AND ${Prisma.raw(alias)}.campus_id = ANY(${ctx.campusIds}::uuid[])`;
  }

  private campusWhere(ctx: AccessContext, f: Filters) {
    if (f.campusId) { this.access.assertCampus(ctx, f.campusId); return { campusId: f.campusId }; }
    return this.access.campusWhere(ctx);
  }

  /** Admin / principal dashboard. Every number is a database query honouring the filters. */
  async admin(ctx: AccessContext, f: Filters) {
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN' || ctx.scope === 'OWN_CLASSES') throw forbidden();
    const sessionId = f.sessionId ?? (await this.access.currentSessionId(ctx.institutionId)) ?? undefined;
    const cw = this.campusWhere(ctx, f);
    const today = todayPk();
    const from = f.from ? dateOnly(f.from) : new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    const to = f.to ? dateOnly(f.to) : today;
    const enrWhere: Prisma.EnrollmentWhereInput = { ...(cw as object), sessionId, status: 'ACTIVE', ...(f.classId ? { classId: f.classId } : {}), ...(f.sectionId ? { sectionId: f.sectionId } : {}), ...(f.programId ? { programId: f.programId } : {}) };
    const studentWhere: Prisma.StudentWhereInput = { institutionId: ctx.institutionId, deletedAt: null, ...(cw as object), ...(f.classId || f.sectionId || f.programId ? { enrollments: { some: enrWhere } } : {}) };
    const empWhere: Prisma.EmployeeWhereInput = { institutionId: ctx.institutionId, deletedAt: null, status: { in: ['ACTIVE', 'ON_LEAVE'] }, ...(cw as object), ...(f.departmentId ? { departmentId: f.departmentId } : {}) };

    const [
      totalStudents, activeStudents, newAdmissions, teachers, employees, classes, sections, campuses, pendingAdmissions, todayAtt,
      monthCollection, outstanding, todayIncome, monthExpenses, upcomingExams, upcomingEvents, pendingLeaves, recentActivity, birthdaysRaw,
      pendingRefunds, pendingCorrections, pendingPayroll,
    ] = await Promise.all([
      this.prisma.student.count({ where: studentWhere }),
      this.prisma.student.count({ where: { ...studentWhere, status: 'ACTIVE' } }),
      this.prisma.student.count({ where: { ...studentWhere, admissionDate: { gte: from, lte: to } } }),
      this.prisma.employee.count({ where: { ...empWhere, type: 'TEACHING' } }),
      this.prisma.employee.count({ where: empWhere }),
      this.prisma.class.count({ where: { institutionId: ctx.institutionId, ...(f.programId ? { programId: f.programId } : {}) } }),
      this.prisma.section.count({ where: { ...(cw as object), isActive: true, class: { institutionId: ctx.institutionId } } }),
      this.prisma.campus.count({ where: { institutionId: ctx.institutionId, isActive: true, ...(ctx.campusIds === 'ALL' ? {} : { id: { in: ctx.campusIds } }) } }),
      this.prisma.admissionApplication.count({ where: { institutionId: ctx.institutionId, status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'TEST_SCHEDULED', 'INTERVIEW_SCHEDULED', 'SHORTLISTED', 'APPROVED'] }, cycle: cw as Prisma.AdmissionCycleWhereInput } }),
      this.prisma.studentAttendance.groupBy({ by: ['status'], where: { session: { date: today, scope: 'DAILY', ...(cw as object), ...(f.sectionId ? { sectionId: f.sectionId } : {}) } }, _count: { _all: true } }),
      this.prisma.payment.aggregate({ where: { institutionId: ctx.institutionId, status: 'COMPLETED', ...(cw as object), receivedAt: { gte: from, lt: new Date(to.getTime() + 86_400_000) } }, _sum: { amount: true } }),
      this.prisma.invoice.aggregate({ where: { institutionId: ctx.institutionId, status: { in: ['UNPAID', 'PARTIAL'] }, ...(cw as object), ...(sessionId ? { sessionId } : {}) }, _sum: { total: true, paidAmount: true } }),
      this.prisma.payment.aggregate({ where: { institutionId: ctx.institutionId, status: 'COMPLETED', ...(cw as object), receivedAt: { gte: new Date(today.getTime() - 5 * 3_600_000), lt: new Date(today.getTime() + 19 * 3_600_000) } }, _sum: { amount: true } }),
      this.prisma.expense.aggregate({ where: { institutionId: ctx.institutionId, ...(cw as object), expenseDate: { gte: from, lte: to } }, _sum: { amount: true } }),
      this.prisma.examination.findMany({ where: { institutionId: ctx.institutionId, ...(cw as object), startDate: { gte: today } }, orderBy: { startDate: 'asc' }, take: 5, select: { id: true, name: true, startDate: true, status: true } }),
      this.prisma.event.findMany({ where: { institutionId: ctx.institutionId, startsAt: { gte: today } }, orderBy: { startsAt: 'asc' }, take: 5, select: { id: true, title: true, startsAt: true, venue: true } }),
      this.prisma.leaveApplication.count({ where: { status: 'PENDING', ...(cw as object) } }),
      this.prisma.auditLog.findMany({ where: { institutionId: ctx.institutionId, action: { notIn: ['LOGIN', 'LOGOUT', 'LOGIN_FAILED'] }, ...(ctx.campusIds === 'ALL' ? {} : { OR: [{ campusId: { in: ctx.campusIds } }, { campusId: null, userId: ctx.userId }] }) }, orderBy: { createdAt: 'desc' }, take: 10, select: { id: true, action: true, module: true, createdAt: true, userId: true } }),
      this.prisma.$queryRaw<Array<{ id: string; name: string; kind: string; dob: Date }>>`
        SELECT s.id, s.first_name || ' ' || s.last_name AS name, 'STUDENT' AS kind, s.date_of_birth AS dob FROM students s
         WHERE s.institution_id = ${ctx.institutionId}::uuid AND s.status = 'ACTIVE' AND s.deleted_at IS NULL ${this.campusSql(ctx, f, 's')}
           AND to_char(s.date_of_birth, 'MM-DD') = to_char(${today}::date, 'MM-DD')
        UNION ALL
        SELECT e.id, e.first_name || ' ' || e.last_name, 'EMPLOYEE', e.date_of_birth FROM employees e
         WHERE e.institution_id = ${ctx.institutionId}::uuid AND e.status = 'ACTIVE' AND e.date_of_birth IS NOT NULL ${this.campusSql(ctx, f, 'e')}
           AND to_char(e.date_of_birth, 'MM-DD') = to_char(${today}::date, 'MM-DD')
        LIMIT 20`,
      this.prisma.refund.count({ where: { institutionId: ctx.institutionId, status: 'PENDING', ...(cw as object) } }),
      this.prisma.attendanceCorrection.count({ where: { status: 'PENDING', record: { session: cw as Prisma.AttendanceSessionWhereInput } } }),
      this.prisma.payrollRun.count({ where: { institutionId: ctx.institutionId, status: 'DRAFT', ...(cw as object) } }),
    ]);
    const att = Object.fromEntries(todayAtt.map((a) => [a.status, a._count._all]));
    const users = await this.prisma.user.findMany({ where: { id: { in: recentActivity.map((r) => r.userId).filter(Boolean) as string[] } }, select: { id: true, fullName: true } });
    const income = D(monthCollection._sum.amount ?? 0);
    const expenses = D(monthExpenses._sum.amount ?? 0);
    return {
      filters: { ...f, sessionId, from: ymd(from), to: ymd(to) },
      kpis: {
        totalStudents, activeStudents, newAdmissions, teachers, employees, classes, sections, campuses, pendingAdmissions,
        attendanceToday: { present: (att.PRESENT ?? 0) + (att.LATE ?? 0), absent: att.ABSENT ?? 0, leave: (att.LEAVE ?? 0) + (att.EXCUSED ?? 0), marked: Object.values(att).reduce((a, b) => a + b, 0) },
        feeCollection: income.toFixed(2), outstandingFees: D(outstanding._sum.total ?? 0).minus(D(outstanding._sum.paidAmount ?? 0)).toFixed(2),
        todayIncome: D(todayIncome._sum.amount ?? 0).toFixed(2), expenses: expenses.toFixed(2), netCashFlow: income.minus(expenses).toFixed(2),
      },
      upcomingExams, upcomingEvents, birthdays: birthdaysRaw,
      pendingApprovals: { leaves: pendingLeaves, admissions: pendingAdmissions, refunds: pendingRefunds, attendanceCorrections: pendingCorrections, payroll: pendingPayroll },
      recentActivity: recentActivity.map((r) => ({ ...r, user: users.find((u) => u.id === r.userId)?.fullName ?? 'System' })),
      charts: await this.charts(ctx, f, sessionId),
    };
  }

  async charts(ctx: AccessContext, f: Filters, sessionId?: string) {
    const cs = (a: string) => this.campusSql(ctx, f, a);
    const classF = f.classId ? Prisma.sql`AND en.class_id = ${f.classId}::uuid` : Prisma.empty;
    const sectionF = f.sectionId ? Prisma.sql`AND en.section_id = ${f.sectionId}::uuid` : Prisma.empty;
    const programF = f.programId ? Prisma.sql`AND en.program_id = ${f.programId}::uuid` : Prisma.empty;
    const sessF = sessionId ? Prisma.sql`AND en.session_id = ${sessionId}::uuid` : Prisma.empty;
    const [enrollmentTrend, gender, classWise, attendanceTrend, incomeExpense, collectionTrend, examPerf, subjectPerf, campusStats] = await Promise.all([
      this.prisma.$queryRaw<Array<{ month: string; admissions: number }>>`
        SELECT to_char(s.admission_date, 'YYYY-MM') AS month, COUNT(*)::int AS admissions FROM students s
         WHERE s.institution_id = ${ctx.institutionId}::uuid AND s.deleted_at IS NULL AND s.admission_date >= (now() - interval '12 months') ${cs('s')}
         GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ gender: string; count: number }>>`
        SELECT s.gender::text AS gender, COUNT(*)::int AS count FROM students s JOIN enrollments en ON en.student_id = s.id AND en.status = 'ACTIVE'
         WHERE s.institution_id = ${ctx.institutionId}::uuid AND s.status = 'ACTIVE' ${cs('s')} ${sessF} ${classF} ${sectionF} ${programF} GROUP BY 1`,
      this.prisma.$queryRaw<Array<{ class: string; count: number; seq: number }>>`
        SELECT c.name AS class, c.sequence AS seq, COUNT(*)::int AS count FROM enrollments en JOIN classes c ON c.id = en.class_id
         WHERE c.institution_id = ${ctx.institutionId}::uuid AND en.status = 'ACTIVE' ${cs('en')} ${sessF} ${programF} GROUP BY c.name, c.sequence ORDER BY c.sequence`,
      this.prisma.$queryRaw<Array<{ date: string; percent: number }>>`
        SELECT to_char(a.date, 'YYYY-MM-DD') AS date,
               ROUND(100.0 * SUM(CASE WHEN r.status IN ('PRESENT','LATE') THEN 1 WHEN r.status = 'HALF_DAY' THEN 0.5 ELSE 0 END)
                     / NULLIF(SUM(CASE WHEN r.status IN ('HOLIDAY','EXCUSED') THEN 0 ELSE 1 END), 0), 2)::float AS percent
          FROM attendance_sessions a JOIN student_attendance r ON r.session_id = a.id
          JOIN sections sec ON sec.id = a.section_id JOIN classes c ON c.id = sec.class_id
         WHERE c.institution_id = ${ctx.institutionId}::uuid AND a.scope = 'DAILY' AND a.date >= ${f.from ? dateOnly(f.from) : new Date(Date.now() - 45 * 86_400_000)}::date
           ${f.to ? Prisma.sql`AND a.date <= ${dateOnly(f.to)}::date` : Prisma.empty} ${cs('a')}
           ${f.sectionId ? Prisma.sql`AND a.section_id = ${f.sectionId}::uuid` : Prisma.empty} ${f.classId ? Prisma.sql`AND sec.class_id = ${f.classId}::uuid` : Prisma.empty}
         GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ month: string; income: string; expense: string }>>`
        SELECT to_char(e.entry_date, 'YYYY-MM') AS month,
               COALESCE(SUM(CASE WHEN a.type = 'INCOME' THEN l.credit - l.debit ELSE 0 END), 0)::text AS income,
               COALESCE(SUM(CASE WHEN a.type = 'EXPENSE' THEN l.debit - l.credit ELSE 0 END), 0)::text AS expense
          FROM journal_entries e JOIN journal_entry_lines l ON l.entry_id = e.id JOIN chart_of_accounts a ON a.id = l.account_id
         WHERE e.institution_id = ${ctx.institutionId}::uuid AND e.entry_date >= (date_trunc('month', now()) - interval '11 months')
           AND a.type IN ('INCOME','EXPENSE') ${f.campusId ? Prisma.sql`AND e.campus_id = ${f.campusId}::uuid` : ctx.campusIds === 'ALL' ? Prisma.empty : Prisma.sql`AND e.campus_id = ANY(${ctx.campusIds}::uuid[])`}
         GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ month: string; billed: string; collected: string }>>`
        SELECT m.month, COALESCE(b.billed, 0)::text AS billed, COALESCE(p.collected, 0)::text AS collected FROM
          (SELECT to_char(generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month'), 'YYYY-MM') AS month) m
          LEFT JOIN (SELECT to_char(i.issue_date, 'YYYY-MM') AS month, SUM(i.total) AS billed FROM invoices i WHERE i.institution_id = ${ctx.institutionId}::uuid AND i.status <> 'CANCELLED' ${cs('i')} GROUP BY 1) b ON b.month = m.month
          LEFT JOIN (SELECT to_char(p.received_at AT TIME ZONE 'Asia/Karachi', 'YYYY-MM') AS month, SUM(p.amount) AS collected FROM payments p WHERE p.institution_id = ${ctx.institutionId}::uuid AND p.status = 'COMPLETED' ${cs('p')} GROUP BY 1) p ON p.month = m.month
         ORDER BY 1`,
      this.prisma.$queryRaw<Array<{ exam: string; average: number; passRate: number }>>`
        SELECT x.name AS exam, ROUND(AVG(r.percentage), 2)::float AS average, ROUND(100.0 * AVG(CASE WHEN r.status = 'PASS' THEN 1 ELSE 0 END), 2)::float AS "passRate"
          FROM results r JOIN examinations x ON x.id = r.examination_id
         WHERE x.institution_id = ${ctx.institutionId}::uuid AND x.status IN ('APPROVED','PUBLISHED') ${cs('x')} ${sessionId ? Prisma.sql`AND x.session_id = ${sessionId}::uuid` : Prisma.empty}
         GROUP BY x.id, x.name, x.start_date ORDER BY x.start_date DESC LIMIT 8`,
      this.prisma.$queryRaw<Array<{ subject: string; average: number }>>`
        SELECT ri.subject_name AS subject, ROUND(AVG(ri.percentage), 2)::float AS average
          FROM result_items ri JOIN results r ON r.id = ri.result_id JOIN examinations x ON x.id = r.examination_id
         WHERE x.institution_id = ${ctx.institutionId}::uuid AND x.status IN ('APPROVED','PUBLISHED') ${cs('x')}
           AND x.id = (SELECT id FROM examinations WHERE institution_id = ${ctx.institutionId}::uuid AND status IN ('APPROVED','PUBLISHED') ORDER BY start_date DESC LIMIT 1)
         GROUP BY 1 ORDER BY 2 DESC`,
      this.prisma.$queryRaw<Array<{ campus: string; students: number; teachers: number; collected: string }>>`
        SELECT c.name AS campus,
               (SELECT COUNT(*)::int FROM students s WHERE s.campus_id = c.id AND s.status = 'ACTIVE' AND s.deleted_at IS NULL) AS students,
               (SELECT COUNT(*)::int FROM employees e WHERE e.campus_id = c.id AND e.status = 'ACTIVE' AND e.type = 'TEACHING') AS teachers,
               (SELECT COALESCE(SUM(p.amount),0)::text FROM payments p WHERE p.campus_id = c.id AND p.status = 'COMPLETED' AND p.received_at >= date_trunc('month', now())) AS collected
          FROM campuses c WHERE c.institution_id = ${ctx.institutionId}::uuid ${ctx.campusIds === 'ALL' ? Prisma.empty : Prisma.sql`AND c.id = ANY(${ctx.campusIds}::uuid[])`} ORDER BY c.name`,
    ]);
    return {
      enrollmentTrend, gender, classWise: classWise.map(({ seq, ...r }) => (void seq, r)), attendanceTrend,
      incomeExpense: incomeExpense.map((r) => ({ month: r.month, income: Number(r.income), expense: Number(r.expense) })),
      collectionTrend: collectionTrend.map((r) => ({ month: r.month, billed: Number(r.billed), collected: Number(r.collected) })),
      examPerformance: examPerf.reverse(), subjectPerformance: subjectPerf, campusStats: campusStats.map((c) => ({ ...c, collected: Number(c.collected) })),
    };
  }

  async teacher(ctx: AccessContext) {
    if (!ctx.teacherId) throw forbidden('Teacher account required');
    const sessionId = await this.access.currentSessionId(ctx.institutionId);
    const assignments = await this.prisma.teacherAssignment.findMany({ where: { teacherId: ctx.teacherId, sessionId: sessionId ?? undefined }, include: { section: { include: { class: true, _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } } } } });
    const subjects = await this.prisma.subject.findMany({ where: { id: { in: assignments.map((a) => a.subjectId).filter(Boolean) as string[] } } });
    const today = todayPk();
    const marked = await this.prisma.attendanceSession.findMany({ where: { sectionId: { in: assignments.map((a) => a.sectionId) }, date: today, scope: 'DAILY' }, select: { sectionId: true } });
    const day = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'][today.getUTCDay()];
    const slots = await this.prisma.timetableSlot.findMany({ where: { OR: [{ teacherId: ctx.teacherId }, { substituteTeacherId: ctx.teacherId }], day: day as never, timetable: { status: 'PUBLISHED', sessionId: sessionId ?? undefined } }, include: { timetable: { include: { section: { include: { class: true } } } } }, orderBy: { periodNo: 'asc' } });
    const pendingGrading = await this.prisma.submission.count({ where: { gradedAt: null, assignment: { course: { teacherId: ctx.teacherId } } } });
    const leaves = await this.prisma.leaveApplication.findMany({ where: { appliedById: ctx.userId }, orderBy: { createdAt: 'desc' }, take: 5 });
    return {
      classes: assignments.map((a) => ({ assignmentId: a.id, sectionId: a.sectionId, class: `${a.section.class.name} ${a.section.name}`, subject: subjects.find((s) => s.id === a.subjectId)?.name ?? null, subjectId: a.subjectId, isClassTeacher: a.isClassTeacher, students: a.section._count.enrollments, attendanceMarkedToday: marked.some((m) => m.sectionId === a.sectionId) })),
      todaySchedule: slots.map((s) => ({ periodNo: s.periodNo, section: `${s.timetable.section.class.name} ${s.timetable.section.name}`, subjectId: s.subjectId, subject: subjects.find((x) => x.id === s.subjectId)?.name, substitute: s.substituteTeacherId === ctx.teacherId })),
      pendingGrading, leaves,
    };
  }

  async accountant(ctx: AccessContext, f: Filters) {
    const cw = this.campusWhere(ctx, f);
    const today = todayPk();
    const [todayByMethod, overdue, pendingRefunds, recentPayments] = await Promise.all([
      this.prisma.payment.groupBy({ by: ['method'], where: { institutionId: ctx.institutionId, status: 'COMPLETED', ...(cw as object), receivedAt: { gte: new Date(today.getTime() - 5 * 3_600_000) } }, _sum: { amount: true }, _count: { _all: true } }),
      this.prisma.invoice.aggregate({ where: { institutionId: ctx.institutionId, status: { in: ['UNPAID', 'PARTIAL'] }, dueDate: { lt: today }, ...(cw as object) }, _sum: { total: true, paidAmount: true }, _count: { _all: true } }),
      this.prisma.refund.findMany({ where: { institutionId: ctx.institutionId, status: 'PENDING', ...(cw as object) }, take: 10 }),
      this.prisma.payment.findMany({ where: { institutionId: ctx.institutionId, ...(cw as object) }, orderBy: { receivedAt: 'desc' }, take: 10, include: { student: { select: { firstName: true, lastName: true, registrationNo: true } } } }),
    ]);
    return {
      todayByMethod: todayByMethod.map((r) => ({ method: r.method, count: r._count._all, amount: D(r._sum.amount ?? 0).toFixed(2) })),
      overdue: { invoices: overdue._count._all, amount: D(overdue._sum.total ?? 0).minus(D(overdue._sum.paidAmount ?? 0)).toFixed(2) },
      pendingRefunds, recentPayments, charts: await this.charts(ctx, f),
    };
  }
}

interface ReportDef {
  title: string;
  permission: string;
  columns: ExportColumn[];
  run: (ctx: AccessContext, f: Filters & { search?: string; status?: string }) => Promise<Array<Record<string, unknown>>>;
}

@Injectable()
export class ReportsService {
  constructor(private prisma: PrismaService, private access: AccessService, private exporter: ExportService, private audit: AuditService) {}

  private cw(ctx: AccessContext, f: Filters) {
    if (f.campusId) { this.access.assertCampus(ctx, f.campusId); return { campusId: f.campusId }; }
    return this.access.campusWhere(ctx);
  }
  private range(f: Filters) {
    return { gte: f.from ? dateOnly(f.from) : new Date(Date.UTC(2000, 0, 1)), lte: f.to ? dateOnly(f.to) : todayPk() };
  }

  readonly catalog: Record<string, ReportDef> = {
    'student-enrollment': {
      title: 'Student Enrollment', permission: 'students:export',
      columns: [{ key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Name', width: 20 }, { key: 'fatherName', header: 'Father', width: 18 }, { key: 'gender', header: 'Gender' }, { key: 'class', header: 'Class' }, { key: 'rollNo', header: 'Roll' }, { key: 'campus', header: 'Campus' }, { key: 'status', header: 'Enrollment status' }],
      run: async (ctx, f) => (await this.prisma.enrollment.findMany({
        where: { ...this.cw(ctx, f), student: { institutionId: ctx.institutionId, deletedAt: null, ...(f.search ? { OR: [{ firstName: { contains: f.search, mode: 'insensitive' } }, { registrationNo: { contains: f.search } }] } : {}) }, ...(f.sessionId ? { sessionId: f.sessionId } : {}), ...(f.classId ? { classId: f.classId } : {}), ...(f.sectionId ? { sectionId: f.sectionId } : {}), ...(f.programId ? { programId: f.programId } : {}), ...(f.status ? { status: f.status as never } : {}) },
        include: { student: true, class: true, section: true, campus: true }, orderBy: [{ class: { sequence: 'asc' } }, { rollNo: 'asc' }],
      })).map((e) => ({ registrationNo: e.student.registrationNo, name: `${e.student.firstName} ${e.student.lastName}`, fatherName: e.student.fatherName, gender: e.student.gender, class: `${e.class.name} ${e.section.name}`, rollNo: e.rollNo, campus: e.campus.name, status: e.status })),
    },
    'student-strength': {
      title: 'Student Strength (class-wise)', permission: 'students:export',
      columns: [{ key: 'class', header: 'Class' }, { key: 'section', header: 'Section' }, { key: 'campus', header: 'Campus' }, { key: 'male', header: 'Boys', align: 'right' }, { key: 'female', header: 'Girls', align: 'right' }, { key: 'total', header: 'Total', align: 'right' }, { key: 'capacity', header: 'Capacity', align: 'right' }],
      run: async (ctx, f) => {
        const secs = await this.prisma.section.findMany({ where: { ...this.cw(ctx, f), class: { institutionId: ctx.institutionId }, ...(f.classId ? { classId: f.classId } : {}) }, include: { class: true, campus: true, enrollments: { where: { status: 'ACTIVE', ...(f.sessionId ? { sessionId: f.sessionId } : {}) }, include: { student: { select: { gender: true } } } } }, orderBy: [{ class: { sequence: 'asc' } }, { name: 'asc' }] });
        return secs.map((s) => ({ class: s.class.name, section: s.name, campus: s.campus.name, male: s.enrollments.filter((e) => e.student.gender === 'MALE').length, female: s.enrollments.filter((e) => e.student.gender === 'FEMALE').length, total: s.enrollments.length, capacity: s.capacity }));
      },
    },
    'new-admissions': {
      title: 'New Admissions', permission: 'students:export',
      columns: [{ key: 'admissionDate', header: 'Admitted' }, { key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Name', width: 20 }, { key: 'class', header: 'Class' }, { key: 'campus', header: 'Campus' }],
      run: async (ctx, f) => (await this.prisma.student.findMany({ where: { institutionId: ctx.institutionId, deletedAt: null, ...this.cw(ctx, f), admissionDate: this.range(f) }, include: { campus: true, enrollments: { orderBy: { startDate: 'asc' }, take: 1, include: { class: true, section: true } } }, orderBy: { admissionDate: 'desc' } }))
        .map((s) => ({ admissionDate: ymd(s.admissionDate), registrationNo: s.registrationNo, name: `${s.firstName} ${s.lastName}`, class: s.enrollments[0] ? `${s.enrollments[0].class.name} ${s.enrollments[0].section.name}` : '', campus: s.campus.name })),
    },
    'withdrawn-students': {
      title: 'Withdrawn Students', permission: 'students:export',
      columns: [{ key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Name', width: 20 }, { key: 'class', header: 'Last class' }, { key: 'endDate', header: 'Withdrawn on' }],
      run: async (ctx, f) => (await this.prisma.enrollment.findMany({ where: { status: 'WITHDRAWN', ...this.cw(ctx, f), endDate: this.range(f), student: { institutionId: ctx.institutionId } }, include: { student: true, class: true, section: true }, orderBy: { endDate: 'desc' } }))
        .map((e) => ({ registrationNo: e.student.registrationNo, name: `${e.student.firstName} ${e.student.lastName}`, class: `${e.class.name} ${e.section.name}`, endDate: e.endDate ? ymd(e.endDate) : '' })),
    },
    'promotion-history': {
      title: 'Promotion History', permission: 'students:export',
      columns: [{ key: 'date', header: 'Date' }, { key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Name', width: 20 }, { key: 'type', header: 'Action' }],
      run: async (ctx, f) => (await this.prisma.studentPromotion.findMany({ where: { student: { institutionId: ctx.institutionId, ...this.cw(ctx, f) }, createdAt: { gte: this.range(f).gte } }, include: { student: true }, orderBy: { createdAt: 'desc' } }))
        .map((p) => ({ date: ymd(p.createdAt), registrationNo: p.student.registrationNo, name: `${p.student.firstName} ${p.student.lastName}`, type: p.type })),
    },
    'gender-distribution': {
      title: 'Gender Distribution', permission: 'students:export',
      columns: [{ key: 'campus', header: 'Campus' }, { key: 'gender', header: 'Gender' }, { key: 'count', header: 'Students', align: 'right' }],
      run: async (ctx, f) => {
        const rows = await this.prisma.student.groupBy({ by: ['campusId', 'gender'], where: { institutionId: ctx.institutionId, status: 'ACTIVE', deletedAt: null, ...this.cw(ctx, f) }, _count: { _all: true } });
        const campuses = await this.prisma.campus.findMany({ where: { id: { in: rows.map((r) => r.campusId) } } });
        return rows.map((r) => ({ campus: campuses.find((c) => c.id === r.campusId)?.name, gender: r.gender, count: r._count._all }));
      },
    },
    'staff-attendance': {
      title: 'Staff Attendance', permission: 'attendance:export',
      columns: [{ key: 'employeeNo', header: 'Emp #' }, { key: 'name', header: 'Name', width: 20 }, { key: 'present', header: 'Present', align: 'right' }, { key: 'late', header: 'Late', align: 'right' }, { key: 'absent', header: 'Absent', align: 'right' }, { key: 'leave', header: 'Leave', align: 'right' }],
      run: async (ctx, f) => {
        const rows = await this.prisma.employeeAttendance.groupBy({ by: ['employeeId', 'status'], where: { date: this.range(f), employee: { institutionId: ctx.institutionId, ...this.cw(ctx, f) } }, _count: { _all: true } });
        const emps = await this.prisma.employee.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.employeeId))] } } });
        return emps.map((e) => { const c = (s: string) => rows.find((r) => r.employeeId === e.id && r.status === s)?._count._all ?? 0; return { employeeNo: e.employeeNo, name: `${e.firstName} ${e.lastName}`, present: c('PRESENT'), late: c('LATE'), absent: c('ABSENT'), leave: c('LEAVE') }; });
      },
    },
    'employee-details': {
      title: 'Employee Details', permission: 'employees:export',
      columns: [{ key: 'employeeNo', header: 'Emp #' }, { key: 'name', header: 'Name', width: 20 }, { key: 'type', header: 'Type' }, { key: 'designation', header: 'Designation' }, { key: 'department', header: 'Department' }, { key: 'joiningDate', header: 'Joined' }, { key: 'status', header: 'Status' }],
      run: async (ctx, f) => (await this.prisma.employee.findMany({ where: { institutionId: ctx.institutionId, deletedAt: null, ...this.cw(ctx, f), ...(f.departmentId ? { departmentId: f.departmentId } : {}), ...(f.status ? { status: f.status as never } : {}) }, include: { designation: true, department: true }, orderBy: { employeeNo: 'asc' } }))
        .map((e) => ({ employeeNo: e.employeeNo, name: `${e.firstName} ${e.lastName}`, type: e.type, designation: e.designation?.name, department: e.department?.name, joiningDate: ymd(e.joiningDate), status: e.status })),
    },
    'salary-report': {
      title: 'Salary Report', permission: 'payroll:export',
      columns: [{ key: 'month', header: 'Month' }, { key: 'employeeNo', header: 'Emp #' }, { key: 'name', header: 'Name', width: 20 }, { key: 'gross', header: 'Gross', align: 'right' }, { key: 'deductions', header: 'Deductions', align: 'right' }, { key: 'tax', header: 'Tax', align: 'right' }, { key: 'net', header: 'Net', align: 'right' }],
      run: async (ctx, f) => (await this.prisma.payroll.findMany({ where: { run: { institutionId: ctx.institutionId, ...this.cw(ctx, f), status: { in: ['APPROVED', 'PAID'] }, ...(f.from ? { month: { gte: f.from.slice(0, 7) } } : {}), ...(f.to ? { month: { lte: f.to.slice(0, 7) } } : {}) } }, include: { run: true, employee: true }, orderBy: [{ run: { month: 'desc' } }] }))
        .map((p) => ({ month: p.run.month, employeeNo: p.employee.employeeNo, name: `${p.employee.firstName} ${p.employee.lastName}`, gross: p.grossPay.toFixed(2), deductions: p.deductions.toFixed(2), tax: p.tax.toFixed(2), net: p.netPay.toFixed(2) })),
    },
    'leave-report': {
      title: 'Leave Report', permission: 'leave:export',
      columns: [{ key: 'from', header: 'From' }, { key: 'to', header: 'To' }, { key: 'who', header: 'Applicant', width: 20 }, { key: 'type', header: 'Type' }, { key: 'days', header: 'Days', align: 'right' }, { key: 'status', header: 'Status' }],
      run: async (ctx, f) => {
        const rows = await this.prisma.leaveApplication.findMany({ where: { ...this.cw(ctx, f), fromDate: this.range(f) }, include: { leaveType: true }, orderBy: { fromDate: 'desc' } });
        const emps = await this.prisma.employee.findMany({ where: { id: { in: rows.map((r) => r.employeeId).filter(Boolean) as string[] } } });
        const studs = await this.prisma.student.findMany({ where: { id: { in: rows.map((r) => r.studentId).filter(Boolean) as string[] } } });
        return rows.map((r) => { const e = emps.find((x) => x.id === r.employeeId); const s = studs.find((x) => x.id === r.studentId); return { from: ymd(r.fromDate), to: ymd(r.toDate), who: e ? `${e.firstName} ${e.lastName} (staff)` : s ? `${s.firstName} ${s.lastName} (student)` : '', type: r.leaveType?.name ?? 'Student leave', days: r.days.toString(), status: r.status }; });
      },
    },
    'scholarships-discounts': {
      title: 'Scholarships & Discounts', permission: 'fees:export',
      columns: [{ key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Student', width: 20 }, { key: 'concession', header: 'Concession', width: 20 }, { key: 'value', header: 'Value' }, { key: 'discountGiven', header: 'Discount given (PKR)', align: 'right' }],
      run: async (ctx, f) => {
        const sds = await this.prisma.studentDiscount.findMany({ include: { discount: true, scholarship: true } });
        const students = await this.prisma.student.findMany({ where: { id: { in: sds.map((s) => s.studentId) }, institutionId: ctx.institutionId, ...this.cw(ctx, f) } });
        const given = await this.prisma.invoice.groupBy({ by: ['studentId'], where: { studentId: { in: students.map((s) => s.id) }, status: { not: 'CANCELLED' }, issueDate: this.range(f) }, _sum: { discountTotal: true } });
        return sds.filter((s) => students.some((x) => x.id === s.studentId)).map((s) => { const st = students.find((x) => x.id === s.studentId)!; const d = s.discount ?? s.scholarship!; return { registrationNo: st.registrationNo, name: `${st.firstName} ${st.lastName}`, concession: d.name, value: d.type === 'PERCENT' ? `${d.value}%` : `Rs ${d.value}`, discountGiven: D(given.find((g) => g.studentId === st.id)?._sum.discountTotal ?? 0).toFixed(2) }; });
      },
    },
    'outstanding-fees': {
      title: 'Outstanding Fees', permission: 'fees:export',
      columns: [{ key: 'challanNo', header: 'Challan' }, { key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Student', width: 20 }, { key: 'period', header: 'Period' }, { key: 'dueDate', header: 'Due' }, { key: 'total', header: 'Total', align: 'right' }, { key: 'paid', header: 'Paid', align: 'right' }, { key: 'balance', header: 'Balance', align: 'right' }],
      run: async (ctx, f) => (await this.prisma.invoice.findMany({ where: { institutionId: ctx.institutionId, status: { in: ['UNPAID', 'PARTIAL'] }, ...this.cw(ctx, f), ...(f.sessionId ? { sessionId: f.sessionId } : {}) }, include: { student: true }, orderBy: { dueDate: 'asc' } }))
        .map((i) => ({ challanNo: i.challanNo, registrationNo: i.student.registrationNo, name: `${i.student.firstName} ${i.student.lastName}`, period: i.period, dueDate: ymd(i.dueDate), total: i.total.toFixed(2), paid: i.paidAmount.toFixed(2), balance: D(i.total).minus(i.paidAmount).toFixed(2) })),
    },
    'daily-collection': {
      title: 'Daily Collection', permission: 'fees:export',
      columns: [{ key: 'time', header: 'Time' }, { key: 'receiptNo', header: 'Receipt' }, { key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Student', width: 20 }, { key: 'method', header: 'Method' }, { key: 'amount', header: 'Amount', align: 'right' }, { key: 'status', header: 'Status' }],
      run: async (ctx, f) => {
        const day = f.from ? dateOnly(f.from) : todayPk();
        return (await this.prisma.payment.findMany({ where: { institutionId: ctx.institutionId, ...this.cw(ctx, f), receivedAt: { gte: new Date(day.getTime() - 5 * 3_600_000), lt: new Date(day.getTime() + 19 * 3_600_000) } }, include: { student: true }, orderBy: { receivedAt: 'asc' } }))
          .map((p) => ({ time: p.receivedAt.toLocaleTimeString('en-PK', { timeZone: 'Asia/Karachi' }), receiptNo: p.receiptNo, registrationNo: p.student.registrationNo, name: `${p.student.firstName} ${p.student.lastName}`, method: p.method, amount: p.amount.toFixed(2), status: p.status }));
      },
    },
    'expenses': {
      title: 'Expenses', permission: 'expenses:export',
      columns: [{ key: 'date', header: 'Date' }, { key: 'account', header: 'Head' }, { key: 'payee', header: 'Payee', width: 18 }, { key: 'description', header: 'Description', width: 25 }, { key: 'method', header: 'Method' }, { key: 'amount', header: 'Amount', align: 'right' }],
      run: async (ctx, f) => {
        const rows = await this.prisma.expense.findMany({ where: { institutionId: ctx.institutionId, ...this.cw(ctx, f), expenseDate: this.range(f) }, orderBy: { expenseDate: 'desc' } });
        const accs = await this.prisma.chartOfAccount.findMany({ where: { id: { in: rows.map((r) => r.expenseAccountId) } } });
        return rows.map((r) => ({ date: ymd(r.expenseDate), account: accs.find((a) => a.id === r.expenseAccountId)?.name, payee: r.payee, description: r.description, method: r.method, amount: r.amount.toFixed(2) }));
      },
    },
    'library-issues': {
      title: 'Library Circulation', permission: 'library:export',
      columns: [{ key: 'issuedAt', header: 'Issued' }, { key: 'title', header: 'Title', width: 25 }, { key: 'accessionNo', header: 'Accession' }, { key: 'member', header: 'Member' }, { key: 'dueDate', header: 'Due' }, { key: 'status', header: 'Status' }, { key: 'fine', header: 'Fine', align: 'right' }],
      run: async (ctx, f) => (await this.prisma.bookIssue.findMany({ where: { copy: this.cw(ctx, f) as Prisma.BookCopyWhereInput, issuedAt: { gte: this.range(f).gte } }, include: { copy: { include: { book: true } }, member: true, fines: true }, orderBy: { issuedAt: 'desc' } }))
        .map((i) => ({ issuedAt: ymd(i.issuedAt), title: i.copy.book.title, accessionNo: i.copy.accessionNo, member: i.member.cardNo, dueDate: ymd(i.dueDate), status: i.status === 'ISSUED' && i.dueDate < todayPk() ? 'OVERDUE' : i.status, fine: i.fines.reduce((a, x) => a.plus(x.amount), D(0)).toFixed(2) })),
    },
    'transport-allocations': {
      title: 'Transport Allocations', permission: 'transport:export',
      columns: [{ key: 'route', header: 'Route' }, { key: 'vehicle', header: 'Vehicle' }, { key: 'passenger', header: 'Passenger', width: 20 }, { key: 'stop', header: 'Stop' }, { key: 'fee', header: 'Monthly fee', align: 'right' }],
      run: async (ctx, f) => {
        const routes = await this.prisma.route.findMany({ where: this.cw(ctx, f), include: { vehicle: true, stops: true, allocations: { where: { status: 'ACTIVE' } } } });
        const students = await this.prisma.student.findMany({ where: { id: { in: routes.flatMap((r) => r.allocations.map((a) => a.studentId)).filter(Boolean) as string[] } } });
        return routes.flatMap((r) => r.allocations.map((a) => { const s = students.find((x) => x.id === a.studentId); const stop = r.stops.find((x) => x.id === a.stopId); return { route: r.name, vehicle: r.vehicle?.registrationNo, passenger: s ? `${s.firstName} ${s.lastName}` : 'Staff', stop: stop?.name, fee: (stop?.feeOverride ?? r.monthlyFee).toFixed(2) }; }));
      },
    },
    'hostel-occupancy': {
      title: 'Hostel Occupancy', permission: 'hostel:export',
      columns: [{ key: 'hostel', header: 'Hostel' }, { key: 'room', header: 'Room' }, { key: 'capacity', header: 'Beds', align: 'right' }, { key: 'occupied', header: 'Occupied', align: 'right' }, { key: 'vacant', header: 'Vacant', align: 'right' }],
      run: async (ctx, f) => (await this.prisma.hostelRoom.findMany({ where: { hostel: this.cw(ctx, f) as Prisma.HostelWhereInput }, include: { hostel: true, beds: { include: { allocations: { where: { status: 'ACTIVE' } } } } }, orderBy: [{ hostel: { name: 'asc' } }, { roomNo: 'asc' }] }))
        .map((r) => { const occ = r.beds.filter((b) => b.allocations.length).length; return { hostel: r.hostel.name, room: `${r.block}-${r.roomNo}`, capacity: r.beds.length, occupied: occ, vacant: r.beds.length - occ }; }),
    },
    'inventory-stock': {
      title: 'Inventory Stock', permission: 'inventory:export',
      columns: [{ key: 'sku', header: 'SKU' }, { key: 'name', header: 'Item', width: 25 }, { key: 'category', header: 'Category' }, { key: 'onHand', header: 'On hand', align: 'right' }, { key: 'reorder', header: 'Reorder at', align: 'right' }, { key: 'low', header: 'Low?' }],
      run: async (ctx, f) => (await this.prisma.inventoryItem.findMany({ where: this.cw(ctx, f), orderBy: { name: 'asc' } }))
        .map((i) => ({ sku: i.sku, name: i.name, category: i.category, onHand: i.quantityOnHand.toString(), reorder: i.reorderLevel.toString(), low: D(i.quantityOnHand).lte(i.reorderLevel) && D(i.reorderLevel).gt(0) ? 'YES' : '' })),
    },
    'admissions': {
      title: 'Admission Applications', permission: 'admissions:export',
      columns: [{ key: 'applicationNo', header: 'Application' }, { key: 'name', header: 'Applicant', width: 20 }, { key: 'cycle', header: 'Applied for', width: 20 }, { key: 'status', header: 'Status' }, { key: 'merit', header: 'Merit', align: 'right' }, { key: 'submitted', header: 'Submitted' }],
      run: async (ctx, f) => (await this.prisma.admissionApplication.findMany({ where: { institutionId: ctx.institutionId, cycle: this.cw(ctx, f) as Prisma.AdmissionCycleWhereInput, ...(f.status ? { status: f.status as never } : {}), createdAt: { gte: this.range(f).gte } }, include: { cycle: true }, orderBy: { createdAt: 'desc' } }))
        .map((a) => ({ applicationNo: a.applicationNo, name: `${a.firstName} ${a.lastName}`, cycle: a.cycle.title, status: a.status, merit: a.meritScore?.toString() ?? '', submitted: a.submittedAt ? ymd(a.submittedAt) : '' })),
    },
    'audit-logs': {
      title: 'Audit Logs', permission: 'audit:export',
      columns: [{ key: 'time', header: 'Time' }, { key: 'user', header: 'User' }, { key: 'action', header: 'Action' }, { key: 'module', header: 'Module' }, { key: 'recordId', header: 'Record' }, { key: 'ip', header: 'IP' }],
      run: async (ctx, f) => {
        const rows = await this.prisma.auditLog.findMany({ where: { institutionId: ctx.institutionId, createdAt: { gte: this.range(f).gte, lt: new Date(this.range(f).lte.getTime() + 86_400_000) }, ...(f.search ? { OR: [{ action: { contains: f.search, mode: 'insensitive' } }, { module: { contains: f.search } }] } : {}) }, orderBy: { createdAt: 'desc' }, take: 5000 });
        const users = await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId).filter(Boolean) as string[] } }, select: { id: true, email: true } });
        return rows.map((r) => ({ time: r.createdAt.toISOString(), user: users.find((u) => u.id === r.userId)?.email ?? 'system', action: r.action, module: r.module, recordId: r.recordId, ip: r.ipAddress }));
      },
    },
    'teacher-workload': {
      title: 'Teacher Workload', permission: 'teachers:export',
      columns: [{ key: 'name', header: 'Teacher', width: 20 }, { key: 'sections', header: 'Sections', align: 'right' }, { key: 'periods', header: 'Weekly periods', align: 'right' }, { key: 'max', header: 'Max', align: 'right' }],
      run: async (ctx, f) => {
        const sessionId = f.sessionId ?? (await this.access.currentSessionId(ctx.institutionId)) ?? undefined;
        const ts = await this.prisma.teacher.findMany({ where: { employee: { institutionId: ctx.institutionId, status: 'ACTIVE', ...this.cw(ctx, f) } }, include: { employee: true, assignments: { where: { sessionId }, include: { section: true } } } });
        const cur = await this.prisma.curriculum.findMany();
        return ts.map((t) => ({ name: `${t.employee.firstName} ${t.employee.lastName}`, sections: new Set(t.assignments.map((a) => a.sectionId)).size, periods: t.assignments.reduce((a, x) => a + (cur.find((c) => c.classId === x.section.classId && c.subjectId === x.subjectId)?.weeklyPeriods ?? 0), 0), max: t.maxWeeklyPeriods }));
      },
    },
    'merit-list': {
      title: 'Class Merit List', permission: 'results:export',
      columns: [{ key: 'position', header: 'Pos', align: 'right' }, { key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Student', width: 20 }, { key: 'percentage', header: '%', align: 'right' }, { key: 'grade', header: 'Grade' }, { key: 'gpa', header: 'GPA', align: 'right' }],
      run: async (ctx, f) => {
        const exam = await this.prisma.examination.findFirst({ where: { institutionId: ctx.institutionId, status: 'PUBLISHED', ...this.cw(ctx, f), ...(f.sessionId ? { sessionId: f.sessionId } : {}) }, orderBy: { startDate: 'desc' } });
        if (!exam) return [];
        return (await this.prisma.result.findMany({ where: { examinationId: exam.id, position: { not: null }, ...(f.classId ? { student: { enrollments: { some: { classId: f.classId, status: 'ACTIVE' } } } } : {}) }, include: { student: true }, orderBy: { position: 'asc' } }))
          .map((r) => ({ position: r.position, registrationNo: r.student.registrationNo, name: `${r.student.firstName} ${r.student.lastName}`, percentage: r.percentage.toFixed(2), grade: r.grade, gpa: r.gpa?.toFixed(2) ?? '' }));
      },
    },
    'attendance-shortage': {
      title: 'Attendance Shortage', permission: 'attendance:export',
      columns: [{ key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Student', width: 20 }, { key: 'class', header: 'Class' }, { key: 'percent', header: '%', align: 'right' }, { key: 'days', header: 'Working days', align: 'right' }],
      run: async (ctx, f) => {
        const rows = await this.prisma.$queryRaw<Array<{ registration_no: string; name: string; class: string; percent: number; days: number }>>`
          SELECT s.registration_no, s.first_name || ' ' || s.last_name AS name, c.name || ' ' || sec.name AS class,
                 ROUND(100.0 * SUM(CASE WHEN r.status IN ('PRESENT','LATE') THEN 1 WHEN r.status = 'HALF_DAY' THEN 0.5 ELSE 0 END) / NULLIF(SUM(CASE WHEN r.status IN ('HOLIDAY','EXCUSED') THEN 0 ELSE 1 END),0), 2)::float AS percent,
                 SUM(CASE WHEN r.status IN ('HOLIDAY','EXCUSED') THEN 0 ELSE 1 END)::int AS days
            FROM student_attendance r JOIN attendance_sessions a ON a.id = r.session_id AND a.scope = 'DAILY'
            JOIN students s ON s.id = r.student_id JOIN enrollments en ON en.student_id = s.id AND en.status = 'ACTIVE' AND en.section_id = a.section_id
            JOIN sections sec ON sec.id = en.section_id JOIN classes c ON c.id = sec.class_id
           WHERE s.institution_id = ${ctx.institutionId}::uuid ${f.campusId ? Prisma.sql`AND s.campus_id = ${f.campusId}::uuid` : ctx.campusIds === 'ALL' ? Prisma.empty : Prisma.sql`AND s.campus_id = ANY(${ctx.campusIds}::uuid[])`}
           GROUP BY s.id, c.name, sec.name HAVING SUM(CASE WHEN r.status IN ('HOLIDAY','EXCUSED') THEN 0 ELSE 1 END) > 0
           ORDER BY percent ASC`;
        const min = Number((await this.prisma.setting.findFirst({ where: { institutionId: ctx.institutionId, key: 'attendance.minimumPercent' } }))?.value ?? 75);
        return rows.filter((r) => r.percent < min).map((r) => ({ registrationNo: r.registration_no, name: r.name, class: r.class, percent: r.percent.toFixed(2), days: r.days }));
      },
    },
  };

  /** Which filters a report honours, read from its query code so the UI only offers filters that work. */
  private filtersOf(d: ReportDef) {
    const src = d.run.toString();
    const out: string[] = [];
    if (/this\.cw\(ctx, f\)|f\.campusId/.test(src)) out.push('campusId');
    for (const k of ['sessionId', 'classId', 'sectionId', 'status'] as const) if (src.includes(`f.${k}`)) out.push(k);
    if (/this\.range\(f\)|f\.from|f\.to\b/.test(src)) out.push('from', 'to');
    return out;
  }

  list(ctx: AccessContext) {
    return Object.entries(this.catalog).filter(([, d]) => ctx.permissions.has(d.permission)).map(([key, d]) => ({ key, title: d.title, columns: d.columns, filters: this.filtersOf(d) }));
  }

  async run(ctx: AccessContext, key: string, q: Filters & { search?: string; status?: string; sort?: string; order?: 'asc' | 'desc'; page: number; pageSize: number; format: 'json' | 'csv' | 'xlsx' | 'pdf' }) {
    const def = this.catalog[key];
    if (!def) throw notFound('Report');
    if (!ctx.permissions.has(def.permission)) throw forbidden(`Missing permission ${def.permission}`);
    let rows = await def.run(ctx, q);
    if (q.search && !['student-enrollment', 'audit-logs'].includes(key)) {
      const s = q.search.toLowerCase();
      rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(s)));
    }
    if (q.sort && def.columns.some((c) => c.key === q.sort)) {
      const k = q.sort;
      rows.sort((a, b) => { const x = a[k]; const y = b[k]; const nx = Number(x); const ny = Number(y); const cmp = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : String(x ?? '').localeCompare(String(y ?? '')); return q.order === 'desc' ? -cmp : cmp; });
    }
    if (q.format !== 'json') {
      await this.audit.log(ctx, { action: 'REPORT_EXPORT', module: 'reports', recordId: key, newValues: { format: q.format, rows: rows.length } });
      const filters = Object.entries(q).filter(([k, v]) => v && ['campusId', 'sessionId', 'classId', 'from', 'to', 'status', 'search'].includes(k)).map(([k, v]) => `${k}: ${v}`).join(' · ');
      return this.exporter.export(q.format, def.title, def.columns, rows, ctx.institutionId, filters || undefined);
    }
    const total = rows.length;
    return { items: rows.slice((q.page - 1) * q.pageSize, q.page * q.pageSize), meta: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)), title: def.title, columns: def.columns } };
  }
}

const runQ = filtersSchema.extend({
  search: z.string().max(100).optional(), status: z.string().max(30).optional(), sort: z.string().max(40).optional(), order: z.enum(['asc', 'desc']).default('asc'),
  page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(500).default(50), format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
});

@ApiTags('Dashboard & Reports')
@Controller()
export class ReportsController {
  constructor(private dash: DashboardService, private reports: ReportsService) {}

  @Get('dashboard/admin') @Permissions('reports:read')
  @ApiOperation({ summary: 'Admin/principal dashboard KPIs and charts (database-driven, filterable)' })
  admin(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(filtersSchema)) f: Filters) { return this.dash.admin(ctx, f); }

  @Get('dashboard/teacher')
  teacher(@CurrentUser() ctx: AccessContext) { return this.dash.teacher(ctx); }

  @Get('dashboard/accountant') @Permissions('fees:read')
  accountant(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(filtersSchema)) f: Filters) { return this.dash.accountant(ctx, f); }

  @Get('reports') @Permissions('reports:read')
  list(@CurrentUser() ctx: AccessContext) { return this.reports.list(ctx); }

  @Get('reports/:key')
  run(@CurrentUser() ctx: AccessContext, @Param('key') key: string, @Query(new ZodPipe(runQ)) q: z.infer<typeof runQ>) {
    if (!/^[a-z-]{3,40}$/.test(key)) throw new DomainError('BAD_REPORT', 'Unknown report');
    return this.reports.run(ctx, key, q);
  }
}

void ACC;

@Module({ controllers: [ReportsController], providers: [DashboardService, ReportsService] })
export class ReportsModule {}
