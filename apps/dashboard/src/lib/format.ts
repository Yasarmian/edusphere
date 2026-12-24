/** Display helpers. Money arrives from the API as decimal strings and is never converted to floats for arithmetic. */
export const TZ = 'Asia/Karachi';

export function pkr(v: string | number | null | undefined, opts: { decimals?: boolean } = {}) {
  if (v === null || v === undefined || v === '') return '—';
  const s = String(v);
  const neg = s.startsWith('-');
  const [i, f = ''] = s.replace('-', '').split('.');
  const grouped = Number(i).toLocaleString('en-PK');
  const dec = opts.decimals || (f && Number(f) !== 0) ? `.${(f + '00').slice(0, 2)}` : '';
  return `${neg ? '-' : ''}Rs. ${grouped}${dec}`;
}

export function fmtDate(d: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  if (!d) return '—';
  const date = typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T00:00:00Z`) : new Date(d);
  if (Number.isNaN(date.getTime())) return '—';
  // date-only values are stored at UTC midnight; show them as that calendar day
  const dateOnly = typeof d === 'string' && (/^\d{4}-\d{2}-\d{2}$/.test(d) || /T00:00:00(\.000)?Z$/.test(d));
  return new Intl.DateTimeFormat('en-PK', { timeZone: dateOnly && !opts.timeStyle ? 'UTC' : TZ, ...opts }).format(date).replace('Sept', 'Sep');
}
export const fmtDateTime = (d: string | Date | null | undefined) => fmtDate(d, { dateStyle: 'medium', timeStyle: 'short' });

/** today's date in Pakistan as YYYY-MM-DD */
export function todayPk() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}
export function monthStartPk() {
  return `${todayPk().slice(0, 8)}01`;
}

export function humanize(s: string | null | undefined) {
  if (!s) return '';
  return s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\bId\b/, '').trim().replace(/^\w/, (c) => c.toUpperCase()).replace(/\b(Url|Cnic|Gpa|Pdf|Id|Seo|Og|Sms|Qr)\b/gi, (w) => w.toUpperCase());
}

export function num(v: string | number | null | undefined, digits = 0) {
  if (v === null || v === undefined || v === '') return '—';
  return Number(v).toLocaleString('en-PK', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export const fullName = (p?: { firstName?: string | null; lastName?: string | null } | null) => (p ? `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() : '');

/** whole rupees for headline figures (exact values are shown in tables and receipts) */
export const pkr0 = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : `Rs. ${Math.round(Number(v)).toLocaleString('en-PK')}`);

export interface ReportInfo { key: string; title: string; columns: Array<{ key: string; header: string; align?: string }>; filters: string[] }
