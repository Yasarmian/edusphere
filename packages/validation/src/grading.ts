import Decimal from 'decimal.js';
import { D, MoneyInput } from './money';

export type RoundingMode = 'HALF_UP' | 'HALF_EVEN' | 'FLOOR' | 'CEIL';

const MODE: Record<RoundingMode, Decimal.Rounding> = {
  HALF_UP: Decimal.ROUND_HALF_UP,
  HALF_EVEN: Decimal.ROUND_HALF_EVEN,
  FLOOR: Decimal.ROUND_FLOOR,
  CEIL: Decimal.ROUND_CEIL,
};

export function round(v: MoneyInput, decimals: number, mode: RoundingMode = 'HALF_UP'): Decimal {
  return D(v).toDecimalPlaces(decimals, MODE[mode]);
}

export function percentage(obtained: MoneyInput, total: MoneyInput, decimals = 2, mode: RoundingMode = 'HALF_UP'): Decimal {
  const t = D(total);
  if (t.lte(0)) return new Decimal(0);
  return round(D(obtained).div(t).mul(100), decimals, mode);
}

export interface GradeRule {
  minPercent: MoneyInput;
  maxPercent: MoneyInput;
  grade: string;
  gradePoint: MoneyInput;
  isPass: boolean;
  remark?: string | null;
}

/**
 * Finds the grade band for a percentage. Bands are inclusive of min and max
 * (e.g. 80 - 89.99). Percentages that fall in a gap between bands (e.g. 89.995
 * after rounding to 3 dp) are assigned to the highest band whose min <= value.
 */
export function gradeFor(percent: MoneyInput, rules: GradeRule[]): GradeRule {
  if (!rules.length) throw new Error('Grading scale has no rules');
  const p = D(percent);
  const sorted = [...rules].sort((a, b) => D(b.minPercent).cmp(D(a.minPercent)));
  const exact = sorted.find((r) => p.gte(D(r.minPercent)) && p.lte(D(r.maxPercent)));
  if (exact) return exact;
  const below = sorted.find((r) => p.gte(D(r.minPercent)));
  return below ?? sorted[sorted.length - 1];
}

/** Validates that rules do not overlap and cover 0..100 without gaps larger than 0.01. */
export function validateGradingRules(rules: GradeRule[]): string[] {
  const errors: string[] = [];
  const sorted = [...rules].sort((a, b) => D(a.minPercent).cmp(D(b.minPercent)));
  if (!sorted.length) return ['At least one grading rule is required'];
  if (!D(sorted[0].minPercent).eq(0)) errors.push('The lowest band must start at 0');
  if (!D(sorted[sorted.length - 1].maxPercent).eq(100)) errors.push('The highest band must end at 100');
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    if (D(r.minPercent).gt(D(r.maxPercent))) errors.push(`Band ${r.grade}: min is greater than max`);
    if (i > 0) {
      const prev = sorted[i - 1];
      const gap = D(r.minPercent).minus(D(prev.maxPercent));
      if (gap.lte(0)) errors.push(`Bands ${prev.grade} and ${r.grade} overlap`);
      else if (gap.gt('0.01')) errors.push(`Gap between ${prev.grade} and ${r.grade}`);
    }
  }
  return errors;
}

export interface WeightedComponent {
  obtained: MoneyInput | null;
  total: MoneyInput;
  /** relative weight, e.g. 20 for a 20% midterm */
  weight: MoneyInput;
}

/** Combines weighted assessments into a percentage (0..100). Missing marks count as zero. */
export function weightedPercentage(components: WeightedComponent[], decimals = 2, mode: RoundingMode = 'HALF_UP'): Decimal {
  const totalWeight = components.reduce((a, c) => a.plus(D(c.weight)), new Decimal(0));
  if (totalWeight.lte(0)) return new Decimal(0);
  const acc = components.reduce((a, c) => {
    const t = D(c.total);
    if (t.lte(0)) return a;
    return a.plus(D(c.obtained ?? 0).div(t).mul(D(c.weight)));
  }, new Decimal(0));
  return round(acc.div(totalWeight).mul(100), decimals, mode);
}

export interface SubjectScore {
  subjectId: string;
  obtained: MoneyInput;
  total: MoneyInput;
  passMarks: MoneyInput;
  creditHours: MoneyInput;
  isAbsent?: boolean;
}

export interface SubjectResult {
  subjectId: string;
  percentage: Decimal;
  grade: string;
  gradePoint: Decimal;
  isPass: boolean;
}

export interface ComputedResult {
  subjects: SubjectResult[];
  totalMarks: Decimal;
  obtainedMarks: Decimal;
  percentage: Decimal;
  grade: string;
  gpa: Decimal;
  status: 'PASS' | 'FAIL' | 'SUPPLEMENTARY';
  failedSubjects: string[];
}

export interface ResultPolicy {
  passPercentage: MoneyInput;
  roundingDecimals: number;
  roundingMode: RoundingMode;
  /** number of failed subjects that still allows a supplementary exam (0 = straight FAIL) */
  maxSupplementarySubjects: number;
}

export function computeResult(scores: SubjectScore[], rules: GradeRule[], policy: ResultPolicy): ComputedResult {
  const subjects: SubjectResult[] = scores.map((s) => {
    const pct = percentage(s.obtained, s.total, policy.roundingDecimals, policy.roundingMode);
    const g = gradeFor(pct, rules);
    const pass = !s.isAbsent && D(s.obtained).gte(D(s.passMarks));
    return { subjectId: s.subjectId, percentage: pct, grade: g.grade, gradePoint: D(g.gradePoint), isPass: pass };
  });
  const totalMarks = scores.reduce((a, s) => a.plus(D(s.total)), new Decimal(0));
  const obtainedMarks = scores.reduce((a, s) => a.plus(D(s.obtained)), new Decimal(0));
  const pct = percentage(obtainedMarks, totalMarks, policy.roundingDecimals, policy.roundingMode);
  const overall = gradeFor(pct, rules);
  const gpa = computeGpa(
    subjects.map((s, i) => ({ gradePoint: s.gradePoint, creditHours: scores[i].creditHours })),
  );
  const failedSubjects = subjects.filter((s) => !s.isPass).map((s) => s.subjectId);
  const overallPass = pct.gte(D(policy.passPercentage));
  let status: ComputedResult['status'] = 'PASS';
  if (failedSubjects.length > 0 || !overallPass) {
    status =
      overallPass && failedSubjects.length > 0 && failedSubjects.length <= policy.maxSupplementarySubjects
        ? 'SUPPLEMENTARY'
        : 'FAIL';
  }
  return { subjects, totalMarks, obtainedMarks, percentage: pct, grade: overall.grade, gpa, status, failedSubjects };
}

/** Credit-hour weighted GPA (2 dp, half-up). Subjects with 0 credit hours are ignored; if all are 0, simple average. */
export function computeGpa(items: Array<{ gradePoint: MoneyInput; creditHours: MoneyInput }>): Decimal {
  if (!items.length) return new Decimal(0);
  const credits = items.reduce((a, i) => a.plus(D(i.creditHours)), new Decimal(0));
  if (credits.isZero()) {
    const avg = items.reduce((a, i) => a.plus(D(i.gradePoint)), new Decimal(0)).div(items.length);
    return avg.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  }
  const pts = items.reduce((a, i) => a.plus(D(i.gradePoint).mul(D(i.creditHours))), new Decimal(0));
  return pts.div(credits).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

/** CGPA across terms: credit-weighted over all terms' GPA. */
export function computeCgpa(terms: Array<{ gpa: MoneyInput; creditHours: MoneyInput }>): Decimal {
  return computeGpa(terms.map((t) => ({ gradePoint: t.gpa, creditHours: t.creditHours })));
}

/** Standard competition ranking ("1224"): equal scores share a position. */
export function rankPositions<T>(items: T[], score: (t: T) => MoneyInput): Array<T & { position: number }> {
  const sorted = [...items].sort((a, b) => D(score(b)).cmp(D(score(a))));
  let lastScore: Decimal | null = null;
  let lastPos = 0;
  return sorted.map((it, idx) => {
    const s = D(score(it));
    const pos = lastScore && s.eq(lastScore) ? lastPos : idx + 1;
    lastScore = s;
    lastPos = pos;
    return { ...it, position: pos };
  });
}

/** Weighted admission merit score, 0..100 scaled inputs. */
export function meritScore(
  parts: { previous?: MoneyInput | null; test?: MoneyInput | null; interview?: MoneyInput | null },
  weights: { previous?: number; test?: number; interview?: number },
): Decimal {
  const entries = (['previous', 'test', 'interview'] as const).filter((k) => (weights[k] ?? 0) > 0);
  const totalW = entries.reduce((a, k) => a + (weights[k] ?? 0), 0);
  if (!totalW) return new Decimal(0);
  const s = entries.reduce((a, k) => a.plus(D(parts[k] ?? 0).mul(weights[k] ?? 0)), new Decimal(0));
  return s.div(totalW).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}
