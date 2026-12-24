import { Body, Controller, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AdmissionStatus, Prisma } from '@prisma/client';
import * as argon2 from 'argon2';
import { z } from 'zod';
import {
  admissionApplySchema, admissionCycleSchema, admissionDecisionSchema, admissionEnrollSchema, admissionScoresSchema, admissionStatusQuerySchema, D, isoDateTime,
  meritScore, paginationQuery, uuid,
} from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { ClientInfo, ClientMeta, CurrentUser, Permissions, Public } from '../../common/auth.decorators';
import { AuditService, SequenceService, SettingsService } from '../../common/platform.services';
import { CryptoService } from '../../common/crypto.service';
import { NotifyService } from '../../common/messaging.service';
import { ExportService } from '../../common/export.service';
import { conflict, dateOnly, DomainError, notFound, paged, todayPk, ymd, ZodPipe } from '../../common/http';
import { StudentsModule } from '../students/students.module';
import { StudentsService } from '../students/students.service';
import { PublicSiteService, WebsiteModule } from '../website/website.module';
import { hashPassword } from '../auth/auth.service';

/** Allowed workflow transitions. ENROLLED is reached only through the enroll action. */
const TRANSITIONS: Record<AdmissionStatus, AdmissionStatus[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'REJECTED'],
  UNDER_REVIEW: ['TEST_SCHEDULED', 'INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED'],
  TEST_SCHEDULED: ['INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED'],
  INTERVIEW_SCHEDULED: ['SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED'],
  SHORTLISTED: ['APPROVED', 'WAITING_LIST', 'REJECTED'],
  WAITING_LIST: ['SHORTLISTED', 'APPROVED', 'REJECTED'],
  APPROVED: ['REJECTED'],
  REJECTED: ['UNDER_REVIEW'],
  ENROLLED: [],
};

function ageOn(dob: Date, on: Date) {
  let age = on.getUTCFullYear() - dob.getUTCFullYear();
  const m = on.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && on.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

@Injectable()
export class AdmissionsService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private audit: AuditService,
    private seq: SequenceService,
    private settings: SettingsService,
    private crypto: CryptoService,
    private notify: NotifyService,
    private exporter: ExportService,
    private students: StudentsService,
    private site: PublicSiteService,
  ) {}

  // ---------------------------------------------------------------- public
  async openCycles() {
    const institutionId = await this.site.institutionId();
    const today = todayPk();
    const cycles = await this.prisma.admissionCycle.findMany({ where: { institutionId, isOpen: true, openDate: { lte: today }, deadline: { gte: today } }, orderBy: { deadline: 'asc' } });
    const [classes, campuses, programs] = await Promise.all([
      this.prisma.class.findMany({ where: { id: { in: cycles.map((c) => c.classId) } }, select: { id: true, name: true } }),
      this.prisma.campus.findMany({ where: { id: { in: cycles.map((c) => c.campusId) } }, select: { id: true, name: true } }),
      this.prisma.program.findMany({ where: { id: { in: cycles.map((c) => c.programId).filter(Boolean) as string[] } }, select: { id: true, name: true } }),
    ]);
    const n = (xs: Array<{ id: string; name: string }>, id?: string | null) => xs.find((x) => x.id === id)?.name ?? null;
    return cycles.map((c) => ({
      id: c.id, title: c.title, deadline: c.deadline, openDate: c.openDate, applicationFee: c.applicationFee, eligibility: c.eligibility, requiresTest: c.requiresTest, requiresInterview: c.requiresInterview,
      customFields: c.customFields, className: n(classes, c.classId), campusName: n(campuses, c.campusId), programName: n(programs, c.programId),
    }));
  }

  async apply(b: z.infer<typeof admissionApplySchema>, meta: ClientMeta) {
    const institutionId = await this.site.institutionId();
    const today = todayPk();
    const cycle = await this.prisma.admissionCycle.findFirst({ where: { id: b.cycleId, institutionId } });
    if (!cycle || !cycle.isOpen) throw new DomainError('ADMISSION_CLOSED', 'Admissions are not open for this class');
    if (today < cycle.openDate) throw new DomainError('ADMISSION_NOT_OPEN', `Admissions open on ${ymd(cycle.openDate)}`);
    if (today > cycle.deadline) throw new DomainError('DEADLINE_PASSED', `The deadline (${ymd(cycle.deadline)}) has passed`);
    const elig = (cycle.eligibility ?? {}) as { minAgeYears?: number; maxAgeYears?: number; minPreviousPercent?: number; ageOnDate?: string };
    const dob = dateOnly(b.dateOfBirth);
    const age = ageOn(dob, elig.ageOnDate ? dateOnly(elig.ageOnDate) : today);
    const errors: string[] = [];
    if (elig.minAgeYears != null && age < elig.minAgeYears) errors.push(`Minimum age is ${elig.minAgeYears} years`);
    if (elig.maxAgeYears != null && age > elig.maxAgeYears) errors.push(`Maximum age is ${elig.maxAgeYears} years`);
    if (elig.minPreviousPercent != null && (b.previousPercentage == null || Number(b.previousPercentage) < elig.minPreviousPercent)) errors.push(`At least ${elig.minPreviousPercent}% marks in the previous class are required`);
    if (errors.length) throw new DomainError('NOT_ELIGIBLE', 'The applicant does not meet the eligibility criteria', 422, errors);
    const bFormHash = this.crypto.blindIndex(b.bForm, 'cnic');
    if (bFormHash) {
      const dup = await this.prisma.admissionApplication.findUnique({ where: { cycleId_bFormHash: { cycleId: cycle.id, bFormHash } } });
      if (dup) throw conflict(`An application with this B-Form already exists (${dup.applicationNo})`);
    }
    const pin = this.crypto.randomDigits(6);
    const app = await this.prisma.tx(async (tx) => {
      const pattern = String(await this.settings.get(institutionId, 'numbering.applicationNo'));
      const applicationNo = await this.seq.format(tx, institutionId, 'application', pattern);
      const a = await tx.admissionApplication.create({
        data: {
          institutionId, cycleId: cycle.id, applicationNo, trackingPinHash: await hashPassword(pin), status: 'SUBMITTED', source: 'ONLINE', submittedAt: new Date(),
          firstName: b.firstName, lastName: b.lastName, fatherName: b.fatherName, motherName: b.motherName, gender: b.gender, dateOfBirth: dob, bFormEnc: this.crypto.encrypt(b.bForm), bFormHash,
          nationality: b.nationality, religion: b.religion, bloodGroup: b.bloodGroup, email: b.email, phone: b.phone, address: b.address, guardianName: b.guardianName,
          guardianRelation: b.guardianRelation, guardianPhone: b.guardianPhone, guardianCnicEnc: this.crypto.encrypt(b.guardianCnic), guardianCnicHash: this.crypto.blindIndex(b.guardianCnic, 'cnic'),
          guardianEmail: b.guardianEmail, guardianOccupation: b.guardianOccupation, previousInstitution: b.previousInstitution, previousPercentage: b.previousPercentage ?? null,
          needsTransport: b.needsTransport, needsHostel: b.needsHostel, customFields: (b.customFields ?? undefined) as Prisma.InputJsonValue | undefined,
          history: { create: { toStatus: 'SUBMITTED', note: `Online application from ${meta.ip ?? 'unknown IP'}` } },
        },
      });
      if (b.guardianEmail || b.email) {
        await tx.message.create({ data: {
          institutionId, channel: 'EMAIL', recipient: (b.guardianEmail ?? b.email)!, subject: `Application ${applicationNo} received`,
          body: `<p>Dear ${b.guardianName},</p><p>We have received the admission application for <b>${b.firstName} ${b.lastName}</b>.</p><p>Application number: <b>${applicationNo}</b></p><p>Use your application number and the PIN shown after submission to track its status on our website.</p>`,
          templateCode: 'ADMISSION_RECEIVED',
        } });
      }
      await tx.message.create({ data: { institutionId, channel: 'SMS', recipient: b.guardianPhone, body: `Application ${applicationNo} for ${b.firstName} received. Track status online with your PIN.`, templateCode: 'ADMISSION_RECEIVED' } });
      return a;
    });
    await this.audit.log({ userId: null as never, institutionId }, { action: 'ADMISSION_APPLY', module: 'admissions', recordId: app.id, ip: meta.ip, newValues: { applicationNo: app.applicationNo } });
    return { applicationNo: app.applicationNo, trackingPin: pin, status: app.status, message: 'Save your application number and PIN. The PIN is shown only once.' };
  }

  async publicStatus(applicationNo: string, pin: string) {
    const a = await this.prisma.admissionApplication.findUnique({
      where: { applicationNo },
      include: { cycle: { select: { title: true } }, interviews: { orderBy: { scheduledAt: 'desc' }, take: 1, select: { scheduledAt: true } }, meritEntries: { where: { meritList: { isPublished: true } }, select: { rank: true, category: true } } },
    });
    const ok = a ? await argon2.verify(a.trackingPinHash, pin).catch(() => false) : false;
    if (!a || !ok) throw new DomainError('NOT_FOUND', 'No application matches this number and PIN', 404);
    const tests = await this.prisma.admissionTest.findMany({ where: { cycleId: a.cycleId, testDate: { gte: new Date() } }, orderBy: { testDate: 'asc' }, take: 1 });
    return {
      applicationNo: a.applicationNo, applicant: `${a.firstName} ${a.lastName}`, cycle: a.cycle.title, status: a.status, submittedAt: a.submittedAt,
      test: a.status === 'TEST_SCHEDULED' && tests[0] ? { date: tests[0].testDate, venue: tests[0].venue } : null,
      interview: a.status === 'INTERVIEW_SCHEDULED' ? a.interviews[0]?.scheduledAt ?? null : null,
      merit: a.meritEntries[0] ?? null,
    };
  }

  // ---------------------------------------------------------------- staff
  async cycles(ctx: AccessContext) {
    return this.prisma.admissionCycle.findMany({
      where: { institutionId: ctx.institutionId, ...this.access.campusWhere(ctx) }, orderBy: { openDate: 'desc' },
      include: { _count: { select: { applications: true } } },
    });
  }

  async saveCycle(ctx: AccessContext, b: z.infer<typeof admissionCycleSchema>, id?: string) {
    this.access.assertCampus(ctx, b.campusId);
    if (b.deadline < b.openDate) throw new DomainError('INVALID_DATES', 'Deadline must be after the opening date');
    const data = { ...b, openDate: dateOnly(b.openDate), deadline: dateOnly(b.deadline), eligibility: (b.eligibility ?? Prisma.JsonNull) as never, meritWeights: (b.meritWeights ?? Prisma.JsonNull) as never };
    const r = id
      ? await this.prisma.admissionCycle.update({ where: { id, institutionId: ctx.institutionId } as never, data })
      : await this.prisma.admissionCycle.create({ data: { ...data, institutionId: ctx.institutionId } });
    await this.audit.log(ctx, { action: id ? 'UPDATE' : 'CREATE', module: 'admissions', recordId: r.id, newValues: b });
    return r;
  }

  private async scopedApp(ctx: AccessContext, id: string) {
    const a = await this.prisma.admissionApplication.findFirst({ where: { id, institutionId: ctx.institutionId }, include: { cycle: true } });
    if (!a) throw notFound('Application');
    this.access.assertCampus(ctx, a.cycle.campusId);
    return a;
  }

  async list(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { cycleId?: string; status?: AdmissionStatus }) {
    const where: Prisma.AdmissionApplicationWhereInput = {
      institutionId: ctx.institutionId,
      cycle: this.access.campusWhere(ctx) as Prisma.AdmissionCycleWhereInput,
      ...(q.cycleId ? { cycleId: q.cycleId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.search ? { OR: [{ applicationNo: { contains: q.search, mode: 'insensitive' } }, { firstName: { contains: q.search, mode: 'insensitive' } }, { lastName: { contains: q.search, mode: 'insensitive' } }, { guardianPhone: { contains: q.search } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.admissionApplication.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        select: { id: true, applicationNo: true, firstName: true, lastName: true, fatherName: true, gender: true, dateOfBirth: true, guardianPhone: true, status: true, previousPercentage: true, testMarks: true, interviewScore: true, meritScore: true, submittedAt: true, studentId: true, cycle: { select: { title: true } } },
      }),
      this.prisma.admissionApplication.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async get(ctx: AccessContext, id: string) {
    const a = await this.scopedApp(ctx, id);
    const full = await this.prisma.admissionApplication.findUniqueOrThrow({ where: { id }, include: { documents: true, interviews: true, history: { orderBy: { createdAt: 'asc' } }, cycle: true } });
    return { ...full, trackingPinHash: undefined, bFormEnc: undefined, bFormHash: undefined, guardianCnicEnc: undefined, guardianCnicHash: undefined, bForm: this.crypto.decrypt(a.bFormEnc), guardianCnic: this.crypto.decrypt(a.guardianCnicEnc) };
  }

  /** Staff-entered (walk-in) application. */
  async manual(ctx: AccessContext, b: z.infer<typeof admissionApplySchema>) {
    const cycle = await this.prisma.admissionCycle.findFirst({ where: { id: b.cycleId, institutionId: ctx.institutionId } });
    if (!cycle) throw notFound('Admission cycle');
    this.access.assertCampus(ctx, cycle.campusId);
    const r = await this.apply(b, { ip: null, userAgent: 'manual' });
    const app = await this.prisma.admissionApplication.update({ where: { applicationNo: r.applicationNo }, data: { source: 'MANUAL' } });
    await this.audit.log(ctx, { action: 'ADMISSION_MANUAL', module: 'admissions', recordId: app.id });
    return { ...r, id: app.id };
  }

  async decide(ctx: AccessContext, id: string, b: z.infer<typeof admissionDecisionSchema>) {
    const a = await this.scopedApp(ctx, id);
    if (!TRANSITIONS[a.status].includes(b.status)) throw new DomainError('INVALID_TRANSITION', `Cannot change status from ${a.status} to ${b.status}`);
    if (['APPROVED', 'REJECTED'].includes(b.status)) {
      const perm = b.status === 'APPROVED' ? 'admissions:approve' : 'admissions:reject';
      this.access.require(ctx, perm);
    }
    const r = await this.prisma.$transaction(async (tx) => {
      const u = await tx.admissionApplication.update({ where: { id }, data: { status: b.status, reviewNotes: b.note ?? a.reviewNotes, ...(['APPROVED', 'REJECTED'].includes(b.status) ? { decidedAt: new Date(), decidedById: ctx.userId } : {}) } });
      await tx.admissionStatusHistory.create({ data: { applicationId: id, fromStatus: a.status, toStatus: b.status, note: b.note, changedById: ctx.userId } });
      await tx.message.create({ data: { institutionId: ctx.institutionId, channel: 'SMS', recipient: a.guardianPhone, body: `Application ${a.applicationNo}: status updated to ${b.status.replace('_', ' ').toLowerCase()}.`, templateCode: 'ADMISSION_STATUS' } });
      return u;
    });
    await this.audit.log(ctx, { action: `ADMISSION_${b.status}`, module: 'admissions', recordId: id, oldValues: { status: a.status }, newValues: b });
    return r;
  }

  async scores(ctx: AccessContext, id: string, b: z.infer<typeof admissionScoresSchema>) {
    await this.scopedApp(ctx, id);
    const r = await this.prisma.admissionApplication.update({ where: { id }, data: { testMarks: b.testMarks ?? undefined, interviewScore: b.interviewScore ?? undefined } });
    await this.audit.log(ctx, { action: 'ADMISSION_SCORES', module: 'admissions', recordId: id, newValues: b });
    return r;
  }

  async scheduleTest(ctx: AccessContext, cycleId: string, b: { title: string; testDate: string; venue?: string; totalMarks: string; applicationIds: string[] }) {
    const cycle = await this.prisma.admissionCycle.findFirst({ where: { id: cycleId, institutionId: ctx.institutionId } });
    if (!cycle) throw notFound('Admission cycle');
    this.access.assertCampus(ctx, cycle.campusId);
    return this.prisma.$transaction(async (tx) => {
      const test = await tx.admissionTest.create({ data: { cycleId, title: b.title, testDate: new Date(b.testDate), venue: b.venue, totalMarks: b.totalMarks } });
      const apps = await tx.admissionApplication.findMany({ where: { id: { in: b.applicationIds }, cycleId, status: { in: ['SUBMITTED', 'UNDER_REVIEW'] } } });
      for (const a of apps) {
        await tx.admissionApplication.update({ where: { id: a.id }, data: { status: 'TEST_SCHEDULED' } });
        await tx.admissionStatusHistory.create({ data: { applicationId: a.id, fromStatus: a.status, toStatus: 'TEST_SCHEDULED', note: `${b.title} on ${b.testDate}`, changedById: ctx.userId } });
        await tx.message.create({ data: { institutionId: ctx.institutionId, channel: 'SMS', recipient: a.guardianPhone, body: `Admission test for ${a.firstName} (${a.applicationNo}): ${new Date(b.testDate).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}${b.venue ? ' at ' + b.venue : ''}.`, templateCode: 'ADMISSION_TEST' } });
      }
      return { test, scheduled: apps.length };
    });
  }

  async scheduleInterview(ctx: AccessContext, id: string, b: { scheduledAt: string; panel?: string }) {
    const a = await this.scopedApp(ctx, id);
    if (!TRANSITIONS[a.status].includes('INTERVIEW_SCHEDULED') && a.status !== 'INTERVIEW_SCHEDULED') throw new DomainError('INVALID_TRANSITION', `Cannot schedule an interview from ${a.status}`);
    return this.prisma.$transaction(async (tx) => {
      const i = await tx.interview.create({ data: { applicationId: id, scheduledAt: new Date(b.scheduledAt), panel: b.panel } });
      if (a.status !== 'INTERVIEW_SCHEDULED') {
        await tx.admissionApplication.update({ where: { id }, data: { status: 'INTERVIEW_SCHEDULED' } });
        await tx.admissionStatusHistory.create({ data: { applicationId: id, fromStatus: a.status, toStatus: 'INTERVIEW_SCHEDULED', changedById: ctx.userId } });
      }
      return i;
    });
  }

  async evaluateInterview(ctx: AccessContext, interviewId: string, b: { score: string; remarks?: string }) {
    const i = await this.prisma.interview.findUnique({ where: { id: interviewId } });
    if (!i) throw notFound('Interview');
    await this.scopedApp(ctx, i.applicationId);
    return this.prisma.$transaction(async (tx) => {
      await tx.interview.update({ where: { id: interviewId }, data: { score: b.score, remarks: b.remarks, evaluatedAt: new Date() } });
      return tx.admissionApplication.update({ where: { id: i.applicationId }, data: { interviewScore: b.score } });
    });
  }

  /** Ranks eligible applicants by weighted merit; top `seats` are SHORTLISTED, the rest WAITING_LIST. */
  async generateMerit(ctx: AccessContext, cycleId: string, b: { title: string; publish: boolean }) {
    const cycle = await this.prisma.admissionCycle.findFirst({ where: { id: cycleId, institutionId: ctx.institutionId } });
    if (!cycle) throw notFound('Admission cycle');
    this.access.assertCampus(ctx, cycle.campusId);
    const weights = (cycle.meritWeights ?? { previous: 100, test: 0, interview: 0 }) as { previous: number; test: number; interview: number };
    const tests = await this.prisma.admissionTest.findMany({ where: { cycleId } });
    const testTotal = tests.length ? D(tests[tests.length - 1].totalMarks) : D(100);
    const apps = await this.prisma.admissionApplication.findMany({ where: { cycleId, status: { in: ['UNDER_REVIEW', 'TEST_SCHEDULED', 'INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST'] } } });
    const scored = apps.map((a) => ({
      a,
      score: meritScore({
        previous: a.previousPercentage ?? 0,
        test: a.testMarks != null ? D(a.testMarks).div(testTotal).mul(100) : 0,
        interview: a.interviewScore ?? 0,
      }, weights),
    })).sort((x, y) => y.score.cmp(x.score) || x.a.dateOfBirth.getTime() - y.a.dateOfBirth.getTime() || x.a.applicationNo.localeCompare(y.a.applicationNo));
    const list = await this.prisma.$transaction(async (tx) => {
      const ml = await tx.meritList.create({ data: { cycleId, title: b.title, isPublished: b.publish, generatedById: ctx.userId } });
      for (const [i, s] of scored.entries()) {
        const category = i < cycle.seats ? 'SELECTED' : 'WAITING';
        const status: AdmissionStatus = category === 'SELECTED' ? 'SHORTLISTED' : 'WAITING_LIST';
        await tx.meritListEntry.create({ data: { meritListId: ml.id, applicationId: s.a.id, rank: i + 1, score: s.score.toFixed(3), category } });
        await tx.admissionApplication.update({ where: { id: s.a.id }, data: { meritScore: s.score.toFixed(3), status } });
        if (s.a.status !== status) await tx.admissionStatusHistory.create({ data: { applicationId: s.a.id, fromStatus: s.a.status, toStatus: status, note: `Merit rank ${i + 1}`, changedById: ctx.userId } });
      }
      return ml;
    });
    await this.audit.log(ctx, { action: 'MERIT_LIST', module: 'admissions', recordId: list.id, newValues: { cycleId, count: scored.length, seats: cycle.seats } });
    return { meritListId: list.id, ranked: scored.length, selected: Math.min(cycle.seats, scored.length), waiting: Math.max(0, scored.length - cycle.seats) };
  }

  async meritLists(ctx: AccessContext, cycleId: string) {
    const cycle = await this.prisma.admissionCycle.findFirst({ where: { id: cycleId, institutionId: ctx.institutionId } });
    if (!cycle) throw notFound('Admission cycle');
    this.access.assertCampus(ctx, cycle.campusId);
    return this.prisma.meritList.findMany({ where: { cycleId }, orderBy: { createdAt: 'desc' }, include: { _count: { select: { entries: true } } } });
  }

  meritList(ctx: AccessContext, id: string) {
    return this.prisma.meritList.findFirst({
      where: { id, cycle: { institutionId: ctx.institutionId } },
      include: { entries: { orderBy: { rank: 'asc' }, include: { application: { select: { applicationNo: true, firstName: true, lastName: true, fatherName: true, status: true } } } } },
    });
  }

  /**
   * Converts an APPROVED application into a registered student - atomically.
   * The application row is locked FOR UPDATE and admission_applications.student_id
   * is UNIQUE, so concurrent or repeated requests can never create two students.
   */
  async enroll(ctx: AccessContext, id: string, b: z.infer<typeof admissionEnrollSchema>) {
    const app0 = await this.scopedApp(ctx, id);
    const result = await this.prisma.tx(async (tx) => {
      await tx.$queryRaw`SELECT id FROM admission_applications WHERE id = ${id}::uuid FOR UPDATE`;
      const a = await tx.admissionApplication.findUniqueOrThrow({ where: { id }, include: { cycle: true } });
      if (a.studentId || a.status === 'ENROLLED') throw conflict('This application has already been converted to a student');
      if (a.status !== 'APPROVED') throw new DomainError('NOT_APPROVED', 'Only approved applications can be enrolled');
      const created = await this.students.createInTx(tx, ctx, {
        campusId: a.cycle.campusId, sessionId: a.cycle.sessionId, classId: a.cycle.classId, sectionId: b.sectionId, programId: a.cycle.programId,
        firstName: a.firstName, lastName: a.lastName, fatherName: a.fatherName, motherName: a.motherName, gender: a.gender, dateOfBirth: ymd(a.dateOfBirth),
        bForm: this.crypto.decrypt(a.bFormEnc), nationality: a.nationality, religion: a.religion, bloodGroup: a.bloodGroup as never, email: a.email, phone: a.phone,
        permanentAddress: a.address, presentAddress: a.address, city: null, emergencyName: a.guardianName, emergencyPhone: a.guardianPhone, previousInstitution: a.previousInstitution,
        admissionDate: b.admissionDate, needsTransport: a.needsTransport, needsHostel: a.needsHostel, customFields: (a.customFields ?? undefined) as never,
        guardians: [{ fullName: a.guardianName, relation: a.guardianRelation, phone: a.guardianPhone, cnic: this.crypto.decrypt(a.guardianCnicEnc), email: a.guardianEmail, occupation: a.guardianOccupation, address: a.address, isPrimary: true, createPortalAccount: b.createPortalAccounts }],
        createPortalAccount: b.createPortalAccounts,
      }, { applicationId: id });
      await tx.admissionApplication.update({ where: { id }, data: { studentId: created.student.id, status: 'ENROLLED' } });
      await tx.admissionStatusHistory.create({ data: { applicationId: id, fromStatus: 'APPROVED', toStatus: 'ENROLLED', note: `Registered as ${created.student.registrationNo}`, changedById: ctx.userId } });
      const docs = await tx.admissionDocument.findMany({ where: { applicationId: id } });
      if (docs.length) await tx.studentDocument.createMany({ data: docs.map((d) => ({ studentId: created.student.id, type: d.type, title: d.type, fileId: d.fileId, verified: d.verified })) });
      await tx.message.create({ data: { institutionId: ctx.institutionId, channel: 'SMS', recipient: a.guardianPhone, body: `Congratulations! ${a.firstName} is admitted. Registration No: ${created.student.registrationNo}.`, templateCode: 'ADMISSION_CONFIRMED' } });
      return created;
    });
    await this.audit.log(ctx, { action: 'ADMISSION_ENROLLED', module: 'admissions', recordId: id, campusId: app0.cycle.campusId, newValues: { studentId: result.student.id, registrationNo: result.student.registrationNo } });
    return result;
  }

  async letterPdf(ctx: AccessContext, id: string, kind: 'admission-letter' | 'application-form') {
    const a = await this.scopedApp(ctx, id);
    const full = await this.prisma.admissionApplication.findUniqueOrThrow({ where: { id }, include: { student: { include: { enrollments: { where: { status: 'ACTIVE' }, include: { class: true, section: true, session: true } } } } } });
    if (kind === 'admission-letter' && !full.student) throw new DomainError('NOT_ENROLLED', 'The admission letter is available after enrollment');
    const brand = await this.exporter.branding(ctx.institutionId);
    const qr = await this.exporter.qr(`APPLICATION:${a.applicationNo}`);
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      this.exporter.letterhead(doc, brand);
      doc.fillColor('#111');
      if (kind === 'admission-letter') {
        const e = full.student!.enrollments[0];
        doc.font('Helvetica-Bold').fontSize(15).text('LETTER OF ADMISSION', { align: 'center' }).moveDown();
        doc.font('Helvetica').fontSize(10).text(`Date: ${ymd(todayPk())}`, { align: 'right' }).moveDown();
        doc.text(`Dear ${a.guardianName},`).moveDown(0.5);
        doc.text(`We are pleased to inform you that ${a.firstName} ${a.lastName} (application ${a.applicationNo}) has been granted admission to ${e?.class.name ?? ''} - Section ${e?.section.name ?? ''} for the academic session ${e?.session.name ?? ''}.`, { align: 'justify' }).moveDown();
        const rows: Array<[string, string]> = [['Registration No', full.student!.registrationNo], ['Roll No', e?.rollNo ?? '-'], ['Class', `${e?.class.name ?? ''} ${e?.section.name ?? ''}`], ['Admission date', ymd(full.student!.admissionDate)]];
        for (const [k, v] of rows) { const y = doc.y; doc.font('Helvetica-Bold').text(k, 60, y, { width: 150 }); doc.font('Helvetica').text(v, 210, y); doc.moveDown(0.3); }
        doc.moveDown().text('Please deposit the admission dues by the due date shown on the fee challan and submit original documents for verification.', { align: 'justify' });
        doc.moveDown(4).text('______________________', 380).text('Principal', 380);
      } else {
        doc.font('Helvetica-Bold').fontSize(14).text('ADMISSION APPLICATION / REGISTRATION SLIP', { align: 'center' }).moveDown();
        const rows: Array<[string, string]> = [
          ['Application No', a.applicationNo], ['Applied for', a.cycle.title], ['Status', a.status], ['Name', `${a.firstName} ${a.lastName}`], ['Father', a.fatherName], ['Gender', a.gender],
          ['Date of birth', ymd(a.dateOfBirth)], ['Phone', a.phone], ['Guardian', `${a.guardianName} (${a.guardianRelation})`], ['Guardian phone', a.guardianPhone],
          ['Previous institution', a.previousInstitution ?? '-'], ['Previous %', a.previousPercentage?.toString() ?? '-'], ['Submitted', a.submittedAt?.toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }) ?? '-'],
        ];
        doc.fontSize(10);
        for (const [k, v] of rows) { const y = doc.y; doc.font('Helvetica-Bold').text(k, 60, y, { width: 150 }); doc.font('Helvetica').text(v, 210, y, { width: 300 }); doc.moveDown(0.3); }
      }
      doc.image(qr, doc.page.width - 130, doc.page.height - 160, { width: 80 });
    });
    return this.exporter.pdfFile(pdf, `${kind}-${a.applicationNo}`);
  }
}

const listQ = paginationQuery.extend({ cycleId: uuid.optional(), status: z.enum(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'TEST_SCHEDULED', 'INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED', 'ENROLLED']).optional() });

@ApiTags('Admissions')
@Controller('admissions')
export class AdmissionsController {
  constructor(private svc: AdmissionsService) {}

  @Public() @Get('public/cycles') @ApiOperation({ summary: 'Open admission cycles shown on the website' })
  open() { return this.svc.openCycles(); }

  @Public() @Throttle({ default: { limit: 5, ttl: 60_000 } }) @Post('public/apply') @HttpCode(201)
  apply(@Body(new ZodPipe(admissionApplySchema)) b: z.infer<typeof admissionApplySchema>, @ClientInfo() meta: ClientMeta) { return this.svc.apply(b, meta); }

  @Public() @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post('public/status') @HttpCode(200)
  status(@Body(new ZodPipe(admissionStatusQuerySchema)) b: z.infer<typeof admissionStatusQuerySchema>) { return this.svc.publicStatus(b.applicationNo, b.pin); }

  @Get('cycles') @Permissions('admissions:read')
  cycles(@CurrentUser() ctx: AccessContext) { return this.svc.cycles(ctx); }

  @Post('cycles') @Permissions('admissions:create')
  createCycle(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(admissionCycleSchema)) b: z.infer<typeof admissionCycleSchema>) { return this.svc.saveCycle(ctx, b); }

  @Put('cycles/:id') @Permissions('admissions:update')
  updateCycle(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(admissionCycleSchema)) b: z.infer<typeof admissionCycleSchema>) { return this.svc.saveCycle(ctx, b, id); }

  @Post('cycles/:id/tests') @Permissions('admissions:update')
  test(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ title: z.string().min(3).max(100), testDate: isoDateTime, venue: z.string().max(150).optional(), totalMarks: z.string().regex(/^\d+(\.\d{1,2})?$/), applicationIds: z.array(uuid).min(1) }))) b: never) {
    return this.svc.scheduleTest(ctx, id, b);
  }

  @Post('cycles/:id/merit-lists') @Permissions('admissions:approve')
  merit(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ title: z.string().min(3).max(100), publish: z.boolean().default(false) }))) b: { title: string; publish: boolean }) {
    return this.svc.generateMerit(ctx, id, b);
  }

  @Get('cycles/:id/merit-lists') @Permissions('admissions:read')
  meritLists(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.meritLists(ctx, id); }

  @Get('merit-lists/:id') @Permissions('admissions:read')
  meritList(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.meritList(ctx, id); }

  @Get('applications') @Permissions('admissions:read')
  list(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(listQ)) q: z.infer<typeof listQ>) { return this.svc.list(ctx, q); }

  @Post('applications') @Permissions('admissions:create')
  manual(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(admissionApplySchema)) b: z.infer<typeof admissionApplySchema>) { return this.svc.manual(ctx, b); }

  @Get('applications/:id') @Permissions('admissions:read')
  get(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.get(ctx, id); }

  @Post('applications/:id/status') @Permissions('admissions:update')
  decide(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(admissionDecisionSchema)) b: z.infer<typeof admissionDecisionSchema>) { return this.svc.decide(ctx, id, b); }

  @Put('applications/:id/scores') @Permissions('admissions:update')
  scores(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(admissionScoresSchema)) b: z.infer<typeof admissionScoresSchema>) { return this.svc.scores(ctx, id, b); }

  @Post('applications/:id/interviews') @Permissions('admissions:update')
  interview(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ scheduledAt: isoDateTime, panel: z.string().max(200).optional() }))) b: { scheduledAt: string; panel?: string }) {
    return this.svc.scheduleInterview(ctx, id, b);
  }

  @Put('interviews/:id') @Permissions('admissions:update')
  evaluate(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ score: z.string().regex(/^\d{1,3}(\.\d{1,2})?$/), remarks: z.string().max(1000).optional() }))) b: { score: string; remarks?: string }) {
    return this.svc.evaluateInterview(ctx, id, b);
  }

  @Post('applications/:id/enroll') @Permissions('admissions:approve', 'students:create')
  @ApiOperation({ summary: 'Convert an approved application into a student (transactional, duplicate-safe)' })
  enroll(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(admissionEnrollSchema)) b: z.infer<typeof admissionEnrollSchema>) { return this.svc.enroll(ctx, id, b); }

  @Get('applications/:id/admission-letter.pdf') @Permissions('admissions:print')
  letter(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.letterPdf(ctx, id, 'admission-letter'); }

  @Get('applications/:id/application-form.pdf') @Permissions('admissions:print')
  form(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.letterPdf(ctx, id, 'application-form'); }
}

@Module({ imports: [StudentsModule, WebsiteModule], controllers: [AdmissionsController], providers: [AdmissionsService] })
export class AdmissionsModule {}
