import { Body, Controller, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { Channel, ComplaintStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { certificateIssueSchema, complaintSchema, D, formatPKR, isoDateTime, messageSendSchema, paginationQuery, uuid } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions, Public } from '../../common/auth.decorators';
import { AuditService, SequenceService, SettingsService } from '../../common/platform.services';
import { CryptoService } from '../../common/crypto.service';
import { ExportService } from '../../common/export.service';
import { MANDATORY_CODES, NotifyService } from '../../common/messaging.service';
import { conflict, DomainError, forbidden, notFound, paged, todayPk, ymd, ZodPipe } from '../../common/http';
import { env } from '../../config/env';

const COMPLAINT_FLOW: Record<ComplaintStatus, ComplaintStatus[]> = {
  OPEN: ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  ASSIGNED: ['IN_PROGRESS', 'RESOLVED'],
  IN_PROGRESS: ['RESOLVED'],
  RESOLVED: ['CLOSED', 'REOPENED'],
  CLOSED: ['REOPENED'],
  REOPENED: ['ASSIGNED', 'IN_PROGRESS', 'RESOLVED'],
};

/** Browser PushSubscription.toJSON() shape. Endpoints must be https push-service URLs. */
const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(1000).refine((u) => u.startsWith('https://'), 'Push endpoints must use https'),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

@Injectable()
export class EngagementService {
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private audit: AuditService,
    private seq: SequenceService,
    private settings: SettingsService,
    private crypto: CryptoService,
    private exporter: ExportService,
    private notify: NotifyService,
  ) {}

  // ------------------------------------------------------------ notifications
  async myNotifications(ctx: AccessContext, unreadOnly: boolean) {
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({ where: { userId: ctx.userId, ...(unreadOnly ? { readAt: null } : {}) }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.notification.count({ where: { userId: ctx.userId, readAt: null } }),
    ]);
    return { items, unread };
  }

  async markRead(ctx: AccessContext, ids: string[] | 'all') {
    const r = await this.prisma.notification.updateMany({ where: { userId: ctx.userId, readAt: null, ...(ids === 'all' ? {} : { id: { in: ids } }) }, data: { readAt: new Date() } });
    return { updated: r.count };
  }

  async preferences(ctx: AccessContext) {
    return this.prisma.notificationPreference.findMany({ where: { userId: ctx.userId } });
  }

  async setPreferences(ctx: AccessContext, prefs: Array<{ category: string; channel: Channel; enabled: boolean }>) {
    prefs = prefs.filter((p) => !MANDATORY_CODES.has(p.category));
    await this.prisma.$transaction(prefs.map((p) => this.prisma.notificationPreference.upsert({ where: { userId_category_channel: { userId: ctx.userId, category: p.category, channel: p.channel } }, create: { userId: ctx.userId, ...p }, update: { enabled: p.enabled } })));
    return this.preferences(ctx);
  }

  // ------------------------------------------------------------ bulk messaging
  /**
   * Who a sender may message individually: everyone for whole-institution staff; people of their campuses
   * for campus staff; for teachers, the students and guardians of their own sections plus staff of their campuses.
   */
  private async reachableUsers(ctx: AccessContext): Promise<Prisma.UserWhereInput> {
    if (ctx.scope === 'ALL') return {};
    const staff: Prisma.UserWhereInput = { employee: { status: 'ACTIVE', ...(this.access.campusWhere(ctx) as Prisma.EmployeeWhereInput) } };
    const enrolled = ctx.scope === 'OWN_CLASSES'
      ? { sectionId: { in: await this.access.teacherSectionIds(ctx) }, status: 'ACTIVE' as const }
      : { status: 'ACTIVE' as const, ...(this.access.campusWhere(ctx) as Prisma.EnrollmentWhereInput) };
    return { OR: [staff, { student: { enrollments: { some: enrolled } } }, { guardian: { students: { some: { student: { enrollments: { some: enrolled } } } } } }] };
  }

  /** Message log visibility: whole institution for ALL; batches sent by campus staff for CAMPUS; otherwise only one's own. */
  private messageVisibility(ctx: AccessContext): Prisma.MessageBatchWhereInput {
    if (ctx.scope === 'ALL') return {};
    if (ctx.scope === 'CAMPUS' && ctx.campusIds !== 'ALL') return { OR: [{ createdById: ctx.userId }, { createdBy: { roles: { some: { campusId: { in: ctx.campusIds } } } } }] };
    return { createdById: ctx.userId };
  }

  private async resolveAudience(ctx: AccessContext, a: z.infer<typeof messageSendSchema>['audience']) {
    const sessionId = await this.access.currentSessionId(ctx.institutionId);
    const guardianUsersOf = async (where: Prisma.EnrollmentWhereInput) => {
      const enr = await this.prisma.enrollment.findMany({ where: { ...where, status: 'ACTIVE', sessionId: sessionId ?? undefined }, select: { student: { select: { userId: true, phone: true, email: true, guardians: { select: { guardian: { select: { userId: true, phone: true, email: true } } } } } } } });
      return enr.flatMap((e) => [{ userId: e.student.userId, phone: e.student.phone, email: e.student.email }, ...e.student.guardians.map((g) => ({ userId: g.guardian.userId, phone: g.guardian.phone, email: g.guardian.email }))]);
    };
    switch (a.type) {
      case 'USERS': {
        const ids = [...new Set(a.ids ?? [])];
        const users = await this.prisma.user.findMany({ where: { id: { in: ids }, institutionId: ctx.institutionId, deletedAt: null, ...(await this.reachableUsers(ctx)) }, select: { id: true, phone: true, email: true } });
        // every chosen person must be within the sender's reach; refuse instead of silently dropping some
        if (users.length !== ids.length) throw forbidden('Some recipients are outside your classes or campus');
        return users.map((u) => ({ userId: u.id, phone: u.phone, email: u.email }));
      }
      case 'CLASS': {
        if (ctx.scope === 'OWN_CLASSES') throw forbidden('Teachers can message their own sections');
        return guardianUsersOf({ classId: { in: a.ids ?? [] }, ...(this.access.campusWhere(ctx) as object) });
      }
      case 'SECTION': {
        for (const id of a.ids ?? []) await this.access.assertSection(ctx, id, { write: true });
        return guardianUsersOf({ sectionId: { in: a.ids ?? [] } });
      }
      case 'CAMPUS':
      case 'ALL_PARENTS': {
        if (a.campusId) this.access.assertCampus(ctx, a.campusId);
        if (ctx.scope === 'OWN_CLASSES') throw forbidden();
        const list = await guardianUsersOf(a.campusId ? { campusId: a.campusId } : (this.access.campusWhere(ctx) as object));
        return a.type === 'ALL_PARENTS' ? list.filter((x) => x.userId === null || true) : list;
      }
      case 'ALL_STAFF': {
        if (ctx.scope === 'OWN_CLASSES') throw forbidden();
        const emps = await this.prisma.employee.findMany({ where: { institutionId: ctx.institutionId, status: 'ACTIVE', deletedAt: null, ...(a.campusId ? { campusId: a.campusId } : this.access.campusWhere(ctx)) }, select: { userId: true, phone: true, email: true } });
        return emps.map((e) => ({ userId: e.userId, phone: e.phone, email: e.email }));
      }
    }
  }

  async send(ctx: AccessContext, b: z.infer<typeof messageSendSchema>) {
    // students and parents hold communication:create only to request meetings, never to send bulk messages
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') throw forbidden('Students and parents cannot send messages to groups');
    const raw = await this.resolveAudience(ctx, b.audience);
    const seen = new Set<string>();
    const recipients = raw.filter((r) => {
      const key = b.channel === 'IN_APP' ? r.userId : b.channel === 'EMAIL' ? r.email : r.phone;
      if (!key || seen.has(key) || (b.channel === 'EMAIL' && key.endsWith('.invalid'))) return false;
      seen.add(key);
      return true;
    });
    if (!recipients.length) throw new DomainError('NO_RECIPIENTS', `No recipients with a ${b.channel === 'IN_APP' ? 'portal account' : b.channel.toLowerCase() + ' address'} in this audience`);
    const batch = await this.prisma.messageBatch.create({ data: { institutionId: ctx.institutionId, title: b.title, channel: b.channel, audience: b.audience as never, total: recipients.length, createdById: ctx.userId, scheduledAt: b.scheduledAt ? new Date(b.scheduledAt) : null } });
    if (b.channel === 'IN_APP') {
      await this.prisma.notification.createMany({ data: recipients.map((r) => ({ userId: r.userId!, title: b.title, body: b.body, category: 'ANNOUNCEMENT' })) });
    } else {
      await this.notify.queue(ctx.institutionId, recipients.map((r) => ({ channel: b.channel, recipient: (b.channel === 'EMAIL' ? r.email : r.phone)!, subject: b.subject ?? b.title, body: b.body, userId: r.userId ?? undefined, batchId: batch.id, scheduledAt: b.scheduledAt ? new Date(b.scheduledAt) : undefined })));
    }
    await this.audit.log(ctx, { action: 'BULK_MESSAGE', module: 'communication', recordId: batch.id, newValues: { channel: b.channel, audience: b.audience, recipients: recipients.length } });
    return { batchId: batch.id, recipients: recipients.length, channel: b.channel, scheduledAt: batch.scheduledAt };
  }

  async batches(ctx: AccessContext) {
    const batches = await this.prisma.messageBatch.findMany({ where: { institutionId: ctx.institutionId, ...this.messageVisibility(ctx) }, orderBy: { createdAt: 'desc' }, take: 100 });
    const stats = await this.prisma.message.groupBy({ by: ['batchId', 'status'], where: { batchId: { in: batches.map((b) => b.id) } }, _count: { _all: true } });
    return batches.map((b) => ({ ...b, delivery: Object.fromEntries(stats.filter((s) => s.batchId === b.id).map((s) => [s.status, s._count._all])) }));
  }

  async messages(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { status?: string; channel?: string; batchId?: string }) {
    const visible: Prisma.MessageWhereInput = ctx.scope === 'ALL' ? {} : { OR: [{ batch: this.messageVisibility(ctx) }, { userId: ctx.userId }] };
    const where: Prisma.MessageWhereInput = { institutionId: ctx.institutionId, ...visible, ...(q.status ? { status: q.status as never } : {}), ...(q.channel ? { channel: q.channel as never } : {}), ...(q.batchId ? { batchId: q.batchId } : {}), ...(q.search ? { recipient: { contains: q.search } } : {}) };
    const [items, total] = await Promise.all([this.prisma.message.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.message.count({ where })]);
    return paged(items.map((m) => ({ ...m, recipient: m.recipient.replace(/(.{4}).+(.{3})/, '$1****$2') })), total, q.page, q.pageSize);
  }

  async retryFailed(ctx: AccessContext, batchId?: string) {
    const r = await this.prisma.message.updateMany({ where: { institutionId: ctx.institutionId, status: 'FAILED', ...(ctx.scope === 'ALL' ? {} : { batch: this.messageVisibility(ctx) }), ...(batchId ? { batchId } : {}) }, data: { status: 'QUEUED', attempts: 0, scheduledAt: new Date(), lastError: null } });
    return { requeued: r.count };
  }

  // ------------------------------------------------------------ complaints
  async createComplaint(ctx: AccessContext, b: z.infer<typeof complaintSchema>) {
    if (ctx.scope !== 'SELF' && ctx.scope !== 'CHILDREN') this.access.assertCampus(ctx, b.campusId);
    const r = await this.prisma.tx(async (tx) => {
      const ticketNo = await this.seq.format(tx, ctx.institutionId, 'ticket', String(await this.settings.get(ctx.institutionId, 'numbering.ticketNo')));
      return tx.complaint.create({ data: { institutionId: ctx.institutionId, campusId: b.campusId, ticketNo, category: b.category, priority: b.priority, subject: b.subject, description: b.description, isAnonymous: b.isAnonymous, submittedById: ctx.userId } });
    });
    return { ...r, submittedById: r.isAnonymous ? null : r.submittedById };
  }

  private complaintScope(ctx: AccessContext): Prisma.ComplaintWhereInput {
    if (ctx.permissions.has('complaints:update') && ctx.scope !== 'SELF' && ctx.scope !== 'CHILDREN') return { institutionId: ctx.institutionId, ...(this.access.campusWhere(ctx) as object), ...(ctx.scope === 'OWN_CLASSES' ? { OR: [{ submittedById: ctx.userId }, { assignedToId: ctx.userId }] } : {}) };
    return { institutionId: ctx.institutionId, OR: [{ submittedById: ctx.userId }, { assignedToId: ctx.userId }] };
  }

  async complaints(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { status?: ComplaintStatus; priority?: string }) {
    const where: Prisma.ComplaintWhereInput = { AND: [this.complaintScope(ctx), q.status ? { status: q.status } : {}, q.priority ? { priority: q.priority as never } : {}, q.search ? { OR: [{ ticketNo: { contains: q.search } }, { subject: { contains: q.search, mode: 'insensitive' } }] } : {}] };
    const [items, total] = await Promise.all([this.prisma.complaint.findMany({ where, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.complaint.count({ where })]);
    return paged(items.map((c) => ({ ...c, submittedById: c.isAnonymous ? null : c.submittedById })), total, q.page, q.pageSize);
  }

  async complaint(ctx: AccessContext, id: string) {
    const c = await this.prisma.complaint.findFirst({
      where: { AND: [{ id }, this.complaintScope(ctx)] },
      include: {
        comments: { orderBy: { createdAt: 'asc' }, include: { author: { select: { fullName: true } } } },
        submittedBy: { select: { fullName: true } }, assignedTo: { select: { id: true, fullName: true } }, department: { select: { name: true } }, campus: { select: { name: true } },
      },
    });
    if (!c) throw notFound('Complaint');
    const staff = ctx.permissions.has('complaints:update') && ctx.scope !== 'SELF' && ctx.scope !== 'CHILDREN';
    // anonymous complaints never reveal who filed them, to anyone
    return {
      ...c, submittedById: c.isAnonymous ? null : c.submittedById, submittedBy: c.isAnonymous ? null : c.submittedBy,
      comments: c.comments.filter((x) => staff || !x.isInternal).map((x) => ({ ...x, author: c.isAnonymous && x.authorId === c.submittedById ? { fullName: 'Complainant' } : x.author })),
    };
  }

  async updateComplaint(ctx: AccessContext, id: string, b: { status?: ComplaintStatus; assignedToId?: string | null; departmentId?: string | null; priority?: string; resolution?: string; escalate?: boolean }) {
    const c = await this.complaint(ctx, id);
    if (b.status && b.status !== c.status && !COMPLAINT_FLOW[c.status].includes(b.status)) throw new DomainError('INVALID_TRANSITION', `Cannot move from ${c.status} to ${b.status}`);
    if (b.status === 'RESOLVED' && !b.resolution && !c.resolution) throw new DomainError('RESOLUTION_REQUIRED', 'Describe the resolution');
    if (b.status === 'REOPENED' && c.submittedById !== ctx.userId && !ctx.permissions.has('complaints:update')) throw forbidden();
    const r = await this.prisma.complaint.update({
      where: { id },
      data: {
        status: b.status ?? (b.assignedToId && c.status === 'OPEN' ? 'ASSIGNED' : undefined), assignedToId: b.assignedToId, departmentId: b.departmentId, priority: b.priority as never, resolution: b.resolution,
        escalationLevel: b.escalate ? { increment: 1 } : undefined, resolvedAt: b.status === 'RESOLVED' ? new Date() : undefined,
      },
    });
    if (b.assignedToId) await this.notify.toUser(ctx.institutionId, b.assignedToId, 'COMPLAINT_ASSIGNED', { ticket: c.ticketNo, subject: c.subject }, { channels: ['IN_APP'], link: `/complaints/${id}`, fallbackTitle: 'Complaint {{ticket}} assigned to you', fallbackBody: '{{subject}}' });
    if (c.submittedById && b.status) await this.notify.toUser(ctx.institutionId, c.submittedById, 'COMPLAINT_STATUS', { ticket: c.ticketNo, status: b.status.toLowerCase().replace('_', ' ') }, { channels: ['IN_APP'], fallbackTitle: 'Ticket {{ticket}} updated', fallbackBody: 'Status: {{status}}' });
    await this.audit.log(ctx, { action: 'COMPLAINT_UPDATE', module: 'complaints', recordId: id, oldValues: { status: c.status }, newValues: b });
    return r;
  }

  async comment(ctx: AccessContext, id: string, b: { body: string; isInternal: boolean; fileId?: string | null }) {
    await this.complaint(ctx, id);
    const staff = ctx.permissions.has('complaints:update') && ctx.scope !== 'SELF' && ctx.scope !== 'CHILDREN';
    return this.prisma.complaintComment.create({ data: { complaintId: id, authorId: ctx.userId, body: b.body, isInternal: staff && b.isInternal, fileId: b.fileId } });
  }

  async feedback(ctx: AccessContext, id: string, rating: number) {
    const c = await this.complaint(ctx, id);
    if (c.submittedById !== ctx.userId && !c.isAnonymous) throw forbidden('Only the submitter can rate the resolution');
    if (!['RESOLVED', 'CLOSED'].includes(c.status)) throw conflict('Rate after the complaint is resolved');
    return this.prisma.complaint.update({ where: { id }, data: { feedbackRating: rating, status: 'CLOSED' } });
  }

  // ------------------------------------------------------------ certificates
  private render(tpl: string, vars: Record<string, string>) {
    return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k: string) => vars[k] ?? '');
  }

  private async certificateVars(ctx: AccessContext, studentId?: string | null, employeeId?: string | null): Promise<Record<string, string>> {
    const inst = await this.prisma.institution.findUniqueOrThrow({ where: { id: ctx.institutionId } });
    const base = { institution: inst.name, date: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', dateStyle: 'long' }).format(new Date()) };
    if (studentId) {
      await this.access.assertStudent(ctx, studentId);
      const s = await this.prisma.student.findUniqueOrThrow({ where: { id: studentId }, include: { enrollments: { orderBy: { startDate: 'desc' }, include: { class: true, section: true, session: true, program: true } } } });
      const e = s.enrollments[0];
      return {
        ...base, student_name: `${s.firstName} ${s.lastName}`, father_name: s.fatherName, registration_no: s.registrationNo, dob: ymd(s.dateOfBirth), admission_date: ymd(s.admissionDate),
        class: e ? `${e.class.name}` : '', section: e?.section.name ?? '', session: e?.session.name ?? '', program: e?.program?.name ?? '', leaving_date: e?.endDate ? ymd(e.endDate) : ymd(todayPk()),
        status: s.status.toLowerCase(), he_she: s.gender === 'FEMALE' ? 'she' : 'he', his_her: s.gender === 'FEMALE' ? 'her' : 'his', son_daughter: s.gender === 'FEMALE' ? 'daughter' : 'son',
      };
    }
    if (employeeId) {
      const e = await this.prisma.employee.findFirst({ where: { id: employeeId, institutionId: ctx.institutionId }, include: { designation: true, department: true, salaryStructures: { orderBy: { effectiveFrom: 'desc' }, take: 1 } } });
      if (!e) throw notFound('Employee');
      this.access.assertCampus(ctx, e.campusId);
      return {
        ...base, employee_name: `${e.firstName} ${e.lastName}`, father_name: e.fatherName ?? '', employee_no: e.employeeNo, designation: e.designation?.name ?? '', department: e.department?.name ?? '',
        joining_date: ymd(e.joiningDate), leaving_date: e.leavingDate ? ymd(e.leavingDate) : 'to date', salary: e.salaryStructures[0] ? formatPKR(e.salaryStructures[0].basicSalary) : '',
        he_she: e.gender === 'FEMALE' ? 'she' : 'he', his_her: e.gender === 'FEMALE' ? 'her' : 'his',
      };
    }
    throw new DomainError('SUBJECT_REQUIRED', 'Choose a student or an employee');
  }

  async issueCertificate(ctx: AccessContext, b: z.infer<typeof certificateIssueSchema>) {
    const tpl = await this.prisma.documentTemplate.findFirst({ where: { id: b.templateId, institutionId: ctx.institutionId, isActive: true } });
    if (!tpl) throw notFound('Template');
    if (['NO_DUES', 'FEE_CLEARANCE'].includes(tpl.type) && b.studentId) {
      const due = await this.prisma.invoice.aggregate({ where: { studentId: b.studentId, status: { in: ['UNPAID', 'PARTIAL'] } }, _sum: { total: true, paidAmount: true } });
      const lib = await this.prisma.libraryFine.count({ where: { status: 'UNPAID', issue: { member: { studentId: b.studentId } } } });
      const books = await this.prisma.bookIssue.count({ where: { status: 'ISSUED', member: { studentId: b.studentId } } });
      if (D(due._sum.total ?? 0).minus(due._sum.paidAmount ?? 0).gt(0) || lib || books) throw new DomainError('DUES_OUTSTANDING', 'The student has outstanding fees, library fines or unreturned books');
    }
    const vars = { ...(await this.certificateVars(ctx, b.studentId, b.employeeId)), ...(b.extra ?? {}) };
    const r = await this.prisma.tx(async (tx) => {
      const certificateNo = await this.seq.format(tx, ctx.institutionId, `cert:${tpl.type}`, String(await this.settings.get(ctx.institutionId, 'numbering.certificateNo')));
      const verificationCode = this.crypto.randomToken(12);
      const prev = await tx.certificate.findFirst({ where: { templateId: tpl.id, studentId: b.studentId ?? undefined, employeeId: b.employeeId ?? undefined, status: 'ISSUED' }, orderBy: { issuedAt: 'desc' } });
      const publicData = { type: tpl.type, name: vars.student_name ?? vars.employee_name, registrationNo: vars.registration_no ?? vars.employee_no, issuedOn: ymd(todayPk()) };
      return tx.certificate.create({ data: { institutionId: ctx.institutionId, templateId: tpl.id, type: tpl.type, certificateNo, verificationCode, studentId: b.studentId, employeeId: b.employeeId, publicData, data: { ...vars, certificate_no: certificateNo }, issuedById: ctx.userId, reissueOfId: prev?.id ?? null } });
    });
    await this.audit.log(ctx, { action: 'CERTIFICATE_ISSUED', module: 'certificates', recordId: r.id, newValues: { type: tpl.type, certificateNo: r.certificateNo } });
    return r;
  }

  async certificates(ctx: AccessContext, q: { page: number; pageSize: number; search?: string; studentId?: string; employeeId?: string; type?: string }) {
    if (q.studentId) await this.access.assertStudent(ctx, q.studentId);
    const own = ctx.scope === 'SELF' ? { studentId: ctx.studentId } : ctx.scope === 'CHILDREN' ? { studentId: { in: ctx.childStudentIds } } : {};
    const where: Prisma.CertificateWhereInput = {
      institutionId: ctx.institutionId, ...own, ...(q.studentId ? { studentId: q.studentId } : {}), ...(q.employeeId ? { employeeId: q.employeeId } : {}), ...(q.type ? { type: q.type } : {}),
      ...(q.search ? { OR: [{ certificateNo: { contains: q.search, mode: 'insensitive' } }, { student: { OR: [{ firstName: { contains: q.search, mode: 'insensitive' } }, { lastName: { contains: q.search, mode: 'insensitive' } }, { registrationNo: { contains: q.search, mode: 'insensitive' } }] } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.certificate.findMany({ where, orderBy: { issuedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.certificate.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async certificatePdf(ctx: AccessContext, id: string) {
    const c = await this.prisma.certificate.findFirst({ where: { id, institutionId: ctx.institutionId }, include: { template: true } });
    if (!c) throw notFound('Certificate');
    if (c.studentId) await this.access.assertStudent(ctx, c.studentId);
    const brand = await this.exporter.branding(ctx.institutionId);
    const qr = await this.exporter.qr(`${env().NEXT_PUBLIC_WEBSITE_URL}/verify/certificate/${c.verificationCode}`);
    const html = this.render(c.template?.body ?? '', c.data as Record<string, string>);
    const blocks = html.replace(/\r/g, '').split(/(?=<h[1-3][^>]*>)|<\/p>|<br\s*\/?>/i).map((s) => s.trim()).filter(Boolean);
    const landscape = c.template?.orientation === 'landscape';
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      doc.rect(18, 18, doc.page.width - 36, doc.page.height - 36).lineWidth(3).strokeColor(brand.primary).stroke();
      doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(1).strokeColor(brand.accent).stroke();
      doc.y = 40;
      this.exporter.letterhead(doc, brand, 40);
      doc.moveDown(0.5).font('Helvetica').fontSize(8).fillColor('#555').text(`No. ${c.certificateNo}`, { align: 'right' });
      for (const block of blocks) {
        const isHeading = /^<h[1-3]/i.test(block);
        const text = block.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
        if (!text) continue;
        if (isHeading) doc.moveDown(0.6).font('Helvetica-Bold').fontSize(18).fillColor(brand.primary).text(text, { align: 'center' }).moveDown(0.6);
        else doc.font('Helvetica').fontSize(11.5).fillColor('#111').text(text, { align: 'justify', lineGap: 4 }).moveDown(0.6);
      }
      if (c.status === 'REVOKED') doc.save().rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] }).fontSize(70).fillColor('#cc0000', 0.25).text('REVOKED', 60, doc.page.height / 2 - 40, { align: 'center' }).restore();
      const sy = doc.page.height - 110;
      doc.image(qr, 50, sy - 20, { width: 70 });
      doc.fontSize(7).fillColor('#555').text(`Verify at ${env().NEXT_PUBLIC_WEBSITE_URL}/verify/certificate/${c.verificationCode}`, 50, sy + 55, { width: 250 });
      doc.moveTo(doc.page.width - 220, sy + 30).lineTo(doc.page.width - 60, sy + 30).strokeColor('#333').stroke();
      doc.fontSize(9).fillColor('#111').text('Principal', doc.page.width - 220, sy + 34, { width: 160, align: 'center' });
    }, { size: (c.template?.pageSize as 'A4') ?? 'A4', layout: landscape ? 'landscape' : 'portrait', margin: 50 });
    return this.exporter.pdfFile(pdf, `certificate-${c.certificateNo}`);
  }

  async revoke(ctx: AccessContext, id: string, reason: string) {
    const c = await this.prisma.certificate.findFirst({ where: { id, institutionId: ctx.institutionId } });
    if (!c) throw notFound('Certificate');
    if (c.status === 'REVOKED') throw conflict('Already revoked');
    const r = await this.prisma.certificate.update({ where: { id }, data: { status: 'REVOKED', revokedAt: new Date(), revokeReason: reason } });
    await this.audit.log(ctx, { action: 'CERTIFICATE_REVOKED', module: 'certificates', recordId: id, newValues: { reason } });
    return r;
  }

  /** Public verification returns only the minimum (type, partial name, number, dates, status). */
  async verifyCertificate(code: string) {
    const c = await this.prisma.certificate.findUnique({ where: { verificationCode: code } });
    if (!c) throw notFound('Certificate');
    const p = c.publicData as { type: string; name?: string; registrationNo?: string; issuedOn: string };
    const inst = await this.prisma.institution.findUnique({ where: { id: c.institutionId }, select: { name: true } });
    const name = p.name ? p.name.split(' ').map((w, i) => (i === 0 ? w : `${w.charAt(0)}.`)).join(' ') : null;
    return { valid: c.status === 'ISSUED', status: c.status, certificateNo: c.certificateNo, type: p.type, name, issuedOn: p.issuedOn, institution: inst?.name, revokedOn: c.revokedAt ? ymd(c.revokedAt) : null };
  }

  // ------------------------------------------------------------ parent-teacher meetings
  async bookMeeting(ctx: AccessContext, b: { studentId: string; teacherId: string; scheduledAt: string; agenda?: string }) {
    if (!ctx.guardianId || !ctx.childStudentIds.includes(b.studentId)) throw forbidden('Only a linked parent can book a meeting');
    const teaches = await this.prisma.teacherAssignment.count({ where: { teacherId: b.teacherId, section: { enrollments: { some: { studentId: b.studentId, status: 'ACTIVE' } } } } });
    if (!teaches) throw new DomainError('NOT_TEACHER', "This teacher does not teach the child's section");
    const m = await this.prisma.parentTeacherMeeting.create({ data: { studentId: b.studentId, guardianId: ctx.guardianId, teacherId: b.teacherId, scheduledAt: new Date(b.scheduledAt), agenda: b.agenda } });
    const t = await this.prisma.teacher.findUnique({ where: { id: b.teacherId }, include: { employee: true } });
    if (t?.employee.userId) await this.notify.toUser(ctx.institutionId, t.employee.userId, 'PTM_REQUEST', { when: new Date(b.scheduledAt).toLocaleString('en-PK', { timeZone: 'Asia/Karachi' }) }, { channels: ['IN_APP'], fallbackTitle: 'Parent-teacher meeting request', fallbackBody: 'Requested for {{when}}' });
    return m;
  }

  async meetings(ctx: AccessContext) {
    // parents see their own bookings, teachers theirs, staff with communication access their campuses'
    const where: Prisma.ParentTeacherMeetingWhereInput = ctx.guardianId ? { guardianId: ctx.guardianId, student: { institutionId: ctx.institutionId } }
      : ctx.scope === 'SELF' ? { studentId: ctx.studentId ?? '-', student: { institutionId: ctx.institutionId } }
      : ctx.teacherId ? { teacherId: ctx.teacherId, student: { institutionId: ctx.institutionId } }
      : { student: { institutionId: ctx.institutionId, ...(this.access.campusWhere(ctx) as object) } };
    if (!ctx.guardianId && !ctx.teacherId && ctx.scope !== 'SELF' && !ctx.permissions.has('communication:read')) throw forbidden();
    // a student without a guardian link sees only meetings about themself; other staff need communication access
    if (ctx.scope === 'CHILDREN' && !ctx.guardianId) throw forbidden();
    return this.prisma.parentTeacherMeeting.findMany({
      where, orderBy: { scheduledAt: 'desc' }, take: 200,
      include: { student: { select: { firstName: true, lastName: true, registrationNo: true } }, guardian: { select: { fullName: true, phone: true } }, teacher: { select: { employee: { select: { firstName: true, lastName: true } } } } },
    });
  }

  async decideMeeting(ctx: AccessContext, id: string, b: { status: 'APPROVED' | 'REJECTED' | 'CANCELLED'; notes?: string }) {
    const m = await this.prisma.parentTeacherMeeting.findUnique({ where: { id } });
    if (!m) throw notFound('Meeting');
    if (m.teacherId !== ctx.teacherId && !(b.status === 'CANCELLED' && m.guardianId === ctx.guardianId)) throw forbidden();
    const r = await this.prisma.parentTeacherMeeting.update({ where: { id }, data: { status: b.status, notes: b.notes } });
    const g = await this.prisma.guardian.findUnique({ where: { id: m.guardianId } });
    if (g?.userId && m.teacherId === ctx.teacherId) await this.notify.toUser(ctx.institutionId, g.userId, 'PTM_DECISION', { status: b.status.toLowerCase() }, { channels: ['IN_APP', 'SMS'], fallbackTitle: 'Meeting request {{status}}', fallbackBody: 'Your parent-teacher meeting request was {{status}}.' });
    return r;
  }

  // ------------------------------------------------------------ portal
  async children(ctx: AccessContext) {
    const ids = ctx.scope === 'SELF' ? [ctx.studentId] : ctx.childStudentIds;
    const students = await this.prisma.student.findMany({
      where: { id: { in: ids.filter(Boolean) as string[] } },
      select: { id: true, firstName: true, lastName: true, registrationNo: true, photoFileId: true, status: true, enrollments: { where: { status: 'ACTIVE' }, select: { sectionId: true, rollNo: true, class: { select: { name: true } }, section: { select: { name: true } }, session: { select: { id: true, name: true } } } } },
    });
    return Promise.all(students.map(async (s) => {
      const [att, dues, lastResult, unreadAnnouncements] = await Promise.all([
        this.prisma.studentAttendance.groupBy({ by: ['status'], where: { studentId: s.id, session: { scope: 'DAILY', date: { gte: new Date(Date.now() - 30 * 86_400_000) } } }, _count: { _all: true } }),
        this.prisma.invoice.aggregate({ where: { studentId: s.id, status: { in: ['UNPAID', 'PARTIAL'] } }, _sum: { total: true, paidAmount: true }, _min: { dueDate: true } }),
        this.prisma.result.findFirst({ where: { studentId: s.id, examination: { status: 'PUBLISHED' } }, orderBy: { computedAt: 'desc' }, select: { id: true, percentage: true, grade: true, examination: { select: { name: true } } } }),
        this.prisma.announcement.count({ where: { institutionId: ctx.institutionId, status: 'PUBLISHED', audience: { in: ['STUDENTS', 'PARENTS', 'ALL'] } } }),
      ]);
      const counts = Object.fromEntries(att.map((a) => [a.status, a._count._all]));
      const working = Object.entries(counts).filter(([k]) => !['HOLIDAY', 'EXCUSED'].includes(k)).reduce((a, [, v]) => a + (v as number), 0);
      const present = (counts.PRESENT ?? 0) + (counts.LATE ?? 0) + (counts.HALF_DAY ?? 0) * 0.5;
      return {
        ...s, enrollment: s.enrollments[0] ?? null, enrollments: undefined,
        attendance30d: working ? ((present / working) * 100).toFixed(1) : null,
        outstanding: D(dues._sum.total ?? 0).minus(D(dues._sum.paidAmount ?? 0)).toFixed(2), nextDue: dues._min.dueDate,
        latestResult: lastResult, announcements: unreadAnnouncements,
      };
    }));
  }

  async portalAnnouncements(ctx: AccessContext) {
    const audience = ctx.scope === 'SELF' ? ['STUDENTS', 'ALL'] : ctx.scope === 'CHILDREN' ? ['PARENTS', 'ALL'] : ['STAFF', 'ALL', 'STUDENTS', 'PARENTS'];
    const now = new Date();
    return this.prisma.announcement.findMany({ where: { institutionId: ctx.institutionId, audience: { in: audience }, OR: [{ status: 'PUBLISHED' }, { status: 'SCHEDULED', startsAt: { lte: now } }], AND: [{ OR: [{ endsAt: null }, { endsAt: { gte: now } }] }] }, orderBy: [{ isEmergency: 'desc' }, { createdAt: 'desc' }], take: 30 });
  }

  async studentTimetable(ctx: AccessContext, studentId: string) {
    await this.access.assertStudent(ctx, studentId);
    const e = await this.prisma.enrollment.findFirst({ where: { studentId, status: 'ACTIVE' } });
    if (!e) return null;
    const t = await this.prisma.timetable.findFirst({ where: { sectionId: e.sectionId, sessionId: e.sessionId, status: 'PUBLISHED' }, include: { slots: true } });
    if (!t) return null;
    const subjects = await this.prisma.subject.findMany({ where: { id: { in: t.slots.map((s) => s.subjectId) } } });
    const teachers = await this.prisma.teacher.findMany({ where: { id: { in: t.slots.flatMap((s) => [s.teacherId, s.substituteTeacherId]).filter(Boolean) as string[] } }, include: { employee: { select: { firstName: true, lastName: true } } } });
    const section = await this.prisma.section.findUnique({ where: { id: e.sectionId }, select: { shiftId: true, roomId: true } });
    const periods = section?.shiftId ? await this.prisma.periodDefinition.findMany({ where: { shiftId: section.shiftId }, orderBy: [{ periodNo: 'asc' }] }) : [];
    const rooms = await this.prisma.classroom.findMany({ where: { id: { in: [...t.slots.map((s) => s.classroomId), section?.roomId].filter(Boolean) as string[] } }, select: { id: true, name: true } });
    return {
      id: t.id,
      periods: periods.map((p) => ({ day: p.day, periodNo: p.periodNo, startTime: p.startTime, endTime: p.endTime, isBreak: p.isBreak })),
      slots: t.slots.map((s) => ({
        day: s.day, periodNo: s.periodNo, subject: subjects.find((x) => x.id === s.subjectId)?.name,
        teacher: (() => { const x = teachers.find((tt) => tt.id === (s.substituteTeacherId ?? s.teacherId)); return x ? `${x.employee.firstName} ${x.employee.lastName}` : null; })(),
        room: rooms.find((r) => r.id === (s.classroomId ?? section?.roomId))?.name ?? null,
      })),
    };
  }

  async studentTeachers(ctx: AccessContext, studentId: string) {
    await this.access.assertStudent(ctx, studentId);
    const e = await this.prisma.enrollment.findFirst({ where: { studentId, status: 'ACTIVE' } });
    if (!e) return [];
    const as = await this.prisma.teacherAssignment.findMany({ where: { sectionId: e.sectionId, sessionId: e.sessionId }, include: { teacher: { include: { employee: { select: { firstName: true, lastName: true } } } } } });
    const subjects = await this.prisma.subject.findMany({ where: { id: { in: as.map((a) => a.subjectId).filter(Boolean) as string[] } } });
    return as.map((a) => ({ teacherId: a.teacherId, name: `${a.teacher.employee.firstName} ${a.teacher.employee.lastName}`, subject: subjects.find((s) => s.id === a.subjectId)?.name ?? null, isClassTeacher: a.isClassTeacher }));
  }

  async requestCertificate(ctx: AccessContext, b: { studentId: string; type: string; reason: string }) {
    await this.access.assertStudent(ctx, b.studentId);
    const s = await this.prisma.student.findUniqueOrThrow({ where: { id: b.studentId } });
    return this.createComplaint(ctx, { campusId: s.campusId, category: 'CERTIFICATE_REQUEST', priority: 'MEDIUM', subject: `Certificate request: ${b.type}`, description: `${b.reason}\n\nStudent: ${s.registrationNo}`, isAnonymous: false });
  }
}

const cq = paginationQuery.extend({ status: z.nativeEnum(ComplaintStatus).optional(), priority: z.string().optional() });

@ApiTags('Communication, Complaints, Certificates, Portal')
@Controller()
export class EngagementController {
  constructor(private svc: EngagementService, private prisma: PrismaService) {}

  @Get('notifications') mine(@CurrentUser() ctx: AccessContext, @Query('unread') unread?: string) { return this.svc.myNotifications(ctx, unread === 'true'); }
  @Post('notifications/read') @HttpCode(200) read(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ ids: z.union([z.array(uuid), z.literal('all')]) }))) b: { ids: string[] | 'all' }) { return this.svc.markRead(ctx, b.ids); }
  /** Web Push: the public VAPID key browsers need to subscribe (null when push is not configured). */
  @Get('notifications/push/config') pushConfig() { return { publicKey: env().VAPID_PUBLIC_KEY ?? null, sandbox: !env().VAPID_PUBLIC_KEY || !env().VAPID_PRIVATE_KEY }; }

  @Get('notifications/push/subscriptions')
  pushSubs(@CurrentUser() ctx: AccessContext) { return this.prisma.pushSubscription.findMany({ where: { userId: ctx.userId }, select: { id: true, userAgent: true, createdAt: true, lastUsedAt: true }, orderBy: { createdAt: 'desc' } }); }

  @Post('notifications/push/subscribe')
  async pushSubscribe(@CurrentUser() ctx: AccessContext, @Req() req: Request, @Body(new ZodPipe(pushSubscriptionSchema)) b: z.infer<typeof pushSubscriptionSchema>) {
    const data = { userId: ctx.userId, p256dh: b.keys.p256dh, auth: b.keys.auth, userAgent: String(req.headers['user-agent'] ?? '').slice(0, 300) || null };
    // an endpoint belongs to one browser; re-subscribing from a shared browser moves it to the signed-in user
    const r = await this.prisma.pushSubscription.upsert({ where: { endpoint: b.endpoint }, create: { endpoint: b.endpoint, ...data }, update: data, select: { id: true } });
    return r;
  }

  @Post('notifications/push/unsubscribe')
  async pushUnsubscribe(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ endpoint: z.string().url().max(1000).optional(), id: uuid.optional() }))) b: { endpoint?: string; id?: string }) {
    const r = await this.prisma.pushSubscription.deleteMany({ where: { userId: ctx.userId, ...(b.id ? { id: b.id } : { endpoint: b.endpoint ?? '' }) } });
    return { removed: r.count };
  }

  @Get('notifications/preferences') prefs(@CurrentUser() ctx: AccessContext) { return this.svc.preferences(ctx); }
  @Put('notifications/preferences') setPrefs(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ preferences: z.array(z.object({ category: z.string().max(40), channel: z.nativeEnum(Channel), enabled: z.boolean() })) }))) b: { preferences: Array<{ category: string; channel: Channel; enabled: boolean }> }) { return this.svc.setPreferences(ctx, b.preferences); }

  @Post('communication/send') @Permissions('communication:create') send(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(messageSendSchema)) b: z.infer<typeof messageSendSchema>) { return this.svc.send(ctx, b); }
  @Get('communication/batches') @Permissions('communication:read') batches(@CurrentUser() ctx: AccessContext) { return this.svc.batches(ctx); }
  @Get('communication/messages') @Permissions('communication:read') messages(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ status: z.string().optional(), channel: z.string().optional(), batchId: uuid.optional() }))) q: never) { return this.svc.messages(ctx, q); }
  @Post('communication/retry') @Permissions('communication:update') retry(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ batchId: uuid.optional() }))) b: { batchId?: string }) { return this.svc.retryFailed(ctx, b.batchId); }

  @Post('complaints') @Permissions('complaints:create') complain(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(complaintSchema)) b: z.infer<typeof complaintSchema>) { return this.svc.createComplaint(ctx, b); }
  @Get('complaints') @Permissions('complaints:read') complaints(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(cq)) q: z.infer<typeof cq>) { return this.svc.complaints(ctx, q); }
  @Get('complaints/:id') @Permissions('complaints:read') complaint(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.complaint(ctx, id); }
  @Put('complaints/:id') @Permissions('complaints:update') update(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ status: z.nativeEnum(ComplaintStatus).optional(), assignedToId: uuid.nullable().optional(), departmentId: uuid.nullable().optional(), priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(), resolution: z.string().max(3000).optional(), escalate: z.boolean().optional() }))) b: never) { return this.svc.updateComplaint(ctx, id, b); }
  @Post('complaints/:id/reopen') @Permissions('complaints:create') reopen(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.updateComplaint(ctx, id, { status: 'REOPENED' }); }
  @Post('complaints/:id/comments') @Permissions('complaints:read') comment(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ body: z.string().min(1).max(5000), isInternal: z.boolean().default(false), fileId: uuid.nullable().optional() }))) b: never) { return this.svc.comment(ctx, id, b); }
  @Post('complaints/:id/feedback') @Permissions('complaints:create') feedback(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ rating: z.number().int().min(1).max(5) }))) b: { rating: number }) { return this.svc.feedback(ctx, id, b.rating); }

  @Post('certificates') @Permissions('certificates:create') issue(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(certificateIssueSchema)) b: z.infer<typeof certificateIssueSchema>) { return this.svc.issueCertificate(ctx, b); }
  @Get('certificates') @Permissions('certificates:read') list(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ studentId: uuid.optional(), employeeId: uuid.optional(), type: z.string().max(40).optional() }))) q: never) { return this.svc.certificates(ctx, q); }
  @Get('certificates/:id/pdf') @Permissions('certificates:read') pdf(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.certificatePdf(ctx, id); }
  @Post('certificates/:id/revoke') @Permissions('certificates:delete') revoke(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ reason: z.string().min(5).max(300) }))) b: { reason: string }) { return this.svc.revoke(ctx, id, b.reason); }
  @Public() @Get('public/certificates/verify/:code') verify(@Param('code') code: string) { return this.svc.verifyCertificate(code.slice(0, 40)); }

  @Post('meetings') @Permissions('communication:create') book(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ studentId: uuid, teacherId: uuid, scheduledAt: isoDateTime, agenda: z.string().max(1000).optional() }))) b: never) { return this.svc.bookMeeting(ctx, b); }
  @Get('meetings') meetings(@CurrentUser() ctx: AccessContext) { return this.svc.meetings(ctx); }
  @Post('meetings/:id/decision') decideMeeting(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ status: z.enum(['APPROVED', 'REJECTED', 'CANCELLED']), notes: z.string().max(1000).optional() }))) b: never) { return this.svc.decideMeeting(ctx, id, b); }

  @Get('portal/children') @Permissions('students:read') children(@CurrentUser() ctx: AccessContext) { return this.svc.children(ctx); }
  @Get('portal/announcements') announcements(@CurrentUser() ctx: AccessContext) { return this.svc.portalAnnouncements(ctx); }
  @Get('portal/students/:id/timetable') @Permissions('timetable:read') timetable(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.studentTimetable(ctx, id); }
  @Get('portal/students/:id/teachers') @Permissions('students:read') teachers(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.svc.studentTeachers(ctx, id); }
  @Post('portal/certificate-requests') @Permissions('complaints:create') certReq(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ studentId: uuid, type: z.string().min(3).max(60), reason: z.string().min(5).max(500) }))) b: never) { return this.svc.requestCertificate(ctx, b); }
}

@Module({ controllers: [EngagementController], providers: [EngagementService] })
export class EngagementModule {}
