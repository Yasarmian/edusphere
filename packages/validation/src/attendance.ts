import Decimal from 'decimal.js';

export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' | 'LEAVE' | 'HALF_DAY' | 'HOLIDAY';

export interface AttendancePolicy {
  /** statuses removed from the denominator entirely */
  excluded: AttendanceStatus[];
  /** credit given for each counted status (1 = full day present) */
  credit: Partial<Record<AttendanceStatus, number>>;
  minimumPercent: number;
}

export const DEFAULT_ATTENDANCE_POLICY: AttendancePolicy = {
  excluded: ['HOLIDAY', 'EXCUSED'],
  credit: { PRESENT: 1, LATE: 1, HALF_DAY: 0.5, LEAVE: 0, ABSENT: 0 },
  minimumPercent: 75,
};

export function attendanceSummary(statuses: AttendanceStatus[], policy: AttendancePolicy = DEFAULT_ATTENDANCE_POLICY) {
  const counts: Record<AttendanceStatus, number> = {
    PRESENT: 0, ABSENT: 0, LATE: 0, EXCUSED: 0, LEAVE: 0, HALF_DAY: 0, HOLIDAY: 0,
  };
  for (const s of statuses) counts[s]++;
  const counted = statuses.filter((s) => !policy.excluded.includes(s));
  const earned = counted.reduce((a, s) => a.plus(policy.credit[s] ?? 0), new Decimal(0));
  const percent = counted.length
    ? earned.div(counted.length).mul(100).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
    : new Decimal(0);
  return {
    counts,
    workingDays: counted.length,
    attendedDays: earned,
    percent,
    isShort: counted.length > 0 && percent.lt(policy.minimumPercent),
  };
}

export type WeekdayCode = 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT';
const WD: WeekdayCode[] = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export function weekdayOf(date: Date): WeekdayCode {
  return WD[date.getUTCDay()];
}

/** Counts working days in [from, to] (UTC dates) excluding weekly off days and holiday ranges. */
export function workingDays(
  from: Date,
  to: Date,
  offDays: WeekdayCode[],
  holidays: Array<{ startDate: Date; endDate: Date }>,
): Date[] {
  const out: Date[] = [];
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate()));
  const end = Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), to.getUTCDate());
  while (d.getTime() <= end) {
    const isOff = offDays.includes(weekdayOf(d));
    const isHoliday = holidays.some((h) => d.getTime() >= dayStart(h.startDate) && d.getTime() <= dayStart(h.endDate));
    if (!isOff && !isHoliday) out.push(new Date(d));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function dayStart(d: Date) {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function isWorkingDay(date: Date, offDays: WeekdayCode[], holidays: Array<{ startDate: Date; endDate: Date }>) {
  return workingDays(date, date, offDays, holidays).length === 1;
}
