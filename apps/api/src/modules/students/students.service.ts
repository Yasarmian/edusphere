import { Injectable } from '@nestjs/common';
import { Prisma, StudentStatus } from '@prisma/client';
import ExcelJS from 'exceljs';
import { z } from 'zod';
import {
  attendanceSummary, D, guardianInput, maskCnic, normalizePkPhone, promotionSchema, statusChangeSchema, studentCreateSchema, studentUpdateSchema, transferSchema,
} from '@edusphere/validation';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { AuditService, SequenceService, SettingsService, uniqueNumber } from '../../common/platform.services';
import { CryptoService } from '../../common/crypto.service';
import { ExportService } from '../../common/export.service';
import { conflict, dateOnly, DomainError, notFound, paged, todayPk, ymd } from '../../common/http';
import { hashPassword } from '../auth/auth.service';
import { env } from '../../config/env';

type CreateInput = z.infer<typeof studentCreateSchema>;
type GuardianInput = z.infer<typeof guardianInput>;

export interface IssuedCredential {
  role: string;
  name: string;
  username: string;
  temporaryPassword: string;
}

const SCHOOL_LEVELS = new Set(['PRE_PRIMARY', 'PRIMARY', 'MIDDLE', 'SECONDARY']);

@Injectable()
export class StudentsService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private audit: AuditService,
    private seq: SequenceService,
    private settings: SettingsService,
    private crypto: CryptoService,
    private exporter: ExportService,
  ) {}

  // ------------------------------------------------------------ queries
  async list(ctx: AccessContext, q: { page: number; pageSize: number; search?: string; campusId?: string; sessionId?: string; classId?: string; sectionId?: string; programId?: string; status?: StudentStatus; gender?: string; sort?: string; order: 'asc' | 'desc' }) {
    const scope = await this.access.studentWhere(ctx);
    const enr: Prisma.EnrollmentWhereInput = {
      ...(q.sessionId ? { sessionId: q.sessionId } : {}), ...(q.classId ? { classId: q.classId } : {}), ...(q.sectionId ? { sectionId: q.sectionId } : {}), ...(q.programId ? { programId: q.programId } : {}),
    };
    const where: Prisma.StudentWhereInput = {
      AND: [
        scope,
        q.campusId ? { campusId: q.campusId } : {},
        q.status ? { status: q.status } : {},
        q.gender ? { gender: q.gender as never } : {},
        Object.keys(enr).length ? { enrollments: { some: { ...enr, status: q.status && q.status !== 'ACTIVE' ? undefined : 'ACTIVE' } } } : {},
        q.search ? {
          OR: [
            { firstName: { contains: q.search, mode: 'insensitive' } }, { lastName: { contains: q.search, mode: 'insensitive' } },
            { registrationNo: { contains: q.search, mode: 'insensitive' } }, { fatherName: { contains: q.search, mode: 'insensitive' } },
            { phone: { contains: q.search } }, ...(q.search.replace(/\D/g, '').length === 13 ? [{ bFormHash: this.crypto.blindIndex(q.search.replace(/\D/g, ''), 'cnic') }] : []),
          ],
        } : {},
      ],
    };
    const sortable = ['registrationNo', 'firstName', 'admissionDate', 'createdAt'];
    const orderBy = q.sort && sortable.includes(q.sort) ? { [q.sort]: q.order } : { registrationNo: 'asc' as const };
    const [items, total] = await Promise.all([
      this.prisma.student.findMany({
        where, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        select: {
          id: true, registrationNo: true, firstName: true, lastName: true, fatherName: true, gender: true, dateOfBirth: true, phone: true, status: true, photoFileId: true, admissionDate: true,
          campus: { select: { id: true, name: true } },
          enrollments: { where: { status: 'ACTIVE' }, take: 1, select: { rollNo: true, class: { select: { id: true, name: true } }, section: { select: { id: true, name: true } }, program: { select: { code: true } }, session: { select: { name: true } } } },
        },
      }),
      this.prisma.student.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async profile(ctx: AccessContext, id: string) {
    await this.access.assertStudent(ctx, id);
    const s = await this.prisma.student.findUniqueOrThrow({
      where: { id },
      include: {
        campus: { select: { id: true, name: true } },
        guardians: { include: { guardian: { select: { id: true, fullName: true, phone: true, email: true, occupation: true, address: true, cnicEnc: true, userId: true } } } },
        enrollments: { orderBy: { startDate: 'desc' }, include: { session: { select: { name: true } }, class: { select: { name: true } }, section: { select: { name: true } }, program: { select: { code: true, name: true } }, campus: { select: { name: true } } } },
        documents: { orderBy: { createdAt: 'desc' } },
        disciplinary: { orderBy: { incidentDate: 'desc' } },
        promotions: { orderBy: { createdAt: 'desc' } },
        transfers: { orderBy: { createdAt: 'desc' } },
        user: { select: { id: true, username: true, email: true, status: true, lastLoginAt: true } },
      },
    });
    const staff = ctx.scope !== 'SELF' && ctx.scope !== 'CHILDREN';
    const medical = staff && ctx.permissions.has('students:update')
      ? (await this.prisma.studentMedicalRecord.findMany({ where: { studentId: id }, orderBy: { recordDate: 'desc' } })).map((m) => ({ ...m, notes: this.crypto.decrypt(m.notesEnc), notesEnc: undefined }))
      : [];
    const guardianIds = s.guardians.map((g) => g.guardianId);
    const siblings = guardianIds.length
      ? await this.prisma.student.findMany({ where: { id: { not: id }, deletedAt: null, guardians: { some: { guardianId: { in: guardianIds } } } }, select: { id: true, firstName: true, lastName: true, registrationNo: true, status: true } })
      : [];
    const active = s.enrollments.find((e) => e.status === 'ACTIVE');
    const att = active ? await this.prisma.studentAttendance.findMany({ where: { studentId: id, session: { sectionId: active.sectionId, scope: 'DAILY', date: { gte: active.startDate } } }, select: { status: true } }) : [];
    const summary = attendanceSummary(att.map((a) => a.status));
    const fees = await this.prisma.invoice.aggregate({ where: { studentId: id, status: { in: ['UNPAID', 'PARTIAL'] } }, _sum: { total: true, paidAmount: true } });
    return {
      ...s,
      bFormEnc: undefined,
      bFormHash: undefined,
      bFormMasked: maskCnic(this.crypto.decrypt(s.bFormEnc)),
      guardians: s.guardians.map((g) => ({ ...g, guardian: { ...g.guardian, cnicEnc: undefined, cnicMasked: maskCnic(this.crypto.decrypt(g.guardian.cnicEnc)) } })),
      medicalRecords: medical,
      disciplinary: staff || ctx.scope === 'CHILDREN' ? s.disciplinary : [],
      siblings,
      currentEnrollment: active ?? null,
      attendance: { percent: summary.percent.toFixed(2), workingDays: summary.workingDays, counts: summary.counts },
      outstandingFees: D(fees._sum.total ?? 0).minus(D(fees._sum.paidAmount ?? 0)).toFixed(2),
    };
  }

  // ------------------------------------------------------------ create
  private async regNo(tx: Tx, institutionId: string, programId: string | null | undefined, date: Date, campusCode: string) {
    const program = programId ? await tx.program.findUnique({ where: { id: programId } }) : null;
    const pattern = program?.regNoFormat ?? String(await this.settings.get(institutionId, program && !SCHOOL_LEVELS.has(program.level) ? 'numbering.collegeRegNo' : 'numbering.studentRegNo'));
    return uniqueNumber(
      () => this.seq.format(tx, institutionId, 'student', pattern, { date, program: program?.code, campus: campusCode }),
      async (v) => (await tx.student.count({ where: { institutionId, registrationNo: v } })) > 0,
    );
  }

  async nextRollNo(tx: Tx, sectionId: string, sessionId: string): Promise<string> {
    await tx.$queryRaw`SELECT id FROM sections WHERE id = ${sectionId}::uuid FOR UPDATE`;
    const rows = await tx.enrollment.findMany({ where: { sectionId, sessionId, rollNo: { not: null } }, select: { rollNo: true } });
    const max = rows.reduce((m, r) => Math.max(m, Number(r.rollNo?.replace(/\D/g, '')) || 0), 0);
    return String(max + 1).padStart(2, '0');
  }

  private async validatePlacement(tx: Tx, ctx: AccessContext, p: { campusId: string; sessionId: string; classId: string; sectionId: string; programId?: string | null }) {
    this.access.assertCampus(ctx, p.campusId);
    const section = await tx.section.findUnique({ where: { id: p.sectionId }, include: { class: true, _count: { select: { enrollments: { where: { status: 'ACTIVE', sessionId: p.sessionId } } } } } });
    if (!section || section.campusId !== p.campusId || section.classId !== p.classId || section.class.institutionId !== ctx.institutionId) {
      throw new DomainError('INVALID_PLACEMENT', 'The section does not belong to the selected campus and class');
    }
    if (!section.isActive) throw new DomainError('SECTION_INACTIVE', 'This section is not active');
    if (section._count.enrollments >= section.capacity) throw new DomainError('SECTION_FULL', `Section ${section.name} is full (capacity ${section.capacity})`);
    const session = await tx.academicSession.findFirst({ where: { id: p.sessionId, institutionId: ctx.institutionId } });
    if (!session) throw notFound('Academic session');
    if (p.programId && section.class.programId && section.class.programId !== p.programId) throw new DomainError('PROGRAM_MISMATCH', 'Class does not belong to the selected program');
    return { section, programId: p.programId ?? section.class.programId };
  }

  private async upsertGuardian(tx: Tx, institutionId: string, g: GuardianInput) {
    const cnicHash = this.crypto.blindIndex(g.cnic, 'cnic');
    let guardian = cnicHash ? await tx.guardian.findUnique({ where: { institutionId_cnicHash: { institutionId, cnicHash } } }) : null;
    if (!guardian) guardian = await tx.guardian.findFirst({ where: { institutionId, phone: g.phone, fullName: { equals: g.fullName, mode: 'insensitive' } } });
    if (guardian) {
      return tx.guardian.update({ where: { id: guardian.id }, data: { email: g.email ?? guardian.email, occupation: g.occupation ?? guardian.occupation, address: g.address ?? guardian.address } });
    }
    return tx.guardian.create({ data: { institutionId, fullName: g.fullName, phone: g.phone, cnicEnc: this.crypto.encrypt(g.cnic), cnicHash, email: g.email, occupation: g.occupation, address: g.address } });
  }

  private tempPassword() {
    return `Es-${this.crypto.randomToken(6)}${this.crypto.randomDigits(2)}a`;
  }

  async createPortalUser(tx: Tx, institutionId: string, role: string, p: { fullName: string; username: string; email?: string | null; phone?: string | null }, campusId: string | null): Promise<{ userId: string; cred: IssuedCredential }> {
    const roleRow = await tx.role.findUnique({ where: { institutionId_code: { institutionId, code: role } } });
    if (!roleRow) throw new DomainError('ROLE_MISSING', `System role ${role} is missing`);
    const username = p.username.toLowerCase();
    const existing = await tx.user.findFirst({ where: { institutionId, OR: [{ username }, ...(p.email ? [{ email: p.email.toLowerCase() }] : [])] } });
    if (existing) {
      await tx.userRole.upsert({ where: { userId_roleId_campusId: { userId: existing.id, roleId: roleRow.id, campusId: campusId as string } }, create: { userId: existing.id, roleId: roleRow.id, campusId }, update: {} }).catch(async () => {
        const has = await tx.userRole.findFirst({ where: { userId: existing.id, roleId: roleRow.id } });
        if (!has) await tx.userRole.create({ data: { userId: existing.id, roleId: roleRow.id, campusId } });
      });
      return { userId: existing.id, cred: { role, name: p.fullName, username: existing.username ?? existing.email, temporaryPassword: '(existing account)' } };
    }
    const temp = this.tempPassword();
    const user = await tx.user.create({
      data: {
        institutionId, username, email: (p.email ?? `${username.replace(/[^a-z0-9.]/g, '')}@no-email.invalid`).toLowerCase(), phone: p.phone, fullName: p.fullName,
        passwordHash: await hashPassword(temp), mustChangePassword: true, roles: { create: { roleId: roleRow.id, campusId } },
      },
    });
    return { userId: user.id, cred: { role, name: p.fullName, username, temporaryPassword: temp } };
  }

  /** Creates a student with enrollment, guardians and optional portal accounts in ONE transaction. */
  async createInTx(tx: Tx, ctx: AccessContext, b: CreateInput, opts: { applicationId?: string } = {}) {
    const { programId } = await this.validatePlacement(tx, ctx, b);
    const bFormHash = this.crypto.blindIndex(b.bForm, 'cnic');
    if (bFormHash) {
      const dup = await tx.student.findUnique({ where: { institutionId_bFormHash: { institutionId: ctx.institutionId, bFormHash } } });
      if (dup) throw conflict(`A student with this B-Form/CNIC is already registered (${dup.registrationNo})`);
    }
    const campus = await tx.campus.findUniqueOrThrow({ where: { id: b.campusId } });
    const admissionDate = dateOnly(b.admissionDate);
    const registrationNo = await this.regNo(tx, ctx.institutionId, programId, admissionDate, campus.code);
    const student = await tx.student.create({
      data: {
        institutionId: ctx.institutionId, campusId: b.campusId, registrationNo, firstName: b.firstName, lastName: b.lastName, fatherName: b.fatherName, motherName: b.motherName,
        gender: b.gender, dateOfBirth: dateOnly(b.dateOfBirth), bFormEnc: this.crypto.encrypt(b.bForm), bFormHash, nationality: b.nationality, religion: b.religion, bloodGroup: b.bloodGroup,
        email: b.email, phone: b.phone, permanentAddress: b.permanentAddress, presentAddress: b.presentAddress, city: b.city, emergencyName: b.emergencyName, emergencyPhone: b.emergencyPhone,
        previousInstitution: b.previousInstitution, admissionDate, needsTransport: b.needsTransport, needsHostel: b.needsHostel, customFields: (b.customFields ?? undefined) as Prisma.InputJsonValue | undefined,
        createdById: ctx.userId,
      },
    });
    const rollNo = await this.nextRollNo(tx, b.sectionId, b.sessionId);
    const enrollment = await tx.enrollment.create({ data: { studentId: student.id, sessionId: b.sessionId, campusId: b.campusId, classId: b.classId, sectionId: b.sectionId, programId, rollNo, startDate: admissionDate } });
    const curriculum = await tx.curriculum.findMany({ where: { classId: b.classId, isElective: false }, select: { subjectId: true } });
    if (curriculum.length) await tx.studentSubject.createMany({ data: curriculum.map((c) => ({ enrollmentId: enrollment.id, subjectId: c.subjectId })) });

    const credentials: IssuedCredential[] = [];
    for (const g of b.guardians) {
      const guardian = await this.upsertGuardian(tx, ctx.institutionId, g);
      await tx.studentGuardian.create({ data: { studentId: student.id, guardianId: guardian.id, relation: g.relation, isPrimary: g.isPrimary } });
      if (g.createPortalAccount && !guardian.userId) {
        const { userId, cred } = await this.createPortalUser(tx, ctx.institutionId, 'PARENT', { fullName: g.fullName, username: (normalizePkPhone(g.phone) ?? g.phone).replace('+', ''), email: g.email, phone: g.phone }, null);
        await tx.guardian.update({ where: { id: guardian.id }, data: { userId } });
        credentials.push(cred);
      }
    }
    if (b.createPortalAccount) {
      const { userId, cred } = await this.createPortalUser(tx, ctx.institutionId, 'STUDENT', { fullName: `${b.firstName} ${b.lastName}`, username: registrationNo, email: b.email, phone: b.phone }, b.campusId);
      await tx.student.update({ where: { id: student.id }, data: { userId } });
      credentials.push(cred);
    }
    await this.audit.log(ctx, { action: 'CREATE', module: 'students', recordId: student.id, campusId: b.campusId, newValues: { registrationNo, name: `${b.firstName} ${b.lastName}`, sectionId: b.sectionId, applicationId: opts.applicationId } }, tx);
    return { student: { ...student, bFormEnc: undefined, bFormHash: undefined }, enrollment, credentials };
  }

  async create(ctx: AccessContext, b: CreateInput) {
    return this.prisma.tx((tx) => this.createInTx(tx, ctx, b));
  }

  async update(ctx: AccessContext, id: string, b: z.infer<typeof studentUpdateSchema>) {
    await this.access.assertStudent(ctx, id);
    const old = await this.prisma.student.findUniqueOrThrow({ where: { id } });
    const data: Prisma.StudentUpdateInput = { ...b, bForm: undefined, updatedById: ctx.userId } as never;
    delete (data as Record<string, unknown>).bForm;
    if (b.dateOfBirth) data.dateOfBirth = dateOnly(b.dateOfBirth);
    if (b.bForm !== undefined) {
      const hash = this.crypto.blindIndex(b.bForm, 'cnic');
      if (hash && hash !== old.bFormHash) {
        const dup = await this.prisma.student.findUnique({ where: { institutionId_bFormHash: { institutionId: ctx.institutionId, bFormHash: hash } } });
        if (dup && dup.id !== id) throw conflict('Another student has this B-Form/CNIC');
      }
      data.bFormEnc = this.crypto.encrypt(b.bForm);
      data.bFormHash = hash;
    }
    const r = await this.prisma.student.update({ where: { id }, data });
    await this.audit.log(ctx, { action: 'UPDATE', module: 'students', recordId: id, campusId: old.campusId, oldValues: old, newValues: b });
    return { ...r, bFormEnc: undefined, bFormHash: undefined };
  }

  async selfUpdate(ctx: AccessContext, data: Record<string, unknown>) {
    if (!ctx.studentId) throw new DomainError('NOT_A_STUDENT', 'Only students can update their own profile here');
    const r = await this.prisma.student.update({ where: { id: ctx.studentId }, data, select: { id: true, phone: true, email: true, presentAddress: true, emergencyName: true, emergencyPhone: true } });
    await this.audit.log(ctx, { action: 'SELF_UPDATE', module: 'students', recordId: ctx.studentId, newValues: data });
    return r;
  }

  // ------------------------------------------------------------ lifecycle
  async changeStatus(ctx: AccessContext, id: string, b: z.infer<typeof statusChangeSchema>) {
    await this.access.assertStudent(ctx, id);
    const r = await this.prisma.tx(async (tx) => {
      const s = await tx.student.findUniqueOrThrow({ where: { id } });
      const endStatus = b.status === 'WITHDRAWN' ? 'WITHDRAWN' : b.status === 'GRADUATED' || b.status === 'ALUMNI' ? 'GRADUATED' : null;
      if (endStatus) await tx.enrollment.updateMany({ where: { studentId: id, status: 'ACTIVE' }, data: { status: endStatus, endDate: dateOnly(b.effectiveDate) } });
      if (b.status === 'ACTIVE' && s.status === 'SUSPENDED') { /* reactivation keeps enrollment */ }
      if (b.status !== 'ACTIVE' && s.userId && b.status !== 'ALUMNI') await tx.session.updateMany({ where: { userId: s.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      if (['WITHDRAWN', 'SUSPENDED'].includes(b.status) && s.userId) await tx.user.update({ where: { id: s.userId }, data: { status: 'SUSPENDED' } });
      if (b.status === 'ACTIVE' && s.userId) await tx.user.update({ where: { id: s.userId }, data: { status: 'ACTIVE' } });
      await tx.hostelAllocation.updateMany({ where: { studentId: id, status: 'ACTIVE', ...(b.status === 'SUSPENDED' ? { id: '00000000-0000-0000-0000-000000000000' } : {}) }, data: { status: 'ENDED', endDate: dateOnly(b.effectiveDate) } });
      await tx.transportAllocation.updateMany({ where: { studentId: id, status: 'ACTIVE', ...(b.status === 'SUSPENDED' ? { id: '00000000-0000-0000-0000-000000000000' } : {}) }, data: { status: 'ENDED', endDate: dateOnly(b.effectiveDate) } });
      return tx.student.update({ where: { id }, data: { status: b.status, updatedById: ctx.userId } });
    });
    await this.audit.log(ctx, { action: `STATUS_${b.status}`, module: 'students', recordId: id, newValues: b });
    return { id: r.id, status: r.status };
  }

  async transfer(ctx: AccessContext, id: string, b: z.infer<typeof transferSchema>) {
    await this.access.assertStudent(ctx, id);
    const r = await this.prisma.tx(async (tx) => {
      const cur = await tx.enrollment.findFirst({ where: { studentId: id, status: 'ACTIVE' }, orderBy: { startDate: 'desc' } });
      if (!cur) throw new DomainError('NO_ACTIVE_ENROLLMENT', 'Student has no active enrollment');
      const target = await tx.section.findUnique({ where: { id: b.toSectionId }, include: { class: true } });
      if (!target) throw notFound('Section');
      const campusId = b.type === 'CAMPUS' ? (b.toCampusId ?? target.campusId) : cur.campusId;
      if (target.campusId !== campusId) throw new DomainError('INVALID_PLACEMENT', 'Target section is not in the target campus');
      if (b.type === 'SECTION' && target.classId !== cur.classId) throw new DomainError('INVALID_PLACEMENT', 'A section transfer must stay in the same class');
      await this.validatePlacement(tx, ctx, { campusId, sessionId: cur.sessionId, classId: target.classId, sectionId: target.id, programId: b.toProgramId ?? target.class.programId });
      const eff = dateOnly(b.effectiveDate);
      await tx.enrollment.update({ where: { id: cur.id }, data: { status: 'TRANSFERRED', endDate: eff } });
      const next = await tx.enrollment.create({
        data: { studentId: id, sessionId: cur.sessionId, campusId, classId: target.classId, sectionId: target.id, programId: b.toProgramId ?? target.class.programId ?? cur.programId, rollNo: await this.nextRollNo(tx, target.id, cur.sessionId), startDate: eff },
      });
      const subs = await tx.curriculum.findMany({ where: { classId: target.classId, isElective: false }, select: { subjectId: true } });
      if (subs.length) await tx.studentSubject.createMany({ data: subs.map((c) => ({ enrollmentId: next.id, subjectId: c.subjectId })) });
      if (campusId !== cur.campusId) await tx.student.update({ where: { id }, data: { campusId } });
      await tx.studentTransfer.create({ data: { studentId: id, type: b.type, fromEnrollmentId: cur.id, toEnrollmentId: next.id, reason: b.reason, effectiveDate: eff, createdById: ctx.userId } });
      return next;
    });
    await this.audit.log(ctx, { action: `TRANSFER_${b.type}`, module: 'students', recordId: id, newValues: b });
    return r;
  }

  /** Bulk promotion / demotion / retention / graduation into the next session. Historical enrollments are kept. */
  async promote(ctx: AccessContext, b: z.infer<typeof promotionSchema>) {
    if (b.fromSessionId === b.toSessionId) throw new DomainError('SAME_SESSION', 'Choose a different target session');
    const toSession = await this.prisma.academicSession.findFirst({ where: { id: b.toSessionId, institutionId: ctx.institutionId } });
    if (!toSession) throw notFound('Target session');
    const results: Array<{ studentId: string; ok: boolean; message?: string }> = [];
    for (const item of b.items) {
      try {
        await this.access.assertStudent(ctx, item.studentId);
        await this.prisma.tx(async (tx) => {
          const cur = await tx.enrollment.findFirst({ where: { studentId: item.studentId, sessionId: b.fromSessionId, status: 'ACTIVE' } });
          if (!cur) throw new DomainError('NO_ENROLLMENT', 'No active enrollment in the source session');
          if (item.action === 'GRADUATE') {
            await tx.enrollment.update({ where: { id: cur.id }, data: { status: 'GRADUATED', endDate: toSession.startDate } });
            await tx.student.update({ where: { id: item.studentId }, data: { status: 'GRADUATED' } });
            await tx.studentPromotion.create({ data: { studentId: item.studentId, fromEnrollmentId: cur.id, type: 'GRADUATED', createdById: ctx.userId } });
            return;
          }
          const toClassId = item.action === 'RETAIN' ? cur.classId : item.toClassId;
          const toSectionId = item.toSectionId ?? (item.action === 'RETAIN' ? cur.sectionId : undefined);
          if (!toClassId || !toSectionId) throw new DomainError('TARGET_REQUIRED', 'Target class and section are required');
          const section = await tx.section.findUnique({ where: { id: toSectionId }, include: { class: true } });
          if (!section || section.classId !== toClassId) throw new DomainError('INVALID_PLACEMENT', 'Target section does not belong to the target class');
          const fromClass = await tx.class.findUniqueOrThrow({ where: { id: cur.classId } });
          if (item.action === 'PROMOTE' && section.class.sequence <= fromClass.sequence) throw new DomainError('NOT_A_PROMOTION', 'Promotion must move the student to a higher class');
          if (item.action === 'DEMOTE' && section.class.sequence >= fromClass.sequence) throw new DomainError('NOT_A_DEMOTION', 'Demotion must move the student to a lower class');
          await this.validatePlacement(tx, ctx, { campusId: section.campusId, sessionId: b.toSessionId, classId: toClassId, sectionId: toSectionId, programId: section.class.programId });
          const status = item.action === 'PROMOTE' ? 'PROMOTED' : item.action === 'DEMOTE' ? 'DEMOTED' : 'RETAINED';
          await tx.enrollment.update({ where: { id: cur.id }, data: { status, endDate: toSession.startDate } });
          const next = await tx.enrollment.create({
            data: { studentId: item.studentId, sessionId: b.toSessionId, campusId: section.campusId, classId: toClassId, sectionId: toSectionId, programId: section.class.programId ?? cur.programId, rollNo: await this.nextRollNo(tx, toSectionId, b.toSessionId), startDate: toSession.startDate },
          });
          const subs = await tx.curriculum.findMany({ where: { classId: toClassId, isElective: false }, select: { subjectId: true } });
          if (subs.length) await tx.studentSubject.createMany({ data: subs.map((c) => ({ enrollmentId: next.id, subjectId: c.subjectId })) });
          await tx.studentPromotion.create({ data: { studentId: item.studentId, fromEnrollmentId: cur.id, toEnrollmentId: next.id, type: status, createdById: ctx.userId } });
        });
        results.push({ studentId: item.studentId, ok: true });
      } catch (e) {
        results.push({ studentId: item.studentId, ok: false, message: (e as Error).message });
      }
    }
    await this.audit.log(ctx, { action: 'PROMOTION', module: 'students', newValues: { fromSessionId: b.fromSessionId, toSessionId: b.toSessionId, ok: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length } });
    return { processed: results.length, succeeded: results.filter((r) => r.ok).length, results };
  }

  // ------------------------------------------------------------ guardians, docs, records
  async addGuardian(ctx: AccessContext, id: string, g: GuardianInput) {
    await this.access.assertStudent(ctx, id);
    return this.prisma.tx(async (tx) => {
      const guardian = await this.upsertGuardian(tx, ctx.institutionId, g);
      await tx.studentGuardian.upsert({ where: { studentId_guardianId: { studentId: id, guardianId: guardian.id } }, create: { studentId: id, guardianId: guardian.id, relation: g.relation, isPrimary: g.isPrimary }, update: { relation: g.relation, isPrimary: g.isPrimary } });
      let cred: IssuedCredential | null = null;
      if (g.createPortalAccount && !guardian.userId) {
        const r = await this.createPortalUser(tx, ctx.institutionId, 'PARENT', { fullName: g.fullName, username: (normalizePkPhone(g.phone) ?? g.phone).replace('+', ''), email: g.email, phone: g.phone }, null);
        await tx.guardian.update({ where: { id: guardian.id }, data: { userId: r.userId } });
        cred = r.cred;
      }
      await this.audit.log(ctx, { action: 'LINK_GUARDIAN', module: 'guardians', recordId: guardian.id, newValues: { studentId: id } }, tx);
      return { guardianId: guardian.id, credential: cred };
    });
  }

  async removeGuardian(ctx: AccessContext, id: string, guardianId: string) {
    await this.access.assertStudent(ctx, id);
    await this.prisma.studentGuardian.delete({ where: { studentId_guardianId: { studentId: id, guardianId } } });
    await this.audit.log(ctx, { action: 'UNLINK_GUARDIAN', module: 'guardians', recordId: guardianId, newValues: { studentId: id } });
    return { removed: true };
  }

  async addDocument(ctx: AccessContext, id: string, b: { type: string; title: string; fileId: string }) {
    await this.access.assertStudent(ctx, id);
    const f = await this.prisma.mediaFile.findFirst({ where: { id: b.fileId, institutionId: ctx.institutionId, visibility: 'PRIVATE' } });
    if (!f) throw new DomainError('INVALID_FILE', 'Upload the document as a private file first');
    return this.prisma.studentDocument.create({ data: { studentId: id, ...b } });
  }

  async addMedical(ctx: AccessContext, id: string, b: { recordDate: string; condition: string; notes?: string; allergies?: string }) {
    await this.access.assertStudent(ctx, id);
    const r = await this.prisma.studentMedicalRecord.create({ data: { studentId: id, recordDate: dateOnly(b.recordDate), condition: b.condition, notesEnc: this.crypto.encrypt(b.notes), allergies: b.allergies, createdById: ctx.userId } });
    await this.audit.log(ctx, { action: 'MEDICAL_RECORD', module: 'students', recordId: id });
    return { ...r, notesEnc: undefined };
  }

  async addDisciplinary(ctx: AccessContext, id: string, b: { incidentDate: string; category: string; description: string; actionTaken?: string; notifyParent: boolean }) {
    await this.access.assertStudent(ctx, id);
    const r = await this.prisma.studentDisciplinaryRecord.create({ data: { studentId: id, incidentDate: dateOnly(b.incidentDate), category: b.category, description: b.description, actionTaken: b.actionTaken, notifyParent: b.notifyParent, createdById: ctx.userId } });
    await this.audit.log(ctx, { action: 'DISCIPLINARY_RECORD', module: 'students', recordId: id, newValues: { category: b.category } });
    return r;
  }

  // ------------------------------------------------------------ ID card, export, import
  async idCard(ctx: AccessContext, id: string) {
    await this.access.assertStudent(ctx, id);
    const s = await this.prisma.student.findUniqueOrThrow({ where: { id }, include: { campus: true, enrollments: { where: { status: 'ACTIVE' }, include: { class: true, section: true, session: true } } } });
    const brand = await this.exporter.branding(ctx.institutionId);
    const photo = await this.exporter.photo(s.photoFileId);
    const qr = await this.exporter.qr(`${env().NEXT_PUBLIC_WEBSITE_URL}/verify/student/${s.qrToken}`);
    const e = s.enrollments[0];
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      const W = 242.6;
      const H = 153;
      doc.rect(0, 0, W, 34).fill(brand.primary);
      if (brand.logo) { try { doc.image(brand.logo, 6, 5, { fit: [24, 24] }); } catch { /* ignore */ } }
      doc.fillColor('#fff').font('Helvetica-Bold').fontSize(9).text(brand.name, 34, 8, { width: W - 40 });
      doc.font('Helvetica').fontSize(6).text('STUDENT IDENTITY CARD', 34, 22);
      doc.rect(0, 34, W, 2).fill(brand.accent);
      if (photo) { try { doc.image(photo, 8, 42, { fit: [56, 68] }); } catch { doc.rect(8, 42, 56, 68).stroke('#ccc'); } } else doc.rect(8, 42, 56, 68).strokeColor('#ccc').stroke();
      doc.fillColor('#111').font('Helvetica-Bold').fontSize(8.5).text(`${s.firstName} ${s.lastName}`, 72, 42, { width: 112 });
      doc.font('Helvetica').fontSize(6.5);
      const rows: Array<[string, string]> = [['Reg #', s.registrationNo], ['Father', s.fatherName], ['Class', e ? `${e.class.name} ${e.section.name}` : '-'], ['Roll #', e?.rollNo ?? '-'], ['Session', e?.session.name ?? '-'], ['Campus', s.campus.name], ['Blood', s.bloodGroup ?? '-']];
      let y = 55;
      for (const [k, v] of rows) { doc.font('Helvetica-Bold').text(k, 72, y, { width: 32 }); doc.font('Helvetica').text(v, 104, y, { width: 82, lineBreak: false, ellipsis: true }); y += 9; }
      doc.image(qr, W - 54, 46, { width: 48 });
      doc.rect(0, H - 14, W, 14).fill(brand.primary);
      doc.fillColor('#fff').fontSize(5.5).text(`If found, please return to ${brand.name}${brand.phone ? ' · ' + brand.phone : ''}`, 4, H - 10, { width: W - 8, align: 'center' });
    }, { size: [242.6, 153], margin: 0 });
    return this.exporter.pdfFile(pdf, `id-card-${s.registrationNo}`);
  }

  async exportList(ctx: AccessContext, q: Parameters<StudentsService['list']>[1], format: 'csv' | 'xlsx' | 'pdf') {
    const res = await this.list(ctx, { ...q, page: 1, pageSize: 10_000 });
    const rows = res.items.map((s) => ({
      registrationNo: s.registrationNo, name: `${s.firstName} ${s.lastName}`, fatherName: s.fatherName, gender: s.gender, dob: ymd(s.dateOfBirth), phone: s.phone,
      class: s.enrollments[0] ? `${s.enrollments[0].class.name} ${s.enrollments[0].section.name}` : '', rollNo: s.enrollments[0]?.rollNo ?? '', campus: s.campus.name, status: s.status,
    }));
    await this.audit.log(ctx, { action: 'EXPORT', module: 'students', newValues: { format, count: rows.length } });
    return this.exporter.export(format, 'Student List', [
      { key: 'registrationNo', header: 'Reg. No', width: 14 }, { key: 'name', header: 'Name', width: 20 }, { key: 'fatherName', header: 'Father', width: 20 }, { key: 'gender', header: 'Gender', width: 8 },
      { key: 'dob', header: 'DOB', width: 10 }, { key: 'class', header: 'Class', width: 14 }, { key: 'rollNo', header: 'Roll', width: 6 }, { key: 'phone', header: 'Phone', width: 13 }, { key: 'campus', header: 'Campus', width: 14 }, { key: 'status', header: 'Status', width: 9 },
    ], rows, ctx.institutionId);
  }

  /**
   * Bulk import from CSV/XLSX. Required columns: firstName,lastName,fatherName,gender,dateOfBirth,classCode,sectionName,
   * guardianName,guardianPhone. Optional: bForm,guardianCnic,guardianRelation,phone,email,address,admissionDate.
   * Each row is validated and created in its own transaction; dryRun validates only.
   */
  async import(ctx: AccessContext, file: Express.Multer.File, opts: { campusId: string; sessionId: string; dryRun: boolean }) {
    this.access.assertCampus(ctx, opts.campusId);
    if (!file) throw new DomainError('NO_FILE', 'Upload a CSV or Excel file');
    const wb = new ExcelJS.Workbook();
    const name = file.originalname.toLowerCase();
    if (name.endsWith('.csv')) {
      const { Readable } = await import('node:stream');
      await wb.csv.read(Readable.from(file.buffer.toString('utf8')));
    } else if (name.endsWith('.xlsx')) await wb.xlsx.load(file.buffer as unknown as ArrayBuffer);
    else throw new DomainError('FILE_TYPE', 'Use .csv or .xlsx');
    const ws = wb.worksheets[0];
    if (!ws || ws.rowCount < 2) throw new DomainError('EMPTY_FILE', 'The file has no data rows');
    if (ws.rowCount > 2001) throw new DomainError('TOO_MANY_ROWS', 'Import at most 2000 students per file');
    const headers = (ws.getRow(1).values as unknown[]).map((v) => String(v ?? '').trim());
    const classes = await this.prisma.class.findMany({ where: { institutionId: ctx.institutionId }, include: { sections: { where: { campusId: opts.campusId } } } });
    const report: Array<{ row: number; ok: boolean; registrationNo?: string; errors?: string[] }> = [];
    for (let r = 2; r <= ws.rowCount; r++) {
      const vals = ws.getRow(r).values as unknown[];
      const rec: Record<string, string> = {};
      headers.forEach((h, i) => { if (h) { const v = vals[i]; rec[h] = v instanceof Date ? v.toISOString().slice(0, 10) : String((v as { text?: string })?.text ?? v ?? '').trim(); } });
      if (!Object.values(rec).some(Boolean)) continue;
      const cls = classes.find((c) => c.code === rec.classCode);
      const sec = cls?.sections.find((s) => s.name.toLowerCase() === (rec.sectionName ?? '').toLowerCase());
      const input = {
        campusId: opts.campusId, sessionId: opts.sessionId, classId: cls?.id, sectionId: sec?.id, firstName: rec.firstName, lastName: rec.lastName, fatherName: rec.fatherName,
        gender: (rec.gender ?? '').toUpperCase(), dateOfBirth: rec.dateOfBirth, bForm: rec.bForm || null, phone: rec.phone || null, email: rec.email || null, presentAddress: rec.address || null,
        admissionDate: rec.admissionDate || ymd(todayPk()), guardians: rec.guardianName ? [{ fullName: rec.guardianName, relation: rec.guardianRelation || 'Father', phone: rec.guardianPhone, cnic: rec.guardianCnic || null }] : [],
      };
      const parsed = studentCreateSchema.safeParse(input);
      const errs: string[] = [];
      if (!cls) errs.push(`Unknown class code "${rec.classCode}"`);
      if (cls && !sec) errs.push(`Unknown section "${rec.sectionName}" for class ${rec.classCode}`);
      if (!parsed.success) errs.push(...parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
      if (errs.length) { report.push({ row: r, ok: false, errors: errs }); continue; }
      if (opts.dryRun) { report.push({ row: r, ok: true }); continue; }
      try {
        const out = await this.prisma.tx((tx) => this.createInTx(tx, ctx, parsed.data!));
        report.push({ row: r, ok: true, registrationNo: out.student.registrationNo });
      } catch (e) {
        report.push({ row: r, ok: false, errors: [(e as Error).message] });
      }
    }
    await this.audit.log(ctx, { action: opts.dryRun ? 'IMPORT_VALIDATE' : 'IMPORT', module: 'students', newValues: { rows: report.length, ok: report.filter((x) => x.ok).length } });
    return { dryRun: opts.dryRun, total: report.length, succeeded: report.filter((x) => x.ok).length, failed: report.filter((x) => !x.ok).length, rows: report };
  }

  /** Public, minimal QR verification for an ID card. */
  async verifyQr(token: string) {
    const s = await this.prisma.student.findUnique({ where: { qrToken: token }, select: { firstName: true, lastName: true, registrationNo: true, status: true, institution: { select: { name: true } }, campus: { select: { name: true } } } });
    if (!s) throw notFound('Student');
    return { valid: s.status === 'ACTIVE', name: `${s.firstName} ${s.lastName.charAt(0)}.`, registrationNo: s.registrationNo, status: s.status, institution: s.institution.name, campus: s.campus.name };
  }
}
