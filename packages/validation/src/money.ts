import Decimal from 'decimal.js';

// All money maths uses decimal.js with 2-decimal PKR results (ROUND_HALF_UP).
// Never use JavaScript floating point for money.
export type MoneyInput = string | number | Decimal | { toString(): string };

export const D = (v: MoneyInput | null | undefined): Decimal => new Decimal(v == null ? 0 : v.toString());

export function money(v: MoneyInput | null | undefined): Decimal {
  return D(v).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function sumMoney(values: Array<MoneyInput | null | undefined>): Decimal {
  return values.reduce<Decimal>((acc, v) => acc.plus(D(v)), new Decimal(0)).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function formatPKR(v: MoneyInput): string {
  const n = money(v);
  const [i, f] = n.abs().toFixed(2).split('.');
  // Pakistani grouping uses the international 3-digit format on challans: 1,234,567.00
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n.isNegative() ? '-' : ''}Rs. ${grouped}.${f}`;
}

export interface DiscountRule {
  type: 'PERCENT' | 'FIXED';
  value: MoneyInput;
}

/** Applies a list of discounts to an amount. Total discount never exceeds the amount. */
export function applyDiscounts(amount: MoneyInput, rules: DiscountRule[]): { discount: Decimal; net: Decimal } {
  const base = money(amount);
  let discount = new Decimal(0);
  for (const r of rules) {
    const d = r.type === 'PERCENT' ? base.mul(D(r.value)).div(100) : D(r.value);
    discount = discount.plus(d);
  }
  discount = Decimal.min(discount, base).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return { discount, net: base.minus(discount) };
}

export interface FinePolicy {
  graceDays: number;
  perDay: MoneyInput;
  maxFine: MoneyInput | null;
}

export function lateFine(dueDate: Date, onDate: Date, policy: FinePolicy): Decimal {
  const msDay = 86_400_000;
  const due = Date.UTC(dueDate.getUTCFullYear(), dueDate.getUTCMonth(), dueDate.getUTCDate());
  const on = Date.UTC(onDate.getUTCFullYear(), onDate.getUTCMonth(), onDate.getUTCDate());
  const daysLate = Math.floor((on - due) / msDay) - policy.graceDays;
  if (daysLate <= 0) return new Decimal(0);
  let fine = D(policy.perDay).mul(daysLate);
  if (policy.maxFine != null) fine = Decimal.min(fine, D(policy.maxFine));
  return money(fine);
}

export interface OpenInvoice {
  id: string;
  balance: MoneyInput;
  dueDate: Date;
}

/** Allocates a payment to open invoices, oldest due date first. Remainder is advance credit. */
export function allocatePayment(amount: MoneyInput, invoices: OpenInvoice[]): {
  allocations: Array<{ invoiceId: string; amount: Decimal }>;
  unallocated: Decimal;
} {
  let remaining = money(amount);
  if (remaining.lte(0)) throw new Error('Payment amount must be positive');
  const sorted = [...invoices].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime() || a.id.localeCompare(b.id));
  const allocations: Array<{ invoiceId: string; amount: Decimal }> = [];
  for (const inv of sorted) {
    if (remaining.lte(0)) break;
    const bal = money(inv.balance);
    if (bal.lte(0)) continue;
    const take = Decimal.min(bal, remaining);
    allocations.push({ invoiceId: inv.id, amount: take });
    remaining = remaining.minus(take);
  }
  return { allocations, unallocated: remaining };
}

export interface JournalLineInput {
  accountId: string;
  debit?: MoneyInput;
  credit?: MoneyInput;
}

export function assertBalanced(lines: JournalLineInput[]): void {
  const dr = sumMoney(lines.map((l) => l.debit ?? 0));
  const cr = sumMoney(lines.map((l) => l.credit ?? 0));
  if (!dr.eq(cr)) throw new Error(`Unbalanced journal: debit ${dr.toFixed(2)} != credit ${cr.toFixed(2)}`);
  if (lines.length < 2) throw new Error('Journal entry needs at least two lines');
  for (const l of lines) {
    const d = D(l.debit ?? 0);
    const c = D(l.credit ?? 0);
    if (d.isNegative() || c.isNegative()) throw new Error('Journal amounts cannot be negative');
    if (d.isZero() === c.isZero()) throw new Error('Each journal line must have exactly one of debit or credit');
  }
}

export { Decimal };
