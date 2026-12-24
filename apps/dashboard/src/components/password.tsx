import { Check, X } from 'lucide-react';

/** Mirrors the server password policy so users see the rules before submitting (the server still enforces them). */
export const PASSWORD_RULES: Array<[string, (s: string) => boolean]> = [
  ['At least 10 characters', (s) => s.length >= 10],
  ['An uppercase letter', (s) => /[A-Z]/.test(s)],
  ['A lowercase letter', (s) => /[a-z]/.test(s)],
  ['A number', (s) => /\d/.test(s)],
];
export function PasswordRules({ value }: { value: string }) {
  return <ul className="grid grid-cols-2 gap-1 text-xs">{PASSWORD_RULES.map(([l, ok]) => <li key={l} className={ok(value) ? 'text-success' : 'text-muted-foreground'}>{ok(value) ? <Check className="me-1 inline h-3 w-3" /> : <X className="me-1 inline h-3 w-3" />}{l}</li>)}</ul>;
}
