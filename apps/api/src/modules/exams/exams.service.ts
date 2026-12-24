import { Injectable } from '@nestjs/common';
import { ExamStatus, Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import {
  attendanceSummary, computeCgpa, computeResult, D, examinationSchema, examScheduleSchema, gradingScaleSchema, marksEntrySchema, rankPositions, validateGradingRules,
} from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { AuditService, SettingsService } from '../../common/platform.services';
import { CryptoService } from '../../common/crypto.service';
import { ExportService } from '../../common/export.service';
import { NotifyService } from '../../common/messaging.service';
import { conflict, dateOnly, DomainError, forbidden, notFound, ymd } from '../../common/http';
import { env } from '../../config/env';

const FLOW: ExamStatus[] = ['DRAFT', 'SCHEDULED', 'ONGOING', 'MARKS_ENTRY', 'VERIFIED', 'APPROVED', 'PUBLISHED'];

@Injectable()
export class ExamsService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private audit: AuditService,
    private settings: SettingsService,
    private crypto: CryptoService,
    private exporter: ExportService,
    private notify: NotifyService,
  ) {}

  // ------------------------------------------------------------ grading scales
  scales(ctx: AccessContext) {
    return this.prisma.gradingScale.findMany({ where: { institutionId: ctx.institutionId }, include: { rules: { orderBy: { minPercent: 'desc' } } }, orderBy: { name: 'asc' } });
  }

  async saveScale(ctx: AccessContext, b: z.infer<typeof gradingScaleSchema>, id?: string) {
    const errs = validateGradingRules(b.rules);
    if (errs.length) throw new DomainError('INVALID_GRADING_RULES', 'Grading bands are invalid', 422, errs);
    const r = await this.prisma.$transaction(async (tx) => {
      if (b.isDefault) await tx.gradingScale.updateMany({ where: { institutionId: ctx.institutionId, isDefault: true, ...(id ? { id: { not: id } } : {}) }, data: { isDefault: false } });
      const data = { name: b.name, type: b.type, passPercentage: b.passPercentage, roundingMode: b.roundingMode, roundingDecimals: b.roundingDecimals, isDefault: b.isDefault };
      if (id) {
        const used = await tx.examination.count({ where: { gradingScaleId: id, status: 'PUBLISHED' } });
        if (used) throw conflict('This scale is used by published results; create a new scale instead');
        await tx.gradingRule.deleteMany({ where: { scaleId: id } });
        return tx.gradingScale.update({ where: { id }, data: { ...data, rules: { create: b.rules } } });
      }
      return tx.gradingScale.create({ data: { ...data, institutionId: ctx.institutionId, rules: { create: b.rules } } });
    });
    await this.audit.log(ctx, { action: id ? 'UPDATE' : 'CREATE', module: 'exams', recordId: r.id, newValues: b });
    return r;
  }

  // ------------------------------------------------------------ examinations
  /** Campuses where the signed-in student (or a parent's children) is enrolled. */
  private async familyCampusIds(ctx: AccessContext): Promise<string[]> {
    const ids = (ctx.scope === 'SELF' ? [ctx.studentId] : ctx.childStudentIds).filter(Boolean) as string[];
    const rows = await this.prisma.enrollment.findMany({ where: { studentId: { in: ids }, status: 'ACTIVE' }, select: { campusId: true }, distinct: ['campusId'] });
    return rows.map((r) => r.campusId);
  }

  async list(ctx: AccessContext, q: { sessionId?: string; campusId?: string; status?: ExamStatus }) {
    const family = ctx.scope === 'SELF' || ctx.scope === 'CHILDREN';
    const hideUnpublished = family;
    const campus = family ? { campusId: { in: await this.familyCampusIds(ctx) } } : this.access.campusWhere(ctx);
    return this.prisma.examination.findMany({
      where: { institutionId: ctx.institutionId, AND: [campus, q.campusId ? { campusId: q.campusId } : {}], ...(q.sessionId ? { sessionId: q.sessionId } : {}), ...(q.status ? { status: q.status } : {}), ...(hideUnpublished ? { status: { not: 'DRAFT' } } : {}) },
      include: { gradingScale: { select: { name: true } }, _count: { select: { schedules: true, results: true } } },
      orderBy: { startDate: 'desc' },
    });
  }

  async get(ctx: AccessContext, id: string) {
    const e = await this.prisma.examination.findFirst({ where: { id, institutionId: ctx.institutionId }, include: { schedules: { orderBy: [{ examDate: 'asc' }, { startTime: 'asc' }] }, gradingScale: { include: { rules: true } }, publications: true } });
    if (!e) throw notFound('Examination');
    if (!['SELF', 'CHILDREN'].includes(ctx.scope)) this.access.assertCampus(ctx, e.campusId);
    else if (e.status === 'DRAFT' || !(await this.familyCampusIds(ctx)).includes(e.campusId)) throw notFound('Examination');
    const [classes, subjects, rooms] = await Promise.all([
      this.prisma.class.findMany({ where: { id: { in: e.schedules.map((s) => s.classId) } }, select: { id: true, name: true } }),
      this.prisma.subject.findMany({ where: { id: { in: e.schedules.map((s) => s.subjectId) } }, select: { id: true, name: true, code: true } }),
      this.prisma.classroom.findMany({ where: { id: { in: e.schedules.map((s) => s.classroomId).filter(Boolean) as string[] } }, select: { id: true, code: true } }),
    ]);
    return { ...e, schedules: e.schedules.map((s) => ({ ...s, className: classes.find((c) => c.id === s.classId)?.name, subjectName: subjects.find((x) => x.id === s.subjectId)?.name, roomCode: rooms.find((r) => r.id === s.classroomId)?.code })) };
  }

  async create(ctx: AccessContext, b: z.infer<typeof examinationSchema>) {
    this.access.assertCampus(ctx, b.campusId);
    if (b.endDate < b.startDate) throw new DomainError('INVALID_DATES', 'End date is before start date');
    const scale = await this.prisma.gradingScale.findFirst({ where: { id: b.gradingScaleId, institutionId: ctx.institutionId } });
    if (!scale) throw notFound('Grading scale');
    const r = await this.prisma.examination.create({ data: { ...b, institutionId: ctx.institutionId, startDate: dateOnly(b.startDate), endDate: dateOnly(b.endDate) } });
    await this.audit.log(ctx, { action: 'CREATE', module: 'exams', recordId: r.id, newValues: b });
    return r;
  }

  async setStatus(ctx: AccessContext, id: string, status: ExamStatus) {
    const e = await this.get(ctx, id);
    if (status === 'PUBLISHED') throw new DomainError('USE_PUBLISH', 'Use the publish action');
    const from = FLOW.indexOf(e.status);
    const to = FLOW.indexOf(status);
    if (e.status === 'PUBLISHED') throw conflict('Unpublish the results first');
    if (to > from + 1 || to < from - 1) throw new DomainError('INVALID_TRANSITION', `Cannot move from ${e.status} to ${status}`);
    if (status === 'APPROVED') {
      this.access.require(ctx, 'results:approve');
      const results = await this.prisma.result.count({ where: { examinationId: id } });
      if (!results) throw new DomainError('NO_RESULTS', 'Compute results before approving');
    }
    if (status === 'VERIFIED') {
      const unverified = await this.prisma.mark.count({ where: { assessment: { examSchedule: { examinationId: id } }, status: { not: 'VERIFIED' } } });
      if (unverified) throw new DomainError('MARKS_NOT_VERIFIED', `${unverified} mark(s) are not verified yet`);
    }
    const r = await this.prisma.examination.update({ where: { id }, data: { status } });
    await this.audit.log(ctx, { action: `EXAM_${status}`, module: 'exams', recordId: id, oldValues: { status: e.status } });
    return r;
  }

  async addSchedule(ctx: AccessContext, examId: string, b: z.infer<typeof examScheduleSchema>) {
    const e = await this.get(ctx, examId);
    if (['APPROVED', 'PUBLISHED'].includes(e.status)) throw conflict('The examination is closed');
    const d = dateOnly(b.examDate);
    if (d < e.startDate || d > e.endDate) throw new DomainError('OUT_OF_RANGE', 'Paper date must fall within the examination dates');
    if (D(b.passMarks).gt(b.totalMarks)) throw new DomainError('INVALID_MARKS', 'Pass marks cannot exceed total marks');
    const clash = await this.prisma.examSchedule.findFirst({ where: { examinationId: examId, classId: b.classId, examDate: d, startTime: { lt: b.endTime }, endTime: { gt: b.startTime } } });
    if (clash) throw conflict('This class already has a paper at that time');
    if (b.classroomId) {
      const roomClash = await this.prisma.examSchedule.findFirst({ where: { classroomId: b.classroomId, examDate: d, startTime: { lt: b.endTime }, endTime: { gt: b.startTime }, classId: { not: b.classId } } });
      if (roomClash) {
        const room = await this.prisma.classroom.findUnique({ where: { id: b.classroomId } });
        const students = await this.prisma.enrollment.count({ where: { classId: { in: [b.classId, roomClash.classId] }, campusId: e.campusId, status: 'ACTIVE' } });
        if (room && students > room.capacity) throw conflict('The room is already used at that time and does not have capacity for both classes');
      }
    }
    return this.prisma.examSchedule.create({ data: { examinationId: examId, ...b, examDate: d } });
  }

  async removeSchedule(ctx: AccessContext, scheduleId: string) {
    const s = await this.prisma.examSchedule.findUnique({ where: { id: scheduleId } });
    if (!s) throw notFound('Paper');
    const e = await this.get(ctx, s.examinationId);
    if (!['DRAFT', 'SCHEDULED'].includes(e.status)) throw conflict('Papers can be removed only before the exam starts');
    const marks = await this.prisma.mark.count({ where: { assessment: { examScheduleId: scheduleId } } });
    if (marks) throw conflict('Marks have been entered for this paper');
    await this.prisma.examSchedule.delete({ where: { id: scheduleId } });
    return { removed: true };
  }

  // ------------------------------------------------------------ marks
  async marksSheet(ctx: AccessContext, scheduleId: string, sectionId: string, component: string) {
    const sch = await this.prisma.examSchedule.findUnique({ where: { id: scheduleId }, include: { examination: true } });
    if (!sch || sch.examination.institutionId !== ctx.institutionId) throw notFound('Paper');
    await this.access.assertSection(ctx, sectionId, { subjectId: sch.subjectId });
    const section = await this.prisma.section.findUniqueOrThrow({ where: { id: sectionId } });
    if (section.classId !== sch.classId) throw new DomainError('WRONG_CLASS', 'This paper is not for the selected section');
    const assessment = await this.prisma.assessment.findUnique({ where: { sectionId_examScheduleId_component: { sectionId, examScheduleId: scheduleId, component } }, include: { marks: true } });
    const enr = await this.prisma.enrollment.findMany({ where: { sectionId, sessionId: sch.examination.sessionId, status: 'ACTIVE' }, orderBy: { rollNo: 'asc' }, select: { rollNo: true, student: { select: { id: true, firstName: true, lastName: true, registrationNo: true } } } });
    const total = component === 'PRACTICAL' ? sch.practicalMarks : D(sch.totalMarks).minus(sch.practicalMarks);
    return {
      paper: { id: sch.id, examDate: sch.examDate, totalMarks: total.toString(), passMarks: sch.passMarks, examStatus: sch.examination.status }, locked: assessment?.isLocked ?? false,
      students: enr.map((e) => { const m = assessment?.marks.find((x) => x.studentId === e.student.id); return { ...e.student, rollNo: e.rollNo, markId: m?.id ?? null, obtained: m?.obtained ?? null, isAbsent: m?.isAbsent ?? false, status: m?.status ?? null }; }),
    };
  }

  /** Marks entry: only assigned teachers (or exam staff) while the exam is in MARKS_ENTRY; every change is versioned. */
  async enterMarks(ctx: AccessContext, b: z.infer<typeof marksEntrySchema>) {
    const sch = await this.prisma.examSchedule.findUnique({ where: { id: b.examScheduleId }, include: { examination: true } });
    if (!sch || sch.examination.institutionId !== ctx.institutionId) throw notFound('Paper');
    await this.access.assertSection(ctx, b.sectionId, { subjectId: sch.subjectId, write: true });
    if (sch.examination.status !== 'MARKS_ENTRY') throw new DomainError('MARKS_ENTRY_CLOSED', `Marks entry is not open (exam is ${sch.examination.status})`);
    const section = await this.prisma.section.findUniqueOrThrow({ where: { id: b.sectionId } });
    if (section.classId !== sch.classId) throw new DomainError('WRONG_CLASS', 'This paper is not for the selected section');
    const total = b.component === 'PRACTICAL' ? D(sch.practicalMarks) : D(sch.totalMarks).minus(sch.practicalMarks);
    if (total.lte(0)) throw new DomainError('NO_COMPONENT', `This paper has no ${b.component.toLowerCase()} component`);
    const enrolled = new Set((await this.prisma.enrollment.findMany({ where: { sectionId: b.sectionId, sessionId: sch.examination.sessionId, status: 'ACTIVE' }, select: { studentId: true } })).map((e) => e.studentId));
    const errors: string[] = [];
    for (const e of b.entries) {
      if (!enrolled.has(e.studentId)) errors.push(`Student ${e.studentId} is not in this section`);
      if (!e.isAbsent && e.obtained == null) errors.push(`Marks missing for ${e.studentId}`);
      if (e.obtained != null && D(e.obtained).gt(total)) errors.push(`Marks ${e.obtained} exceed the maximum ${total.toString()}`);
    }
    if (errors.length) throw new DomainError('INVALID_MARKS', 'Some marks are invalid', 422, errors);
    const r = await this.prisma.tx(async (tx) => {
      const a = await tx.assessment.upsert({
        where: { sectionId_examScheduleId_component: { sectionId: b.sectionId, examScheduleId: sch.id, component: b.component } },
        create: { sectionId: b.sectionId, subjectId: sch.subjectId, examScheduleId: sch.id, name: `${sch.examination.name} ${b.component.toLowerCase()}`, category: sch.examination.category, component: b.component, totalMarks: total.toFixed(2), assessedOn: sch.examDate, createdById: ctx.userId },
        update: {},
      });
      if (a.isLocked) throw new DomainError('MARKS_LOCKED', 'Marks for this paper are verified and locked');
      let changed = 0;
      for (const e of b.entries) {
        const obtained = e.isAbsent ? null : D(e.obtained!).toFixed(2);
        const cur = await tx.mark.findUnique({ where: { assessmentId_studentId: { assessmentId: a.id, studentId: e.studentId } } });
        if (!cur) {
          await tx.mark.create({ data: { assessmentId: a.id, studentId: e.studentId, obtained, isAbsent: e.isAbsent, status: b.submit ? 'SUBMITTED' : 'DRAFT', enteredById: ctx.userId } });
          changed++;
        } else if ((cur.obtained?.toFixed(2) ?? null) !== obtained || cur.isAbsent !== e.isAbsent || (b.submit && cur.status === 'DRAFT')) {
          if (cur.status === 'VERIFIED') throw new DomainError('MARKS_LOCKED', 'Verified marks cannot be changed here; use a correction');
          await tx.mark.update({ where: { id: cur.id }, data: { obtained, isAbsent: e.isAbsent, status: b.submit ? 'SUBMITTED' : cur.status } });
          if ((cur.obtained?.toFixed(2) ?? null) !== obtained) await tx.markHistory.create({ data: { markId: cur.id, oldValue: cur.obtained, newValue: obtained, reason: e.reason ?? 'Marks entry edit', changedById: ctx.userId } });
          changed++;
        }
      }
      return { assessmentId: a.id, changed };
    });
    await this.audit.log(ctx, { action: b.submit ? 'MARKS_SUBMITTED' : 'MARKS_SAVED', module: 'results', recordId: r.assessmentId, newValues: { examScheduleId: b.examScheduleId, sectionId: b.sectionId, entries: b.entries.length, changed: r.changed } });
    return r;
  }

  async importMarks(ctx: AccessContext, file: Express.Multer.File, q: { examScheduleId: string; sectionId: string; component: 'THEORY' | 'PRACTICAL' }) {
    if (!file) throw new DomainError('NO_FILE', 'Upload a CSV or Excel file');
    const wb = new ExcelJS.Workbook();
    if (file.originalname.toLowerCase().endsWith('.csv')) {
      const { Readable } = await import('node:stream');
      await wb.csv.read(Readable.from(file.buffer.toString('utf8')));
    } else await wb.xlsx.load(file.buffer as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    const headers = (ws.getRow(1).values as unknown[]).map((v) => String(v ?? '').trim().toLowerCase());
    const iReg = headers.indexOf('registrationno');
    const iMarks = headers.indexOf('obtained');
    if (iReg < 0 || iMarks < 0) throw new DomainError('BAD_HEADERS', 'Columns required: registrationNo, obtained (use "A" for absent)');
    const regs: Array<{ reg: string; val: string }> = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const v = ws.getRow(r).values as unknown[];
      if (v[iReg]) regs.push({ reg: String(v[iReg]).trim(), val: String(v[iMarks] ?? '').trim() });
    }
    const students = await this.prisma.student.findMany({ where: { institutionId: ctx.institutionId, registrationNo: { in: regs.map((r) => r.reg) } }, select: { id: true, registrationNo: true } });
    const unknown = regs.filter((r) => !students.some((s) => s.registrationNo === r.reg)).map((r) => r.reg);
    if (unknown.length) throw new DomainError('UNKNOWN_STUDENTS', 'Unknown registration numbers', 422, unknown);
    return this.enterMarks(ctx, {
      examScheduleId: q.examScheduleId, sectionId: q.sectionId, component: q.component, submit: false,
      entries: regs.map((r) => ({ studentId: students.find((s) => s.registrationNo === r.reg)!.id, isAbsent: r.val.toUpperCase() === 'A', obtained: r.val.toUpperCase() === 'A' ? null : r.val })),
    } as never);
  }

  async verifyMarks(ctx: AccessContext, scheduleId: string, sectionId: string) {
    const sch = await this.prisma.examSchedule.findUnique({ where: { id: scheduleId }, include: { examination: true } });
    if (!sch || sch.examination.institutionId !== ctx.institutionId) throw notFound('Paper');
    this.access.assertCampus(ctx, sch.examination.campusId);
    const assessments = await this.prisma.assessment.findMany({ where: { examScheduleId: scheduleId, sectionId }, include: { marks: true } });
    if (!assessments.length) throw new DomainError('NO_MARKS', 'No marks entered for this section');
    const enrolled = await this.prisma.enrollment.count({ where: { sectionId, sessionId: sch.examination.sessionId, status: 'ACTIVE' } });
    for (const a of assessments) if (a.marks.length < enrolled) throw new DomainError('INCOMPLETE_MARKS', `${enrolled - a.marks.length} student(s) have no ${a.component.toLowerCase()} marks`);
    await this.prisma.$transaction([
      this.prisma.mark.updateMany({ where: { assessmentId: { in: assessments.map((a) => a.id) } }, data: { status: 'VERIFIED', verifiedById: ctx.userId } }),
      this.prisma.assessment.updateMany({ where: { id: { in: assessments.map((a) => a.id) } }, data: { isLocked: true } }),
    ]);
    await this.audit.log(ctx, { action: 'MARKS_VERIFIED', module: 'results', recordId: scheduleId, newValues: { sectionId } });
    return { verified: true };
  }

  /** Post-verification correction (exam controller). Recorded in mark history; results must be recomputed. */
  async correctMark(ctx: AccessContext, markId: string, b: { obtained: string | null; isAbsent: boolean; reason: string }) {
    const m = await this.prisma.mark.findUnique({ where: { id: markId }, include: { assessment: { include: { examSchedule: { include: { examination: true } } } } } });
    if (!m || m.assessment.examSchedule?.examination.institutionId !== ctx.institutionId) throw notFound('Mark');
    this.access.assertCampus(ctx, m.assessment.examSchedule!.examination.campusId);
    if (m.assessment.examSchedule!.examination.status === 'PUBLISHED') throw conflict('Unpublish results before correcting marks');
    if (b.obtained != null && D(b.obtained).gt(m.assessment.totalMarks)) throw new DomainError('INVALID_MARKS', 'Marks exceed the maximum');
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.markHistory.create({ data: { markId, oldValue: m.obtained, newValue: b.isAbsent ? null : b.obtained, reason: b.reason, changedById: ctx.userId } });
      return tx.mark.update({ where: { id: markId }, data: { obtained: b.isAbsent ? null : b.obtained, isAbsent: b.isAbsent } });
    });
    await this.audit.log(ctx, { action: 'MARKS_CORRECTED', module: 'results', recordId: markId, oldValues: { obtained: m.obtained }, newValues: b });
    return r;
  }

  markHistory(ctx: AccessContext, studentId: string, examId: string) {
    return this.prisma.markHistory.findMany({ where: { mark: { studentId, assessment: { examSchedule: { examinationId: examId, examination: { institutionId: ctx.institutionId } } } } }, orderBy: { createdAt: 'desc' } });
  }

  // ------------------------------------------------------------ results
  async computeResults(ctx: AccessContext, examId: string) {
    const exam = await this.get(ctx, examId);
    if (['APPROVED', 'PUBLISHED'].includes(exam.status)) throw conflict('Results are approved/published; move the exam back to VERIFIED to recompute');
    const maxSupp = Number(await this.settings.get(ctx.institutionId, 'exams.maxSupplementarySubjects'));
    const scale = exam.gradingScale;
    const rules = scale.rules.map((r) => ({ minPercent: r.minPercent, maxPercent: r.maxPercent, grade: r.grade, gradePoint: r.gradePoint, isPass: r.isPass }));
    const classIds = [...new Set(exam.schedules.map((s) => s.classId))];
    const enrollments = await this.prisma.enrollment.findMany({ where: { campusId: exam.campusId, sessionId: exam.sessionId, classId: { in: classIds }, status: 'ACTIVE' }, select: { id: true, studentId: true, classId: true, sectionId: true, startDate: true } });
    const marks = await this.prisma.mark.findMany({ where: { assessment: { examSchedule: { examinationId: examId } } }, include: { assessment: true } });
    const subjects = await this.prisma.subject.findMany({ where: { id: { in: exam.schedules.map((s) => s.subjectId) } } });
    const computed: Array<{ enrollment: (typeof enrollments)[number]; res: ReturnType<typeof computeResult>; att: string | null; items: Array<{ subjectId: string; total: Prisma.Decimal; obtained: Prisma.Decimal; absent: boolean; credit: Prisma.Decimal }> }> = [];
    for (const e of enrollments) {
      const papers = exam.schedules.filter((s) => s.classId === e.classId);
      const items = papers.map((p) => {
        const ms = marks.filter((m) => m.studentId === e.studentId && m.assessment.examScheduleId === p.id);
        const obtained = ms.reduce((a, m) => a.plus(m.obtained ?? 0), D(0));
        const absent = ms.length > 0 && ms.every((m) => m.isAbsent);
        return { subjectId: p.subjectId, total: p.totalMarks, passMarks: p.passMarks, obtained: obtained as never, absent: absent || ms.length === 0, credit: p.creditHours };
      });
      if (items.every((i) => i.absent)) continue;
      const res = computeResult(items.map((i) => ({ subjectId: i.subjectId, obtained: i.obtained, total: i.total, passMarks: i.passMarks, creditHours: i.credit, isAbsent: i.absent })), rules,
        { passPercentage: scale.passPercentage, roundingDecimals: scale.roundingDecimals, roundingMode: scale.roundingMode, maxSupplementarySubjects: exam.isSupplementary ? 0 : maxSupp });
      const att = await this.prisma.studentAttendance.findMany({ where: { studentId: e.studentId, session: { sectionId: e.sectionId, scope: 'DAILY', date: { gte: e.startDate, lte: exam.endDate } } }, select: { status: true } });
      computed.push({ enrollment: e, res, att: att.length ? attendanceSummary(att.map((a) => a.status)).percent.toFixed(2) : null, items: items as never });
    }
    // positions within each class (campus-wide)
    const positions = new Map<string, number>();
    for (const cid of classIds) {
      const ranked = rankPositions(computed.filter((c) => c.enrollment.classId === cid && c.res.status === 'PASS'), (c) => c.res.percentage);
      for (const r of ranked) positions.set(r.enrollment.studentId, r.position);
    }
    await this.prisma.tx(async (tx) => {
      await tx.result.deleteMany({ where: { examinationId: examId } });
      for (const c of computed) {
        const prior = await tx.result.findMany({ where: { studentId: c.enrollment.studentId, examination: { status: 'PUBLISHED', id: { not: examId } }, gpa: { not: null } }, include: { items: true } });
        const credits = c.items.reduce((a, i) => a.plus(i.credit), D(0));
        const cgpa = scale.type === 'GPA'
          ? computeCgpa([...prior.map((p) => ({ gpa: p.gpa!, creditHours: p.items.reduce((a, i) => a.plus(i.creditHours), D(0)) })), { gpa: c.res.gpa, creditHours: credits }])
          : null;
        await tx.result.create({
          data: {
            examinationId: examId, studentId: c.enrollment.studentId, enrollmentId: c.enrollment.id, totalMarks: c.res.totalMarks.toFixed(2), obtainedMarks: c.res.obtainedMarks.toFixed(2),
            percentage: c.res.percentage.toFixed(2), grade: c.res.grade, gpa: c.res.gpa.toFixed(2), cgpa: cgpa?.toFixed(2) ?? null, position: exam.showPosition ? positions.get(c.enrollment.studentId) ?? null : null,
            status: c.res.status, attendancePct: c.att, verificationCode: this.crypto.randomToken(12),
            remarks: c.res.status === 'PASS' ? (D(c.res.percentage).gte(80) ? 'Excellent performance' : 'Passed') : c.res.status === 'SUPPLEMENTARY' ? `Supplementary in ${c.res.failedSubjects.length} subject(s)` : 'Failed',
            items: {
              create: c.res.subjects.map((s, i) => ({
                subjectId: s.subjectId, subjectName: subjects.find((x) => x.id === s.subjectId)?.name ?? '', totalMarks: D(c.items[i].total).toFixed(2), obtainedMarks: D(c.items[i].obtained).toFixed(2),
                percentage: s.percentage.toFixed(2), grade: s.grade, gradePoint: s.gradePoint.toFixed(2), creditHours: D(c.items[i].credit).toFixed(1), isPass: s.isPass, isAbsent: c.items[i].absent,
              })),
            },
          },
        });
      }
    }, { retries: 1 });
    await this.audit.log(ctx, { action: 'RESULTS_COMPUTED', module: 'results', recordId: examId, newValues: { students: computed.length } });
    return { computed: computed.length, passed: computed.filter((c) => c.res.status === 'PASS').length, failed: computed.filter((c) => c.res.status === 'FAIL').length, supplementary: computed.filter((c) => c.res.status === 'SUPPLEMENTARY').length };
  }

  async publish(ctx: AccessContext, examId: string, note?: string) {
    const exam = await this.get(ctx, examId);
    if (exam.status !== 'APPROVED') throw new DomainError('NOT_APPROVED', 'Results must be approved before publication');
    await this.prisma.$transaction([
      this.prisma.examination.update({ where: { id: examId }, data: { status: 'PUBLISHED', publishedAt: new Date() } }),
      this.prisma.resultPublication.create({ data: { examinationId: examId, publishedById: ctx.userId, note } }),
    ]);
    await this.audit.log(ctx, { action: 'RESULT_PUBLISHED', module: 'results', recordId: examId });
    const results = await this.prisma.result.findMany({ where: { examinationId: examId }, select: { student: { select: { firstName: true, userId: true, guardians: { select: { guardian: { select: { userId: true } } } } } } } });
    for (const r of results) {
      for (const u of [r.student.userId, ...r.student.guardians.map((g) => g.guardian.userId)].filter(Boolean) as string[]) {
        await this.notify.toUser(ctx.institutionId, u, 'RESULT_PUBLISHED', { exam: exam.name, student: r.student.firstName }, { channels: ['IN_APP', 'SMS'], link: '/portal/results', fallbackTitle: 'Result published', fallbackBody: '{{exam}} result for {{student}} is now available on the portal.' });
      }
    }
    return { published: true, notifiedStudents: results.length };
  }

  async unpublish(ctx: AccessContext, examId: string, reason: string) {
    const exam = await this.get(ctx, examId);
    if (exam.status !== 'PUBLISHED') throw conflict('Results are not published');
    await this.prisma.$transaction([
      this.prisma.examination.update({ where: { id: examId }, data: { status: 'APPROVED' } }),
      this.prisma.resultPublication.updateMany({ where: { examinationId: examId, revokedAt: null }, data: { revokedAt: new Date(), note: reason } }),
    ]);
    await this.audit.log(ctx, { action: 'RESULT_UNPUBLISHED', module: 'results', recordId: examId, newValues: { reason } });
    return { published: false };
  }

  /** Results are private until published - students and parents only ever see PUBLISHED results. */
  private async canSeeResult(ctx: AccessContext, r: { studentId: string; examination: { status: ExamStatus; campusId: string } }) {
    await this.access.assertStudent(ctx, r.studentId);
    if ((ctx.scope === 'SELF' || ctx.scope === 'CHILDREN' || ctx.scope === 'OWN_CLASSES') && r.examination.status !== 'PUBLISHED') throw forbidden('Results have not been published yet');
  }

  async examResults(ctx: AccessContext, examId: string, sectionId?: string) {
    const exam = await this.get(ctx, examId);
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') throw forbidden();
    if (ctx.scope === 'OWN_CLASSES' && exam.status !== 'PUBLISHED') throw forbidden('Results have not been published yet');
    const sectionFilter = ctx.scope === 'OWN_CLASSES' ? { in: await this.access.teacherSectionIds(ctx) } : sectionId;
    const rows = await this.prisma.result.findMany({
      where: { examinationId: examId, ...(sectionFilter ? { student: { enrollments: { some: { sectionId: sectionFilter as never, status: 'ACTIVE' } } } } : {}) },
      include: { student: { select: { firstName: true, lastName: true, registrationNo: true } }, items: true },
      orderBy: [{ position: 'asc' }, { percentage: 'desc' }],
    });
    return rows;
  }

  async studentResults(ctx: AccessContext, studentId: string) {
    await this.access.assertStudent(ctx, studentId);
    const restricted = ctx.scope === 'SELF' || ctx.scope === 'CHILDREN';
    return this.prisma.result.findMany({
      where: { studentId, ...(restricted ? { examination: { status: 'PUBLISHED' } } : {}) },
      include: { examination: { select: { id: true, name: true, category: true, startDate: true, status: true } }, items: { orderBy: { subjectName: 'asc' } } },
      orderBy: { examination: { startDate: 'desc' } },
    });
  }

  async resultCard(ctx: AccessContext, resultId: string) {
    const r = await this.prisma.result.findUnique({
      where: { id: resultId },
      include: { examination: { include: { session: true } }, items: { orderBy: { subjectName: 'asc' } }, student: { include: { enrollments: { include: { class: true, section: true } } } } },
    });
    if (!r || r.examination.institutionId !== ctx.institutionId) throw notFound('Result');
    await this.canSeeResult(ctx, r);
    const brand = await this.exporter.branding(ctx.institutionId);
    const photo = await this.exporter.photo(r.student.photoFileId);
    const qr = await this.exporter.qr(`${env().NEXT_PUBLIC_WEBSITE_URL}/verify/result/${r.verificationCode}`);
    const enr = r.student.enrollments.find((e) => e.id === r.enrollmentId);
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      this.exporter.letterhead(doc, brand);
      doc.font('Helvetica-Bold').fontSize(14).fillColor(brand.primary).text('RESULT CARD', { align: 'center' });
      doc.font('Helvetica').fontSize(10).fillColor('#333').text(`${r.examination.name} · Session ${r.examination.session.name}`, { align: 'center' }).moveDown(0.6);
      const top = doc.y;
      if (photo) { try { doc.image(photo, doc.page.width - 116, top, { fit: [80, 96] }); } catch { /* ignore */ } }
      const info: Array<[string, string]> = [
        ['Student', `${r.student.firstName} ${r.student.lastName}`], ['Father', r.student.fatherName], ['Registration #', r.student.registrationNo],
        ['Class', enr ? `${enr.class.name} - ${enr.section.name}` : '-'], ['Roll #', enr?.rollNo ?? '-'],
      ];
      doc.fontSize(9.5);
      for (const [k, v] of info) { const y = doc.y; doc.font('Helvetica-Bold').fillColor('#111').text(k, 40, y, { width: 110 }); doc.font('Helvetica').text(v, 150, y, { width: 260 }); doc.moveDown(0.25); }
      doc.y = Math.max(doc.y, top + 100) + 6;
      const cols = [{ h: 'Subject', w: 170 }, { h: 'Total', w: 50 }, { h: 'Obtained', w: 60 }, { h: '%', w: 50 }, { h: 'Grade', w: 45 }, { h: 'GP', w: 40 }, { h: 'Remarks', w: 108 }];
      let y = doc.y;
      let x = 40;
      doc.rect(40, y, 523, 18).fill(brand.primary);
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(8.5);
      for (const c of cols) { doc.text(c.h, x + 4, y + 5, { width: c.w - 8 }); x += c.w; }
      y += 18;
      doc.font('Helvetica').fillColor('#111');
      r.items.forEach((it, i) => {
        if (i % 2) doc.rect(40, y, 523, 16).fill('#f4f6fa').fillColor('#111');
        x = 40;
        const vals = [it.subjectName, D(it.totalMarks).toFixed(0), it.isAbsent ? 'Abs' : D(it.obtainedMarks).toFixed(2), D(it.percentage).toFixed(2), it.grade, D(it.gradePoint).toFixed(2), it.isPass ? 'Pass' : 'Fail'];
        vals.forEach((v, ci) => { doc.fillColor(ci === 6 && !it.isPass ? '#b00020' : '#111').text(v, x + 4, y + 4, { width: cols[ci].w - 8 }); x += cols[ci].w; });
        y += 16;
      });
      doc.rect(40, y, 523, 0.5).fill('#999');
      y += 10;
      doc.fillColor('#111').font('Helvetica-Bold').fontSize(10);
      const summary: Array<[string, string]> = [
        ['Total', `${D(r.obtainedMarks).toFixed(2)} / ${D(r.totalMarks).toFixed(0)}`], ['Percentage', `${D(r.percentage).toFixed(2)}%`], ['Grade', r.grade],
        ...(r.gpa ? [['GPA', D(r.gpa).toFixed(2)] as [string, string]] : []), ...(r.cgpa ? [['CGPA', D(r.cgpa).toFixed(2)] as [string, string]] : []),
        ...(r.position ? [['Position', String(r.position)] as [string, string]] : []), ['Attendance', r.attendancePct ? `${D(r.attendancePct).toFixed(2)}%` : '-'], ['Result', r.status], ['Remarks', r.remarks ?? '-'],
      ];
      for (const [k, v] of summary) { doc.font('Helvetica-Bold').text(k, 40, y, { width: 110 }); doc.font('Helvetica').text(v, 150, y); y += 14; }
      doc.image(qr, doc.page.width - 130, y - 100, { width: 88 });
      doc.fontSize(7).text(`Verify: ${r.verificationCode}`, doc.page.width - 140, y - 8, { width: 110, align: 'center' });
      const sy = doc.page.height - 90;
      doc.moveTo(60, sy).lineTo(200, sy).stroke('#333').moveTo(390, sy).lineTo(530, sy).stroke('#333');
      doc.fontSize(8.5).text('Class Teacher', 60, sy + 4, { width: 140, align: 'center' }).text('Principal', 390, sy + 4, { width: 140, align: 'center' });
    });
    return this.exporter.pdfFile(pdf, `result-${r.student.registrationNo}`);
  }

  async transcript(ctx: AccessContext, studentId: string) {
    await this.access.assertStudent(ctx, studentId);
    const s = await this.prisma.student.findUniqueOrThrow({ where: { id: studentId } });
    const results = await this.prisma.result.findMany({ where: { studentId, examination: { status: 'PUBLISHED' } }, include: { examination: { include: { session: true } }, items: true }, orderBy: { examination: { startDate: 'asc' } } });
    const brand = await this.exporter.branding(ctx.institutionId);
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      this.exporter.letterhead(doc, brand);
      doc.font('Helvetica-Bold').fontSize(14).fillColor(brand.primary).text('ACADEMIC TRANSCRIPT', { align: 'center' }).moveDown(0.4);
      doc.font('Helvetica').fontSize(9.5).fillColor('#111').text(`${s.firstName} ${s.lastName} · Reg # ${s.registrationNo} · Father: ${s.fatherName}`, { align: 'center' }).moveDown();
      for (const r of results) {
        if (doc.y > doc.page.height - 160) doc.addPage();
        doc.font('Helvetica-Bold').fontSize(10).text(`${r.examination.name} (${r.examination.session.name})`);
        doc.font('Helvetica').fontSize(8.5);
        for (const it of r.items) doc.text(`${it.subjectName.padEnd(30)}  ${D(it.obtainedMarks).toFixed(2)}/${D(it.totalMarks).toFixed(0)}   ${it.grade}   GP ${D(it.gradePoint).toFixed(2)}   CH ${D(it.creditHours).toFixed(1)}`, { indent: 10 });
        doc.font('Helvetica-Bold').text(`Percentage ${D(r.percentage).toFixed(2)}% · Grade ${r.grade}${r.gpa ? ` · GPA ${D(r.gpa).toFixed(2)}` : ''}${r.cgpa ? ` · CGPA ${D(r.cgpa).toFixed(2)}` : ''} · ${r.status}`, { indent: 10 }).moveDown(0.6);
      }
      if (!results.length) doc.text('No published results.');
    });
    return this.exporter.pdfFile(pdf, `transcript-${s.registrationNo}`);
  }

  /** Public verification: minimum information only. */
  async verifyResult(code: string) {
    const r = await this.prisma.result.findUnique({ where: { verificationCode: code }, include: { examination: { select: { name: true, status: true } }, student: { select: { firstName: true, lastName: true, registrationNo: true } } } });
    if (!r || r.examination.status !== 'PUBLISHED') throw notFound('Result');
    return { valid: true, exam: r.examination.name, student: `${r.student.firstName} ${r.student.lastName.charAt(0)}.`, registrationNo: r.student.registrationNo, percentage: D(r.percentage).toFixed(2), grade: r.grade, status: r.status };
  }

  /** Public result portal: registration number + date of birth; published results only. */
  async publicLookup(institutionId: string, registrationNo: string, dateOfBirth: string, examinationId?: string) {
    const s = await this.prisma.student.findFirst({ where: { institutionId, registrationNo, dateOfBirth: dateOnly(dateOfBirth), deletedAt: null } });
    if (!s) throw notFound('No published result found for these details');
    const results = await this.prisma.result.findMany({
      where: { studentId: s.id, examination: { status: 'PUBLISHED', ...(examinationId ? { id: examinationId } : {}) } },
      include: { examination: { select: { name: true, startDate: true } }, items: { select: { subjectName: true, totalMarks: true, obtainedMarks: true, grade: true, isPass: true, isAbsent: true } } },
      orderBy: { examination: { startDate: 'desc' } }, take: 5,
    });
    if (!results.length) throw notFound('No published result found for these details');
    return { student: `${s.firstName} ${s.lastName}`, registrationNo: s.registrationNo, results: results.map((r) => ({ exam: r.examination.name, totalMarks: r.totalMarks, obtainedMarks: r.obtainedMarks, percentage: r.percentage, grade: r.grade, gpa: r.gpa, status: r.status, position: r.position, items: r.items, verificationCode: r.verificationCode })) };
  }

  async summary(ctx: AccessContext, examId: string) {
    const exam = await this.get(ctx, examId);
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') throw forbidden();
    const results = await this.prisma.result.findMany({ where: { examinationId: examId }, include: { items: true, student: { select: { firstName: true, lastName: true, registrationNo: true } } } });
    const grades: Record<string, number> = {};
    for (const r of results) grades[r.grade] = (grades[r.grade] ?? 0) + 1;
    const subj: Record<string, { name: string; total: number; sum: Prisma.Decimal; fails: number }> = {};
    for (const r of results) for (const it of r.items) {
      subj[it.subjectId] ??= { name: it.subjectName, total: 0, sum: D(0) as never, fails: 0 };
      subj[it.subjectId].total++;
      subj[it.subjectId].sum = D(subj[it.subjectId].sum).plus(it.percentage) as never;
      if (!it.isPass) subj[it.subjectId].fails++;
    }
    const passed = results.filter((r) => r.status === 'PASS').length;
    return {
      exam: { id: exam.id, name: exam.name, status: exam.status }, students: results.length, passed, failed: results.length - passed,
      passRatio: results.length ? ((passed / results.length) * 100).toFixed(2) : '0.00',
      gradeDistribution: grades,
      gpaDistribution: Object.entries(results.reduce<Record<string, number>>((a, r) => { const k = r.gpa ? D(r.gpa).toFixed(1) : 'n/a'; a[k] = (a[k] ?? 0) + 1; return a; }, {})).map(([gpa, count]) => ({ gpa, count })).sort((a, b) => a.gpa.localeCompare(b.gpa)),
      subjects: Object.entries(subj).map(([id, s]) => ({ subjectId: id, name: s.name, students: s.total, average: D(s.sum).div(Math.max(1, s.total)).toFixed(2), failed: s.fails })),
      topTen: results.filter((r) => r.position != null).sort((a, b) => a.position! - b.position!).slice(0, 10).map((r) => ({ position: r.position, name: `${r.student.firstName} ${r.student.lastName}`, registrationNo: r.student.registrationNo, percentage: r.percentage })),
      failedSubjects: results.filter((r) => r.status !== 'PASS').map((r) => ({ name: `${r.student.firstName} ${r.student.lastName}`, registrationNo: r.student.registrationNo, subjects: r.items.filter((i) => !i.isPass).map((i) => i.subjectName) })),
    };
  }

  // ------------------------------------------------------------ slips / seating / date sheet
  async rollNumberSlips(ctx: AccessContext, examId: string, sectionId: string) {
    const exam = await this.get(ctx, examId);
    await this.access.assertSection(ctx, sectionId);
    const section = await this.prisma.section.findUniqueOrThrow({ where: { id: sectionId }, include: { class: true } });
    const papers = exam.schedules.filter((s) => s.classId === section.classId);
    const enr = await this.prisma.enrollment.findMany({
      where: { sectionId, sessionId: exam.sessionId, status: 'ACTIVE', ...(ctx.scope === 'SELF' ? { studentId: ctx.studentId! } : ctx.scope === 'CHILDREN' ? { studentId: { in: ctx.childStudentIds } } : {}) },
      orderBy: { rollNo: 'asc' }, include: { student: true },
    });
    const seats = await this.prisma.seatingPlan.findMany({ where: { examScheduleId: { in: papers.map((p) => p.id) }, studentId: { in: enr.map((e) => e.studentId) } } });
    const rooms = await this.prisma.classroom.findMany({ where: { id: { in: seats.map((s) => s.classroomId) } } });
    const brand = await this.exporter.branding(ctx.institutionId);
    const pdf = await this.exporter.pdfToBuffer(async (doc) => {
      for (const [i, e] of enr.entries()) {
        if (i > 0) doc.addPage();
        this.exporter.letterhead(doc, brand);
        doc.font('Helvetica-Bold').fontSize(13).fillColor('#111').text(`ROLL NUMBER SLIP — ${exam.name}`, { align: 'center' }).moveDown(0.5);
        const photo = await this.exporter.photo(e.student.photoFileId);
        if (photo) { try { doc.image(photo, doc.page.width - 120, doc.y, { fit: [70, 84] }); } catch { /* ignore */ } }
        doc.fontSize(10).font('Helvetica');
        for (const [k, v] of [['Name', `${e.student.firstName} ${e.student.lastName}`], ['Father', e.student.fatherName], ['Registration #', e.student.registrationNo], ['Roll #', e.rollNo ?? '-'], ['Class', `${section.class.name} ${section.name}`]]) {
          const y = doc.y; doc.font('Helvetica-Bold').text(k, 50, y, { width: 110 }); doc.font('Helvetica').text(v, 160, y); doc.moveDown(0.25);
        }
        doc.moveDown();
        doc.font('Helvetica-Bold').text('Date', 50, doc.y, { continued: false });
        let y = doc.y;
        doc.rect(50, y, 495, 16).fill(brand.primary).fillColor('#fff').fontSize(8.5).text('Date', 54, y + 4).text('Time', 140, y + 4).text('Subject', 230, y + 4).text('Room / Seat', 420, y + 4);
        y += 18;
        doc.fillColor('#111').font('Helvetica');
        for (const p of papers) {
          const seat = seats.find((s) => s.examScheduleId === p.id && s.studentId === e.studentId);
          doc.text(ymd(p.examDate), 54, y).text(`${p.startTime}-${p.endTime}`, 140, y).text(p.subjectName ?? '', 230, y).text(seat ? `${rooms.find((r) => r.id === seat.classroomId)?.code ?? ''} / ${seat.seatNo}` : (p.roomCode ?? '-'), 420, y);
          y += 14;
        }
        doc.fontSize(8).fillColor('#555').text('Bring this slip and your student ID card to every paper. Mobile phones are not allowed in the examination hall.', 50, y + 20, { width: 495 });
      }
      if (!enr.length) doc.text('No students.');
    });
    return this.exporter.pdfFile(pdf, `roll-slips-${section.class.name}-${section.name}`);
  }

  /** Allocates seats for a paper across rooms by capacity, alternating classes when rooms are shared. */
  async generateSeating(ctx: AccessContext, scheduleId: string, roomIds: string[]) {
    const sch = await this.prisma.examSchedule.findUnique({ where: { id: scheduleId }, include: { examination: true } });
    if (!sch || sch.examination.institutionId !== ctx.institutionId) throw notFound('Paper');
    this.access.assertCampus(ctx, sch.examination.campusId);
    const rooms = await this.prisma.classroom.findMany({ where: { id: { in: roomIds }, campusId: sch.examination.campusId }, orderBy: { code: 'asc' } });
    const students = await this.prisma.enrollment.findMany({ where: { classId: sch.classId, campusId: sch.examination.campusId, sessionId: sch.examination.sessionId, status: 'ACTIVE' }, orderBy: [{ sectionId: 'asc' }, { rollNo: 'asc' }], select: { studentId: true } });
    const capacity = rooms.reduce((a, r) => a + r.capacity, 0);
    if (capacity < students.length) throw new DomainError('INSUFFICIENT_CAPACITY', `Rooms seat ${capacity} but ${students.length} students sit this paper`);
    const plan: Array<{ examScheduleId: string; classroomId: string; studentId: string; seatNo: string }> = [];
    let idx = 0;
    for (const r of rooms) for (let seat = 1; seat <= r.capacity && idx < students.length; seat++) plan.push({ examScheduleId: scheduleId, classroomId: r.id, studentId: students[idx++].studentId, seatNo: String(seat).padStart(3, '0') });
    await this.prisma.$transaction([this.prisma.seatingPlan.deleteMany({ where: { examScheduleId: scheduleId } }), this.prisma.seatingPlan.createMany({ data: plan })]);
    return { seated: plan.length, rooms: rooms.map((r) => ({ code: r.code, used: plan.filter((p) => p.classroomId === r.id).length, capacity: r.capacity })) };
  }

  async assignInvigilator(ctx: AccessContext, scheduleId: string, b: { classroomId: string; employeeId: string }) {
    const sch = await this.prisma.examSchedule.findUnique({ where: { id: scheduleId }, include: { examination: true } });
    if (!sch || sch.examination.institutionId !== ctx.institutionId) throw notFound('Paper');
    const clash = await this.prisma.invigilationDuty.findFirst({ where: { employeeId: b.employeeId, examSchedule: { examDate: sch.examDate, startTime: { lt: sch.endTime }, endTime: { gt: sch.startTime } } } });
    if (clash) throw conflict('This invigilator already has a duty at that time');
    return this.prisma.invigilationDuty.create({ data: { examScheduleId: scheduleId, ...b } });
  }

  async dateSheetPdf(ctx: AccessContext, examId: string) {
    const exam = await this.get(ctx, examId);
    const rows = exam.schedules.map((s) => ({ date: ymd(s.examDate), time: `${s.startTime}-${s.endTime}`, class: s.className, subject: s.subjectName, total: D(s.totalMarks).toFixed(0), room: s.roomCode ?? '' }));
    return this.exporter.export('pdf', `Date Sheet - ${exam.name}`, [{ key: 'date', header: 'Date' }, { key: 'time', header: 'Time' }, { key: 'class', header: 'Class' }, { key: 'subject', header: 'Subject', width: 20 }, { key: 'total', header: 'Marks', align: 'right' }, { key: 'room', header: 'Room' }], rows, ctx.institutionId);
  }

  // ------------------------------------------------------------ rechecking
  async applyRecheck(ctx: AccessContext, resultItemId: string, reason: string) {
    const it = await this.prisma.resultItem.findUnique({ where: { id: resultItemId }, include: { result: { include: { examination: true } } } });
    if (!it) throw notFound('Result');
    await this.canSeeResult(ctx, it.result);
    if (it.result.examination.status !== 'PUBLISHED') throw new DomainError('NOT_PUBLISHED', 'Rechecking is available only for published results');
    const existing = await this.prisma.recheckingApplication.count({ where: { resultItemId, status: 'PENDING' } });
    if (existing) throw conflict('A rechecking request for this subject is already pending');
    return this.prisma.recheckingApplication.create({ data: { resultItemId, reason } });
  }

  rechecks(ctx: AccessContext) {
    return this.prisma.recheckingApplication.findMany({
      where: { resultItem: { result: { examination: { institutionId: ctx.institutionId, ...(this.access.campusWhere(ctx) as object) } } } },
      include: { resultItem: { include: { result: { include: { student: { select: { firstName: true, lastName: true, registrationNo: true } }, examination: { select: { name: true } } } } } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async decideRecheck(ctx: AccessContext, id: string, b: { approve: boolean; outcome: string }) {
    const r = await this.prisma.recheckingApplication.update({ where: { id }, data: { status: b.approve ? 'APPROVED' : 'REJECTED', outcome: b.outcome } });
    await this.audit.log(ctx, { action: 'RECHECK_DECISION', module: 'results', recordId: id, newValues: b });
    return r;
  }
}
