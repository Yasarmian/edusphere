/**
 * Formats a number pattern such as "SCH-{YYYY}-{SEQ:4}", "FA{YY}-{PROGRAM}-{SEQ:3}".
 * Tokens: {YYYY} {YY} {MM} {CAMPUS} {PROGRAM} {CLASS} {SEQ:n}
 */
export function formatNumber(
  pattern: string,
  values: { seq: number; date?: Date; campus?: string; program?: string; class?: string },
): string {
  const d = values.date ?? new Date();
  return pattern.replace(/\{(\w+)(?::(\d+))?\}/g, (_m, token: string, width?: string) => {
    switch (token) {
      case 'YYYY':
        return String(d.getFullYear());
      case 'YY':
        return String(d.getFullYear()).slice(-2);
      case 'MM':
        return String(d.getMonth() + 1).padStart(2, '0');
      case 'CAMPUS':
        return values.campus ?? '';
      case 'PROGRAM':
        return values.program ?? '';
      case 'CLASS':
        return values.class ?? '';
      case 'SEQ':
        return String(values.seq).padStart(Number(width ?? 4), '0');
      default:
        return `{${token}}`;
    }
  });
}

/** Normalises CNIC / B-Form (13 digits) and returns null when invalid. */
export function normalizeCnic(input?: string | null): string | null {
  if (!input) return null;
  const digits = input.replace(/\D/g, '');
  return digits.length === 13 ? digits : null;
}

export function formatCnic(digits: string): string {
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

export function maskCnic(digits?: string | null): string {
  if (!digits) return '';
  return `${digits.slice(0, 5)}-*******-${digits.slice(12)}`;
}

/** Pakistani mobile numbers: 03XXXXXXXXX or +923XXXXXXXXX -> +923XXXXXXXXX */
export function normalizePkPhone(input?: string | null): string | null {
  if (!input) return null;
  const d = input.replace(/[^\d+]/g, '');
  if (/^03\d{9}$/.test(d)) return `+92${d.slice(1)}`;
  if (/^\+923\d{9}$/.test(d)) return d;
  if (/^923\d{9}$/.test(d)) return `+${d}`;
  return null;
}

export function slugify(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}
