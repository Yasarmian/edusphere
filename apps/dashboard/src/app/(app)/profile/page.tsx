'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, LogOut, MailCheck, ShieldCheck, ShieldOff } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Field, Input } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { ConfirmButton, KeyValue, PageHeader, QueryState } from '@/components/page';
import { PasswordRules } from '@/components/password';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
function device(ua: string | null) {
  if (!ua) return 'Unknown device';
  const b = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return `${b}${os ? ` on ${os}` : ''}`;
}

function ChangePassword({ forced }: { forced: boolean }) {
  const { refetch } = useSession();
  const [v, setV] = useState({ current: '', next: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (v.next !== v.confirm) { toast.error('The new passwords do not match'); return; }
    if (v.next === v.current) { toast.error('Choose a password different from the current one'); return; }
    setBusy(true);
    try { await api.post('/auth/change-password', { currentPassword: v.current, newPassword: v.next }); toast.success('Password changed. Other devices have been signed out.'); setV({ current: '', next: '', confirm: '' }); refetch(); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Card className={forced ? 'border-warning' : ''}><CardHeader><CardTitle className="flex items-center gap-2 text-base"><KeyRound className="h-4 w-4" /> Change password</CardTitle></CardHeader><CardContent className="space-y-3">
      {forced && <p className="rounded-md bg-warning/10 p-2 text-sm">You are using a temporary password. Please set your own password to continue.</p>}
      <Field label="Current password" required><Input type="password" autoComplete="current-password" value={v.current} onChange={(e) => setV({ ...v, current: e.target.value })} /></Field>
      <Field label="New password" required><Input type="password" autoComplete="new-password" value={v.next} onChange={(e) => setV({ ...v, next: e.target.value })} /></Field>
      <PasswordRules value={v.next} />
      <Field label="Confirm new password" required><Input type="password" autoComplete="new-password" value={v.confirm} onChange={(e) => setV({ ...v, confirm: e.target.value })} /></Field>
      <Button loading={busy} disabled={!v.current || !v.next || !v.confirm} onClick={submit}>Change password</Button>
    </CardContent></Card>
  );
}

function TwoFactor() {
  const { me, refetch } = useSession();
  const [setup, setSetup] = useState<{ qrDataUrl: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); toast.success(ok); setSetup(null); setCode(''); refetch(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } };
  return (
    <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><ShieldCheck className="h-4 w-4" /> Two-step verification {me.twoFactorEnabled ? <Badge variant="success">on</Badge> : <Badge variant="secondary">off</Badge>}</CardTitle></CardHeader><CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">Ask for a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy) at every sign-in.</p>
      {me.twoFactorEnabled ? (
        <div className="flex flex-wrap items-end gap-2"><Field label="Code from your app"><Input inputMode="numeric" maxLength={6} className="w-32" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
          <Button variant="outline" loading={busy} disabled={code.length !== 6} onClick={() => run(() => api.post('/auth/2fa/disable', { code }), 'Two-step verification turned off')}><ShieldOff /> Turn off</Button></div>
      ) : setup ? (
        <div className="space-y-3">
          <p className="text-sm">1. Scan this QR code with your authenticator app.</p>
          <img src={setup.qrDataUrl} alt="QR code for your authenticator app" className="h-44 w-44 rounded border bg-white p-2" />
          <p className="text-xs text-muted-foreground">Can&apos;t scan? Enter this key manually: <code className="select-all break-all">{setup.secret}</code></p>
          <div className="flex flex-wrap items-end gap-2"><Field label="2. Enter the 6-digit code it shows"><Input inputMode="numeric" maxLength={6} className="w-32" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></Field>
            <Button loading={busy} disabled={code.length !== 6} onClick={() => run(() => api.post('/auth/2fa/enable', { code }), 'Two-step verification is on')}>Turn on</Button>
            <Button variant="ghost" onClick={() => { setSetup(null); setCode(''); }}>Cancel</Button></div>
        </div>
      ) : <Button variant="outline" loading={busy} onClick={async () => { setBusy(true); try { setSetup(await api.post('/auth/2fa/setup')); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>Set up</Button>}
    </CardContent></Card>
  );
}

function Profile() {
  const sp = useSearchParams();
  const qc = useQueryClient();
  const { me } = useSession();
  const sessions = useQuery({ queryKey: ['my-sessions'], queryFn: () => api.get<any[]>('/auth/sessions') });
  const forced = me.mustChangePassword || sp.get('mustChange') === '1';
  return (
    <>
      <PageHeader title="Profile & security" crumbs={[{ label: 'Profile' }]} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-base">Account</CardTitle></CardHeader><CardContent className="space-y-3">
          <KeyValue items={[['Name', me.fullName], ['Sign-in email', me.email], ['Phone', me.phone ?? '—'], ['Roles', me.roles.join(', ')], ['Campuses', me.campusIds === 'ALL' ? 'All' : me.campuses.map((c) => c.name).join(', ')]]} />
          <div className="flex flex-wrap items-center gap-2 text-sm">{me.emailVerifiedAt ? <Badge variant="success">email verified</Badge> : <>
            <Badge variant="warning">email not verified</Badge>
            <Button size="sm" variant="outline" onClick={async () => { try { await api.post('/auth/send-verification'); toast.success('Verification email sent'); } catch (e) { toast.error(errorMessage(e)); } }}><MailCheck /> Send verification email</Button></>}</div>
          <p className="text-xs text-muted-foreground">To change your name, email or phone, contact the school office.</p>
        </CardContent></Card>
        <ChangePassword forced={forced} />
        <TwoFactor />
        <Card><CardHeader><CardTitle className="text-base">Signed-in devices</CardTitle></CardHeader><CardContent>
          <QueryState q={sessions}><SimpleTable<any> rows={sessions.data} empty="No active sessions" columns={[
            { key: 'ua', header: 'Device', cell: (s) => <span>{device(s.userAgent)}{s.current && <Badge variant="secondary" className="ms-2">this device</Badge>}</span> },
            { key: 'ipAddress', header: 'IP' }, { key: 'lastSeenAt', header: 'Last active', cell: (s) => fmtDateTime(s.lastSeenAt ?? s.createdAt) },
            { key: 'x', header: '', cell: (s) => !s.current && <ConfirmButton title="Sign out this device?" confirmLabel="Sign out" onConfirm={async () => { await api.del(`/auth/sessions/${s.id}`); toast.success('Device signed out'); qc.invalidateQueries({ queryKey: ['my-sessions'] }); }}><LogOut /> Sign out</ConfirmButton> },
          ]} /></QueryState>
        </CardContent></Card>
      </div>
    </>
  );
}
export default function Page() { return <Suspense><Profile /></Suspense>; }
