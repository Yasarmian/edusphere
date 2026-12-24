import { Body, Controller, Get, HttpCode, Logger, Module, Param, ParseUUIDPipe, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { env } from '../../config/env';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import {
  expenseSchema, feeStructureSchema, generateInvoicesSchema, isoDate, journalSchema, moneyStr, paginationQuery, paymentReversalSchema, paymentSchema, refundSchema, uuid,
} from '@edusphere/validation';
import { AccessContext } from '../../common/access.service';
import { CurrentUser, Permissions, Public } from '../../common/auth.decorators';
import { dateOnly, todayPk, ymd, ZodPipe } from '../../common/http';
import { ExportService } from '../../common/export.service';
import { FeesService } from './fees.service';
import { LedgerService } from './ledger.service';
import { GatewayService } from './gateway.service';

const invQ = paginationQuery.extend({ status: z.enum(['UNPAID', 'PARTIAL', 'PAID', 'CANCELLED']).optional(), studentId: uuid.optional(), period: z.string().optional(), overdue: z.coerce.boolean().optional() });
const payQ = paginationQuery.extend({ studentId: uuid.optional(), method: z.string().optional(), status: z.string().optional() });
const rangeQ = z.object({ from: isoDate, to: isoDate, campusId: uuid.optional(), format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json') });
const reason = z.object({ reason: z.string().min(5).max(300) });
const exportFmt = z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json');

@ApiTags('Finance')
@Controller('finance')
export class FinanceController {
  constructor(private fees: FeesService, private ledger: LedgerService, private gateway: GatewayService, private exporter: ExportService) {}

  // ---------- fee structures
  @Get('fee-structures') @Permissions('fees:read')
  structures(@CurrentUser() ctx: AccessContext, @Query('campusId') campusId?: string, @Query('sessionId') sessionId?: string) { return this.fees.listStructures(ctx, campusId, sessionId); }

  @Post('fee-structures') @Permissions('fees:create')
  createStructure(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(feeStructureSchema)) b: z.infer<typeof feeStructureSchema>) { return this.fees.saveStructure(ctx, b); }

  @Put('fee-structures/:id') @Permissions('fees:update')
  updateStructure(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(feeStructureSchema)) b: z.infer<typeof feeStructureSchema>) { return this.fees.saveStructure(ctx, b, id); }

  // ---------- invoices
  @Post('invoices/generate') @Permissions('fees:create')
  @ApiOperation({ summary: 'Bulk-generate fee challans (monthly / quarterly / semester / annual). Re-running is safe: existing challans are skipped.' })
  generate(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(generateInvoicesSchema)) b: z.infer<typeof generateInvoicesSchema>) { return this.fees.generate(ctx, b); }

  @Get('invoices') @Permissions('fees:read')
  invoices(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(invQ)) q: z.infer<typeof invQ>) { return this.fees.listInvoices(ctx, q); }

  @Get('invoices/:id') @Permissions('fees:read')
  invoice(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.fees.invoice(ctx, id); }

  @Get('invoices/:id/challan.pdf') @Permissions('fees:read')
  challan(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.fees.challanPdf(ctx, id); }

  @Post('invoices/:id/cancel') @Permissions('fees:delete')
  cancel(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reason)) b: { reason: string }) { return this.fees.cancelInvoice(ctx, id, b.reason); }

  @Post('invoices/apply-late-fines') @Permissions('fees:update')
  lateFines(@CurrentUser() ctx: AccessContext) { return this.fees.applyLateFines(ctx.institutionId, todayPk(), ctx.userId); }

  // ---------- payments
  @Post('payments') @Permissions('payments:create')
  @ApiOperation({ summary: 'Record a payment. Send a unique idempotencyKey per submission; repeating it returns the original payment.' })
  pay(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(paymentSchema)) b: z.infer<typeof paymentSchema>) { return this.fees.recordPayment(ctx, b); }

  @Get('payments') @Permissions('payments:read')
  payments(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(payQ)) q: z.infer<typeof payQ>) { return this.fees.listPayments(ctx, q); }

  @Get('payments/:id/receipt.pdf') @Permissions('payments:read')
  receipt(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.fees.receiptPdf(ctx, id); }

  @Post('payments/:id/reverse') @Permissions('payments:approve')
  reverse(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(paymentReversalSchema)) b: { reason: string }) { return this.fees.reversePayment(ctx, id, b.reason); }

  // ---------- refunds
  @Post('refunds') @Permissions('fees:create')
  refund(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(refundSchema)) b: z.infer<typeof refundSchema>) { return this.fees.requestRefund(ctx, b); }

  @Get('refunds') @Permissions('fees:read')
  refunds(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(), studentId: uuid.optional() }))) q: never) { return this.fees.listRefunds(ctx, q); }

  @Post('refunds/:id/decision') @Permissions('fees:approve')
  decide(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(z.object({ approve: z.boolean(), bankAccountId: uuid.nullable().optional() }))) b: { approve: boolean; bankAccountId?: string | null }) {
    return this.fees.decideRefund(ctx, id, b.approve, b.bankAccountId);
  }

  // ---------- expenses, income, journals
  @Post('expenses') @Permissions('expenses:create')
  expense(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(expenseSchema)) b: z.infer<typeof expenseSchema>) { return this.fees.recordExpense(ctx, b); }

  @Get('expenses') @Permissions('expenses:read')
  expenses(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ from: isoDate.optional(), to: isoDate.optional(), campusId: uuid.optional(), accountId: uuid.optional() }))) q: never) { return this.fees.listExpenses(ctx, q); }

  @Get('income') @Permissions('expenses:read')
  incomeList(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ from: isoDate.optional(), to: isoDate.optional(), campusId: uuid.optional() }))) q: never) { return this.fees.listIncome(ctx, q); }

  @Post('income') @Permissions('expenses:create')
  income(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(z.object({ campusId: uuid, incomeDate: isoDate, incomeAccountId: uuid, amount: moneyStr, source: z.string().min(2).max(150), method: z.enum(['CASH', 'BANK_TRANSFER', 'CHEQUE']), bankAccountId: uuid.nullable().optional() }))) b: never) {
    return this.fees.recordIncome(ctx, b);
  }

  @Post('journals') @Permissions('accounting:create')
  journal(@CurrentUser() ctx: AccessContext, @Body(new ZodPipe(journalSchema)) b: z.infer<typeof journalSchema>) { return this.fees.manualJournal(ctx, b); }

  @Post('journals/:id/reverse') @Permissions('accounting:approve')
  reverseJournal(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reason)) b: { reason: string }) { return this.fees.reverseJournal(ctx, id, b.reason); }

  @Get('journals') @Permissions('accounting:read')
  journals(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(paginationQuery.extend({ sourceType: z.string().optional() }))) q: never) { return this.fees.journals(ctx, q); }

  // ---------- reports
  @Get('students/:id/ledger') @Permissions('fees:read')
  studentLedger(@CurrentUser() ctx: AccessContext, @Param('id', ParseUUIDPipe) id: string) { return this.fees.studentLedger(ctx, id); }

  @Get('reports/defaulters') @Permissions('fees:read')
  async defaulters(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(z.object({ campusId: uuid.optional(), classId: uuid.optional(), sectionId: uuid.optional(), minDays: z.coerce.number().int().min(0).optional(), format: exportFmt }))) q: { campusId?: string; classId?: string; sectionId?: string; minDays?: number; format: string }) {
    const rows = await this.fees.defaulters(ctx, q);
    if (q.format === 'json') return rows;
    return this.exporter.export(q.format as never, 'Fee Defaulters', [
      { key: 'registrationNo', header: 'Reg. No' }, { key: 'name', header: 'Student', width: 22 }, { key: 'fatherName', header: 'Father', width: 20 }, { key: 'class', header: 'Class' },
      { key: 'phone', header: 'Phone' }, { key: 'invoices', header: 'Challans', align: 'right' }, { key: 'daysOverdue', header: 'Days overdue', align: 'right' }, { key: 'outstanding', header: 'Outstanding (PKR)', align: 'right' },
    ], rows as never, ctx.institutionId);
  }

  @Get('reports/collection') @Permissions('fees:read')
  async collection(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(rangeQ.extend({ groupBy: z.enum(['day', 'month', 'method']).default('day') }))) q: z.infer<typeof rangeQ> & { groupBy: 'day' | 'month' | 'method' }) {
    const r = await this.fees.collection(ctx, q);
    if (q.format === 'json') return r;
    return this.exporter.export(q.format, `Fee Collection ${q.from} to ${q.to}`, [{ key: 'key', header: q.groupBy === 'method' ? 'Method' : 'Period' }, { key: 'count', header: 'Receipts', align: 'right' }, { key: 'amount', header: 'Amount (PKR)', align: 'right' }],
      [...r.rows, { key: 'TOTAL', count: r.rows.reduce((a, x) => a + x.count, 0), amount: r.total }] as never, ctx.institutionId);
  }

  @Get('reports/trial-balance') @Permissions('accounting:read')
  trial(@CurrentUser() ctx: AccessContext, @Query('asOf') asOf?: string, @Query('campusId') campusId?: string) { return this.ledger.trialBalance(ctx.institutionId, asOf ? dateOnly(asOf) : todayPk(), campusId); }

  @Get('reports/profit-loss') @Permissions('accounting:read')
  pl(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(rangeQ)) q: z.infer<typeof rangeQ>) { return this.ledger.profitAndLoss(ctx.institutionId, dateOnly(q.from), dateOnly(q.to), q.campusId); }

  @Get('reports/balance-sheet') @Permissions('accounting:read')
  bs(@CurrentUser() ctx: AccessContext, @Query('asOf') asOf?: string, @Query('campusId') campusId?: string) { return this.ledger.balanceSheet(ctx.institutionId, asOf ? dateOnly(asOf) : todayPk(), campusId); }

  @Get('reports/general-ledger/:accountId') @Permissions('accounting:read')
  gl(@CurrentUser() ctx: AccessContext, @Param('accountId', ParseUUIDPipe) id: string, @Query(new ZodPipe(rangeQ)) q: z.infer<typeof rangeQ>) { return this.ledger.generalLedger(ctx.institutionId, id, dateOnly(q.from), dateOnly(q.to)); }

  @Get('reports/cash-flow') @Permissions('accounting:read')
  cf(@CurrentUser() ctx: AccessContext, @Query(new ZodPipe(rangeQ)) q: z.infer<typeof rangeQ>) { return this.ledger.cashFlow(ctx.institutionId, dateOnly(q.from), dateOnly(q.to), q.campusId); }

  // ---------- gateways
  @Get('gateways/status') @Permissions('fees:read')
  gwStatus() { return this.gateway.status(); }

  @Post('gateways/:provider/initiate') @Permissions('fees:read')
  initiate(@CurrentUser() ctx: AccessContext, @Param('provider', new ZodPipe(z.enum(['JAZZCASH', 'EASYPAISA']))) provider: 'JAZZCASH' | 'EASYPAISA', @Body(new ZodPipe(z.object({ invoiceId: uuid }))) b: { invoiceId: string }) {
    // the return address is fixed server-side so a client cannot turn the payment flow into an open redirect
    return this.gateway.initiate(ctx, provider, b.invoiceId, `${env().API_PUBLIC_URL.replace(/\/$/, '')}/api/v1/finance/gateways/${provider}/return`);
  }

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('gateways/:provider/callback') @HttpCode(200)
  callback(@Param('provider', new ZodPipe(z.enum(['JAZZCASH', 'EASYPAISA']))) provider: 'JAZZCASH' | 'EASYPAISA', @Body() body: Record<string, string>) { return this.gateway.callback(provider, body ?? {}); }

  /** Browser return from the gateway's hosted page: verifies like the callback, then sends the payer back to the portal. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('gateways/:provider/return')
  async gatewayReturn(@Param('provider', new ZodPipe(z.enum(['JAZZCASH', 'EASYPAISA']))) provider: 'JAZZCASH' | 'EASYPAISA', @Body() body: Record<string, string>, @Res() res: Response) {
    let outcome = 'failed';
    try { const r = await this.gateway.callback(provider, body ?? {}); outcome = r.recorded ? 'success' : 'failed'; }
    catch (e) { new Logger('Gateway').warn(`Return from ${provider} not recorded: ${(e as Error).message}`); outcome = 'unverified'; }
    res.redirect(303, `${env().NEXT_PUBLIC_DASHBOARD_URL}/portal/fees?payment=${outcome}`);
  }

  @Get('today') @Permissions('fees:read')
  today() { return { date: ymd(todayPk()) }; }
}

@Module({ controllers: [FinanceController], providers: [FeesService, LedgerService, GatewayService], exports: [FeesService, LedgerService] })
export class FinanceModule {}
