'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Field, Input } from '@edusphere/ui';
import { api, errorMessage } from '@/lib/api';

export default function Forgot() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (done) return <div className="space-y-4"><h2 className="text-2xl font-semibold">Check your email</h2><p className="text-sm text-muted-foreground">If an account exists for that address, a reset link has been sent. The link expires in one hour.</p><Link href="/login" className="text-sm text-primary hover:underline">Back to sign in</Link></div>;
  return (
    <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(null); try { await api.post('/auth/forgot-password', { email }); setDone(true); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); } }}>
      <div><h2 className="text-2xl font-semibold">Reset your password</h2><p className="mt-1 text-sm text-muted-foreground">Enter the email address on your account.</p></div>
      <Field label="Email" required><Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></Field>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      <Button type="submit" className="w-full" loading={busy}>Send reset link</Button>
      <Link href="/login" className="block text-center text-sm text-muted-foreground hover:underline">Back to sign in</Link>
    </form>
  );
}
