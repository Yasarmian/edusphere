'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, Lock } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button, Field, Input } from '@edusphere/ui';
import { api, ApiError, errorMessage } from '@/lib/api';

const PORTAL: Record<string, { title: string; hint: string }> = {
  student: { title: 'Student portal', hint: 'Use your registration number as username.' },
  parent: { title: 'Parent portal', hint: 'Use your registered mobile number (92XXXXXXXXXX) or email.' },
  staff: { title: 'Staff sign in', hint: 'Use your username or official email.' },
};

function LoginForm() {
  const router = useRouter();
  const qc = useQueryClient();
  const sp = useSearchParams();
  const portal = PORTAL[sp.get('portal') ?? ''] ?? { title: 'Sign in', hint: 'Students, parents and staff sign in here.' };
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [needOtp, setNeedOtp] = useState(false);
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await api.post('/auth/login', { email: login.trim(), password, ...(needOtp ? { otp } : {}) });
      qc.clear();
      const next = sp.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'OTP_REQUIRED') { setNeedOtp(true); setError(null); }
      else setError(errorMessage(err));
    } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-5">
      <div><h2 className="text-2xl font-semibold">{portal.title}</h2><p className="mt-1 text-sm text-muted-foreground">{portal.hint}</p></div>
      <Field label="Username, email or phone" required><Input value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" autoFocus required /></Field>
      <Field label="Password" required htmlFor="login-password">
        <div className="relative"><Input id="login-password" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required className="pe-10" />
          <button type="button" className="absolute end-2 top-2 text-muted-foreground" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button></div>
      </Field>
      {needOtp && <Field label="Authentication code" hint="6-digit code from your authenticator app" required><Input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" autoFocus /></Field>}
      {error && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" role="alert">{error}</p>}
      <Button type="submit" className="w-full" loading={busy}><Lock /> Sign in</Button>
      <div className="flex justify-between text-sm"><Link href="/forgot-password" className="text-primary hover:underline">Forgot password?</Link><a href={process.env.NEXT_PUBLIC_WEBSITE_URL ?? 'http://localhost:3000'} className="text-muted-foreground hover:underline">Back to website</a></div>
    </form>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
