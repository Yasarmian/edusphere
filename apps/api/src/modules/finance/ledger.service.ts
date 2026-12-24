import { Injectable } from '@nestjs/common';
import { AccountType, Prisma } from '@prisma/client';
import { assertBalanced, D, money } from '@edusphere/validation';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { SequenceService, SettingsService } from '../../common/platform.services';
import { DomainError, notFound } from '../../common/http';

/** System account codes created for every institution by the seeder / institution setup. */
export const ACC = {
  CASH: '1000',
  BANK: '1010',
  RECEIVABLE: '1100',
  STAFF_ADVANCES: '1200',
  INVENTORY: '1300',
  STUDENT_ADVANCES: '2000',
  SECURITY_DEPOSITS: '2100',
  SALARIES_PAYABLE: '2200',
  TAX_PAYABLE: '2300',
  PAYROLL_DEDUCTIONS: '2400',
  ACCOUNTS_PAYABLE: '2500',
  CAPITAL: '3000',
  RETAINED: '3100',
  TUITION: '4000',
  ADMISSION: '4010',
  EXAM: '4020',
  LAB: '4030',
  LIBRARY: '4040',
  TRANSPORT: '4050',
  HOSTEL: '4060',
  ANNUAL: '4070',
  MISC: '4080',
  FINE: '4090',
  OTHER_INCOME: '4100',
  SALARIES: '5000',
  UTILITIES: '5100',
  MAINTENANCE: '5200',
  FUEL: '5300',
  STATIONERY: '5400',
  GENERAL_EXPENSE: '5500',
  DISCOUNTS: '5900',
} as const;

export const DEFAULT_CHART: Array<{ code: string; name: string; type: AccountType }> = [
  { code: ACC.CASH, name: 'Cash in Hand', type: 'ASSET' },
  { code: ACC.BANK, name: 'Bank Accounts', type: 'ASSET' },
  { code: ACC.RECEIVABLE, name: 'Student Fee Receivable', type: 'ASSET' },
  { code: ACC.STAFF_ADVANCES, name: 'Staff Loans & Advances', type: 'ASSET' },
  { code: ACC.INVENTORY, name: 'Inventory & Stores', type: 'ASSET' },
  { code: ACC.STUDENT_ADVANCES, name: 'Student Advances (Unapplied Payments)', type: 'LIABILITY' },
  { code: ACC.SECURITY_DEPOSITS, name: 'Security Deposits Payable', type: 'LIABILITY' },
  { code: ACC.SALARIES_PAYABLE, name: 'Salaries Payable', type: 'LIABILITY' },
  { code: ACC.TAX_PAYABLE, name: 'Income Tax Withheld', type: 'LIABILITY' },
  { code: ACC.PAYROLL_DEDUCTIONS, name: 'Payroll Deductions Payable', type: 'LIABILITY' },
  { code: ACC.ACCOUNTS_PAYABLE, name: 'Accounts Payable', type: 'LIABILITY' },
  { code: ACC.CAPITAL, name: 'Capital Fund', type: 'EQUITY' },
  { code: ACC.RETAINED, name: 'Accumulated Surplus', type: 'EQUITY' },
  { code: ACC.TUITION, name: 'Tuition Fee Income', type: 'INCOME' },
  { code: ACC.ADMISSION, name: 'Admission & Registration Fee Income', type: 'INCOME' },
  { code: ACC.EXAM, name: 'Examination Fee Income', type: 'INCOME' },
  { code: ACC.LAB, name: 'Laboratory Fee Income', type: 'INCOME' },
  { code: ACC.LIBRARY, name: 'Library Fee Income', type: 'INCOME' },
  { code: ACC.TRANSPORT, name: 'Transport Fee Income', type: 'INCOME' },
  { code: ACC.HOSTEL, name: 'Hostel & Mess Income', type: 'INCOME' },
  { code: ACC.ANNUAL, name: 'Annual Charges Income', type: 'INCOME' },
  { code: ACC.MISC, name: 'Miscellaneous Fee Income', type: 'INCOME' },
  { code: ACC.FINE, name: 'Fine Income', type: 'INCOME' },
  { code: ACC.OTHER_INCOME, name: 'Other Income', type: 'INCOME' },
  { code: ACC.SALARIES, name: 'Salaries & Wages', type: 'EXPENSE' },
  { code: ACC.UTILITIES, name: 'Utilities', type: 'EXPENSE' },
  { code: ACC.MAINTENANCE, name: 'Repairs & Maintenance', type: 'EXPENSE' },
  { code: ACC.FUEL, name: 'Vehicle Fuel', type: 'EXPENSE' },
  { code: ACC.STATIONERY, name: 'Stationery & Printing', type: 'EXPENSE' },
  { code: ACC.GENERAL_EXPENSE, name: 'General & Administrative', type: 'EXPENSE' },
  { code: ACC.DISCOUNTS, name: 'Fee Discounts & Scholarships', type: 'EXPENSE' },
];

export interface PostLine {
  accountId: string;
  debit?: Prisma.Decimal | string;
  credit?: Prisma.Decimal | string;
  memo?: string;
}

@Injectable()
export class LedgerService {
  private cache = new Map<string, string>();
  constructor(private prisma: PrismaService, private seq: SequenceService, private settings: SettingsService) {}

  async account(tx: Tx, institutionId: string, code: string): Promise<string> {
    const key = `${institutionId}:${code}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const a = await tx.chartOfAccount.findUnique({ where: { institutionId_code: { institutionId, code } } });
    if (!a) throw new DomainError('ACCOUNT_MISSING', `Ledger account ${code} is not configured. Run the chart-of-accounts setup.`);
    this.cache.set(key, a.id);
    return a.id;
  }

  /** Cash or the ledger account of a bank account. */
  async cashOrBank(tx: Tx, institutionId: string, bankAccountId?: string | null): Promise<string> {
    if (!bankAccountId) return this.account(tx, institutionId, ACC.CASH);
    const b = await tx.bankAccount.findFirst({ where: { id: bankAccountId, institutionId } });
    if (!b) throw notFound('Bank account');
    return b.ledgerAccountId;
  }

  /**
   * Resolves which bank account (if any) a money movement goes through. Cash stays in Cash in Hand;
   * any non-cash method without an explicit bank account uses the campus's active bank account,
   * then an institution-wide one. Returns null only for cash.
   */
  async resolveBankAccount(tx: Tx, institutionId: string, campusId: string | null, method: string, bankAccountId?: string | null): Promise<string | null> {
    if (bankAccountId) return bankAccountId;
    if (method === 'CASH') return null;
    const b = (campusId ? await tx.bankAccount.findFirst({ where: { institutionId, campusId, isActive: true }, orderBy: { createdAt: 'asc' } }) : null)
      ?? await tx.bankAccount.findFirst({ where: { institutionId, campusId: null, isActive: true }, orderBy: { createdAt: 'asc' } });
    return b?.id ?? null;
  }

  /** Ledger account for a money movement: the bank's ledger account, Cash for cash, or the bank clearing account when no bank account exists. */
  async moneyAccount(tx: Tx, institutionId: string, campusId: string | null, method: string, bankAccountId?: string | null): Promise<{ accountId: string; bankAccountId: string | null }> {
    const resolved = await this.resolveBankAccount(tx, institutionId, campusId, method, bankAccountId);
    if (resolved) return { accountId: await this.cashOrBank(tx, institutionId, resolved), bankAccountId: resolved };
    return { accountId: await this.account(tx, institutionId, method === 'CASH' ? ACC.CASH : ACC.BANK), bankAccountId: null };
  }

  async post(
    tx: Tx,
    p: { institutionId: string; campusId?: string | null; date: Date; description: string; sourceType: string; sourceId?: string | null; userId?: string | null; lines: PostLine[] },
  ) {
    const lines = p.lines
      .map((l) => ({ ...l, debit: money(l.debit ?? 0), credit: money(l.credit ?? 0) }))
      .filter((l) => !l.debit.isZero() || !l.credit.isZero());
    assertBalanced(lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit })));
    const pattern = String(await this.settings.get(p.institutionId, 'numbering.journalNo'));
    const entryNo = await this.seq.format(tx, p.institutionId, 'journal', pattern, { date: p.date });
    return tx.journalEntry.create({
      data: {
        institutionId: p.institutionId, campusId: p.campusId ?? null, entryNo, entryDate: p.date, description: p.description.slice(0, 300),
        sourceType: p.sourceType, sourceId: p.sourceId ?? null, postedById: p.userId ?? null,
        lines: { create: lines.map((l) => ({ accountId: l.accountId, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2), memo: l.memo?.slice(0, 200) })) },
      },
    });
  }

  /** Posts an exact mirror of an entry and marks the original REVERSED. */
  async reverse(tx: Tx, entryId: string, reason: string, userId?: string | null, date = new Date()) {
    const e = await tx.journalEntry.findUnique({ where: { id: entryId }, include: { lines: true } });
    if (!e) throw notFound('Journal entry');
    if (e.status === 'REVERSED') throw new DomainError('ALREADY_REVERSED', 'This entry has already been reversed');
    const rev = await this.post(tx, {
      institutionId: e.institutionId, campusId: e.campusId, date, description: `Reversal of ${e.entryNo}: ${reason}`, sourceType: 'REVERSAL', sourceId: e.id, userId,
      lines: e.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, memo: 'Reversal' })),
    });
    await tx.journalEntry.update({ where: { id: rev.id }, data: { reversalOfId: e.id } });
    await tx.journalEntry.update({ where: { id: e.id }, data: { status: 'REVERSED' } });
    return rev;
  }

  // ------------------------------------------------------------ reports
  async trialBalance(institutionId: string, asOf: Date, campusId?: string) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; code: string; name: string; type: AccountType; debit: string; credit: string }>>`
      SELECT a.id, a.code, a.name, a.type,
             COALESCE(SUM(l.debit),0)::text AS debit, COALESCE(SUM(l.credit),0)::text AS credit
        FROM chart_of_accounts a
        LEFT JOIN journal_entry_lines l ON l.account_id = a.id
        LEFT JOIN journal_entries e ON e.id = l.entry_id
       WHERE a.institution_id = ${institutionId}::uuid
         AND (e.id IS NULL OR (e.entry_date <= ${asOf}::date ${campusId ? Prisma.sql`AND e.campus_id = ${campusId}::uuid` : Prisma.empty}))
       GROUP BY a.id ORDER BY a.code`;
    let td = D(0);
    let tc = D(0);
    const accounts = rows.map((r) => {
      const net = D(r.debit).minus(D(r.credit));
      const debit = net.gt(0) ? net : D(0);
      const credit = net.lt(0) ? net.abs() : D(0);
      td = td.plus(debit);
      tc = tc.plus(credit);
      return { ...r, debit: debit.toFixed(2), credit: credit.toFixed(2) };
    }).filter((r) => r.debit !== '0.00' || r.credit !== '0.00');
    return { asOf, accounts, totalDebit: td.toFixed(2), totalCredit: tc.toFixed(2), balanced: td.eq(tc) };
  }

  private async sums(institutionId: string, from: Date | null, to: Date, campusId?: string) {
    return this.prisma.$queryRaw<Array<{ id: string; code: string; name: string; type: AccountType; debit: string; credit: string }>>`
      SELECT a.id, a.code, a.name, a.type, COALESCE(SUM(l.debit),0)::text AS debit, COALESCE(SUM(l.credit),0)::text AS credit
        FROM chart_of_accounts a
        JOIN journal_entry_lines l ON l.account_id = a.id
        JOIN journal_entries e ON e.id = l.entry_id
       WHERE a.institution_id = ${institutionId}::uuid AND e.entry_date <= ${to}::date
         ${from ? Prisma.sql`AND e.entry_date >= ${from}::date` : Prisma.empty}
         ${campusId ? Prisma.sql`AND e.campus_id = ${campusId}::uuid` : Prisma.empty}
       GROUP BY a.id ORDER BY a.code`;
  }

  async profitAndLoss(institutionId: string, from: Date, to: Date, campusId?: string) {
    const rows = await this.sums(institutionId, from, to, campusId);
    const income = rows.filter((r) => r.type === 'INCOME').map((r) => ({ code: r.code, name: r.name, amount: D(r.credit).minus(D(r.debit)).toFixed(2) }));
    const expenses = rows.filter((r) => r.type === 'EXPENSE').map((r) => ({ code: r.code, name: r.name, amount: D(r.debit).minus(D(r.credit)).toFixed(2) }));
    const ti = income.reduce((a, r) => a.plus(r.amount), D(0));
    const te = expenses.reduce((a, r) => a.plus(r.amount), D(0));
    return { from, to, income, expenses, totalIncome: ti.toFixed(2), totalExpenses: te.toFixed(2), netSurplus: ti.minus(te).toFixed(2) };
  }

  async balanceSheet(institutionId: string, asOf: Date, campusId?: string) {
    const rows = await this.sums(institutionId, null, asOf, campusId);
    const bal = (t: AccountType, sign: 1 | -1) => rows.filter((r) => r.type === t).map((r) => ({ code: r.code, name: r.name, amount: D(r.debit).minus(D(r.credit)).mul(sign).toFixed(2) }));
    const assets = bal('ASSET', 1);
    const liabilities = bal('LIABILITY', -1);
    const equity = bal('EQUITY', -1);
    const surplus = rows.filter((r) => r.type === 'INCOME' || r.type === 'EXPENSE').reduce((a, r) => a.plus(D(r.credit).minus(D(r.debit))), D(0));
    equity.push({ code: '-', name: 'Current surplus / (deficit)', amount: surplus.toFixed(2) });
    const sum = (xs: Array<{ amount: string }>) => xs.reduce((a, r) => a.plus(r.amount), D(0));
    const ta = sum(assets);
    const tle = sum(liabilities).plus(sum(equity));
    return { asOf, assets, liabilities, equity, totalAssets: ta.toFixed(2), totalLiabilitiesAndEquity: tle.toFixed(2), balanced: ta.eq(tle) };
  }

  async generalLedger(institutionId: string, accountId: string, from: Date, to: Date) {
    const acc = await this.prisma.chartOfAccount.findFirst({ where: { id: accountId, institutionId } });
    if (!acc) throw notFound('Account');
    const opening = await this.prisma.journalEntryLine.aggregate({ where: { accountId, entry: { entryDate: { lt: from } } }, _sum: { debit: true, credit: true } });
    const lines = await this.prisma.journalEntryLine.findMany({
      where: { accountId, entry: { entryDate: { gte: from, lte: to } } },
      include: { entry: { select: { entryNo: true, entryDate: true, description: true, sourceType: true, status: true } } },
      orderBy: [{ entry: { entryDate: 'asc' } }, { entry: { entryNo: 'asc' } }],
    });
    const debitNormal = acc.type === 'ASSET' || acc.type === 'EXPENSE';
    let running = D(opening._sum.debit ?? 0).minus(D(opening._sum.credit ?? 0)).mul(debitNormal ? 1 : -1);
    const openingBalance = running.toFixed(2);
    const rows = lines.map((l) => {
      running = running.plus(D(l.debit).minus(D(l.credit)).mul(debitNormal ? 1 : -1));
      return { date: l.entry.entryDate, entryNo: l.entry.entryNo, description: l.entry.description, source: l.entry.sourceType, debit: l.debit.toFixed(2), credit: l.credit.toFixed(2), balance: running.toFixed(2) };
    });
    return { account: acc, openingBalance, rows, closingBalance: running.toFixed(2) };
  }

  /** Direct-method cash flow: movements in cash & bank accounts grouped by source. */
  async cashFlow(institutionId: string, from: Date, to: Date, campusId?: string) {
    const cashAccounts = await this.prisma.chartOfAccount.findMany({ where: { institutionId, OR: [{ code: { in: [ACC.CASH, ACC.BANK] } }, { id: { in: (await this.prisma.bankAccount.findMany({ where: { institutionId }, select: { ledgerAccountId: true } })).map((b) => b.ledgerAccountId) } }] } });
    const ids = cashAccounts.map((a) => a.id);
    const rows = await this.prisma.journalEntryLine.groupBy({
      by: ['entryId'], where: { accountId: { in: ids }, entry: { entryDate: { gte: from, lte: to }, ...(campusId ? { campusId } : {}) } }, _sum: { debit: true, credit: true },
    });
    const entries = await this.prisma.journalEntry.findMany({ where: { id: { in: rows.map((r) => r.entryId) } }, select: { id: true, sourceType: true } });
    const src = Object.fromEntries(entries.map((e) => [e.id, e.sourceType]));
    const bySource: Record<string, { inflow: Prisma.Decimal; outflow: Prisma.Decimal }> = {};
    for (const r of rows) {
      const k = src[r.entryId] ?? 'OTHER';
      bySource[k] ??= { inflow: D(0) as never, outflow: D(0) as never };
      bySource[k].inflow = D(bySource[k].inflow).plus(D(r._sum.debit ?? 0)) as never;
      bySource[k].outflow = D(bySource[k].outflow).plus(D(r._sum.credit ?? 0)) as never;
    }
    const lines = Object.entries(bySource).map(([source, v]) => ({ source, inflow: D(v.inflow).toFixed(2), outflow: D(v.outflow).toFixed(2), net: D(v.inflow).minus(D(v.outflow)).toFixed(2) }));
    const net = lines.reduce((a, l) => a.plus(l.net), D(0));
    return { from, to, lines, netCashFlow: net.toFixed(2) };
  }
}
