import { Body, Controller, Get, Injectable, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { bookIssueSchema, bookReturnSchema, D, hostelAllocateSchema, isoDate, money, moneyStr, paginationQuery, transportAllocateSchema, uuid } from '@edusphere/validation';
import { PrismaService } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { CurrentUser, Permissions } from '../../common/auth.decorators';
import { AuditService, SequenceService, SettingsService } from '../../common/platform.services';
import { CryptoService } from '../../common/crypto.service';
import { ExportService } from '../../common/export.service';
import { conflict, dateOnly, DomainError, notFound, paged, todayPk, ymd, ZodPipe } from '../../common/http';

const bookSchema = z.object({
  isbn: z.string().regex(/^[0-9Xx-]{10,17}$/).nullable().optional(),
  title: z.string().min(1).max(250), subtitle: z.string().max(250).nullable().optional(), edition: z.string().max(40).nullable().optional(),
  publishYear: z.number().int().min(1500).max(2100).nullable().optional(), language: z.string().max(30).default('English'),
  categoryId: uuid.nullable().optional(), publisherId: uuid.nullable().optional(), authorIds: z.array(uuid).default([]), digitalUrl: z.string().url().nullable().optional(),
});
const copiesSchema = z.object({ campusId: uuid, count: z.number().int().min(1).max(200), shelf: z.string().max(40).optional(), price: moneyStr.optional(), acquiredOn: isoDate.optional() });

@Injectable()
export class LibraryService {
  constructor(private prisma: PrismaService, private access: AccessService, private audit: AuditService, private seq: SequenceService, private settings: SettingsService, private exporter: ExportService) {}

  async books(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { categoryId?: string }) {
    const where: Prisma.BookWhereInput = {
      institutionId: ctx.institutionId, ...(q.categoryId ? { categoryId: q.categoryId } : {}),
      ...(q.search ? { OR: [{ title: { contains: q.search, mode: 'insensitive' } }, { isbn: { contains: q.search } }, { authors: { some: { author: { name: { contains: q.search, mode: 'insensitive' } } } } }, { copies: { some: { OR: [{ accessionNo: q.search }, { barcode: q.search }] } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.book.findMany({
        where, orderBy: { title: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { category: true, publisher: true, authors: { include: { author: true } }, copies: { where: this.access.campusWhere(ctx) as Prisma.BookCopyWhereInput, select: { id: true, status: true, accessionNo: true, barcode: true, shelf: true } } },
      }),
      this.prisma.book.count({ where }),
    ]);
    return paged(items.map((b) => ({ ...b, available: b.copies.filter((c) => c.status === 'AVAILABLE').length, totalCopies: b.copies.length })), total, q.page, q.pageSize);
  }

  async saveBook(ctx: AccessContext, b: z.infer<typeof bookSchema>, id?: string) {
    const { authorIds, ...data } = b;
    const r = id
      ? await this.prisma.book.update({ where: { id }, data: { ...data, authors: { deleteMany: {}, create: authorIds.map((a) => ({ authorId: a })) } } })
      : await this.prisma.book.create({ data: { ...data, institutionId: ctx.institutionId, authors: { create: authorIds.map((a) => ({ authorId: a })) } } });
    await this.audit.log(ctx, { action: id ? 'UPDATE' : 'CREATE', module: 'library', recordId: r.id, newValues: b });
    return r;
  }

  /** Adds N physical copies, each with its own accession number and barcode. */
  async addCopies(ctx: AccessContext, bookId: string, b: z.infer<typeof copiesSchema>) {
    this.access.assertCampus(ctx, b.campusId);
    const book = await this.prisma.book.findFirst({ where: { id: bookId, institutionId: ctx.institutionId } });
    if (!book) throw notFound('Book');
    const campus = await this.prisma.campus.findUniqueOrThrow({ where: { id: b.campusId } });
    return this.prisma.tx(async (tx) => {
      const out = [];
      for (let i = 0; i < b.count; i++) {
        const accessionNo = await this.seq.format(tx, ctx.institutionId, `accession:${campus.code}`, 'ACC-{SEQ:6}');
        out.push(await tx.bookCopy.create({ data: { bookId, campusId: b.campusId, accessionNo, barcode: `${campus.code}-${accessionNo}`, shelf: b.shelf, price: b.price, acquiredOn: b.acquiredOn ? dateOnly(b.acquiredOn) : null } }));
      }
      return out;
    });
  }

  async member(ctx: AccessContext, b: { campusId: string; studentId?: string | null; employeeId?: string | null; maxBooks?: number; loanDays?: number }) {
    this.access.assertCampus(ctx, b.campusId);
    if (!!b.studentId === !!b.employeeId) throw new DomainError('OWNER', 'Choose a student or an employee');
    if (b.studentId) await this.access.assertStudent(ctx, b.studentId);
    const owner = b.studentId ? await this.prisma.student.findUniqueOrThrow({ where: { id: b.studentId } }) : await this.prisma.employee.findUniqueOrThrow({ where: { id: b.employeeId! } });
    const cardNo = `LIB-${'registrationNo' in owner ? owner.registrationNo : owner.employeeNo}`;
    return this.prisma.libraryMember.upsert({
      where: b.studentId ? { studentId: b.studentId } : { employeeId: b.employeeId! },
      create: { campusId: b.campusId, cardNo, studentId: b.studentId ?? null, employeeId: b.employeeId ?? null, maxBooks: b.maxBooks ?? (b.studentId ? 3 : 5), loanDays: b.loanDays ?? 14 },
      update: { maxBooks: b.maxBooks, loanDays: b.loanDays, isActive: true },
    });
  }

  async issue(ctx: AccessContext, b: z.infer<typeof bookIssueSchema>) {
    const r = await this.prisma.tx(async (tx) => {
      const [copy] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM book_copies WHERE barcode = ${b.copyBarcode} FOR UPDATE`;
      if (!copy) throw notFound('Book copy');
      const c = await tx.bookCopy.findUniqueOrThrow({ where: { id: copy.id }, include: { book: true } });
      this.access.assertCampus(ctx, c.campusId);
      if (c.status !== 'AVAILABLE' && c.status !== 'RESERVED') throw conflict(`This copy is not available (${c.status.toLowerCase()})`);
      const m = await tx.libraryMember.findUnique({ where: { cardNo: b.memberCardNo } });
      if (!m || !m.isActive) throw notFound('Active library member');
      if (m.studentId) {
        const s = await tx.student.findUnique({ where: { id: m.studentId } });
        if (s?.status !== 'ACTIVE') throw new DomainError('MEMBER_INACTIVE', 'The student is not active');
      }
      const open = await tx.bookIssue.count({ where: { memberId: m.id, status: 'ISSUED' } });
      if (open >= m.maxBooks) throw new DomainError('LIMIT_REACHED', `Member already has ${open} book(s) (limit ${m.maxBooks})`);
      const unpaid = await tx.libraryFine.aggregate({ where: { issue: { memberId: m.id }, status: 'UNPAID' }, _sum: { amount: true } });
      if (D(unpaid._sum.amount ?? 0).gt(500)) throw new DomainError('FINES_DUE', 'Clear outstanding library fines first');
      if (c.status === 'RESERVED') {
        const resv = await tx.reservation.findFirst({ where: { bookId: c.bookId, status: 'READY' }, orderBy: { createdAt: 'asc' } });
        if (resv && resv.memberId !== m.id) throw conflict('This copy is reserved for another member');
        if (resv) await tx.reservation.update({ where: { id: resv.id }, data: { status: 'FULFILLED' } });
      }
      const due = b.dueDate ? dateOnly(b.dueDate) : new Date(todayPk().getTime() + m.loanDays * 86_400_000);
      const issue = await tx.bookIssue.create({ data: { copyId: c.id, memberId: m.id, dueDate: due, issuedById: ctx.userId } });
      await tx.bookCopy.update({ where: { id: c.id }, data: { status: 'ISSUED' } });
      return { ...issue, title: c.book.title };
    });
    await this.audit.log(ctx, { action: 'BOOK_ISSUE', module: 'library', recordId: r.id, newValues: b });
    return r;
  }

  async finePolicy(institutionId: string) {
    const [perDay, max] = await Promise.all([this.settings.get(institutionId, 'library.finePerDay'), this.settings.get(institutionId, 'library.maxFine')]);
    return { perDay: D(String(perDay)), max: D(String(max)) };
  }

  /** Return with automatic overdue fine; LOST charges the copy price, DAMAGED a configurable share. */
  async return(ctx: AccessContext, b: z.infer<typeof bookReturnSchema>) {
    const policy = await this.finePolicy(ctx.institutionId);
    const r = await this.prisma.tx(async (tx) => {
      const c = await tx.bookCopy.findUnique({ where: { barcode: b.copyBarcode } });
      if (!c) throw notFound('Book copy');
      this.access.assertCampus(ctx, c.campusId);
      const issue = await tx.bookIssue.findFirst({ where: { copyId: c.id, status: 'ISSUED' } });
      if (!issue) throw conflict('This copy is not currently issued');
      const today = todayPk();
      const daysLate = Math.max(0, Math.floor((today.getTime() - issue.dueDate.getTime()) / 86_400_000));
      const fines: Array<{ reason: string; amount: string }> = [];
      if (daysLate > 0) fines.push({ reason: 'OVERDUE', amount: money(Prisma.Decimal.min(policy.perDay.mul(daysLate) as never, policy.max as never)).toFixed(2) });
      if (b.condition === 'LOST') fines.push({ reason: 'LOST', amount: money(c.price ?? 1000).toFixed(2) });
      if (b.condition === 'DAMAGED') fines.push({ reason: 'DAMAGED', amount: money(D(c.price ?? 1000).mul('0.5')).toFixed(2) });
      await tx.bookIssue.update({ where: { id: issue.id }, data: { returnedAt: new Date(), status: b.condition === 'LOST' ? 'LOST' : 'RETURNED' } });
      const waiting = await tx.reservation.findFirst({ where: { bookId: c.bookId, status: 'WAITING' }, orderBy: { createdAt: 'asc' } });
      const newStatus = b.condition === 'LOST' ? 'LOST' : b.condition === 'DAMAGED' ? 'DAMAGED' : waiting ? 'RESERVED' : 'AVAILABLE';
      await tx.bookCopy.update({ where: { id: c.id }, data: { status: newStatus } });
      if (waiting && newStatus === 'RESERVED') await tx.reservation.update({ where: { id: waiting.id }, data: { status: 'READY' } });
      for (const f of fines) await tx.libraryFine.create({ data: { issueId: issue.id, reason: f.reason, amount: f.amount } });
      return { issueId: issue.id, daysLate, fines, copyStatus: newStatus };
    });
    await this.audit.log(ctx, { action: 'BOOK_RETURN', module: 'library', recordId: r.issueId, newValues: { ...b, fines: r.fines } });
    return r;
  }

  async renew(ctx: AccessContext, issueId: string) {
    const i = await this.prisma.bookIssue.findUnique({ where: { id: issueId }, include: { copy: true, member: true } });
    if (!i || i.status !== 'ISSUED') throw notFound('Open issue');
    this.access.assertCampus(ctx, i.copy.campusId);
    if (i.renewCount >= 2) throw new DomainError('RENEW_LIMIT', 'Maximum renewals reached');
    if (i.dueDate < todayPk()) throw new DomainError('OVERDUE', 'Overdue books must be returned first');
    if (await this.prisma.reservation.count({ where: { bookId: i.copy.bookId, status: 'WAITING' } })) throw conflict('Another member has reserved this book');
    return this.prisma.bookIssue.update({ where: { id: issueId }, data: { dueDate: new Date(i.dueDate.getTime() + i.member.loanDays * 86_400_000), renewCount: { increment: 1 } } });
  }

  async reserve(ctx: AccessContext, bookId: string, memberCardNo: string) {
    const m = await this.prisma.libraryMember.findUnique({ where: { cardNo: memberCardNo } });
    if (!m) throw notFound('Member');
    if (m.studentId) await this.access.assertStudent(ctx, m.studentId);
    const available = await this.prisma.bookCopy.count({ where: { bookId, status: 'AVAILABLE', campusId: m.campusId } });
    if (available) throw conflict('A copy is available - issue it directly');
    if (await this.prisma.reservation.count({ where: { bookId, memberId: m.id, status: { in: ['WAITING', 'READY'] } } })) throw conflict('Already reserved');
    return this.prisma.reservation.create({ data: { bookId, memberId: m.id } });
  }

  async issues(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { status?: string; overdue?: boolean; memberId?: string }) {
    let memberFilter: Prisma.BookIssueWhereInput = {};
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') {
      const ids = ctx.scope === 'SELF' ? [ctx.studentId] : ctx.childStudentIds;
      memberFilter = { member: { studentId: { in: ids.filter(Boolean) as string[] } } };
    }
    const where: Prisma.BookIssueWhereInput = {
      copy: this.access.campusWhere(ctx) as Prisma.BookCopyWhereInput, ...memberFilter,
      ...(q.status ? { status: q.status as never } : {}), ...(q.memberId ? { memberId: q.memberId } : {}),
      ...(q.overdue ? { status: 'ISSUED', dueDate: { lt: todayPk() } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.bookIssue.findMany({ where, orderBy: { issuedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { copy: { include: { book: { select: { title: true } } } }, member: { include: { student: { select: { firstName: true, lastName: true, registrationNo: true } }, employee: { select: { firstName: true, lastName: true, employeeNo: true } } } }, fines: true } }),
      this.prisma.bookIssue.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async report(ctx: AccessContext) {
    const cw = this.access.campusWhere(ctx) as Prisma.BookCopyWhereInput;
    const [byStatus, overdue, fines, top] = await Promise.all([
      this.prisma.bookCopy.groupBy({ by: ['status'], where: cw, _count: { _all: true } }),
      this.prisma.bookIssue.count({ where: { status: 'ISSUED', dueDate: { lt: todayPk() }, copy: cw } }),
      this.prisma.libraryFine.groupBy({ by: ['status'], where: { issue: { copy: cw } }, _sum: { amount: true } }),
      this.prisma.bookIssue.groupBy({ by: ['copyId'], where: { copy: cw }, _count: { _all: true }, orderBy: { _count: { copyId: 'desc' } }, take: 10 }),
    ]);
    return { copies: Object.fromEntries(byStatus.map((r) => [r.status, r._count._all])), overdue, fines: Object.fromEntries(fines.map((f) => [f.status, D(f._sum.amount ?? 0).toFixed(2)])), mostIssuedCopies: top.length };
  }
  /** Library members with the person they belong to; search by card number, name or registration/employee number. */
  async members(ctx: AccessContext, q: { page: number; pageSize: number; search?: string; campusId?: string }) {
    // students and parents see only their own (children's) library cards; teachers only their own
    const own: Prisma.LibraryMemberWhereInput = ctx.scope === 'SELF' ? { studentId: ctx.studentId ?? '-' }
      : ctx.scope === 'CHILDREN' ? { studentId: { in: ctx.childStudentIds } }
      : ctx.scope === 'OWN_CLASSES' ? { employeeId: ctx.employeeId ?? '-' } : {};
    const where: Prisma.LibraryMemberWhereInput = {
      ...own,
      ...(q.campusId ? { campusId: q.campusId } : this.access.campusWhere(ctx) as Prisma.LibraryMemberWhereInput),
      ...(q.search ? { OR: [
        { cardNo: { contains: q.search, mode: 'insensitive' } },
        { student: { OR: [{ firstName: { contains: q.search, mode: 'insensitive' } }, { lastName: { contains: q.search, mode: 'insensitive' } }, { registrationNo: { contains: q.search, mode: 'insensitive' } }] } },
        { employee: { OR: [{ firstName: { contains: q.search, mode: 'insensitive' } }, { lastName: { contains: q.search, mode: 'insensitive' } }, { employeeNo: { contains: q.search, mode: 'insensitive' } }] } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.libraryMember.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: {
        student: { select: { id: true, firstName: true, lastName: true, registrationNo: true } }, employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true } },
        _count: { select: { issues: { where: { status: 'ISSUED' } } } },
      } }),
      this.prisma.libraryMember.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

}

@Injectable()
export class HostelTransportService {
  constructor(private prisma: PrismaService, private access: AccessService, private audit: AuditService, private crypto: CryptoService) {}

  /** One active bed per student and one active student per bed (enforced by partial unique indexes). */
  async allocate(ctx: AccessContext, b: z.infer<typeof hostelAllocateSchema>) {
    await this.access.assertStudent(ctx, b.studentId);
    const r = await this.prisma.tx(async (tx) => {
      const bed = await tx.hostelBed.findUnique({ where: { id: b.bedId }, include: { room: { include: { hostel: true } } } });
      if (!bed || !bed.isActive) throw notFound('Bed');
      this.access.assertCampus(ctx, bed.room.hostel.campusId);
      const student = await tx.student.findUniqueOrThrow({ where: { id: b.studentId } });
      if (student.status !== 'ACTIVE') throw new DomainError('STUDENT_INACTIVE', 'Student is not active');
      if (bed.room.hostel.gender !== 'COED' && ((bed.room.hostel.gender === 'BOYS') !== (student.gender === 'MALE'))) throw new DomainError('GENDER_MISMATCH', 'This hostel is for a different gender');
      if (await tx.hostelAllocation.count({ where: { bedId: b.bedId, status: 'ACTIVE' } })) throw conflict('This bed is already occupied');
      if (await tx.hostelAllocation.count({ where: { studentId: b.studentId, status: 'ACTIVE' } })) throw conflict('The student already has a bed; use transfer');
      return tx.hostelAllocation.create({ data: { bedId: b.bedId, studentId: b.studentId, startDate: dateOnly(b.startDate) } });
    });
    await this.audit.log(ctx, { action: 'HOSTEL_ALLOCATE', module: 'hostel', recordId: r.id, newValues: b });
    return r;
  }

  async transferBed(ctx: AccessContext, studentId: string, toBedId: string, date: string) {
    await this.access.assertStudent(ctx, studentId);
    return this.prisma.tx(async (tx) => {
      const cur = await tx.hostelAllocation.findFirst({ where: { studentId, status: 'ACTIVE' } });
      if (!cur) throw notFound('Active allocation');
      if (await tx.hostelAllocation.count({ where: { bedId: toBedId, status: 'ACTIVE' } })) throw conflict('Target bed is occupied');
      await tx.hostelAllocation.update({ where: { id: cur.id }, data: { status: 'ENDED', endDate: dateOnly(date) } });
      return tx.hostelAllocation.create({ data: { bedId: toBedId, studentId, startDate: dateOnly(date) } });
    });
  }

  async vacate(ctx: AccessContext, allocationId: string, date: string) {
    const a = await this.prisma.hostelAllocation.findUnique({ where: { id: allocationId }, include: { bed: { include: { room: { include: { hostel: true } } } } } });
    if (!a || a.status !== 'ACTIVE') throw notFound('Active allocation');
    this.access.assertCampus(ctx, a.bed.room.hostel.campusId);
    const dues = await this.prisma.invoice.count({ where: { studentId: a.studentId, status: { in: ['UNPAID', 'PARTIAL'] }, items: { some: { description: { contains: 'Hostel' } } } } });
    const r = await this.prisma.hostelAllocation.update({ where: { id: allocationId }, data: { status: 'ENDED', endDate: dateOnly(date), clearedAt: dues ? null : new Date() } });
    await this.audit.log(ctx, { action: 'HOSTEL_VACATE', module: 'hostel', recordId: allocationId });
    return { ...r, clearance: dues ? `Pending: ${dues} unpaid hostel challan(s)` : 'Cleared' };
  }

  async occupancy(ctx: AccessContext, hostelId: string) {
    const h = await this.prisma.hostel.findUnique({ where: { id: hostelId }, include: { rooms: { include: { beds: { include: { allocations: { where: { status: 'ACTIVE' } } } } }, orderBy: [{ block: 'asc' }, { roomNo: 'asc' }] } } });
    if (!h) throw notFound('Hostel');
    this.access.assertCampus(ctx, h.campusId);
    const studentIds = h.rooms.flatMap((r) => r.beds.flatMap((b) => b.allocations.map((a) => a.studentId)));
    const students = await this.prisma.student.findMany({ where: { id: { in: studentIds } }, select: { id: true, firstName: true, lastName: true, registrationNo: true } });
    const beds = h.rooms.flatMap((r) => r.beds);
    return {
      hostel: { id: h.id, name: h.name, gender: h.gender }, totalBeds: beds.length, occupied: beds.filter((b) => b.allocations.length).length,
      rooms: h.rooms.map((r) => ({ id: r.id, block: r.block, floor: r.floor, roomNo: r.roomNo, capacity: r.capacity, beds: r.beds.map((b) => ({ id: b.id, bedNo: b.bedNo, allocationId: b.allocations[0]?.id ?? null, student: students.find((s) => s.id === b.allocations[0]?.studentId) ?? null })) })),
    };
  }

  async visitor(ctx: AccessContext, b: { hostelId: string; studentId: string; visitorName: string; relation: string; cnic?: string | null }) {
    await this.access.assertStudent(ctx, b.studentId);
    return this.prisma.hostelVisitor.create({ data: { hostelId: b.hostelId, studentId: b.studentId, visitorName: b.visitorName, relation: b.relation, cnicEnc: this.crypto.encrypt(b.cnic) } });
  }

  async visitorOut(id: string) {
    return this.prisma.hostelVisitor.update({ where: { id }, data: { checkOut: new Date() } });
  }

  private hostelScope(ctx: AccessContext): Prisma.HostelWhereInput {
    // hostels belong to a campus; the institution is reached through it
    return { campus: { institutionId: ctx.institutionId }, ...(ctx.campusIds === 'ALL' ? {} : { campusId: { in: ctx.campusIds } }) };
  }

  async visitors(ctx: AccessContext, q: { page: number; pageSize: number; hostelId?: string; inside?: boolean }) {
    const where: Prisma.HostelVisitorWhereInput = { hostel: { is: this.hostelScope(ctx) }, ...(q.hostelId ? { hostelId: q.hostelId } : {}), ...(q.inside ? { checkOut: null } : {}) };
    const [items, total] = await Promise.all([
      this.prisma.hostelVisitor.findMany({ where, orderBy: { checkIn: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { hostel: { select: { name: true } }, student: { select: { firstName: true, lastName: true, registrationNo: true } } } }),
      this.prisma.hostelVisitor.count({ where }),
    ]);
    return paged(items.map((v) => ({ ...v, cnicEnc: undefined })), total, q.page, q.pageSize);
  }

  async hostelLeaves(ctx: AccessContext, q: { page: number; pageSize: number; status?: string }) {
    const where: Prisma.HostelLeaveWhereInput = {
      student: { ...(await this.access.studentWhere(ctx)), hostelAllocationByStudentId: { some: { bed: { room: { hostel: { is: this.hostelScope(ctx) } } } } } },
      ...(q.status ? { status: q.status as never } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.hostelLeave.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { student: { select: { id: true, firstName: true, lastName: true, registrationNo: true } } } }),
      this.prisma.hostelLeave.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async decideHostelLeave(ctx: AccessContext, id: string, approve: boolean) {
    const l = await this.prisma.hostelLeave.findUnique({ where: { id } });
    if (!l) throw notFound('Hostel leave');
    await this.access.assertStudent(ctx, l.studentId);
    if (l.status !== 'PENDING') throw conflict('This leave has already been decided');
    const r = await this.prisma.hostelLeave.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED' } });
    await this.audit.log(ctx, { action: approve ? 'HOSTEL_LEAVE_APPROVED' : 'HOSTEL_LEAVE_REJECTED', module: 'hostel', recordId: id });
    return r;
  }

  async hostelLeave(ctx: AccessContext, b: { studentId: string; fromDate: string; toDate: string; reason: string }) {
    await this.access.assertStudent(ctx, b.studentId);
    return this.prisma.hostelLeave.create({ data: { studentId: b.studentId, fromDate: new Date(b.fromDate), toDate: new Date(b.toDate), reason: b.reason } });
  }

  async transportAllocate(ctx: AccessContext, b: z.infer<typeof transportAllocateSchema>) {
    const route = await this.prisma.route.findUnique({ where: { id: b.routeId }, include: { vehicle: true, _count: { select: { allocations: { where: { status: 'ACTIVE' } } } } } });
    if (!route) throw notFound('Route');
    this.access.assertCampus(ctx, route.campusId);
    if (b.studentId) await this.access.assertStudent(ctx, b.studentId);
    if (route.vehicle && route._count.allocations >= route.vehicle.capacity) throw conflict(`The vehicle on this route is full (${route.vehicle.capacity} seats)`);
    if (b.stopId && !(await this.prisma.routeStop.count({ where: { id: b.stopId, routeId: b.routeId } }))) throw new DomainError('INVALID_STOP', 'Stop is not on this route');
    const r = await this.prisma.transportAllocation.create({ data: { routeId: b.routeId, stopId: b.stopId, studentId: b.studentId, employeeId: b.employeeId, startDate: dateOnly(b.startDate) } });
    if (b.studentId) await this.prisma.student.update({ where: { id: b.studentId }, data: { needsTransport: true } });
    await this.audit.log(ctx, { action: 'TRANSPORT_ALLOCATE', module: 'transport', recordId: r.id, newValues: b });
    return r;
  }

  async transportEnd(ctx: AccessContext, id: string, date: string) {
    const a = await this.prisma.transportAllocation.findUnique({ where: { id }, include: { route: true } });
    if (!a || a.status !== 'ACTIVE') throw notFound('Active allocation');
    this.access.assertCampus(ctx, a.route.campusId);
    return this.prisma.transportAllocation.update({ where: { id }, data: { status: 'ENDED', endDate: dateOnly(date) } });
  }

  async routeRoster(ctx: AccessContext, routeId: string) {
    const r = await this.prisma.route.findUnique({ where: { id: routeId }, include: { stops: { orderBy: { sortOrder: 'asc' } }, vehicle: true, driver: true, allocations: { where: { status: 'ACTIVE' }, include: { student: { select: { id: true, firstName: true, lastName: true, registrationNo: true } }, employee: { select: { id: true, firstName: true, lastName: true, employeeNo: true } }, stop: { select: { name: true } } } } } });
    if (!r) throw notFound('Route');
    this.access.assertCampus(ctx, r.campusId);
    const students = await this.prisma.student.findMany({ where: { id: { in: r.allocations.map((a) => a.studentId).filter(Boolean) as string[] } }, select: { id: true, firstName: true, lastName: true, registrationNo: true, phone: true } });
    return { ...r, passengers: r.allocations.map((a) => ({ allocationId: a.id, stop: r.stops.find((s) => s.id === a.stopId)?.name ?? null, student: students.find((s) => s.id === a.studentId) ?? null, employeeId: a.employeeId })) };
  }

  async expiringDocuments(ctx: AccessContext, days = 30) {
    const limit = new Date(todayPk().getTime() + days * 86_400_000);
    const cw = this.access.campusWhere(ctx) as Prisma.VehicleWhereInput;
    const [vehicles, drivers] = await Promise.all([
      this.prisma.vehicle.findMany({ where: { ...cw, isActive: true, OR: [{ insuranceExpiry: { lte: limit } }, { fitnessExpiry: { lte: limit } }, { routePermitExpiry: { lte: limit } }] } }),
      this.prisma.driver.findMany({ where: { ...(cw as Prisma.DriverWhereInput), isActive: true, licenseExpiry: { lte: limit } } }),
    ]);
    return {
      vehicles: vehicles.flatMap((v) => ([['Insurance', v.insuranceExpiry], ['Fitness', v.fitnessExpiry], ['Route permit', v.routePermitExpiry]] as const).filter(([, d]) => d && d <= limit).map(([doc, d]) => ({ vehicle: v.registrationNo, document: doc, expires: ymd(d!), expired: d! < todayPk() }))),
      drivers: drivers.map((d) => ({ driver: d.fullName, document: 'Driving licence', expires: ymd(d.licenseExpiry), expired: d.licenseExpiry < todayPk() })),
    };
  }

  /** GPS integration interface: trackers (or a vendor webhook) push positions; dashboards read the latest. */
  private positions = new Map<string, { lat: number; lng: number; speed?: number; at: string }>();
  gpsPush(ctx: AccessContext, b: { deviceId: string; lat: number; lng: number; speed?: number; at?: string }) {
    this.positions.set(`${ctx.institutionId}:${b.deviceId}`, { lat: b.lat, lng: b.lng, speed: b.speed, at: b.at ?? new Date().toISOString() });
    return { accepted: true };
  }
  async gpsLatest(ctx: AccessContext) {
    const vehicles = await this.prisma.vehicle.findMany({ where: { ...(this.access.campusWhere(ctx) as Prisma.VehicleWhereInput), gpsDeviceId: { not: null } } });
    return vehicles.map((v) => ({ vehicle: v.registrationNo, deviceId: v.gpsDeviceId, position: this.positions.get(`${ctx.institutionId}:${v.gpsDeviceId}`) ?? null }));
  }
}

@Injectable()
export class InventoryService {
  constructor(private prisma: PrismaService, private access: AccessService, private audit: AuditService, private seq: SequenceService, private crypto: CryptoService, private exporter: ExportService) {}

  /** Every stock movement is a transaction row with the running balance; stock cannot go negative. */
  async move(ctx: AccessContext, b: { itemId: string; type: 'RECEIVE' | 'ISSUE' | 'RETURN' | 'ADJUST' | 'DISPOSE' | 'DAMAGE'; quantity: number; unitCost?: string; reference?: string; issuedTo?: string; notes?: string }, purchaseOrderId?: string) {
    const r = await this.prisma.tx(async (tx) => {
      const [row] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM inventory_items WHERE id = ${b.itemId}::uuid FOR UPDATE`;
      if (!row) throw notFound('Item');
      const item = await tx.inventoryItem.findUniqueOrThrow({ where: { id: b.itemId } });
      this.access.assertCampus(ctx, item.campusId);
      const sign = ['RECEIVE', 'RETURN'].includes(b.type) ? 1 : b.type === 'ADJUST' ? Math.sign(b.quantity) || 1 : -1;
      const qty = D(Math.abs(b.quantity));
      const balance = D(item.quantityOnHand).plus(qty.mul(sign));
      if (balance.lt(0)) throw new DomainError('INSUFFICIENT_STOCK', `Only ${D(item.quantityOnHand).toString()} ${item.unit} in stock`);
      await tx.inventoryItem.update({ where: { id: item.id }, data: { quantityOnHand: balance.toFixed(2) } });
      return tx.inventoryTransaction.create({ data: { itemId: item.id, type: b.type, quantity: qty.mul(sign).toFixed(2), unitCost: b.unitCost, balanceAfter: balance.toFixed(2), reference: b.reference, issuedTo: b.issuedTo, notes: b.notes, purchaseOrderId, createdById: ctx.userId } });
    });
    await this.audit.log(ctx, { action: `STOCK_${b.type}`, module: 'inventory', recordId: b.itemId, newValues: b });
    return r;
  }

  async ledger(ctx: AccessContext, itemId: string) {
    const item = await this.prisma.inventoryItem.findUnique({ where: { id: itemId } });
    if (!item) throw notFound('Item');
    this.access.assertCampus(ctx, item.campusId);
    return { item, transactions: await this.prisma.inventoryTransaction.findMany({ where: { itemId }, orderBy: { createdAt: 'desc' }, take: 500 }) };
  }

  async lowStock(ctx: AccessContext) {
    const items = await this.prisma.inventoryItem.findMany({ where: this.access.campusWhere(ctx) as Prisma.InventoryItemWhereInput });
    return items.filter((i) => D(i.quantityOnHand).lte(i.reorderLevel) && D(i.reorderLevel).gt(0));
  }

  async createPO(ctx: AccessContext, b: { campusId: string; supplierId: string; requestId?: string | null; orderDate: string; items: Array<{ itemId: string; quantity: number; unitCost: string }> }) {
    this.access.assertCampus(ctx, b.campusId);
    const total = b.items.reduce((a, i) => a.plus(D(i.unitCost).mul(i.quantity)), D(0));
    return this.prisma.tx(async (tx) => {
      const poNo = await this.seq.format(tx, ctx.institutionId, 'po', 'PO-{YYYY}-{SEQ:5}');
      return tx.purchaseOrder.create({ data: { campusId: b.campusId, poNo, supplierId: b.supplierId, requestId: b.requestId, orderDate: dateOnly(b.orderDate), status: 'SUBMITTED', total: total.toFixed(2), items: { create: b.items.map((i) => ({ itemId: i.itemId, quantity: i.quantity, unitCost: i.unitCost })) } } });
    });
  }

  async decidePO(ctx: AccessContext, id: string, approve: boolean) {
    const po = await this.prisma.purchaseOrder.findUnique({ where: { id } });
    if (!po) throw notFound('Purchase order');
    this.access.assertCampus(ctx, po.campusId);
    if (po.status !== 'SUBMITTED') throw conflict('Purchase order already decided');
    const r = await this.prisma.purchaseOrder.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: ctx.userId } });
    await this.audit.log(ctx, { action: approve ? 'PO_APPROVED' : 'PO_REJECTED', module: 'inventory', recordId: id });
    return r;
  }

  async decideRequest(ctx: AccessContext, id: string, approve: boolean) {
    const pr = await this.prisma.purchaseRequest.findUnique({ where: { id } });
    if (!pr) throw notFound('Purchase request');
    this.access.assertCampus(ctx, pr.campusId);
    if (pr.requestedById === ctx.userId) throw new DomainError('SELF_APPROVAL', 'You cannot approve your own request', 403);
    return this.prisma.purchaseRequest.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED', approvedById: ctx.userId } });
  }

  async receivePO(ctx: AccessContext, id: string, lines: Array<{ poItemId: string; quantity: number }>) {
    const po = await this.prisma.purchaseOrder.findUnique({ where: { id }, include: { items: true } });
    if (!po) throw notFound('Purchase order');
    if (!['APPROVED', 'ORDERED'].includes(po.status)) throw conflict('Only approved orders can be received');
    for (const l of lines) {
      const it = po.items.find((i) => i.id === l.poItemId);
      if (!it) throw notFound('Order line');
      if (D(it.receivedQty).plus(l.quantity).gt(it.quantity)) throw new DomainError('OVER_RECEIPT', 'Received quantity exceeds ordered quantity');
      await this.move(ctx, { itemId: it.itemId, type: 'RECEIVE', quantity: l.quantity, unitCost: it.unitCost.toFixed(2), reference: po.poNo }, po.id);
      await this.prisma.purchaseOrderItem.update({ where: { id: it.id }, data: { receivedQty: { increment: l.quantity } } });
    }
    const fresh = await this.prisma.purchaseOrderItem.findMany({ where: { purchaseOrderId: id } });
    const done = fresh.every((i) => D(i.receivedQty).gte(i.quantity));
    return this.prisma.purchaseOrder.update({ where: { id }, data: { status: done ? 'RECEIVED' : 'ORDERED' } });
  }

  async pos(ctx: AccessContext) {
    return this.prisma.purchaseOrder.findMany({ where: this.access.campusWhere(ctx) as Prisma.PurchaseOrderWhereInput, include: { supplier: { select: { id: true, name: true, phone: true } }, items: { include: { item: { select: { name: true, sku: true, unit: true } } } } }, orderBy: { orderDate: 'desc' }, take: 200 });
  }

  // -------------------------------------------------------------- front desk visitors
  async visitorIn(ctx: AccessContext, b: { campusId: string; fullName: string; phone?: string; cnic?: string | null; purpose: string; personToMeet?: string; photoFileId?: string | null }) {
    this.access.assertCampus(ctx, b.campusId);
    return this.prisma.tx(async (tx) => {
      const passNo = await this.seq.format(tx, ctx.institutionId, 'visitor', 'V-{YY}{MM}-{SEQ:5}');
      return tx.visitor.create({ data: { campusId: b.campusId, passNo, fullName: b.fullName, phone: b.phone, cnicEnc: this.crypto.encrypt(b.cnic), purpose: b.purpose, personToMeet: b.personToMeet, photoFileId: b.photoFileId, createdById: ctx.userId } });
    });
  }

  async visitorOut(ctx: AccessContext, id: string) {
    const v = await this.prisma.visitor.findUnique({ where: { id } });
    if (!v) throw notFound('Visitor');
    this.access.assertCampus(ctx, v.campusId);
    if (v.checkOut) throw conflict('Already checked out');
    return this.prisma.visitor.update({ where: { id }, data: { checkOut: new Date() } });
  }

  async visitors(ctx: AccessContext, q: z.infer<typeof paginationQuery> & { inside?: boolean }) {
    const where: Prisma.VisitorWhereInput = { ...(this.access.campusWhere(ctx) as Prisma.VisitorWhereInput), ...(q.inside ? { checkOut: null } : {}), ...(q.search ? { OR: [{ fullName: { contains: q.search, mode: 'insensitive' } }, { passNo: { contains: q.search } }] } : {}), ...(q.from ? { checkIn: { gte: dateOnly(q.from) } } : {}) };
    const [items, total] = await Promise.all([this.prisma.visitor.findMany({ where, orderBy: { checkIn: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, omit: { cnicEnc: true } }), this.prisma.visitor.count({ where })]);
    return paged(items, total, q.page, q.pageSize);
  }

  async visitorPass(ctx: AccessContext, id: string) {
    const v = await this.prisma.visitor.findUnique({ where: { id } });
    if (!v) throw notFound('Visitor');
    this.access.assertCampus(ctx, v.campusId);
    const brand = await this.exporter.branding(ctx.institutionId);
    const qr = await this.exporter.qr(`VISITOR:${v.passNo}`);
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      doc.rect(0, 0, 242.6, 30).fill(brand.primary).fillColor('#fff').font('Helvetica-Bold').fontSize(10).text('VISITOR PASS', 8, 10);
      doc.fillColor('#111').fontSize(9).text(v.fullName, 8, 40).font('Helvetica').fontSize(7.5).text(`Pass: ${v.passNo}`).text(`Purpose: ${v.purpose}`).text(`To meet: ${v.personToMeet ?? '-'}`).text(`In: ${v.checkIn.toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })}`);
      doc.image(qr, 180, 40, { width: 55 });
    }, { size: [242.6, 153], margin: 0 });
    return this.exporter.pdfFile(pdf, `visitor-${v.passNo}`);
  }
}

const issuesQ = paginationQuery.extend({ status: z.string().optional(), overdue: z.coerce.boolean().optional(), memberId: uuid.optional() });

@ApiTags('Library, Hostel, Transport, Inventory, Front Desk')
@Controller()
export class OperationsController {
  constructor(private lib: LibraryService, private ht: HostelTransportService, private inv: InventoryService) {}

  // library
  @Get('library/books') @Permissions('library:read')
  books(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ categoryId: uuid.optional() }))) q: never) { return this.lib.books(ctx, q); }
  @Post('library/books') @Permissions('library:create')
  createBook(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(bookSchema)) b: z.infer<typeof bookSchema>) { return this.lib.saveBook(ctx, b); }
  @Put('library/books/:id') @Permissions('library:update')
  updateBook(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(bookSchema)) b: z.infer<typeof bookSchema>) { return this.lib.saveBook(ctx, b, id); }
  @Post('library/books/:id/copies') @Permissions('library:create')
  copies(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(copiesSchema)) b: z.infer<typeof copiesSchema>) { return this.lib.addCopies(ctx, id, b); }
  @Post('library/members') @Permissions('library:create')
  member(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ campusId: uuid, studentId: uuid.nullable().optional(), employeeId: uuid.nullable().optional(), maxBooks: z.number().int().min(1).max(20).optional(), loanDays: z.number().int().min(1).max(90).optional() }))) b: never) { return this.lib.member(ctx, b); }
  @Post('library/issue') @Permissions('library:create')
  issue(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(bookIssueSchema)) b: z.infer<typeof bookIssueSchema>) { return this.lib.issue(ctx, b); }
  @Post('library/return') @Permissions('library:update')
  ret(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(bookReturnSchema)) b: z.infer<typeof bookReturnSchema>) { return this.lib.return(ctx, b); }
  @Post('library/issues/:id/renew') @Permissions('library:update')
  renew(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.lib.renew(ctx, id); }
  @Post('library/books/:id/reserve') @Permissions('library:read')
  reserve(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ memberCardNo: z.string().min(1) }))) b: { memberCardNo: string }) { return this.lib.reserve(ctx, id, b.memberCardNo); }
  @Get('library/issues') @Permissions('library:read')
  issues(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(issuesQ)) q: z.infer<typeof issuesQ>) { return this.lib.issues(ctx, q); }
  @Get('library/report') @Permissions('library:read')
  libReport(@CurrentUser() ctx: AccessContext) { return this.lib.report(ctx); }

  // hostel
  @Post('hostel/allocations') @Permissions('hostel:create')
  allocate(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(hostelAllocateSchema)) b: z.infer<typeof hostelAllocateSchema>) { return this.ht.allocate(ctx, b); }
  @Post('hostel/allocations/transfer') @Permissions('hostel:update')
  transfer(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ studentId: uuid, toBedId: uuid, date: isoDate }))) b: { studentId: string; toBedId: string; date: string }) { return this.ht.transferBed(ctx, b.studentId, b.toBedId, b.date); }
  @Post('hostel/allocations/:id/vacate') @Permissions('hostel:update')
  vacate(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ date: isoDate }))) b: { date: string }) { return this.ht.vacate(ctx, id, b.date); }
  @Get('hostel/hostels/:id/occupancy') @Permissions('hostel:read')
  occupancy(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.ht.occupancy(ctx, id); }
  @Post('hostel/visitors') @Permissions('hostel:create')
  hVisitor(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ hostelId: uuid, studentId: uuid, visitorName: z.string().min(2).max(100), relation: z.string().min(2).max(40), cnic: z.string().optional().nullable() }))) b: never) { return this.ht.visitor(ctx, b); }
  @Post('hostel/visitors/:id/checkout') @Permissions('hostel:update')
  hVisitorOut(@Param('id', ParseUUIDPipe) id: string) { return this.ht.visitorOut(id); }
  @Get('library/members') @Permissions('library:read')
  members(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ campusId: uuid.optional() }))) q: never) { return this.lib.members(ctx, q); }

  @Get('hostel/visitors') @Permissions('hostel:read')
  hostelVisitors(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ hostelId: uuid.optional(), inside: z.coerce.boolean().optional() }))) q: never) { return this.ht.visitors(ctx, q); }

  @Get('hostel/leaves') @Permissions('hostel:read')
  hostelLeaves(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() }))) q: never) { return this.ht.hostelLeaves(ctx, q); }

  @Post('hostel/leaves/:id/decision') @Permissions('hostel:approve')
  decideHostelLeave(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ approve: z.boolean() }))) b: { approve: boolean }) { return this.ht.decideHostelLeave(ctx, id, b.approve); }

  @Post('hostel/leaves') @Permissions('hostel:create')
  hLeave(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ studentId: uuid, fromDate: z.string().datetime({ offset: true }), toDate: z.string().datetime({ offset: true }), reason: z.string().min(3).max(500) }))) b: never) { return this.ht.hostelLeave(ctx, b); }

  // transport
  @Post('transport/allocations') @Permissions('transport:create')
  tAllocate(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(transportAllocateSchema)) b: z.infer<typeof transportAllocateSchema>) { return this.ht.transportAllocate(ctx, b); }
  @Post('transport/allocations/:id/end') @Permissions('transport:update')
  tEnd(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ date: isoDate }))) b: { date: string }) { return this.ht.transportEnd(ctx, id, b.date); }
  @Get('transport/routes/:id/roster') @Permissions('transport:read')
  roster(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.ht.routeRoster(ctx, id); }
  @Get('transport/expiring-documents') @Permissions('transport:read')
  expiring(@CurrentUser() ctx: AccessContext, @Query('days') days?: string) { return this.ht.expiringDocuments(ctx, Number(days ?? 30)); }
  @Post('transport/gps') @Permissions('transport:import')
  gps(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ deviceId: z.string().min(1).max(60), lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), speed: z.number().optional(), at: z.string().datetime({ offset: true }).optional() }))) b: never) { return this.ht.gpsPush(ctx, b); }
  @Get('transport/gps') @Permissions('transport:read')
  gpsLatest(@CurrentUser() ctx: AccessContext) { return this.ht.gpsLatest(ctx); }

  // inventory
  @Post('inventory/transactions') @Permissions('inventory:update')
  move(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ itemId: uuid, type: z.enum(['RECEIVE', 'ISSUE', 'RETURN', 'ADJUST', 'DISPOSE', 'DAMAGE']), quantity: z.number().refine((n) => n !== 0), unitCost: moneyStr.optional(), reference: z.string().max(60).optional(), issuedTo: z.string().max(100).optional(), notes: z.string().max(500).optional() }))) b: never) { return this.inv.move(ctx, b); }
  @Get('inventory/items/:id/ledger') @Permissions('inventory:read')
  invLedger(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.inv.ledger(ctx, id); }
  @Get('inventory/low-stock') @Permissions('inventory:read')
  low(@CurrentUser() ctx: AccessContext) { return this.inv.lowStock(ctx); }
  @Get('inventory/purchase-orders') @Permissions('inventory:read')
  pos(@CurrentUser() ctx: AccessContext) { return this.inv.pos(ctx); }
  @Post('inventory/purchase-orders') @Permissions('inventory:create')
  createPO(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ campusId: uuid, supplierId: uuid, requestId: uuid.nullable().optional(), orderDate: isoDate, items: z.array(z.object({ itemId: uuid, quantity: z.number().positive(), unitCost: moneyStr })).min(1) }))) b: never) { return this.inv.createPO(ctx, b); }
  @Post('inventory/purchase-orders/:id/decision') @Permissions('inventory:approve')
  decidePO(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ approve: z.boolean() }))) b: { approve: boolean }) { return this.inv.decidePO(ctx, id, b.approve); }
  @Post('inventory/purchase-requests/:id/decision') @Permissions('inventory:approve')
  decidePR(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ approve: z.boolean() }))) b: { approve: boolean }) { return this.inv.decideRequest(ctx, id, b.approve); }
  @Post('inventory/purchase-orders/:id/receive') @Permissions('inventory:update')
  receive(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ lines: z.array(z.object({ poItemId: uuid, quantity: z.number().positive() })).min(1) }))) b: { lines: Array<{ poItemId: string; quantity: number }> }) { return this.inv.receivePO(ctx, id, b.lines); }

  // front desk
  @Get('frontdesk/visitors') @Permissions('frontdesk:read')
  visitors(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ inside: z.coerce.boolean().optional() }))) q: never) { return this.inv.visitors(ctx, q); }
  @Post('frontdesk/visitors') @Permissions('frontdesk:create')
  visitorIn(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ campusId: uuid, fullName: z.string().min(2).max(100), phone: z.string().max(20).optional(), cnic: z.string().optional().nullable(), purpose: z.string().min(2).max(200), personToMeet: z.string().max(100).optional(), photoFileId: uuid.nullable().optional() }))) b: never) { return this.inv.visitorIn(ctx, b); }
  @Post('frontdesk/visitors/:id/checkout') @Permissions('frontdesk:update')
  visitorOut(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.inv.visitorOut(ctx, id); }
  @Get('frontdesk/visitors/:id/pass.pdf') @Permissions('frontdesk:print')
  pass(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.inv.visitorPass(ctx, id); }
}

@Module({ controllers: [OperationsController], providers: [LibraryService, HostelTransportService, InventoryService] })
export class OperationsModule {}
