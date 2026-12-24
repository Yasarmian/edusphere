import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import {
  computePayslip, D, employeeCreateSchema, formatPKR, isoDate, leaveApplySchema, leaveDecisionSchema, maskCnic, money, moneyStr, paginationQuery, payrollRunSchema, uuid, workingDays,
} from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService, SequenceService, SettingsService, uniqueNumber } from '../../common/platform.services';
import { CryptoService } from '../../common/crypto.service';
import { ExportService } from '../../common/export.service';
import { NotifyService } from '../../common/messaging.service';
import { conflict, dateOnly, DomainError, forbidden, notFound, paged, todayPk, ymd, ZodPipe } from '../../common/http';
import { StudentsModule } from '../students/students.module';
import { StudentsService } from '../students/students.service';
import { FinanceModule } from '../finance/finance.module';
import { ACC, LedgerService } from '../finance/ledger.service';

const salarySchema = z.object({
  effectiveFrom: isoDate,
  basicSalary: moneyStr,
  items: z.array(z.object({ componentId: uuid, value: moneyStr })).default([]),
});
const assignSchema = z.object({ sessionId: uuid, sectionId: uuid, subjectId: uuid.nullable().optional(), isClassTeacher: z.boolean().default(false) });

@Injectable()
export class HrService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private audit: AuditService,
    private seq: SequenceService,
    private settings: SettingsService,
    private crypto: CryptoService,
    private exporter: ExportService,
    private notify: NotifyService,
    private students: StudentsService,
    private ledger: LedgerService,
  ) {}

  // ----------------------------------------------------------- employees
  async list(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { type?: string; departmentId?: string; status?: string }) {
    const where: Prisma.EmployeeWhereInput = {
      institutionId: ctx.institutionId, deletedAt: null, ...(this.access.campusWhere(ctx) as Prisma.EmployeeWhereInput),
      ...(q.campusId ? { campusId: q.campusId } : {}), ...(q.type ? { type: q.type as never } : {}), ...(q.departmentId ? { departmentId: q.departmentId } : {}), ...(q.status ? { status: q.status as never } : {}),
      ...(q.search ? { OR: [{ firstName: { contains: q.search, mode: 'insensitive' } }, { lastName: { contains: q.search, mode: 'insensitive' } }, { employeeNo: { contains: q.search, mode: 'insensitive' } }, { phone: { contains: q.search } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.employee.findMany({
        where, orderBy: { employeeNo: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        select: { id: true, employeeNo: true, firstName: true, lastName: true, type: true, employmentType: true, status: true, phone: true, email: true, joiningDate: true, campus: { select: { name: true } }, department: { select: { name: true } }, designation: { select: { name: true } }, teacher: { select: { id: true, specialization: true } } },
      }),
      this.prisma.employee.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async get(ctx: AccessContext, id: string) {
    const e = await this.prisma.employee.findFirst({
      where: { id, institutionId: ctx.institutionId, deletedAt: null },
      include: {
        campus: true, department: true, designation: true, qualifications: true, contracts: true, leaveBalances: { include: { leaveType: true } },
        salaryStructures: { orderBy: { effectiveFrom: 'desc' }, include: { items: { include: { component: true } } } },
        teacher: { include: { assignments: { orderBy: { createdAt: 'asc' }, include: { section: { include: { class: { select: { id: true, name: true } }, campus: { select: { name: true } } } }, subject: { select: { id: true, name: true } }, session: { select: { id: true, name: true } } } } } }, loans: true, user: { select: { id: true, email: true, status: true } },
        employeeSeparationByEmployeeId: true, performanceEvaluationByEmployeeId: { orderBy: { createdAt: 'desc' } },
      },
    });
    if (!e) throw notFound('Employee');
    if (ctx.employeeId !== id) this.access.assertCampus(ctx, e.campusId);
    const canSeeSalary = ctx.permissions.has('payroll:read') && ctx.scope !== 'OWN_CLASSES' || ctx.employeeId === id;
    const { employeeSeparationByEmployeeId: separation, performanceEvaluationByEmployeeId: evaluations, ...rest } = e;
    return { ...rest, separation, evaluations, cnicEnc: undefined, cnicHash: undefined, cnicMasked: maskCnic(this.crypto.decrypt(e.cnicEnc)), salaryStructures: canSeeSalary ? e.salaryStructures : [] };
  }

  async create(ctx: AccessContext, b: z.infer<typeof employeeCreateSchema>) {
    this.access.assertCampus(ctx, b.campusId);
    const r = await this.prisma.tx(async (tx) => {
      const cnicHash = this.crypto.blindIndex(b.cnic, 'cnic');
      if (cnicHash && (await tx.employee.count({ where: { institutionId: ctx.institutionId, cnicHash } }))) throw conflict('An employee with this CNIC already exists');
      const pattern = String(await this.settings.get(ctx.institutionId, 'numbering.employeeNo'));
      const employeeNo = await uniqueNumber(() => this.seq.format(tx, ctx.institutionId, 'employee', pattern), async (v) => (await tx.employee.count({ where: { institutionId: ctx.institutionId, employeeNo: v } })) > 0);
      const e = await tx.employee.create({
        data: {
          institutionId: ctx.institutionId, campusId: b.campusId, employeeNo, departmentId: b.departmentId, designationId: b.designationId, type: b.type, employmentType: b.employmentType,
          firstName: b.firstName, lastName: b.lastName, fatherName: b.fatherName, gender: b.gender, dateOfBirth: b.dateOfBirth ? dateOnly(b.dateOfBirth) : null, cnicEnc: this.crypto.encrypt(b.cnic), cnicHash,
          phone: b.phone, email: b.email, address: b.address, joiningDate: dateOnly(b.joiningDate), showOnWebsite: b.showOnWebsite, websiteBio: b.websiteBio,
          ...(b.type === 'TEACHING' ? { teacher: { create: { specialization: b.specialization, maxWeeklyPeriods: b.maxWeeklyPeriods ?? 30 } } } : {}),
          ...(b.basicSalary ? { salaryStructures: { create: { effectiveFrom: dateOnly(b.joiningDate), basicSalary: money(b.basicSalary).toFixed(2), createdById: ctx.userId } } } : {}),
        },
      });
      // allocate leave balances for the year
      const types = await tx.leaveType.findMany({ where: { institutionId: ctx.institutionId, appliesTo: 'EMPLOYEE' } });
      const year = new Date().getFullYear();
      if (types.length) await tx.leaveBalance.createMany({ data: types.map((t) => ({ employeeId: e.id, leaveTypeId: t.id, year, allocated: t.annualQuota })) });
      let credential = null;
      if (b.createPortalAccount) {
        const { userId, cred } = await this.students.createPortalUser(tx, ctx.institutionId, b.type === 'TEACHING' ? 'TEACHER' : 'RECEPTIONIST', { fullName: `${b.firstName} ${b.lastName}`, username: employeeNo, email: b.email, phone: b.phone }, b.campusId);
        await tx.employee.update({ where: { id: e.id }, data: { userId } });
        credential = cred;
      }
      return { employee: { ...e, cnicEnc: undefined, cnicHash: undefined }, credential };
    });
    await this.audit.log(ctx, { action: 'CREATE', module: 'employees', recordId: r.employee.id, campusId: b.campusId, newValues: { employeeNo: r.employee.employeeNo, type: b.type } });
    return r;
  }

  async update(ctx: AccessContext, id: string, b: Partial<z.infer<typeof employeeCreateSchema>> & { status?: string; websiteOrder?: number; isManagement?: boolean; photoFileId?: string }) {
    const old = await this.prisma.employee.findFirst({ where: { id, institutionId: ctx.institutionId } });
    if (!old) throw notFound('Employee');
    this.access.assertCampus(ctx, old.campusId);
    if (b.campusId) this.access.assertCampus(ctx, b.campusId);
    const { cnic, basicSalary, createPortalAccount, specialization, maxWeeklyPeriods, ...rest } = b;
    void basicSalary; void createPortalAccount;
    const data: Prisma.EmployeeUncheckedUpdateInput = { ...rest, dateOfBirth: rest.dateOfBirth ? dateOnly(rest.dateOfBirth) : undefined, joiningDate: rest.joiningDate ? dateOnly(rest.joiningDate) : undefined } as never;
    if (cnic !== undefined) { data.cnicEnc = this.crypto.encrypt(cnic); data.cnicHash = this.crypto.blindIndex(cnic, 'cnic'); }
    const r = await this.prisma.$transaction(async (tx) => {
      if (specialization !== undefined || maxWeeklyPeriods !== undefined) await tx.teacher.updateMany({ where: { employeeId: id }, data: { specialization, maxWeeklyPeriods } });
      return tx.employee.update({ where: { id }, data });
    });
    await this.audit.log(ctx, { action: 'UPDATE', module: 'employees', recordId: id, oldValues: old, newValues: b });
    return { ...r, cnicEnc: undefined, cnicHash: undefined };
  }

  async addQualification(ctx: AccessContext, id: string, b: { degree: string; institution: string; year?: number; grade?: string }) {
    await this.get(ctx, id);
    return this.prisma.qualification.create({ data: { employeeId: id, ...b } });
  }

  async setSalary(ctx: AccessContext, id: string, b: z.infer<typeof salarySchema>) {
    const e = await this.get(ctx, id);
    const comps = await this.prisma.salaryComponent.count({ where: { id: { in: b.items.map((i) => i.componentId) }, institutionId: ctx.institutionId } });
    if (comps !== b.items.length) throw new DomainError('INVALID_COMPONENT', 'Unknown salary component');
    const r = await this.prisma.salaryStructure.upsert({
      where: { employeeId_effectiveFrom: { employeeId: id, effectiveFrom: dateOnly(b.effectiveFrom) } },
      create: { employeeId: id, effectiveFrom: dateOnly(b.effectiveFrom), basicSalary: money(b.basicSalary).toFixed(2), createdById: ctx.userId, items: { create: b.items } },
      update: { basicSalary: money(b.basicSalary).toFixed(2), items: { deleteMany: {}, create: b.items } },
    });
    await this.audit.log(ctx, { action: 'SALARY_CHANGE', module: 'payroll', recordId: id, campusId: e.campusId, oldValues: e.salaryStructures[0] ?? null, newValues: b });
    return r;
  }

  async assign(ctx: AccessContext, teacherId: string, b: z.infer<typeof assignSchema>) {
    const t = await this.prisma.teacher.findFirst({ where: { id: teacherId, employee: { institutionId: ctx.institutionId } }, include: { employee: true } });
    if (!t) throw notFound('Teacher');
    await this.access.assertSection(ctx, b.sectionId, { write: true });
    if (b.isClassTeacher) {
      const existing = await this.prisma.teacherAssignment.findFirst({ where: { sessionId: b.sessionId, sectionId: b.sectionId, isClassTeacher: true, teacherId: { not: teacherId } } });
      if (existing) throw conflict('This section already has a class teacher');
    }
    const r = await this.prisma.teacherAssignment.create({ data: { teacherId, ...b, subjectId: b.subjectId ?? null } });
    await this.audit.log(ctx, { action: 'TEACHER_ASSIGN', module: 'teachers', recordId: teacherId, newValues: b });
    return r;
  }

  async unassign(ctx: AccessContext, assignmentId: string) {
    const a = await this.prisma.teacherAssignment.findUnique({ where: { id: assignmentId } });
    if (!a) throw notFound('Assignment');
    await this.access.assertSection(ctx, a.sectionId, { write: true });
    await this.prisma.teacherAssignment.delete({ where: { id: assignmentId } });
    await this.audit.log(ctx, { action: 'TEACHER_UNASSIGN', module: 'teachers', recordId: a.teacherId, oldValues: a });
    return { removed: true };
  }

  async workload(ctx: AccessContext, sessionId: string) {
    const teachers = await this.prisma.teacher.findMany({
      where: { employee: { institutionId: ctx.institutionId, status: 'ACTIVE', deletedAt: null, ...(this.access.campusWhere(ctx) as object) } },
      include: { employee: { select: { employeeNo: true, firstName: true, lastName: true } }, assignments: { where: { sessionId }, include: { section: { select: { classId: true } } } } },
    });
    const curriculum = await this.prisma.curriculum.findMany({ select: { classId: true, subjectId: true, weeklyPeriods: true } });
    const periods = (classId: string, subjectId: string | null) => (subjectId ? curriculum.find((c) => c.classId === classId && c.subjectId === subjectId)?.weeklyPeriods ?? 0 : 0);
    return teachers.map((t) => {
      const load = t.assignments.reduce((a, x) => a + periods(x.section.classId, x.subjectId), 0);
      return { teacherId: t.id, employeeId: t.employeeId, employeeNo: t.employee.employeeNo, name: `${t.employee.firstName} ${t.employee.lastName}`, sections: new Set(t.assignments.map((a) => a.sectionId)).size, weeklyPeriods: load, maxWeeklyPeriods: t.maxWeeklyPeriods, overloaded: load > t.maxWeeklyPeriods };
    }).sort((a, b) => b.weeklyPeriods - a.weeklyPeriods);
  }

  async separate(ctx: AccessContext, id: string, b: { type: 'RESIGNATION' | 'RETIREMENT' | 'TERMINATION'; noticeDate: string; lastWorkingDay: string; reason?: string }) {
    const e = await this.get(ctx, id);
    const r = await this.prisma.$transaction(async (tx) => {
      const sep = await tx.employeeSeparation.upsert({
        where: { employeeId: id },
        create: { employeeId: id, type: b.type, noticeDate: dateOnly(b.noticeDate), lastWorkingDay: dateOnly(b.lastWorkingDay), reason: b.reason, clearance: { library: false, accounts: false, assets: false, hr: false } },
        update: { type: b.type, lastWorkingDay: dateOnly(b.lastWorkingDay), reason: b.reason },
      });
      const status = b.type === 'RESIGNATION' ? 'RESIGNED' : b.type === 'RETIREMENT' ? 'RETIRED' : 'TERMINATED';
      await tx.employee.update({ where: { id }, data: { status, leavingDate: dateOnly(b.lastWorkingDay) } });
      if (e.userId) await tx.session.updateMany({ where: { userId: e.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      if (e.userId) await tx.user.update({ where: { id: e.userId }, data: { status: 'DISABLED' } });
      if (e.teacher) await tx.teacherAssignment.deleteMany({ where: { teacherId: e.teacher.id } });
      return sep;
    });
    await this.audit.log(ctx, { action: `SEPARATION_${b.type}`, module: 'employees', recordId: id, newValues: b });
    return r;
  }

  async clearance(ctx: AccessContext, id: string, b: Record<string, boolean>) {
    await this.get(ctx, id);
    const sep = await this.prisma.employeeSeparation.findUnique({ where: { employeeId: id } });
    if (!sep) throw notFound('Separation');
    const clearance = { ...(sep.clearance as Record<string, boolean>), ...b };
    const done = Object.values(clearance).every(Boolean);
    return this.prisma.employeeSeparation.update({ where: { employeeId: id }, data: { clearance, status: done ? 'APPROVED' : 'PENDING' } });
  }

  async evaluate(ctx: AccessContext, id: string, b: { period: string; scores: Record<string, number>; comments?: string }) {
    await this.get(ctx, id);
    const vals = Object.values(b.scores);
    const overall = vals.length ? vals.reduce((a, v) => a + v, 0) / vals.length : 0;
    return this.prisma.performanceEvaluation.create({ data: { employeeId: id, period: b.period, scores: b.scores, overall: overall.toFixed(2), comments: b.comments, evaluatorId: ctx.userId } });
  }

  async idCard(ctx: AccessContext, id: string) {
    const e = await this.get(ctx, id);
    const brand = await this.exporter.branding(ctx.institutionId);
    const photo = await this.exporter.photo(e.photoFileId);
    const qr = await this.exporter.qr(`EMPLOYEE:${e.employeeNo}`);
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      const W = 242.6;
      doc.rect(0, 0, W, 34).fill(brand.primary);
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(9).text(brand.name, 8, 8, { width: W - 16 });
      doc.font('Helvetica').fontSize(6).text('EMPLOYEE IDENTITY CARD', 8, 22);
      if (photo) { try { doc.image(photo, 8, 42, { fit: [56, 68] }); } catch { /* ignore */ } }
      doc.fillColor('#111').font('Helvetica-Bold').fontSize(9).text(`${e.firstName} ${e.lastName}`, 72, 44, { width: 110 });
      doc.font('Helvetica').fontSize(7).text(`Emp #: ${e.employeeNo}`, 72, 60).text(`${e.designation?.name ?? ''}`, 72, 70).text(`${e.department?.name ?? ''}`, 72, 80).text(e.campus.name, 72, 90);
      doc.image(qr, W - 56, 46, { width: 48 });
      doc.rect(0, 139, W, 14).fill(brand.primary);
    }, { size: [242.6, 153], margin: 0 });
    return this.exporter.pdfFile(pdf, `employee-card-${e.employeeNo}`);
  }

  // ----------------------------------------------------------- leave
  async applyLeave(ctx: AccessContext, b: z.infer<typeof leaveApplySchema>) {
    if (b.toDate < b.fromDate) throw new DomainError('INVALID_DATES', 'End date is before start date');
    const offDays = (await this.settings.get(ctx.institutionId, 'attendance.weeklyOffDays')) as unknown as Array<'SUN'>;
    const holidays = await this.prisma.holiday.findMany({ where: { session: { institutionId: ctx.institutionId }, endDate: { gte: dateOnly(b.fromDate) }, startDate: { lte: dateOnly(b.toDate) } } });
    const days = workingDays(dateOnly(b.fromDate), dateOnly(b.toDate), offDays, holidays).length;
    if (days === 0) throw new DomainError('NO_WORKING_DAYS', 'The selected dates contain no working days');
    let campusId: string;
    let employeeId: string | null = null;
    let studentId: string | null = null;
    if (b.studentId) {
      await this.access.assertStudent(ctx, b.studentId);
      if (!['SELF', 'CHILDREN'].includes(ctx.scope) && !ctx.permissions.has('leave:approve')) throw forbidden();
      const s = await this.prisma.student.findUniqueOrThrow({ where: { id: b.studentId } });
      campusId = s.campusId;
      studentId = s.id;
    } else {
      if (!ctx.employeeId) throw new DomainError('NOT_AN_EMPLOYEE', 'Only employees can apply for staff leave');
      const e = await this.prisma.employee.findUniqueOrThrow({ where: { id: ctx.employeeId } });
      campusId = e.campusId;
      employeeId = e.id;
      if (b.leaveTypeId) {
        const bal = await this.prisma.leaveBalance.findUnique({ where: { employeeId_leaveTypeId_year: { employeeId: e.id, leaveTypeId: b.leaveTypeId, year: Number(b.fromDate.slice(0, 4)) } } });
        if (bal && D(bal.allocated).minus(bal.used).lt(days)) throw new DomainError('INSUFFICIENT_BALANCE', `Only ${D(bal.allocated).minus(bal.used).toString()} day(s) remaining`);
      }
    }
    const overlap = await this.prisma.leaveApplication.count({ where: { employeeId, studentId, status: { in: ['PENDING', 'APPROVED'] }, fromDate: { lte: dateOnly(b.toDate) }, toDate: { gte: dateOnly(b.fromDate) } } });
    if (overlap) throw conflict('An overlapping leave application already exists');
    const r = await this.prisma.leaveApplication.create({ data: { campusId, leaveTypeId: b.leaveTypeId, employeeId, studentId, fromDate: dateOnly(b.fromDate), toDate: dateOnly(b.toDate), days, reason: b.reason, appliedById: ctx.userId } });
    await this.audit.log(ctx, { action: 'LEAVE_APPLY', module: 'leave', recordId: r.id, newValues: b });
    return r;
  }

  async leaves(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { status?: string; kind?: 'EMPLOYEE' | 'STUDENT'; mine?: boolean }) {
    const mineWhere: Prisma.LeaveApplicationWhereInput =
      ctx.scope === 'SELF' ? { studentId: ctx.studentId } : ctx.scope === 'CHILDREN' ? { studentId: { in: ctx.childStudentIds } } : q.mine ? { appliedById: ctx.userId } :
      ctx.scope === 'OWN_CLASSES' ? { OR: [{ appliedById: ctx.userId }, { studentId: { in: (await this.prisma.enrollment.findMany({ where: { sectionId: { in: await this.access.teacherSectionIds(ctx) }, status: 'ACTIVE' }, select: { studentId: true } })).map((e) => e.studentId) } }] } :
      (this.access.campusWhere(ctx) as Prisma.LeaveApplicationWhereInput);
    const where: Prisma.LeaveApplicationWhereInput = { AND: [mineWhere, q.status ? { status: q.status as never } : {}, q.kind === 'EMPLOYEE' ? { employeeId: { not: null } } : q.kind === 'STUDENT' ? { studentId: { not: null } } : {}] };
    const [items, total] = await Promise.all([
      this.prisma.leaveApplication.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { leaveType: { select: { name: true } } } }),
      this.prisma.leaveApplication.count({ where }),
    ]);
    const emp = await this.prisma.employee.findMany({ where: { id: { in: items.map((i) => i.employeeId).filter(Boolean) as string[] } }, select: { id: true, firstName: true, lastName: true, employeeNo: true } });
    const stu = await this.prisma.student.findMany({ where: { id: { in: items.map((i) => i.studentId).filter(Boolean) as string[] } }, select: { id: true, firstName: true, lastName: true, registrationNo: true } });
    return paged(items.map((i) => ({ ...i, employee: emp.find((e) => e.id === i.employeeId) ?? null, student: stu.find((s) => s.id === i.studentId) ?? null })), total, q.page, q.pageSize);
  }

  async decideLeave(ctx: AccessContext, id: string, b: z.infer<typeof leaveDecisionSchema>) {
    const l = await this.prisma.leaveApplication.findUnique({ where: { id } });
    if (!l) throw notFound('Leave application');
    this.access.assertCampus(ctx, l.campusId);
    if (l.studentId && ctx.scope === 'OWN_CLASSES') await this.access.assertStudent(ctx, l.studentId);
    if (l.status !== 'PENDING') throw conflict('Already decided');
    if (l.appliedById === ctx.userId && l.employeeId) throw forbidden('You cannot approve your own leave');
    const r = await this.prisma.$transaction(async (tx) => {
      const u = await tx.leaveApplication.update({ where: { id }, data: { status: b.status, reviewedById: ctx.userId, reviewNote: b.note, reviewedAt: new Date() } });
      if (b.status === 'APPROVED' && l.employeeId && l.leaveTypeId) {
        await tx.leaveBalance.updateMany({ where: { employeeId: l.employeeId, leaveTypeId: l.leaveTypeId, year: l.fromDate.getUTCFullYear() }, data: { used: { increment: l.days } } });
      }
      return u;
    });
    const user = l.employeeId ? (await this.prisma.employee.findUnique({ where: { id: l.employeeId } }))?.userId : l.appliedById;
    if (user) await this.notify.toUser(ctx.institutionId, user, 'LEAVE_DECISION', { status: b.status.toLowerCase(), from: ymd(l.fromDate), to: ymd(l.toDate) }, { channels: ['IN_APP', 'SMS'], fallbackTitle: 'Leave application update', fallbackBody: 'Your leave from {{from}} to {{to}} was {{status}}.' });
    await this.audit.log(ctx, { action: `LEAVE_${b.status}`, module: 'leave', recordId: id, newValues: b });
    return r;
  }

  /** The person who applied may withdraw a request that has not been decided yet. */
  async cancelLeave(ctx: AccessContext, id: string) {
    const l = await this.prisma.leaveApplication.findUnique({ where: { id } });
    if (!l) throw notFound('Leave application');
    if (l.appliedById !== ctx.userId) throw forbidden('Only the person who applied can cancel this application');
    if (l.status !== 'PENDING') throw conflict('Only pending applications can be cancelled');
    const r = await this.prisma.leaveApplication.update({ where: { id }, data: { status: 'CANCELLED' } });
    await this.audit.log(ctx, { action: 'LEAVE_CANCELLED', module: 'leave', recordId: id });
    return r;
  }

  // ----------------------------------------------------------- payroll
  async generatePayroll(ctx: AccessContext, b: z.infer<typeof payrollRunSchema>) {
    this.access.assertCampus(ctx, b.campusId);
    const [y, m] = b.month.split('-').map(Number);
    const monthStart = new Date(Date.UTC(y, m - 1, 1));
    const monthEnd = new Date(Date.UTC(y, m, 0));
    const fiscalYear = m >= 7 ? `${y}-${String(y + 1).slice(-2)}` : `${y - 1}-${String(y).slice(-2)}`;
    const existing = await this.prisma.payrollRun.findUnique({ where: { campusId_month: { campusId: b.campusId, month: b.month } } });
    if (existing && existing.status !== 'DRAFT') throw conflict(`Payroll for ${b.month} is already ${existing.status.toLowerCase()}`);
    const slabs = await this.prisma.taxSlab.findMany({ where: { institutionId: ctx.institutionId, fiscalYear } });
    const employees = await this.prisma.employee.findMany({
      where: { campusId: b.campusId, status: { in: ['ACTIVE', 'ON_LEAVE'] }, deletedAt: null, joiningDate: { lte: monthEnd } },
      include: { salaryStructures: { where: { effectiveFrom: { lte: monthEnd } }, orderBy: { effectiveFrom: 'desc' }, take: 1, include: { items: { include: { component: true } } } }, loans: { where: { status: 'ACTIVE' } } },
    });
    const run = await this.prisma.tx(async (tx) => {
      if (existing) await tx.payrollRun.delete({ where: { id: existing.id } });
      const r = await tx.payrollRun.create({ data: { institutionId: ctx.institutionId, campusId: b.campusId, month: b.month, createdById: ctx.userId } });
      let gross = D(0);
      let net = D(0);
      const skipped: string[] = [];
      for (const e of employees) {
        const s = e.salaryStructures[0];
        if (!s) { skipped.push(e.employeeNo); continue; }
        const unpaid = await tx.leaveApplication.aggregate({ where: { employeeId: e.id, status: 'APPROVED', leaveType: { isPaid: false }, fromDate: { lte: monthEnd }, toDate: { gte: monthStart } }, _sum: { days: true } });
        const absences = await tx.employeeAttendance.count({ where: { employeeId: e.id, status: 'ABSENT', date: { gte: monthStart, lte: monthEnd } } });
        const slip = computePayslip({
          basic: s.basicSalary,
          components: s.items.filter((i) => i.component.isActive).map((i) => ({ code: i.component.code, name: i.component.name, type: i.component.type, calcType: i.component.calcType, value: i.value, isTaxable: i.component.isTaxable })),
          slabs: slabs.map((t) => ({ minIncome: t.minIncome, maxIncome: t.maxIncome, fixedAmount: t.fixedAmount, rate: t.rate })),
          loanInstallments: e.loans.map((l) => ({ code: `LOAN:${l.id}`, installment: l.installment, balance: l.balance })),
          unpaidDays: Number(unpaid._sum.days ?? 0) + absences,
          monthDays: monthEnd.getUTCDate(),
        });
        await tx.payroll.create({
          data: {
            payrollRunId: r.id, employeeId: e.id, basicSalary: slip.basic.toFixed(2), allowances: slip.allowances.toFixed(2), deductions: slip.deductions.toFixed(2), tax: slip.tax.toFixed(2), grossPay: slip.gross.toFixed(2), netPay: slip.net.toFixed(2),
            items: { create: slip.lines.map((l) => ({ code: l.code, name: l.name, type: (l.type === 'TAX' || l.type === 'LOAN' ? 'DEDUCTION' : l.type) as never, amount: l.amount.toFixed(2) })) },
          },
        });
        gross = gross.plus(slip.gross);
        net = net.plus(slip.net);
      }
      await tx.payrollRun.update({ where: { id: r.id }, data: { totalGross: gross.toFixed(2), totalNet: net.toFixed(2) } });
      return { ...r, totalGross: gross.toFixed(2), totalNet: net.toFixed(2), employees: employees.length - skipped.length, skippedWithoutSalary: skipped };
    });
    await this.audit.log(ctx, { action: 'PAYROLL_GENERATE', module: 'payroll', recordId: run.id, campusId: b.campusId, newValues: { month: b.month, totalNet: run.totalNet } });
    return run;
  }

  /** Payroll runs list every employee's pay: administrators only. Staff see their own pay through payslips. */
  private assertPayrollAdmin(ctx: AccessContext) {
    if (ctx.scope !== 'ALL' && ctx.scope !== 'CAMPUS') throw forbidden('Only payroll administrators can view payroll runs; see My payslips for your own pay');
  }

  async runs(ctx: AccessContext) {
    this.assertPayrollAdmin(ctx);
    return this.prisma.payrollRun.findMany({ where: { institutionId: ctx.institutionId, ...this.access.campusWhere(ctx) }, orderBy: { month: 'desc' }, include: { _count: { select: { payrolls: true } } } });
  }

  async run(ctx: AccessContext, id: string) {
    this.assertPayrollAdmin(ctx);
    const r = await this.prisma.payrollRun.findFirst({
      where: { id, institutionId: ctx.institutionId, ...(this.access.campusWhere(ctx) as Prisma.PayrollRunWhereInput) },
      include: { payrolls: { include: { employee: { select: { employeeNo: true, firstName: true, lastName: true, bankAccountNo: true } }, items: true }, orderBy: { employee: { employeeNo: 'asc' } } } },
    });
    if (!r) throw notFound('Payroll run');
    this.access.assertCampus(ctx, r.campusId);
    return r;
  }

  /** Approval posts the accrual: Dr Salaries / Cr Salaries payable, tax, deductions, staff advances. */
  async approvePayroll(ctx: AccessContext, id: string) {
    const run = await this.run(ctx, id);
    if (run.status !== 'DRAFT') throw conflict('Only draft payrolls can be approved');
    if (run.createdById === ctx.userId && !ctx.roles.includes('SUPER_ADMIN')) throw forbidden('Payroll must be approved by a different user than the one who generated it');
    const r = await this.prisma.tx(async (tx) => {
      const gross = run.payrolls.reduce((a, p) => a.plus(p.grossPay), D(0));
      const net = run.payrolls.reduce((a, p) => a.plus(p.netPay), D(0));
      const tax = run.payrolls.reduce((a, p) => a.plus(p.tax), D(0));
      const loans = run.payrolls.flatMap((p) => p.items.filter((i) => i.code.startsWith('LOAN:'))).reduce((a, i) => a.plus(i.amount), D(0));
      const otherDed = gross.minus(net).minus(tax).minus(loans);
      const acc = (c: string) => this.ledger.account(tx, ctx.institutionId, c);
      const je = await this.ledger.post(tx, {
        institutionId: ctx.institutionId, campusId: run.campusId, date: new Date(Date.UTC(Number(run.month.slice(0, 4)), Number(run.month.slice(5, 7)), 0)), description: `Payroll ${run.month}`, sourceType: 'PAYROLL', sourceId: run.id, userId: ctx.userId,
        lines: [
          { accountId: await acc(ACC.SALARIES), debit: gross.toFixed(2) },
          { accountId: await acc(ACC.SALARIES_PAYABLE), credit: net.toFixed(2) },
          ...(tax.gt(0) ? [{ accountId: await acc(ACC.TAX_PAYABLE), credit: tax.toFixed(2) }] : []),
          ...(loans.gt(0) ? [{ accountId: await acc(ACC.STAFF_ADVANCES), credit: loans.toFixed(2) }] : []),
          ...(otherDed.gt(0) ? [{ accountId: await acc(ACC.PAYROLL_DEDUCTIONS), credit: otherDed.toFixed(2) }] : []),
        ],
      });
      // reduce loan balances
      for (const p of run.payrolls) {
        for (const item of p.items.filter((i) => i.code.startsWith('LOAN:'))) {
          const loan = await tx.employeeLoan.findFirst({ where: { id: item.code.slice(5), employeeId: p.employeeId, status: 'ACTIVE' } });
          if (loan) {
            const bal = D(loan.balance).minus(item.amount);
            await tx.employeeLoan.update({ where: { id: loan.id }, data: { balance: Decimal0(bal), status: bal.lte(0) ? 'CLOSED' : 'ACTIVE' } });
          }
        }
      }
      return tx.payrollRun.update({ where: { id }, data: { status: 'APPROVED', approvedById: ctx.userId, approvedAt: new Date(), journalEntryId: je.id } });
    });
    await this.audit.log(ctx, { action: 'PAYROLL_APPROVE', module: 'payroll', recordId: id });
    return r;
  }

  async payPayroll(ctx: AccessContext, id: string, bankAccountId?: string | null) {
    const run = await this.run(ctx, id);
    if (run.status !== 'APPROVED') throw conflict('Approve the payroll before paying it');
    const r = await this.prisma.tx(async (tx) => {
      await this.ledger.post(tx, {
        institutionId: ctx.institutionId, campusId: run.campusId, date: todayPk(), description: `Salary payment ${run.month}`, sourceType: 'PAYROLL_PAYMENT', sourceId: run.id, userId: ctx.userId,
        lines: [{ accountId: await this.ledger.account(tx, ctx.institutionId, ACC.SALARIES_PAYABLE), debit: run.totalNet }, { accountId: await this.ledger.cashOrBank(tx, ctx.institutionId, bankAccountId), credit: run.totalNet }],
      });
      await tx.payroll.updateMany({ where: { payrollRunId: id }, data: { paidAt: new Date() } });
      return tx.payrollRun.update({ where: { id }, data: { status: 'PAID' } });
    });
    for (const p of run.payrolls) {
      const e = await this.prisma.employee.findUnique({ where: { id: p.employeeId } });
      if (e?.userId) await this.notify.toUser(ctx.institutionId, e.userId, 'SALARY_PAID', { month: run.month, amount: formatPKR(p.netPay) }, { channels: ['IN_APP'], fallbackTitle: 'Salary paid', fallbackBody: 'Your salary for {{month}} ({{amount}}) has been paid.' });
    }
    await this.audit.log(ctx, { action: 'PAYROLL_PAID', module: 'payroll', recordId: id });
    return r;
  }

  async slipPdf(ctx: AccessContext, payrollId: string) {
    const p = await this.prisma.payroll.findUnique({ where: { id: payrollId }, include: { run: true, items: true, employee: { include: { designation: true, department: true } } } });
    if (!p || p.run.institutionId !== ctx.institutionId) throw notFound('Salary slip');
    if (p.employeeId !== ctx.employeeId) { this.access.require(ctx, 'payroll:read'); this.access.assertCampus(ctx, p.run.campusId); if (ctx.scope === 'OWN_CLASSES') throw forbidden(); }
    const brand = await this.exporter.branding(ctx.institutionId);
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      this.exporter.letterhead(doc, brand);
      doc.font('Helvetica-Bold').fontSize(13).fillColor('#111').text(`SALARY SLIP — ${p.run.month}`, { align: 'center' }).moveDown();
      doc.fontSize(9).font('Helvetica');
      const info: Array<[string, string]> = [['Employee', `${p.employee.firstName} ${p.employee.lastName}`], ['Employee #', p.employee.employeeNo], ['Designation', p.employee.designation?.name ?? '-'], ['Department', p.employee.department?.name ?? '-'], ['Bank A/C', p.employee.bankAccountNo ?? '-']];
      for (const [k, v] of info) { const y = doc.y; doc.font('Helvetica-Bold').text(k, 50, y, { width: 120 }); doc.font('Helvetica').text(v, 170, y); }
      doc.moveDown();
      const earnings = [{ name: 'Basic salary', amount: p.basicSalary }, ...p.items.filter((i) => i.type !== 'DEDUCTION').map((i) => ({ name: i.name, amount: i.amount }))];
      const deductions = p.items.filter((i) => i.type === 'DEDUCTION' || i.code === 'TAX').map((i) => ({ name: i.name, amount: i.amount }));
      const top = doc.y;
      doc.font('Helvetica-Bold').text('Earnings', 50, top).text('Deductions', 300, top);
      let yl = top + 14;
      let yr = top + 14;
      doc.font('Helvetica');
      for (const e of earnings) { doc.text(e.name, 50, yl).text(D(e.amount).toFixed(2), 50, yl, { width: 220, align: 'right' }); yl += 13; }
      for (const d of deductions) { doc.text(d.name, 300, yr).text(D(d.amount).toFixed(2), 300, yr, { width: 240, align: 'right' }); yr += 13; }
      const y = Math.max(yl, yr) + 8;
      doc.font('Helvetica-Bold').text(`Gross: ${formatPKR(p.grossPay)}`, 50, y).text(`Net pay: ${formatPKR(p.netPay)}`, 300, y, { width: 240, align: 'right' });
      doc.moveDown(3).font('Helvetica').fontSize(8).fillColor('#666').text('Computer-generated salary slip.', 50);
    });
    return this.exporter.pdfFile(pdf, `salary-slip-${p.employee.employeeNo}-${p.run.month}`);
  }

  async mySlips(ctx: AccessContext) {
    if (!ctx.employeeId) return [];
    return this.prisma.payroll.findMany({ where: { employeeId: ctx.employeeId, run: { status: { in: ['APPROVED', 'PAID'] } } }, include: { run: { select: { month: true, status: true } } }, orderBy: { run: { month: 'desc' } } });
  }

  async addLoan(ctx: AccessContext, id: string, b: { type: 'LOAN' | 'ADVANCE'; principal: string; installment: string; issuedOn: string; bankAccountId?: string | null }) {
    const e = await this.get(ctx, id);
    const r = await this.prisma.tx(async (tx) => {
      const loan = await tx.employeeLoan.create({ data: { employeeId: id, type: b.type, principal: b.principal, installment: b.installment, balance: b.principal, issuedOn: dateOnly(b.issuedOn) } });
      await this.ledger.post(tx, {
        institutionId: ctx.institutionId, campusId: e.campusId, date: dateOnly(b.issuedOn), description: `${b.type === 'LOAN' ? 'Loan' : 'Advance'} to ${e.employeeNo}`, sourceType: 'STAFF_LOAN', sourceId: loan.id, userId: ctx.userId,
        lines: [{ accountId: await this.ledger.account(tx, ctx.institutionId, ACC.STAFF_ADVANCES), debit: b.principal }, { accountId: await this.ledger.cashOrBank(tx, ctx.institutionId, b.bankAccountId), credit: b.principal }],
      });
      return loan;
    });
    await this.audit.log(ctx, { action: 'STAFF_LOAN', module: 'payroll', recordId: id, newValues: b });
    return r;
  }
}

function Decimal0(d: ReturnType<typeof D>) {
  return (d.lt(0) ? D(0) : d).toFixed(2);
}

const empQ = paginationQuery.extend({ type: z.enum(['TEACHING', 'NON_TEACHING']).optional(), departmentId: uuid.optional(), status: z.string().optional() });
const leaveQ = paginationQuery.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']).optional(), kind: z.enum(['EMPLOYEE', 'STUDENT']).optional(), mine: z.coerce.boolean().optional() });

@ApiTags('HR & Payroll')
@Controller()
export class HrController {
  constructor(private svc: HrService) {}

  @Get('employees') @Permissions('employees:read')
  list(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(empQ)) q: z.infer<typeof empQ>) { return this.svc.list(ctx, q); }

  @Post('employees') @Permissions('employees:create')
  create(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(employeeCreateSchema)) b: z.infer<typeof employeeCreateSchema>) { return this.svc.create(ctx, b); }

  @Get('employees/:id') @Permissions('employees:read')
  get(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(ctx, id); }

  @Patch('employees/:id') @Permissions('employees:update')
  update(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(employeeCreateSchema.partial().extend({ status: z.enum(['ACTIVE', 'ON_LEAVE']).optional(), websiteOrder: z.number().int().optional(), isManagement: z.boolean().optional(), photoFileId: uuid.optional(), bankName: z.string().max(80).optional(), bankAccountNo: z.string().max(40).optional() }))) b: never) {
    return this.svc.update(ctx, id, b);
  }

  @Post('employees/:id/qualifications') @Permissions('employees:update')
  qual(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ degree: z.string().min(2).max(100), institution: z.string().min(2).max(150), year: z.number().int().min(1950).max(2100).optional(), grade: z.string().max(20).optional() }))) b: never) {
    return this.svc.addQualification(ctx, id, b);
  }

  @Put('employees/:id/salary') @Permissions('payroll:update')
  salary(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(salarySchema)) b: z.infer<typeof salarySchema>) { return this.svc.setSalary(ctx, id, b); }

  @Post('employees/:id/loans') @Permissions('payroll:create')
  loan(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ type: z.enum(['LOAN', 'ADVANCE']), principal: moneyStr, installment: moneyStr, issuedOn: isoDate, bankAccountId: uuid.nullable().optional() }))) b: never) {
    return this.svc.addLoan(ctx, id, b);
  }

  @Post('employees/:id/separation') @Permissions('employees:update')
  separate(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ type: z.enum(['RESIGNATION', 'RETIREMENT', 'TERMINATION']), noticeDate: isoDate, lastWorkingDay: isoDate, reason: z.string().max(1000).optional() }))) b: never) {
    return this.svc.separate(ctx, id, b);
  }

  @Put('employees/:id/clearance') @Permissions('employees:update')
  clearance(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.record(z.boolean()))) b: Record<string, boolean>) { return this.svc.clearance(ctx, id, b); }

  @Post('employees/:id/evaluations') @Permissions('employees:update')
  evaluate(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ period: z.string().min(4).max(20), scores: z.record(z.number().min(0).max(5)), comments: z.string().max(2000).optional() }))) b: never) {
    return this.svc.evaluate(ctx, id, b);
  }

  @Get('employees/:id/id-card.pdf') @Permissions('employees:print')
  card(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.idCard(ctx, id); }

  @Post('teachers/:id/assignments') @Permissions('teachers:assign')
  assign(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(assignSchema)) b: z.infer<typeof assignSchema>) { return this.svc.assign(ctx, id, b); }

  @Post('teacher-assignments/:id/remove') @Permissions('teachers:assign')
  unassign(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.unassign(ctx, id); }

  @Get('teachers/workload') @Permissions('teachers:read')
  workload(@CurrentUser() ctx: AccessContext, @Query('sessionId', ParseUUIDPipe) sessionId: string) { return this.svc.workload(ctx, sessionId); }

  @Post('leave') @Permissions('leave:create')
  apply(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(leaveApplySchema)) b: z.infer<typeof leaveApplySchema>) { return this.svc.applyLeave(ctx, b); }

  @Get('leave') @Permissions('leave:read')
  leaves(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(leaveQ)) q: z.infer<typeof leaveQ>) { return this.svc.leaves(ctx, q); }

  @Post('leave/:id/cancel') @Permissions('leave:create')
  cancelLeave(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.cancelLeave(ctx, id); }

  @Post('leave/:id/decision') @Permissions('leave:approve')
  decide(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(leaveDecisionSchema)) b: z.infer<typeof leaveDecisionSchema>) { return this.svc.decideLeave(ctx, id, b); }

  @Post('payroll/runs') @Permissions('payroll:create')
  generate(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(payrollRunSchema)) b: z.infer<typeof payrollRunSchema>) { return this.svc.generatePayroll(ctx, b); }

  @Get('payroll/runs') @Permissions('payroll:read')
  runs(@CurrentUser() ctx: AccessContext) { return this.svc.runs(ctx); }

  @Get('payroll/runs/:id') @Permissions('payroll:read')
  run(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.run(ctx, id); }

  @Post('payroll/runs/:id/approve') @Permissions('payroll:approve')
  approve(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.approvePayroll(ctx, id); }

  @Post('payroll/runs/:id/pay') @Permissions('payroll:approve')
  pay(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ bankAccountId: uuid.nullable().optional() }))) b: { bankAccountId?: string | null }) { return this.svc.payPayroll(ctx, id, b.bankAccountId); }

  @Get('payroll/slips/mine')
  mine(@CurrentUser() ctx: AccessContext) { return this.svc.mySlips(ctx); }

  @Get('payroll/slips/:id/pdf')
  slip(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.slipPdf(ctx, id); }
}

@Module({ imports: [StudentsModule, FinanceModule], controllers: [HrController], providers: [HrService], exports: [HrService] })
export class HrModule {}
