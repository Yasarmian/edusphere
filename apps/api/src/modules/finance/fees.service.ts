import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { FeeFrequency, InvoiceStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import bwipjs from 'bwip-js';
import {
  allocatePayment, applyDiscounts, D, expenseSchema, formatPKR, generateInvoicesSchema, journalSchema, lateFine, money, paymentSchema, refundSchema,
} from '@edusphere/validation';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AccessContext, AccessService } from '../../common/access.service';
import { AuditService, SequenceService, SettingsService } from '../../common/platform.services';
import { NotifyService } from '../../common/messaging.service';
import { ExportService } from '../../common/export.service';
import { conflict, dateOnly, DomainError, forbidden, notFound, paged, todayPk, ymd } from '../../common/http';
import { ACC, LedgerService } from './ledger.service';

const FEE_ACCOUNT_BY_CODE: Record<string, string> = {
  TUITION: ACC.TUITION, ADMISSION: ACC.ADMISSION, REGISTRATION: ACC.ADMISSION, EXAM: ACC.EXAM, LAB: ACC.LAB, LIBRARY: ACC.LIBRARY,
  TRANSPORT: ACC.TRANSPORT, HOSTEL: ACC.HOSTEL, MESS: ACC.HOSTEL, ANNUAL: ACC.ANNUAL, MISC: ACC.MISC, FINE: ACC.FINE, SECURITY: ACC.SECURITY_DEPOSITS,
};
export { FEE_ACCOUNT_BY_CODE };

type GenInput = z.infer<typeof generateInvoicesSchema>;

@Injectable()
export class FeesService {
  private readonly logger = new Logger('Fees');
  constructor(
    private prisma: PrismaService,
    private access: AccessService,
    private ledger: LedgerService,
    private seq: SequenceService,
    private settings: SettingsService,
    private audit: AuditService,
    private notify: NotifyService,
    private exporter: ExportService,
  ) {}

  // ================================================================ STRUCTURES
  async listStructures(ctx: AccessContext, campusId?: string, sessionId?: string) {
    return this.prisma.feeStructure.findMany({
      where: { ...this.access.campusWhere(ctx), ...(campusId ? { campusId } : {}), ...(sessionId ? { sessionId } : {}) },
      include: { items: { include: { feeType: { select: { code: true, name: true } } } } },
      orderBy: { name: 'asc' },
    });
  }

  async saveStructure(ctx: AccessContext, b: { campusId: string; sessionId: string; classId?: string | null; programId?: string | null; name: string; showOnWebsite: boolean; items: Array<{ feeTypeId: string; amount: string; frequency: FeeFrequency }> }, id?: string) {
    this.access.assertCampus(ctx, b.campusId);
    const feeTypes = await this.prisma.feeType.count({ where: { id: { in: b.items.map((i) => i.feeTypeId) }, institutionId: ctx.institutionId } });
    if (feeTypes !== new Set(b.items.map((i) => i.feeTypeId)).size) throw new DomainError('INVALID_FEE_TYPE', 'Unknown fee type');
    const r = await this.prisma.$transaction(async (tx) => {
      if (id) {
        const old = await tx.feeStructure.findFirst({ where: { id, ...this.access.campusWhere(ctx) } });
        if (!old) throw notFound('Fee structure');
        await tx.feeStructureItem.deleteMany({ where: { structureId: id } });
        return tx.feeStructure.update({ where: { id }, data: { campusId: b.campusId, sessionId: b.sessionId, classId: b.classId, programId: b.programId, name: b.name, showOnWebsite: b.showOnWebsite, items: { create: b.items } } });
      }
      return tx.feeStructure.create({ data: { campusId: b.campusId, sessionId: b.sessionId, classId: b.classId, programId: b.programId, name: b.name, showOnWebsite: b.showOnWebsite, items: { create: b.items } } });
    });
    await this.audit.log(ctx, { action: id ? 'UPDATE' : 'CREATE', module: 'fees', recordId: r.id, newValues: b, campusId: b.campusId });
    return r;
  }

  // ================================================================ INVOICES
  private periodRange(period: string): { start: Date; end: Date } {
    const y = Number(period.slice(0, 4));
    if (/^\d{4}-\d{2}$/.test(period)) {
      const m = Number(period.slice(5, 7));
      return { start: new Date(Date.UTC(y, m - 1, 1)), end: new Date(Date.UTC(y, m, 0)) };
    }
    if (/Q\d$/.test(period)) {
      const q = Number(period.slice(-1));
      return { start: new Date(Date.UTC(y, (q - 1) * 3, 1)), end: new Date(Date.UTC(y, q * 3, 0)) };
    }
    if (/S\d$/.test(period)) {
      const s = Number(period.slice(-1));
      return { start: new Date(Date.UTC(y, (s - 1) * 6, 1)), end: new Date(Date.UTC(y, s * 6, 0)) };
    }
    return { start: new Date(Date.UTC(y, 0, 1)), end: new Date(Date.UTC(y, 11, 31)) };
  }

  /** Bulk challan generation. Idempotent per (student, period): existing invoices are skipped. */
  async generate(ctx: AccessContext, b: GenInput) {
    this.access.assertCampus(ctx, b.campusId);
    if (b.dueDate < b.issueDate) throw new DomainError('DUE_BEFORE_ISSUE', 'Due date cannot be before the issue date');
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        campusId: b.campusId, sessionId: b.sessionId, status: 'ACTIVE',
        ...(b.classId ? { classId: b.classId } : {}), ...(b.sectionId ? { sectionId: b.sectionId } : {}),
        ...(b.studentIds?.length ? { studentId: { in: b.studentIds } } : {}),
        student: { status: 'ACTIVE', institutionId: ctx.institutionId, deletedAt: null },
      },
      select: { id: true, studentId: true, classId: true, programId: true, campusId: true },
    });
    const result = { created: 0, skipped: 0, failed: 0, invoices: [] as string[], errors: [] as Array<{ studentId: string; message: string }> };
    for (const e of enrollments) {
      try {
        const inv = await this.prisma.tx((tx) => this.generateOne(tx, ctx, b, e));
        if (inv) {
          result.created++;
          result.invoices.push(inv.id);
        } else result.skipped++;
      } catch (err) {
        if ((err as { code?: string }).code === 'P2002') { result.skipped++; continue; }
        result.failed++;
        result.errors.push({ studentId: e.studentId, message: (err as Error).message.slice(0, 200) });
      }
    }
    await this.audit.log(ctx, { action: 'GENERATE_INVOICES', module: 'fees', campusId: b.campusId, newValues: { ...b, created: result.created, skipped: result.skipped } });
    // fee generation notification to guardians (queued)
    if (result.invoices.length) await this.notifyInvoices(ctx.institutionId, result.invoices);
    return result;
  }

  private async generateOne(tx: Tx, ctx: AccessContext, b: GenInput, e: { id: string; studentId: string; classId: string; programId: string | null; campusId: string }) {
    const exists = await tx.invoice.findUnique({ where: { studentId_period: { studentId: e.studentId, period: b.period } } });
    if (exists) return null;
    const structure =
      (await tx.feeStructure.findFirst({ where: { campusId: e.campusId, sessionId: b.sessionId, classId: e.classId, isActive: true }, include: { items: { include: { feeType: true } } } })) ??
      (e.programId ? await tx.feeStructure.findFirst({ where: { campusId: e.campusId, sessionId: b.sessionId, programId: e.programId, classId: null, isActive: true }, include: { items: { include: { feeType: true } } } }) : null);
    const issue = dateOnly(b.issueDate);
    const lines: Array<{ feeTypeId: string; code: string; description: string; amount: Prisma.Decimal | string }> = [];
    const overrides = await tx.studentFeeOverride.findMany({ where: { studentId: e.studentId } });
    for (const it of structure?.items ?? []) {
      if (!b.frequencies.includes(it.frequency)) continue;
      const ov = overrides.find((o) => o.feeTypeId === it.feeTypeId);
      lines.push({ feeTypeId: it.feeTypeId, code: it.feeType.code, description: it.feeType.name, amount: ov ? ov.amount : it.amount });
    }
    const feeType = async (code: string) => tx.feeType.findUnique({ where: { institutionId_code: { institutionId: ctx.institutionId, code } } });
    if (b.frequencies.includes('MONTHLY')) {
      const ta = await tx.transportAllocation.findFirst({ where: { studentId: e.studentId, status: 'ACTIVE' }, include: { route: true } });
      const ft = ta ? await feeType('TRANSPORT') : null;
      if (ta && ft) {
        const stop = ta.stopId ? await tx.routeStop.findUnique({ where: { id: ta.stopId } }) : null;
        lines.push({ feeTypeId: ft.id, code: 'TRANSPORT', description: `Transport - ${ta.route.name}`, amount: stop?.feeOverride ?? ta.route.monthlyFee });
      }
      const ha = await tx.hostelAllocation.findFirst({ where: { studentId: e.studentId, status: 'ACTIVE' }, include: { bed: { include: { room: { include: { hostel: true } } } } } });
      if (ha) {
        const hostel = ha.bed.room.hostel;
        const hf = await feeType('HOSTEL');
        const mf = await feeType('MESS');
        if (hf && D(hostel.monthlyFee).gt(0)) lines.push({ feeTypeId: hf.id, code: 'HOSTEL', description: `Hostel - ${hostel.name}`, amount: hostel.monthlyFee });
        if (mf && D(hostel.messFee).gt(0)) lines.push({ feeTypeId: mf.id, code: 'MESS', description: 'Mess charges', amount: hostel.messFee });
      }
    }
    // unpaid library fines are billed on the next challan
    const fines = await tx.libraryFine.findMany({ where: { status: 'UNPAID', invoiceId: null, issue: { member: { studentId: e.studentId } } } });
    const fineType = fines.length ? await feeType('FINE') : null;
    if (fineType) for (const f of fines) lines.push({ feeTypeId: fineType.id, code: 'FINE', description: `Library fine (${f.reason.toLowerCase()})`, amount: f.amount });

    if (!lines.length) return null;

    const discounts = await tx.studentDiscount.findMany({
      where: { studentId: e.studentId, validFrom: { lte: issue }, OR: [{ validTo: null }, { validTo: { gte: issue } }] },
      include: { discount: true, scholarship: true },
    });
    const items = lines.map((l) => {
      const rules = discounts
        .map((d) => d.discount ?? d.scholarship)
        .filter((d): d is NonNullable<typeof d> => !!d && d.isActive && (d.feeTypeCodes.length ? d.feeTypeCodes.includes(l.code) : l.code === 'TUITION'))
        .map((d) => ({ type: d.type, value: d.value }));
      const { discount, net } = applyDiscounts(l.amount, rules);
      return { ...l, amount: money(l.amount), discount, net };
    });
    const subtotal = items.reduce((a, i) => a.plus(i.amount), D(0));
    const discountTotal = items.reduce((a, i) => a.plus(i.discount), D(0));
    const total = subtotal.minus(discountTotal);

    const pattern = String(await this.settings.get(ctx.institutionId, 'numbering.challanNo'));
    const challanNo = await this.seq.format(tx, ctx.institutionId, 'challan', pattern, { date: issue });
    const invoice = await tx.invoice.create({
      data: {
        institutionId: ctx.institutionId, campusId: e.campusId, sessionId: b.sessionId, studentId: e.studentId, enrollmentId: e.id, challanNo, period: b.period,
        description: b.description ?? `Fee for ${b.period}`, issueDate: issue, dueDate: dateOnly(b.dueDate),
        subtotal: subtotal.toFixed(2), discountTotal: discountTotal.toFixed(2), total: total.toFixed(2), createdById: ctx.userId,
        status: total.isZero() ? 'PAID' : 'UNPAID',
        items: { create: items.map((i) => ({ feeTypeId: i.feeTypeId, description: i.description, amount: i.amount.toFixed(2), discount: i.discount.toFixed(2), netAmount: i.net.toFixed(2) })) },
      },
    });
    if (fines.length) await tx.libraryFine.updateMany({ where: { id: { in: fines.map((f) => f.id) } }, data: { invoiceId: invoice.id } });

    // journal: Dr Receivable (net) + Dr Discounts ; Cr income per fee type (gross)
    const ar = await this.ledger.account(tx, ctx.institutionId, ACC.RECEIVABLE);
    const disc = await this.ledger.account(tx, ctx.institutionId, ACC.DISCOUNTS);
    const credits = new Map<string, Prisma.Decimal>();
    const fts = await tx.feeType.findMany({ where: { id: { in: items.map((i) => i.feeTypeId) } } });
    for (const i of items) {
      const acct = fts.find((f) => f.id === i.feeTypeId)!.ledgerAccountId;
      credits.set(acct, D(credits.get(acct) ?? 0).plus(i.amount) as never);
    }
    if (subtotal.gt(0)) {
      const je = await this.ledger.post(tx, {
        institutionId: ctx.institutionId, campusId: e.campusId, date: issue, description: `Fee invoice ${challanNo}`, sourceType: 'INVOICE', sourceId: invoice.id, userId: ctx.userId,
        lines: [
          { accountId: ar, debit: total.toFixed(2) },
          ...(discountTotal.gt(0) ? [{ accountId: disc, debit: discountTotal.toFixed(2) }] : []),
          ...[...credits.entries()].map(([accountId, amt]) => ({ accountId, credit: D(amt).toFixed(2) })),
        ],
      });
      await tx.invoice.update({ where: { id: invoice.id }, data: { journalEntryId: je.id } });
    }
    return invoice;
  }

  private async notifyInvoices(institutionId: string, invoiceIds: string[]) {
    const invs = await this.prisma.invoice.findMany({
      where: { id: { in: invoiceIds } },
      select: { challanNo: true, total: true, dueDate: true, student: { select: { firstName: true, lastName: true, userId: true, guardians: { select: { guardian: { select: { userId: true } } } } } } },
    });
    for (const i of invs) {
      const users = [i.student.userId, ...i.student.guardians.map((g) => g.guardian.userId)].filter(Boolean) as string[];
      for (const u of users) {
        await this.notify.toUser(institutionId, u, 'FEE_GENERATED', { student: `${i.student.firstName} ${i.student.lastName}`, challan: i.challanNo, amount: formatPKR(i.total), due: ymd(i.dueDate) }, {
          channels: ['IN_APP', 'SMS'], link: '/portal/fees',
          fallbackTitle: 'New fee challan', fallbackBody: 'Fee challan {{challan}} of {{amount}} for {{student}} is due on {{due}}.',
        }).catch(() => undefined);
      }
    }
  }

  async listInvoices(ctx: AccessContext, q: { page: number; pageSize: number; search?: string; campusId?: string; sessionId?: string; status?: InvoiceStatus; studentId?: string; period?: string; overdue?: boolean }) {
    const studentWhere = await this.access.studentWhere(ctx);
    const where: Prisma.InvoiceWhereInput = {
      institutionId: ctx.institutionId,
      student: studentWhere,
      ...(q.campusId ? { campusId: q.campusId } : {}),
      ...(q.sessionId ? { sessionId: q.sessionId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.studentId ? { studentId: q.studentId } : {}),
      ...(q.period ? { period: q.period } : {}),
      ...(q.overdue ? { status: { in: ['UNPAID', 'PARTIAL'] }, dueDate: { lt: todayPk() } } : {}),
      ...(q.search ? { OR: [{ challanNo: { contains: q.search, mode: 'insensitive' } }, { student: { registrationNo: { contains: q.search, mode: 'insensitive' } } }, { student: { firstName: { contains: q.search, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.invoice.findMany({
        where, orderBy: [{ issueDate: 'desc' }, { challanNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { student: { select: { id: true, firstName: true, lastName: true, registrationNo: true } } },
      }),
      this.prisma.invoice.count({ where }),
    ]);
    return paged(items.map((i) => ({ ...i, balance: D(i.total).minus(i.paidAmount).toFixed(2) })), total, q.page, q.pageSize);
  }

  async invoice(ctx: AccessContext, id: string) {
    const inv = await this.prisma.invoice.findFirst({
      where: { id, institutionId: ctx.institutionId },
      include: {
        items: true,
        allocations: { include: { payment: { select: { receiptNo: true, receivedAt: true, method: true, status: true } } } },
        student: { select: { id: true, firstName: true, lastName: true, fatherName: true, registrationNo: true, campusId: true } },
      },
    });
    if (!inv) throw notFound('Invoice');
    await this.access.assertStudent(ctx, inv.studentId);
    return { ...inv, balance: D(inv.total).minus(inv.paidAmount).toFixed(2) };
  }

  async cancelInvoice(ctx: AccessContext, id: string, reason: string) {
    const r = await this.prisma.tx(async (tx) => {
      const [inv] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM invoices WHERE id = ${id}::uuid FOR UPDATE`;
      if (!inv) throw notFound('Invoice');
      const invoice = await tx.invoice.findUniqueOrThrow({ where: { id } });
      if (invoice.institutionId !== ctx.institutionId) throw notFound('Invoice');
      this.access.assertCampus(ctx, invoice.campusId);
      if (invoice.status === 'CANCELLED') throw conflict('Invoice is already cancelled');
      if (D(invoice.paidAmount).gt(0)) throw conflict('Reverse the payments on this invoice before cancelling it');
      if (invoice.journalEntryId) await this.ledger.reverse(tx, invoice.journalEntryId, `Invoice ${invoice.challanNo} cancelled: ${reason}`, ctx.userId);
      await tx.libraryFine.updateMany({ where: { invoiceId: id }, data: { invoiceId: null } });
      return tx.invoice.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    });
    await this.audit.log(ctx, { action: 'CANCEL', module: 'fees', recordId: id, newValues: { reason } });
    return r;
  }

  /** Adds late-payment fines to overdue invoices (idempotent: only the difference is posted). */
  async applyLateFines(institutionId: string, onDate = todayPk(), userId?: string) {
    const policy = (await this.settings.get(institutionId, 'fees.lateFine')) as unknown as { graceDays: number; perDay: string; maxFine: string | null };
    const overdue = await this.prisma.invoice.findMany({ where: { institutionId, status: { in: ['UNPAID', 'PARTIAL'] }, dueDate: { lt: onDate } }, select: { id: true } });
    let updated = 0;
    for (const { id } of overdue) {
      await this.prisma.tx(async (tx) => {
        await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${id}::uuid FOR UPDATE`;
        const inv = await tx.invoice.findUniqueOrThrow({ where: { id } });
        if (inv.status !== 'UNPAID' && inv.status !== 'PARTIAL') return;
        const due = lateFine(inv.dueDate, onDate, policy);
        const diff = due.minus(inv.fineTotal);
        if (diff.lte(0)) return;
        await this.ledger.post(tx, {
          institutionId, campusId: inv.campusId, date: onDate, description: `Late payment fine on ${inv.challanNo}`, sourceType: 'LATE_FINE', sourceId: inv.id, userId,
          lines: [{ accountId: await this.ledger.account(tx, institutionId, ACC.RECEIVABLE), debit: diff.toFixed(2) }, { accountId: await this.ledger.account(tx, institutionId, ACC.FINE), credit: diff.toFixed(2) }],
        });
        await tx.invoice.update({ where: { id }, data: { fineTotal: due.toFixed(2), total: D(inv.total).plus(diff).toFixed(2), status: 'PARTIAL' === inv.status ? 'PARTIAL' : 'UNPAID' } });
        updated++;
      });
    }
    return { checked: overdue.length, updated };
  }

  // ================================================================ PAYMENTS
  /**
   * Records a payment atomically: locks the student's open invoices, allocates
   * oldest-first, posts Dr Cash/Bank / Cr Receivable (+ Cr Student Advances for
   * any surplus). The idempotency key makes duplicate submissions safe: the
   * original payment is returned instead of posting twice.
   */
  async recordPayment(ctx: AccessContext | null, b: z.infer<typeof paymentSchema> & { gateway?: string; gatewayTxnId?: string; institutionId?: string }) {
    const institutionId = ctx?.institutionId ?? b.institutionId!;
    const existing = await this.prisma.payment.findUnique({ where: { idempotencyKey: b.idempotencyKey }, include: { allocations: true } });
    if (existing) return this.idempotentReplay(existing, b);
    const student = await this.prisma.student.findFirst({ where: { id: b.studentId, institutionId } });
    if (!student) throw notFound('Student');
    if (ctx) this.access.assertCampus(ctx, student.campusId);

    try {
      const payment = await this.prisma.tx(async (tx) => {
        await tx.$queryRaw`SELECT id FROM students WHERE id = ${student.id}::uuid FOR UPDATE`;
        const open = await tx.invoice.findMany({
          where: { studentId: student.id, status: { in: ['UNPAID', 'PARTIAL'] }, ...(b.invoiceIds?.length ? { id: { in: b.invoiceIds } } : {}) },
          orderBy: { dueDate: 'asc' },
        });
        if (b.invoiceIds?.length && open.length !== b.invoiceIds.length) throw new DomainError('INVOICE_NOT_OPEN', 'One or more selected invoices are not open');
        const { allocations, unallocated } = allocatePayment(b.amount, open.map((i) => ({ id: i.id, balance: D(i.total).minus(i.paidAmount), dueDate: i.dueDate })));
        const receivedAt = b.receivedAt ? new Date(b.receivedAt) : new Date();
        const pattern = String(await this.settings.get(institutionId, 'numbering.receiptNo'));
        const receiptNo = await this.seq.format(tx, institutionId, 'receipt', pattern, { date: receivedAt });
        const via = await this.ledger.moneyAccount(tx, institutionId, student.campusId, b.method, b.bankAccountId);
        const p = await tx.payment.create({
          data: {
            institutionId, campusId: student.campusId, studentId: student.id, receiptNo, amount: money(b.amount).toFixed(2), method: b.method, reference: b.reference,
            idempotencyKey: b.idempotencyKey, gateway: b.gateway, gatewayTxnId: b.gatewayTxnId, bankAccountId: via.bankAccountId, receivedAt, receivedById: ctx?.userId,
            unallocated: unallocated.toFixed(2), status: 'COMPLETED',
            allocations: { create: allocations.map((a) => ({ invoiceId: a.invoiceId, amount: a.amount.toFixed(2) })) },
          },
        });
        for (const a of allocations) {
          const inv = open.find((i) => i.id === a.invoiceId)!;
          const paid = D(inv.paidAmount).plus(a.amount);
          await tx.invoice.update({ where: { id: inv.id }, data: { paidAmount: paid.toFixed(2), status: paid.gte(inv.total) ? 'PAID' : 'PARTIAL' } });
        }
        const cash = via.accountId;
        const allocated = D(b.amount).minus(unallocated);
        const je = await this.ledger.post(tx, {
          institutionId, campusId: student.campusId, date: dateOnly(receivedAt), description: `Fee receipt ${receiptNo} (${b.method})`, sourceType: 'PAYMENT', sourceId: p.id, userId: ctx?.userId,
          lines: [
            { accountId: cash, debit: money(b.amount).toFixed(2) },
            ...(allocated.gt(0) ? [{ accountId: await this.ledger.account(tx, institutionId, ACC.RECEIVABLE), credit: allocated.toFixed(2) }] : []),
            ...(unallocated.gt(0) ? [{ accountId: await this.ledger.account(tx, institutionId, ACC.STUDENT_ADVANCES), credit: unallocated.toFixed(2) }] : []),
          ],
        });
        // fines billed on fully paid invoices are settled
        const paidInvoiceIds = (await tx.invoice.findMany({ where: { id: { in: allocations.map((a) => a.invoiceId) }, status: 'PAID' }, select: { id: true } })).map((i) => i.id);
        if (paidInvoiceIds.length) await tx.libraryFine.updateMany({ where: { invoiceId: { in: paidInvoiceIds }, status: 'UNPAID' }, data: { status: 'PAID' } });
        return tx.payment.update({ where: { id: p.id }, data: { journalEntryId: je.id }, include: { allocations: true } });
      });
      if (ctx) await this.audit.log(ctx, { action: 'FEE_PAYMENT', module: 'payments', recordId: payment.id, campusId: student.campusId, newValues: { receiptNo: payment.receiptNo, amount: payment.amount, method: payment.method } });
      await this.notifyPayment(institutionId, payment.id).catch(() => undefined);
      return payment;
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002' || /idempotency_key/.test((e as Error).message ?? '')) {
        const again = await this.prisma.payment.findUnique({ where: { idempotencyKey: b.idempotencyKey }, include: { allocations: true } });
        if (again) return this.idempotentReplay(again, b);
      }
      throw e;
    }
  }

  private idempotentReplay(p: { studentId: string; amount: Prisma.Decimal }, b: { studentId: string; amount: string }) {
    if (p.studentId !== b.studentId || !D(p.amount).eq(D(b.amount))) {
      throw new DomainError('IDEMPOTENCY_MISMATCH', 'This idempotency key was already used for a different payment', HttpStatus.CONFLICT);
    }
    return { ...p, replayed: true };
  }

  private async notifyPayment(institutionId: string, paymentId: string) {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { student: { select: { firstName: true, lastName: true, userId: true, guardians: { select: { guardian: { select: { userId: true } } } } } } } });
    if (!p) return;
    const users = [p.student.userId, ...p.student.guardians.map((g) => g.guardian.userId)].filter(Boolean) as string[];
    for (const u of users) {
      await this.notify.toUser(institutionId, u, 'FEE_PAYMENT', { student: `${p.student.firstName} ${p.student.lastName}`, amount: formatPKR(p.amount), receipt: p.receiptNo }, {
        channels: ['IN_APP', 'SMS'], link: '/portal/fees', fallbackTitle: 'Payment received', fallbackBody: 'We received {{amount}} for {{student}}. Receipt {{receipt}}. Thank you.',
      });
    }
  }

  async reversePayment(ctx: AccessContext, id: string, reason: string) {
    const r = await this.prisma.tx(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM payments WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked) throw notFound('Payment');
      const p = await tx.payment.findUniqueOrThrow({ where: { id }, include: { allocations: true, refunds: { where: { status: { in: ['APPROVED', 'PENDING'] } } } } });
      if (p.institutionId !== ctx.institutionId) throw notFound('Payment');
      this.access.assertCampus(ctx, p.campusId);
      if (p.status === 'REVERSED') throw conflict('Payment is already reversed');
      if (p.refunds.length) throw conflict('This payment has refunds; cancel them first');
      if (D(p.unallocated).gt(0)) {
        const credit = await this.studentCredit(tx, p.studentId);
        if (credit.lt(p.unallocated)) throw conflict('The advance from this payment has already been used');
      }
      for (const a of p.allocations) {
        await tx.$queryRaw`SELECT id FROM invoices WHERE id = ${a.invoiceId}::uuid FOR UPDATE`;
        const inv = await tx.invoice.findUniqueOrThrow({ where: { id: a.invoiceId } });
        const paid = D(inv.paidAmount).minus(a.amount);
        await tx.invoice.update({ where: { id: inv.id }, data: { paidAmount: paid.toFixed(2), status: paid.lte(0) ? 'UNPAID' : 'PARTIAL' } });
      }
      if (p.journalEntryId) await this.ledger.reverse(tx, p.journalEntryId, `Payment ${p.receiptNo} reversed: ${reason}`, ctx.userId);
      return tx.payment.update({ where: { id }, data: { status: 'REVERSED', reversedAt: new Date(), reversalReason: reason } });
    });
    await this.audit.log(ctx, { action: 'PAYMENT_REVERSAL', module: 'payments', recordId: id, newValues: { reason } });
    return r;
  }

  /** Unapplied credit = completed payments' unallocated amounts minus paid refunds (fee refunds). */
  async studentCredit(tx: Tx | PrismaService, studentId: string) {
    const [pay, ref] = await Promise.all([
      tx.payment.aggregate({ where: { studentId, status: 'COMPLETED' }, _sum: { unallocated: true } }),
      tx.refund.aggregate({ where: { studentId, type: 'FEE_REFUND', status: 'APPROVED' }, _sum: { amount: true } }),
    ]);
    return D(pay._sum.unallocated ?? 0).minus(D(ref._sum.amount ?? 0));
  }

  async listPayments(ctx: AccessContext, q: { page: number; pageSize: number; search?: string; campusId?: string; studentId?: string; from?: string; to?: string; method?: string; status?: string }) {
    const where: Prisma.PaymentWhereInput = {
      institutionId: ctx.institutionId, student: await this.access.studentWhere(ctx),
      ...(q.campusId ? { campusId: q.campusId } : {}), ...(q.studentId ? { studentId: q.studentId } : {}),
      ...(q.method ? { method: q.method as never } : {}), ...(q.status ? { status: q.status as never } : {}),
      ...(q.from || q.to ? { receivedAt: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lt: new Date(dateOnly(q.to).getTime() + 86_400_000) } : {}) } } : {}),
      ...(q.search ? { OR: [{ receiptNo: { contains: q.search, mode: 'insensitive' } }, { reference: { contains: q.search, mode: 'insensitive' } }, { student: { registrationNo: { contains: q.search, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.payment.findMany({ where, orderBy: { receivedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { student: { select: { firstName: true, lastName: true, registrationNo: true } } } }),
      this.prisma.payment.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  // ================================================================ REFUNDS
  async requestRefund(ctx: AccessContext, b: z.infer<typeof refundSchema>) {
    const s = await this.prisma.student.findFirst({ where: { id: b.studentId, institutionId: ctx.institutionId } });
    if (!s) throw notFound('Student');
    this.access.assertCampus(ctx, s.campusId);
    const r = await this.prisma.refund.create({ data: { institutionId: ctx.institutionId, campusId: s.campusId, studentId: s.id, paymentId: b.paymentId, type: b.type, amount: money(b.amount).toFixed(2), reason: b.reason } });
    await this.audit.log(ctx, { action: 'REFUND_REQUEST', module: 'fees', recordId: r.id, newValues: b });
    return r;
  }

  async decideRefund(ctx: AccessContext, id: string, approve: boolean, bankAccountId?: string | null) {
    const r = await this.prisma.tx(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM refunds WHERE id = ${id}::uuid FOR UPDATE`;
      if (!locked) throw notFound('Refund');
      const ref = await tx.refund.findUniqueOrThrow({ where: { id } });
      if (ref.institutionId !== ctx.institutionId) throw notFound('Refund');
      this.access.assertCampus(ctx, ref.campusId);
      if (ref.status !== 'PENDING') throw conflict('Refund already decided');
      if (!approve) return tx.refund.update({ where: { id }, data: { status: 'REJECTED', approvedById: ctx.userId } });
      // available balance check
      if (ref.type === 'FEE_REFUND') {
        const credit = await this.studentCredit(tx, ref.studentId);
        if (credit.lt(ref.amount)) throw new DomainError('INSUFFICIENT_CREDIT', `Student has only ${formatPKR(credit)} unapplied credit`);
      } else {
        const dep = await tx.invoiceItem.aggregate({ where: { invoice: { studentId: ref.studentId, status: 'PAID' }, feeTypeId: { in: (await tx.feeType.findMany({ where: { institutionId: ctx.institutionId, code: 'SECURITY' } })).map((f) => f.id) } }, _sum: { netAmount: true } });
        const refunded = await tx.refund.aggregate({ where: { studentId: ref.studentId, type: 'SECURITY_DEPOSIT', status: 'APPROVED' }, _sum: { amount: true } });
        if (D(dep._sum.netAmount ?? 0).minus(D(refunded._sum.amount ?? 0)).lt(ref.amount)) throw new DomainError('INSUFFICIENT_DEPOSIT', 'Refund exceeds the security deposit held');
      }
      const liability = await this.ledger.account(tx, ctx.institutionId, ref.type === 'FEE_REFUND' ? ACC.STUDENT_ADVANCES : ACC.SECURITY_DEPOSITS);
      const je = await this.ledger.post(tx, {
        institutionId: ctx.institutionId, campusId: ref.campusId, date: todayPk(), description: `${ref.type === 'FEE_REFUND' ? 'Fee refund' : 'Security deposit return'}: ${ref.reason}`,
        sourceType: 'REFUND', sourceId: ref.id, userId: ctx.userId,
        lines: [{ accountId: liability, debit: ref.amount }, { accountId: await this.ledger.cashOrBank(tx, ctx.institutionId, bankAccountId), credit: ref.amount }],
      });
      return tx.refund.update({ where: { id }, data: { status: 'APPROVED', approvedById: ctx.userId, paidAt: new Date(), journalEntryId: je.id } });
    });
    await this.audit.log(ctx, { action: approve ? 'REFUND_APPROVED' : 'REFUND_REJECTED', module: 'fees', recordId: id });
    return r;
  }

  // ================================================================ EXPENSES / INCOME / JOURNALS
  async recordExpense(ctx: AccessContext, b: z.infer<typeof expenseSchema>) {
    this.access.assertCampus(ctx, b.campusId);
    const acct = await this.prisma.chartOfAccount.findFirst({ where: { id: b.expenseAccountId, institutionId: ctx.institutionId, type: 'EXPENSE' } });
    if (!acct) throw new DomainError('INVALID_ACCOUNT', 'Choose an expense account');
    const r = await this.prisma.tx(async (tx) => {
      const via = await this.ledger.moneyAccount(tx, ctx.institutionId, b.campusId, b.method, b.bankAccountId);
      const e = await tx.expense.create({ data: { institutionId: ctx.institutionId, campusId: b.campusId, expenseDate: dateOnly(b.expenseDate), expenseAccountId: acct.id, amount: money(b.amount).toFixed(2), payee: b.payee, description: b.description, method: b.method, bankAccountId: via.bankAccountId, reference: b.reference, createdById: ctx.userId } });
      const je = await this.ledger.post(tx, {
        institutionId: ctx.institutionId, campusId: b.campusId, date: dateOnly(b.expenseDate), description: `Expense: ${b.payee}${b.description ? ' - ' + b.description : ''}`, sourceType: 'EXPENSE', sourceId: e.id, userId: ctx.userId,
        lines: [{ accountId: acct.id, debit: money(b.amount).toFixed(2) }, { accountId: via.accountId, credit: money(b.amount).toFixed(2) }],
      });
      return tx.expense.update({ where: { id: e.id }, data: { journalEntryId: je.id } });
    });
    await this.audit.log(ctx, { action: 'CREATE', module: 'expenses', recordId: r.id, newValues: b, campusId: b.campusId });
    return r;
  }

  async recordIncome(ctx: AccessContext, b: { campusId: string; incomeDate: string; incomeAccountId: string; amount: string; source: string; method: 'CASH' | 'BANK_TRANSFER' | 'CHEQUE'; bankAccountId?: string | null }) {
    this.access.assertCampus(ctx, b.campusId);
    const acct = await this.prisma.chartOfAccount.findFirst({ where: { id: b.incomeAccountId, institutionId: ctx.institutionId, type: 'INCOME' } });
    if (!acct) throw new DomainError('INVALID_ACCOUNT', 'Choose an income account');
    return this.prisma.tx(async (tx) => {
      const via = await this.ledger.moneyAccount(tx, ctx.institutionId, b.campusId, b.method, b.bankAccountId);
      const i = await tx.otherIncome.create({ data: { institutionId: ctx.institutionId, campusId: b.campusId, incomeDate: dateOnly(b.incomeDate), incomeAccountId: acct.id, amount: money(b.amount).toFixed(2), source: b.source, method: b.method, bankAccountId: via.bankAccountId, createdById: ctx.userId } });
      const je = await this.ledger.post(tx, {
        institutionId: ctx.institutionId, campusId: b.campusId, date: dateOnly(b.incomeDate), description: `Income: ${b.source}`, sourceType: 'INCOME', sourceId: i.id, userId: ctx.userId,
        lines: [{ accountId: via.accountId, debit: money(b.amount).toFixed(2) }, { accountId: acct.id, credit: money(b.amount).toFixed(2) }],
      });
      return tx.otherIncome.update({ where: { id: i.id }, data: { journalEntryId: je.id } });
    });
  }

  async manualJournal(ctx: AccessContext, b: z.infer<typeof journalSchema>) {
    const ids = b.lines.map((l) => l.accountId);
    const n = await this.prisma.chartOfAccount.count({ where: { id: { in: ids }, institutionId: ctx.institutionId } });
    if (n !== new Set(ids).size) throw new DomainError('INVALID_ACCOUNT', 'Unknown account in journal');
    if (b.campusId) this.access.assertCampus(ctx, b.campusId);
    const je = await this.prisma.tx((tx) => this.ledger.post(tx, { institutionId: ctx.institutionId, campusId: b.campusId, date: dateOnly(b.entryDate), description: b.description, sourceType: 'MANUAL', userId: ctx.userId, lines: b.lines }));
    await this.audit.log(ctx, { action: 'JOURNAL_POSTED', module: 'accounting', recordId: je.id, newValues: b });
    return je;
  }

  async reverseJournal(ctx: AccessContext, id: string, reason: string) {
    const e = await this.prisma.journalEntry.findFirst({ where: { id, institutionId: ctx.institutionId } });
    if (!e) throw notFound('Journal entry');
    if (e.sourceType !== 'MANUAL') throw new DomainError('USE_SOURCE_REVERSAL', 'Reverse system entries from their source document (payment, invoice, expense)');
    const r = await this.prisma.tx((tx) => this.ledger.reverse(tx, id, reason, ctx.userId));
    await this.audit.log(ctx, { action: 'JOURNAL_REVERSED', module: 'accounting', recordId: id, newValues: { reason } });
    return r;
  }

  async journals(ctx: AccessContext, q: { page: number; pageSize: number; from?: string; to?: string; search?: string; sourceType?: string }) {
    const where: Prisma.JournalEntryWhereInput = {
      institutionId: ctx.institutionId, ...(ctx.campusIds === 'ALL' ? {} : { OR: [{ campusId: { in: ctx.campusIds } }, { campusId: null }] }),
      ...(q.sourceType ? { sourceType: q.sourceType } : {}),
      ...(q.from || q.to ? { entryDate: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lte: dateOnly(q.to) } : {}) } } : {}),
      ...(q.search ? { OR: [{ entryNo: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.journalEntry.findMany({ where, orderBy: [{ entryDate: 'desc' }, { entryNo: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { lines: { include: { account: { select: { code: true, name: true } } } } } }),
      this.prisma.journalEntry.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  /** Scope helper for campus-owned finance records (expenses, income, refunds). */
  private campusScope(ctx: AccessContext, campusId?: string) {
    if (campusId) { this.access.assertCampus(ctx, campusId); return { campusId }; }
    return ctx.campusIds === 'ALL' ? {} : { campusId: { in: ctx.campusIds } };
  }

  async listExpenses(ctx: AccessContext, q: { page: number; pageSize: number; from?: string; to?: string; search?: string; campusId?: string; accountId?: string }) {
    const where: Prisma.ExpenseWhereInput = {
      institutionId: ctx.institutionId, ...this.campusScope(ctx, q.campusId), ...(q.accountId ? { expenseAccountId: q.accountId } : {}),
      ...(q.from || q.to ? { expenseDate: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lte: dateOnly(q.to) } : {}) } } : {}),
      ...(q.search ? { OR: [{ payee: { contains: q.search, mode: 'insensitive' } }, { description: { contains: q.search, mode: 'insensitive' } }, { reference: { contains: q.search, mode: 'insensitive' } }] } : {}),
    };
    const [items, total, sum] = await Promise.all([
      this.prisma.expense.findMany({ where, orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { expenseAccount: { select: { code: true, name: true } }, campus: { select: { name: true } }, journalEntry: { select: { entryNo: true } }, bankAccount: { select: { title: true } } } }),
      this.prisma.expense.count({ where }),
      this.prisma.expense.aggregate({ where, _sum: { amount: true } }),
    ]);
    return { ...paged(items, total, q.page, q.pageSize), totalAmount: (sum._sum.amount ?? 0).toString() };
  }

  async listIncome(ctx: AccessContext, q: { page: number; pageSize: number; from?: string; to?: string; search?: string; campusId?: string }) {
    const where: Prisma.OtherIncomeWhereInput = {
      institutionId: ctx.institutionId, ...this.campusScope(ctx, q.campusId),
      ...(q.from || q.to ? { incomeDate: { ...(q.from ? { gte: dateOnly(q.from) } : {}), ...(q.to ? { lte: dateOnly(q.to) } : {}) } } : {}),
      ...(q.search ? { source: { contains: q.search, mode: 'insensitive' as const } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.otherIncome.findMany({ where, orderBy: [{ incomeDate: 'desc' }, { createdAt: 'desc' }], skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { incomeAccount: { select: { code: true, name: true } }, campus: { select: { name: true } }, journalEntry: { select: { entryNo: true } } } }),
      this.prisma.otherIncome.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  async listRefunds(ctx: AccessContext, q: { page: number; pageSize: number; status?: string; studentId?: string }) {
    const where: Prisma.RefundWhereInput = {
      institutionId: ctx.institutionId, ...this.campusScope(ctx), ...(q.status ? { status: q.status as never } : {}), ...(q.studentId ? { studentId: q.studentId } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.refund.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize,
        include: { student: { select: { id: true, firstName: true, lastName: true, registrationNo: true } }, payment: { select: { receiptNo: true, amount: true } }, journalEntry: { select: { entryNo: true } } } }),
      this.prisma.refund.count({ where }),
    ]);
    return paged(items, total, q.page, q.pageSize);
  }

  // ================================================================ REPORTS
  async studentLedger(ctx: AccessContext, studentId: string) {
    await this.access.assertStudent(ctx, studentId);
    const [invoices, payments, refunds] = await Promise.all([
      this.prisma.invoice.findMany({ where: { studentId, status: { not: 'CANCELLED' } }, orderBy: { issueDate: 'asc' } }),
      this.prisma.payment.findMany({ where: { studentId, status: 'COMPLETED' }, orderBy: { receivedAt: 'asc' } }),
      this.prisma.refund.findMany({ where: { studentId, status: 'APPROVED' }, orderBy: { paidAt: 'asc' } }),
    ]);
    const rows = [
      ...invoices.map((i) => ({ date: i.issueDate, type: 'INVOICE', ref: i.challanNo, description: i.description, debit: i.total.toFixed(2), credit: '0.00' })),
      ...payments.map((p) => ({ date: p.receivedAt, type: 'PAYMENT', ref: p.receiptNo, description: `Payment (${p.method})`, debit: '0.00', credit: p.amount.toFixed(2) })),
      ...refunds.map((r) => ({ date: r.paidAt ?? r.createdAt, type: 'REFUND', ref: r.id.slice(0, 8), description: r.reason, debit: r.amount.toFixed(2), credit: '0.00' })),
    ].sort((a, b) => a.date.getTime() - b.date.getTime());
    let bal = D(0);
    const withBal = rows.map((r) => ((bal = bal.plus(r.debit).minus(r.credit)), { ...r, balance: bal.toFixed(2) }));
    return { rows: withBal, balance: bal.toFixed(2), outstanding: invoices.filter((i) => i.status !== 'PAID').reduce((a, i) => a.plus(D(i.total).minus(i.paidAmount)), D(0)).toFixed(2), credit: (await this.studentCredit(this.prisma, studentId)).toFixed(2) };
  }

  async defaulters(ctx: AccessContext, q: { campusId?: string; classId?: string; sectionId?: string; minDays?: number }) {
    const today = todayPk();
    const cutoff = new Date(today.getTime() - (q.minDays ?? 0) * 86_400_000);
    const rows = await this.prisma.invoice.groupBy({
      by: ['studentId'],
      where: {
        institutionId: ctx.institutionId, status: { in: ['UNPAID', 'PARTIAL'] }, dueDate: { lt: cutoff },
        ...(q.campusId ? { campusId: q.campusId } : this.access.campusWhere(ctx)),
        ...(q.classId || q.sectionId ? { student: { enrollments: { some: { status: 'ACTIVE', ...(q.classId ? { classId: q.classId } : {}), ...(q.sectionId ? { sectionId: q.sectionId } : {}) } } } } : {}),
      },
      _sum: { total: true, paidAmount: true }, _count: { _all: true }, _min: { dueDate: true },
    });
    const students = await this.prisma.student.findMany({
      where: { id: { in: rows.map((r) => r.studentId) } },
      select: { id: true, registrationNo: true, firstName: true, lastName: true, fatherName: true, phone: true, enrollments: { where: { status: 'ACTIVE' }, select: { class: { select: { name: true } }, section: { select: { name: true } } } } },
    });
    const sm = Object.fromEntries(students.map((s) => [s.id, s]));
    return rows
      .map((r) => {
        const s = sm[r.studentId];
        return {
          studentId: r.studentId, registrationNo: s?.registrationNo, name: `${s?.firstName} ${s?.lastName}`, fatherName: s?.fatherName, phone: s?.phone,
          class: s?.enrollments[0] ? `${s.enrollments[0].class.name} ${s.enrollments[0].section.name}` : '',
          invoices: r._count._all, oldestDue: r._min.dueDate, outstanding: D(r._sum.total ?? 0).minus(D(r._sum.paidAmount ?? 0)).toFixed(2),
          daysOverdue: r._min.dueDate ? Math.floor((today.getTime() - r._min.dueDate.getTime()) / 86_400_000) : 0,
        };
      })
      .sort((a, b) => D(b.outstanding).cmp(D(a.outstanding)));
  }

  async collection(ctx: AccessContext, q: { from: string; to: string; campusId?: string; groupBy: 'day' | 'month' | 'method' }) {
    const campusFilter = q.campusId ? Prisma.sql`AND p.campus_id = ${q.campusId}::uuid` : ctx.campusIds === 'ALL' ? Prisma.empty : Prisma.sql`AND p.campus_id = ANY(${ctx.campusIds}::uuid[])`;
    const key = q.groupBy === 'method' ? Prisma.sql`p.method::text` : q.groupBy === 'month' ? Prisma.sql`to_char(p.received_at AT TIME ZONE 'Asia/Karachi', 'YYYY-MM')` : Prisma.sql`to_char(p.received_at AT TIME ZONE 'Asia/Karachi', 'YYYY-MM-DD')`;
    const rows = await this.prisma.$queryRaw<Array<{ key: string; count: bigint; amount: string }>>`
      SELECT ${key} AS key, COUNT(*) AS count, SUM(p.amount)::text AS amount
        FROM payments p
       WHERE p.institution_id = ${ctx.institutionId}::uuid AND p.status = 'COMPLETED'
         AND (p.received_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN ${dateOnly(q.from)}::date AND ${dateOnly(q.to)}::date
         ${campusFilter}
       GROUP BY 1 ORDER BY 1`;
    const total = rows.reduce((a, r) => a.plus(r.amount), D(0));
    return { rows: rows.map((r) => ({ key: r.key, count: Number(r.count), amount: D(r.amount).toFixed(2) })), total: total.toFixed(2) };
  }

  // ================================================================ PDFs
  async challanPdf(ctx: AccessContext, id: string) {
    const inv = await this.invoice(ctx, id);
    const [brand, banks, student, enrollment, prev] = await Promise.all([
      this.exporter.branding(ctx.institutionId),
      this.prisma.bankAccount.findMany({ where: { institutionId: ctx.institutionId, showOnChallan: true, isActive: true, OR: [{ campusId: null }, { campusId: inv.campusId }] } }),
      this.prisma.student.findUniqueOrThrow({ where: { id: inv.studentId } }),
      inv.enrollmentId ? this.prisma.enrollment.findUnique({ where: { id: inv.enrollmentId }, include: { class: true, section: true } }) : null,
      this.prisma.invoice.findMany({ where: { studentId: inv.studentId, status: { in: ['UNPAID', 'PARTIAL'] }, id: { not: inv.id }, dueDate: { lt: inv.dueDate } } }),
    ]);
    const previous = prev.reduce((a, p) => a.plus(D(p.total).minus(p.paidAmount)), D(0));
    const balance = D(inv.total).minus(inv.paidAmount);
    const payable = balance.plus(previous);
    const policy = (await this.settings.get(ctx.institutionId, 'fees.lateFine')) as unknown as { perDay: string; maxFine: string };
    const note = String(await this.settings.get(ctx.institutionId, 'fees.challanBankNote'));
    const barcode = await bwipjs.toBuffer({ bcid: 'code128', text: inv.challanNo, scale: 2, height: 8, includetext: false });
    const qr = await this.exporter.qr(`CHALLAN:${inv.challanNo}|AMT:${payable.toFixed(2)}|DUE:${ymd(inv.dueDate)}`);

    const pdf = await this.exporter.pdfToBuffer((doc) => {
      const copies = ['STUDENT COPY', 'BANK COPY', 'INSTITUTION COPY'];
      const colW = (doc.page.width - 40) / 3;
      copies.forEach((label, ci) => {
        const x = 20 + ci * colW;
        const w = colW - 10;
        let y = 20;
        doc.save().rect(x, y, w, doc.page.height - 40).lineWidth(0.7).dash(3, { space: 2 }).strokeColor('#999').stroke().restore();
        if (brand.logo) { try { doc.image(brand.logo, x + 6, y + 6, { fit: [26, 26] }); } catch { /* ignore */ } }
        doc.font('Helvetica-Bold').fontSize(9).fillColor(brand.primary).text(brand.name, x + 36, y + 8, { width: w - 42 });
        doc.font('Helvetica').fontSize(6).fillColor('#555').text(brand.address ?? '', x + 36, doc.y, { width: w - 42 });
        y = 52;
        doc.rect(x, y, w, 14).fill(brand.primary);
        doc.fillColor('#fff').font('Helvetica-Bold').fontSize(7.5).text(`${label}  ·  FEE CHALLAN`, x, y + 4, { width: w, align: 'center' });
        y += 20;
        doc.fillColor('#111').font('Helvetica').fontSize(7);
        const kv = (k: string, v: string) => { doc.font('Helvetica-Bold').text(k, x + 6, y, { width: 62 }); doc.font('Helvetica').text(v, x + 68, y, { width: w - 74 }); y += 11; };
        kv('Challan #', inv.challanNo);
        kv('Issue date', ymd(inv.issueDate));
        kv('Due date', ymd(inv.dueDate));
        kv('Reg. No', student.registrationNo);
        kv('Student', `${student.firstName} ${student.lastName}`);
        kv('Father', student.fatherName);
        kv('Class', enrollment ? `${enrollment.class.name} - ${enrollment.section.name}` : '-');
        kv('Period', inv.period);
        y += 4;
        doc.rect(x + 6, y, w - 12, 12).fill('#eef1f6');
        doc.fillColor('#111').font('Helvetica-Bold').text('Description', x + 9, y + 3).text('Amount (PKR)', x + 6, y + 3, { width: w - 15, align: 'right' });
        y += 15;
        doc.font('Helvetica');
        for (const it of inv.items) {
          doc.text(it.description, x + 9, y, { width: w - 80 }).text(D(it.amount).toFixed(2), x + 6, y, { width: w - 15, align: 'right' });
          y += 10;
        }
        const line = (k: string, v: string, bold = false) => { doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').text(k, x + 9, y).text(v, x + 6, y, { width: w - 15, align: 'right' }); y += 10; };
        y += 2;
        doc.moveTo(x + 6, y).lineTo(x + w - 6, y).strokeColor('#ccc').stroke();
        y += 4;
        line('Gross amount', D(inv.subtotal).toFixed(2));
        line('Discount / scholarship', `- ${D(inv.discountTotal).toFixed(2)}`);
        line('Fine', D(inv.fineTotal).toFixed(2));
        line('Paid', `- ${D(inv.paidAmount).toFixed(2)}`);
        line('Previous balance', previous.toFixed(2));
        doc.rect(x + 6, y, w - 12, 14).fill(brand.accent);
        doc.fillColor('#111');
        y += 3;
        line('TOTAL PAYABLE', payable.toFixed(2), true);
        y += 4;
        doc.font('Helvetica').fontSize(6.5).fillColor('#333').text(`After due date a fine of Rs. ${policy.perDay}/day (max Rs. ${policy.maxFine}) applies.`, x + 6, y, { width: w - 12 });
        y = doc.y + 4;
        doc.font('Helvetica-Bold').text('Bank details', x + 6, y);
        doc.font('Helvetica').text(note, x + 6, doc.y, { width: w - 12 });
        for (const bnk of banks) doc.text(`${bnk.bankName}${bnk.branch ? ', ' + bnk.branch : ''} — A/C ${bnk.accountNo}${bnk.iban ? ' / ' + bnk.iban : ''}`, x + 6, doc.y + 1, { width: w - 12 });
        y = Math.max(doc.y + 8, doc.page.height - 130);
        doc.image(barcode, x + 6, y, { width: w - 60, height: 26 });
        doc.image(qr, x + w - 50, y - 4, { width: 44 });
        doc.fontSize(6).text(inv.challanNo, x + 6, y + 28);
        doc.text('Bank stamp & signature', x + 6, doc.page.height - 50, { width: w - 12, align: 'right' });
      });
    }, { size: 'A4', layout: 'landscape', margin: 20 });
    return this.exporter.pdfFile(pdf, `challan-${inv.challanNo}`);
  }

  async receiptPdf(ctx: AccessContext, id: string) {
    const p = await this.prisma.payment.findFirst({ where: { id, institutionId: ctx.institutionId }, include: { allocations: { include: { invoice: { select: { challanNo: true, period: true } } } }, student: true } });
    if (!p) throw notFound('Payment');
    await this.access.assertStudent(ctx, p.studentId);
    const brand = await this.exporter.branding(ctx.institutionId);
    const qr = await this.exporter.qr(`RECEIPT:${p.receiptNo}|AMT:${p.amount.toFixed(2)}`);
    const pdf = await this.exporter.pdfToBuffer((doc) => {
      this.exporter.letterhead(doc, brand);
      doc.font('Helvetica-Bold').fontSize(14).fillColor('#111').text(p.status === 'REVERSED' ? 'PAYMENT RECEIPT (REVERSED)' : 'PAYMENT RECEIPT', { align: 'center' });
      doc.moveDown();
      doc.font('Helvetica').fontSize(10);
      const rows: Array<[string, string]> = [
        ['Receipt No', p.receiptNo], ['Date', p.receivedAt.toLocaleString('en-PK', { timeZone: 'Asia/Karachi' })], ['Student', `${p.student.firstName} ${p.student.lastName}`],
        ['Registration No', p.student.registrationNo], ['Method', p.method.replace('_', ' ')], ['Reference', p.reference ?? '-'], ['Amount', formatPKR(p.amount)],
        ['Applied to', p.allocations.map((a) => `${a.invoice.challanNo} (${a.invoice.period}): ${formatPKR(a.amount)}`).join('\n') || '-'],
        ['Advance credit', formatPKR(p.unallocated)],
      ];
      for (const [k, v] of rows) { const y = doc.y; doc.font('Helvetica-Bold').text(k, 50, y, { width: 140 }); doc.font('Helvetica').text(v, 190, y, { width: 330 }); doc.moveDown(0.4); }
      doc.image(qr, doc.page.width - 140, doc.y + 10, { width: 90 });
      doc.moveDown(6).fontSize(8).fillColor('#666').text('This is a computer-generated receipt and does not require a signature.', { align: 'center' });
    }, { size: 'A5', margin: 30 });
    return this.exporter.pdfFile(pdf, `receipt-${p.receiptNo}`);
  }

  forbidIfNotStaff(ctx: AccessContext) {
    if (ctx.scope === 'SELF' || ctx.scope === 'CHILDREN') throw forbidden();
  }
}
