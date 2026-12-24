'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button, Field, Input } from '@edusphere/ui';
import { api, errorMessage } from '@/lib/api';
import { PasswordRules } from '@/components/password';

function Reset() {
  const token = useSearchParams().get('token') ?? '';
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!token) return <p className="text-sm text-destructive">This reset link is incomplete. Request a new one from the <Link href="/forgot-password" className="underline">forgot password</Link> page.</p>;
  if (done) return <div className="space-y-3"><h2 className="text-2xl font-semibold">Password changed</h2><p className="text-sm text-muted-foreground">All other sessions were signed out.</p><Button asChild><Link href="/login">Sign in</Link></Button></div>;
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); if (pw !== pw2) return setError('Passwords do not match'); setBusy(true); setError(null); try { await api.post('/auth/reset-password', { token, password: pw }); setDone(true); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); } }}>
      <h2 className="text-2xl font-semibold">Choose a new password</h2>
      <Field label="New password" required><Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required /></Field>
      <PasswordRules value={pw} />
      <Field label="Confirm password" required><Input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" required /></Field>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <Button type="submit" className="w-full" loading={busy}>Set password</Button>
    </form>
  );
}
export default function Page() { return <Suspense><Reset /></Suspense>; }
