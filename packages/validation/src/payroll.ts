import Decimal from 'decimal.js';
import { D, MoneyInput, money } from './money';

export interface PayComponent {
  code: string;
  name: string;
  type: 'ALLOWANCE' | 'DEDUCTION' | 'BONUS' | 'OVERTIME';
  calcType: 'FIXED' | 'PERCENT_OF_BASIC';
  value: MoneyInput;
  isTaxable: boolean;
}

export interface TaxSlabInput {
  minIncome: MoneyInput;
  maxIncome: MoneyInput | null;
  fixedAmount: MoneyInput;
  /** rate applied to income above minIncome, as a fraction (0.05 = 5%) */
  rate: MoneyInput;
}

/** Annual tax from configurable slabs (institution enters current FBR slabs; nothing is hard-coded). */
export function annualTax(annualTaxableIncome: MoneyInput, slabs: TaxSlabInput[]): Decimal {
  const inc = D(annualTaxableIncome);
  const slab = [...slabs]
    .sort((a, b) => D(b.minIncome).cmp(D(a.minIncome)))
    .find((s) => inc.gt(D(s.minIncome)) && (s.maxIncome == null || inc.lte(D(s.maxIncome))));
  if (!slab) return new Decimal(0);
  return money(D(slab.fixedAmount).plus(inc.minus(D(slab.minIncome)).mul(D(slab.rate))));
}

export interface PayslipInput {
  basic: MoneyInput;
  components: PayComponent[];
  slabs: TaxSlabInput[];
  loanInstallments?: Array<{ code: string; installment: MoneyInput; balance: MoneyInput }>;
  /** unpaid leave days and month working days for pro-rata deduction */
  unpaidDays?: number;
  monthDays?: number;
}

export interface PayslipLine {
  code: string;
  name: string;
  type: PayComponent['type'] | 'TAX' | 'LOAN';
  amount: Decimal;
}

export function computePayslip(input: PayslipInput) {
  const basic = money(input.basic);
  const lines: PayslipLine[] = [];
  let allowances = new Decimal(0);
  let deductions = new Decimal(0);
  let taxable = basic;
  for (const c of input.components) {
    const amt = money(c.calcType === 'PERCENT_OF_BASIC' ? basic.mul(D(c.value)).div(100) : D(c.value));
    if (amt.isZero()) continue;
    lines.push({ code: c.code, name: c.name, type: c.type, amount: amt });
    if (c.type === 'DEDUCTION') deductions = deductions.plus(amt);
    else {
      allowances = allowances.plus(amt);
      if (c.isTaxable) taxable = taxable.plus(amt);
    }
  }
  if (input.unpaidDays && input.monthDays) {
    const lwp = money(basic.div(input.monthDays).mul(input.unpaidDays));
    lines.push({ code: 'LWP', name: 'Leave without pay', type: 'DEDUCTION', amount: lwp });
    deductions = deductions.plus(lwp);
    taxable = taxable.minus(lwp);
  }
  const gross = basic.plus(allowances);
  const tax = money(annualTax(Decimal.max(taxable, 0).mul(12), input.slabs).div(12));
  if (tax.gt(0)) lines.push({ code: 'TAX', name: 'Income tax', type: 'TAX', amount: tax });
  for (const loan of input.loanInstallments ?? []) {
    const amt = money(Decimal.min(D(loan.installment), D(loan.balance)));
    if (amt.gt(0)) {
      lines.push({ code: loan.code, name: 'Loan / advance recovery', type: 'LOAN', amount: amt });
      deductions = deductions.plus(amt);
    }
  }
  const net = gross.minus(deductions).minus(tax);
  return { basic, allowances: money(allowances), deductions: money(deductions), tax, gross: money(gross), net: money(net), lines };
}
