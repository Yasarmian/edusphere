'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';

function Verify() {
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<'working' | 'ok' | string>('working');
  useEffect(() => {
    if (!token) { setState('This verification link is incomplete.'); return; }
    api.post('/auth/verify-email', { token }).then(() => setState('ok')).catch((e) => setState(errorMessage(e)));
  }, [token]);
  return (
    <div className="space-y-3">
      <h2 className="text-2xl font-semibold">Email verification</h2>
      {state === 'working' ? <p className="text-sm text-muted-foreground">Verifying…</p> : state === 'ok' ? <p className="text-sm text-success">Your email address has been verified.</p> : <p className="text-sm text-destructive">{state}</p>}
      <Link href="/login" className="text-sm text-primary hover:underline">Continue to sign in</Link>
    </div>
  );
}
export default function Page() { return <Suspense><Verify /></Suspense>; }
