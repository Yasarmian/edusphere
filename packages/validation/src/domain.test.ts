import {
  allocatePayment, applyDiscounts, assertBalanced, formatPKR, lateFine, money, sumMoney,
} from './money';
import {
  computeGpa, computeResult, gradeFor, meritScore, percentage, rankPositions, validateGradingRules, weightedPercentage, GradeRule,
} from './grading';
import { attendanceSummary, workingDays } from './attendance';
import { generateTimetable, findClashes, TTInput } from './timetable';
import { computePayslip, annualTax } from './payroll';
import { formatNumber, normalizeCnic, normalizePkPhone, slugify } from './format';
import { admissionApplySchema, paymentSchema } from './schemas';

const RULES: GradeRule[] = [
  { minPercent: 90, maxPercent: 100, grade: 'A+', gradePoint: 4, isPass: true },
  { minPercent: 80, maxPercent: 89.99, grade: 'A', gradePoint: 3.7, isPass: true },
  { minPercent: 70, maxPercent: 79.99, grade: 'B', gradePoint: 3.0, isPass: true },
  { minPercent: 60, maxPercent: 69.99, grade: 'C', gradePoint: 2.5, isPass: true },
  { minPercent: 50, maxPercent: 59.99, grade: 'D', gradePoint: 2.0, isPass: true },
  { minPercent: 0, maxPercent: 49.99, grade: 'F', gradePoint: 0, isPass: false },
];

describe('money (financial calculations)', () => {
  test('decimal sums avoid floating point drift', () => {
    expect(sumMoney(['0.1', '0.2']).toFixed(2)).toBe('0.30');
    expect(sumMoney(Array(10).fill('1500.10')).toFixed(2)).toBe('15001.00');
  });
  test('discounts: percent + fixed, capped at amount, rounded half-up', () => {
    const r = applyDiscounts('4500', [{ type: 'PERCENT', value: '10' }, { type: 'FIXED', value: '250.555' }]);
    expect(r.discount.toFixed(2)).toBe('700.56');
    expect(r.net.toFixed(2)).toBe('3799.44');
    expect(applyDiscounts('100', [{ type: 'PERCENT', value: '150' }]).net.toFixed(2)).toBe('0.00');
  });
  test('late fine respects grace days and cap', () => {
    const due = new Date('2026-03-10');
    expect(lateFine(due, new Date('2026-03-12'), { graceDays: 3, perDay: 50, maxFine: 500 }).toFixed(2)).toBe('0.00');
    expect(lateFine(due, new Date('2026-03-15'), { graceDays: 3, perDay: 50, maxFine: 500 }).toFixed(2)).toBe('100.00');
    expect(lateFine(due, new Date('2026-05-15'), { graceDays: 3, perDay: 50, maxFine: 500 }).toFixed(2)).toBe('500.00');
  });
  test('payments allocate oldest-first and keep the remainder as advance', () => {
    const r = allocatePayment('7000', [
      { id: 'b', balance: '4000', dueDate: new Date('2026-02-10') },
      { id: 'a', balance: '2500.50', dueDate: new Date('2026-01-10') },
    ]);
    expect(r.allocations.map((a) => [a.invoiceId, a.amount.toFixed(2)])).toEqual([['a', '2500.50'], ['b', '4000.00']]);
    expect(r.unallocated.toFixed(2)).toBe('499.50');
    expect(() => allocatePayment('0', [])).toThrow();
  });
  test('partial payment', () => {
    const r = allocatePayment('1000', [{ id: 'a', balance: '2500', dueDate: new Date() }]);
    expect(r.allocations[0].amount.toFixed(2)).toBe('1000.00');
    expect(r.unallocated.toFixed(2)).toBe('0.00');
  });
  test('journal balance assertion', () => {
    expect(() => assertBalanced([{ accountId: '1', debit: '10' }, { accountId: '2', credit: '10' }])).not.toThrow();
    expect(() => assertBalanced([{ accountId: '1', debit: '10' }, { accountId: '2', credit: '9.99' }])).toThrow(/Unbalanced/);
    expect(() => assertBalanced([{ accountId: '1', debit: '10', credit: '10' }, { accountId: '2' }])).toThrow();
  });
  test('PKR formatting', () => {
    expect(formatPKR('1234567.5')).toBe('Rs. 1,234,567.50');
    expect(money('2.005').toFixed(2)).toBe('2.01');
  });
});

describe('grading / GPA', () => {
  test('grade bands with decimal boundaries', () => {
    expect(gradeFor('89.99', RULES).grade).toBe('A');
    expect(gradeFor('90', RULES).grade).toBe('A+');
    expect(gradeFor('49.99', RULES).grade).toBe('F');
    expect(gradeFor('89.995', RULES).grade).toBe('A');
  });
  test('grading rules validation detects overlaps and gaps', () => {
    expect(validateGradingRules(RULES)).toEqual([]);
    const bad = [...RULES];
    bad[1] = { ...bad[1], minPercent: 85 };
    expect(validateGradingRules(bad).join(' ')).toMatch(/Gap/);
  });
  test('percentage rounding', () => {
    expect(percentage('66.5', '75').toFixed(2)).toBe('88.67');
    expect(percentage('1', '3', 2, 'FLOOR').toFixed(2)).toBe('33.33');
    expect(percentage('5', '0').toFixed(2)).toBe('0.00');
  });
  test('weighted assessments', () => {
    const p = weightedPercentage([
      { obtained: '18', total: '20', weight: 20 },
      { obtained: '40', total: '50', weight: 30 },
      { obtained: '70', total: '100', weight: 50 },
    ]);
    expect(p.toFixed(2)).toBe('77.00');
  });
  test('credit-weighted GPA and result status', () => {
    expect(computeGpa([{ gradePoint: 4, creditHours: 3 }, { gradePoint: 3, creditHours: 1 }]).toFixed(2)).toBe('3.75');
    const res = computeResult(
      [
        { subjectId: 'eng', obtained: '88', total: '100', passMarks: '33', creditHours: 3 },
        { subjectId: 'math', obtained: '30', total: '100', passMarks: '33', creditHours: 3 },
        { subjectId: 'phy', obtained: '91.5', total: '100', passMarks: '33', creditHours: 4 },
      ],
      RULES,
      { passPercentage: 33, roundingDecimals: 2, roundingMode: 'HALF_UP', maxSupplementarySubjects: 2 },
    );
    expect(res.obtainedMarks.toFixed(2)).toBe('209.50');
    expect(res.percentage.toFixed(2)).toBe('69.83');
    expect(res.grade).toBe('C');
    expect(res.status).toBe('SUPPLEMENTARY');
    expect(res.failedSubjects).toEqual(['math']);
    expect(res.gpa.toFixed(2)).toBe('2.71');
  });
  test('positions use competition ranking', () => {
    const r = rankPositions([{ id: 'a', s: '90' }, { id: 'b', s: '95' }, { id: 'c', s: '90' }, { id: 'd', s: '80' }], (x) => x.s);
    expect(r.map((x) => `${x.id}${x.position}`)).toEqual(['b1', 'a2', 'c2', 'd4']);
  });
  test('merit score', () => {
    expect(meritScore({ previous: 80, test: 70, interview: 90 }, { previous: 50, test: 40, interview: 10 }).toFixed(3)).toBe('77.000');
  });
});

describe('attendance', () => {
  test('percentage excludes holidays/excused and gives half-day credit', () => {
    const s = attendanceSummary(['PRESENT', 'PRESENT', 'ABSENT', 'HALF_DAY', 'HOLIDAY', 'LATE', 'EXCUSED']);
    expect(s.workingDays).toBe(5);
    expect(s.attendedDays.toString()).toBe('3.5');
    expect(s.percent.toFixed(2)).toBe('70.00');
    expect(s.isShort).toBe(true);
  });
  test('working days skip Sundays and holidays', () => {
    const days = workingDays(new Date('2026-03-01'), new Date('2026-03-14'), ['SUN'], [
      { startDate: new Date('2026-03-09'), endDate: new Date('2026-03-10') },
    ]);
    expect(days.length).toBe(10);
  });
});

describe('timetable solver', () => {
  const base = (): TTInput => ({
    days: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
    periods: { MON: [1, 2, 3, 4], TUE: [1, 2, 3, 4], WED: [1, 2, 3, 4], THU: [1, 2, 3, 4], FRI: [1, 2, 3] },
    sections: [{ id: 's1', size: 30, homeRoomId: 'r1' }, { id: 's2', size: 30, homeRoomId: 'r2' }],
    teachers: [{ id: 't1', maxWeeklyPeriods: 20 }, { id: 't2', maxWeeklyPeriods: 20 }, { id: 't3', maxWeeklyPeriods: 10 }],
    rooms: [{ id: 'r1', capacity: 35, isLab: false }, { id: 'r2', capacity: 35, isLab: false }, { id: 'lab', capacity: 40, isLab: true }],
    requirements: [
      { sectionId: 's1', subjectId: 'math', teacherId: 't1', periodsPerWeek: 5, requiresLab: false },
      { sectionId: 's2', subjectId: 'math', teacherId: 't1', periodsPerWeek: 5, requiresLab: false },
      { sectionId: 's1', subjectId: 'eng', teacherId: 't2', periodsPerWeek: 5, requiresLab: false },
      { sectionId: 's2', subjectId: 'eng', teacherId: 't2', periodsPerWeek: 5, requiresLab: false },
      { sectionId: 's1', subjectId: 'cs', teacherId: 't3', periodsPerWeek: 2, requiresLab: true },
      { sectionId: 's2', subjectId: 'cs', teacherId: 't3', periodsPerWeek: 2, requiresLab: true },
    ],
  });
  test('generates a clash-free timetable satisfying all requirements', () => {
    const r = generateTimetable(base());
    expect(r.ok).toBe(true);
    expect(r.assignments).toHaveLength(24);
    expect(findClashes(r.assignments)).toEqual([]);
    expect(r.assignments.filter((a) => a.subjectId === 'cs').every((a) => a.roomId === 'lab')).toBe(true);
  });
  test('respects teacher unavailability', () => {
    const inp = base();
    inp.teachers[0].unavailable = [{ day: 'MON', period: 1 }, { day: 'MON', period: 2 }];
    const r = generateTimetable(inp);
    expect(r.ok).toBe(true);
    expect(r.assignments.some((a) => a.teacherId === 't1' && a.day === 'MON' && a.period <= 2)).toBe(false);
  });
  test('reports teacher overload instead of producing an invalid timetable', () => {
    const inp = base();
    inp.teachers[0].maxWeeklyPeriods = 8;
    const r = generateTimetable(inp);
    expect(r.ok).toBe(false);
    expect(r.assignments).toEqual([]);
    expect(r.conflicts.map((c) => c.code)).toContain('TEACHER_OVERLOADED');
  });
  test('reports missing lab capacity', () => {
    const inp = base();
    inp.rooms = inp.rooms.filter((r) => !r.isLab);
    const r = generateTimetable(inp);
    expect(r.ok).toBe(false);
    expect(r.conflicts.map((c) => c.code)).toContain('NO_LAB_ROOM');
  });
  test('reports section overload', () => {
    const inp = base();
    inp.requirements.push({ sectionId: 's1', subjectId: 'urdu', teacherId: 't2', periodsPerWeek: 8, requiresLab: false });
    const r = generateTimetable(inp);
    expect(r.ok).toBe(false);
    expect(r.conflicts.map((c) => c.code)).toContain('SECTION_OVERLOADED');
  });
  test('clash detection for manual edits', () => {
    const clashes = findClashes([
      { sectionId: 's1', subjectId: 'a', teacherId: 't1', roomId: 'r1', day: 'MON', period: 1 },
      { sectionId: 's2', subjectId: 'b', teacherId: 't1', roomId: 'r2', day: 'MON', period: 1 },
    ]);
    expect(clashes[0]).toMatch(/teacher t1 is double-booked/);
  });
});

describe('payroll', () => {
  const slabs = [
    { minIncome: 0, maxIncome: 600000, fixedAmount: 0, rate: 0 },
    { minIncome: 600000, maxIncome: 1200000, fixedAmount: 0, rate: '0.05' },
    { minIncome: 1200000, maxIncome: null, fixedAmount: 30000, rate: '0.15' },
  ];
  test('annual tax from configurable slabs', () => {
    expect(annualTax(500000, slabs).toFixed(2)).toBe('0.00');
    expect(annualTax(1000000, slabs).toFixed(2)).toBe('20000.00');
    expect(annualTax(1500000, slabs).toFixed(2)).toBe('75000.00');
  });
  test('payslip with allowances, deductions, tax and loan recovery', () => {
    const p = computePayslip({
      basic: '80000',
      components: [
        { code: 'HRA', name: 'House rent', type: 'ALLOWANCE', calcType: 'PERCENT_OF_BASIC', value: 45, isTaxable: true },
        { code: 'MED', name: 'Medical', type: 'ALLOWANCE', calcType: 'FIXED', value: 5000, isTaxable: false },
        { code: 'EOBI', name: 'EOBI', type: 'DEDUCTION', calcType: 'FIXED', value: 370, isTaxable: false },
      ],
      slabs,
      loanInstallments: [{ code: 'LOAN', installment: '10000', balance: '4000' }],
    });
    expect(p.gross.toFixed(2)).toBe('121000.00');
    expect(p.tax.toFixed(2)).toBe('4900.00'); // (116000*12=1392000 -> 30000+192000*15% = 58800/yr)
    expect(p.deductions.toFixed(2)).toBe('4370.00');
    expect(p.net.toFixed(2)).toBe('111730.00');
  });
});

describe('formatting and validation', () => {
  test('registration number patterns', () => {
    const d = new Date('2026-08-01T00:00:00');
    expect(formatNumber('SCH-{YYYY}-{SEQ:4}', { seq: 1, date: d })).toBe('SCH-2026-0001');
    expect(formatNumber('FA{YY}-{PROGRAM}-{SEQ:3}', { seq: 7, date: d, program: 'ICS' })).toBe('FA26-ICS-007');
  });
  test('CNIC and phone normalisation', () => {
    expect(normalizeCnic('35202-1234567-1')).toBe('3520212345671');
    expect(normalizeCnic('123')).toBeNull();
    expect(normalizePkPhone('0300-1234567')).toBe('+923001234567');
    expect(normalizePkPhone('12345')).toBeNull();
    expect(slugify('Annual Sports Day 2026!')).toBe('annual-sports-day-2026');
  });
  test('admission schema rejects invalid input and honeypot', () => {
    const r = admissionApplySchema.safeParse({ cycleId: 'x' });
    expect(r.success).toBe(false);
    const bot = admissionApplySchema.safeParse({
      cycleId: '7d3c2a43-6b0a-4b4c-9a1a-111111111111', firstName: 'Ali', lastName: 'Khan', fatherName: 'Imran Khan',
      gender: 'MALE', dateOfBirth: '2015-01-01', phone: '03001234567', guardianName: 'Imran Khan',
      guardianRelation: 'Father', guardianPhone: '03001234567', website: 'spam',
    });
    expect(bot.success).toBe(false);
  });
  test('payment schema enforces 2-decimal positive money', () => {
    const ok = paymentSchema.safeParse({ studentId: '7d3c2a43-6b0a-4b4c-9a1a-111111111111', amount: '1500.50', method: 'CASH', idempotencyKey: 'abcdefgh1' });
    expect(ok.success).toBe(true);
    expect(paymentSchema.safeParse({ studentId: '7d3c2a43-6b0a-4b4c-9a1a-111111111111', amount: '10.555', method: 'CASH', idempotencyKey: 'abcdefgh1' }).success).toBe(false);
    expect(paymentSchema.safeParse({ studentId: '7d3c2a43-6b0a-4b4c-9a1a-111111111111', amount: '0', method: 'CASH', idempotencyKey: 'abcdefgh1' }).success).toBe(false);
  });
});
