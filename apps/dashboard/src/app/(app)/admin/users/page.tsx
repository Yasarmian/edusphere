'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, StatusBadge } from '@edusphere/ui';
import { CredentialsNotice } from '@/components/credentials';
import { DataTable } from '@/components/data-table';
import { Can, ConfirmButton, PageHeader, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { IssuedCredential } from '@/lib/one-time';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface RoleRow { roleId: string; campusId: string }

function UserDialog({ user, onClose, onCreds }: { user: any | null; onClose: () => void; onCreds: (c: IssuedCredential[]) => void }) {
  const qc = useQueryClient();
  const { me } = useSession();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<any[]>('/roles') });
  const isNew = !user?.id;
  const [v, setV] = useState({ fullName: user?.fullName ?? '', email: user?.email ?? '', phone: user?.phone ?? '', status: user?.status ?? 'ACTIVE' });
  const [rows, setRows] = useState<RoleRow[]>(user?.roles?.map((r: any) => ({ roleId: r.role.id, campusId: r.campusId ?? '' })) ?? [{ roleId: '', campusId: me.campusIds === 'ALL' ? '' : me.campuses[0]?.id ?? '' }]);
  const [busy, setBusy] = useState(false);
  const self = user?.id === me.id;
  const submit = async () => {
    setBusy(true);
    try {
      const r = rows.filter((x) => x.roleId).map((x) => ({ roleId: x.roleId, campusId: x.campusId || null }));
      if (isNew) {
        const u = await api.post<any>('/users', { fullName: v.fullName, email: v.email, phone: v.phone || null, roles: r });
        if (u.temporaryPassword) onCreds([{ role: u.roles.map((x: any) => x.role.name).join(', '), name: u.fullName, username: u.email, temporaryPassword: u.temporaryPassword }]);
        toast.success('User created. Sign-in details were also emailed if email is configured.');
      } else {
        await api.patch(`/users/${user.id}`, { fullName: v.fullName, phone: v.phone || null, ...(self ? {} : { status: v.status, roles: r }) });
        toast.success('User updated');
      }
      qc.invalidateQueries({ queryKey: ['/users'] }); onClose();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose}><DialogContent wide><DialogHeader><DialogTitle>{isNew ? 'New user' : `Edit ${user.fullName}`}</DialogTitle></DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Full name" required><Input value={v.fullName} onChange={(e) => setV({ ...v, fullName: e.target.value })} /></Field>
        <Field label="Email (sign-in name)" required><Input type="email" disabled={!isNew} value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} /></Field>
        <Field label="Phone"><Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} /></Field>
        {!isNew && !self && <Field label="Status"><NativeSelect value={v.status} onChange={(e) => setV({ ...v, status: e.target.value })}><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="DISABLED">Disabled</option></NativeSelect></Field>}
      </div>
      {self ? <p className="text-sm text-muted-foreground">You cannot change your own roles or status.</p> : <div className="space-y-2">
        <p className="text-sm font-medium">Roles</p>
        {rows.map((r, i) => (
          <div key={i} className="flex gap-2">
            <NativeSelect className="flex-1" value={r.roleId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, roleId: e.target.value } : x)))} aria-label="Role"><option value="">Select role…</option>{roles.data?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</NativeSelect>
            <NativeSelect className="w-52" value={r.campusId} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, campusId: e.target.value } : x)))} aria-label="Campus">{me.campusIds === 'ALL' && <option value="">All campuses</option>}{me.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
            <Button size="icon" variant="ghost" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove role"><Trash2 className="h-4 w-4" /></Button>
          </div>
        ))}
        <Button size="sm" variant="outline" onClick={() => setRows([...rows, { roleId: '', campusId: me.campusIds === 'ALL' ? '' : me.campuses[0]?.id ?? '' }])}><Plus /> Add role</Button>
        <p className="text-xs text-muted-foreground">You can only assign roles whose permissions you hold yourself. A campus limits the role to that campus's records.</p>
      </div>}
      {isNew && <p className="text-xs text-muted-foreground">A temporary password is generated, shown once to you and emailed to the user, who must change it at first sign-in.</p>}
      <Button loading={busy} disabled={!v.fullName || !v.email || (!self && !rows.some((x) => x.roleId))} onClick={submit}>{isNew ? 'Create user' : 'Save'}</Button>
    </DialogContent></Dialog>
  );
}

export default function Users() {
  const qc = useQueryClient();
  const { me } = useSession();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<any[]>('/roles') });
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<any | null>(null);
  const [creds, setCreds] = useState<IssuedCredential[]>([]);
  return (
    <RequirePerm perm="users:read">
      <PageHeader title="Users" description="Sign-in accounts, their roles and campuses." crumbs={[{ label: 'Administration' }, { label: 'Users' }]} actions={<Can perm="users:create"><Button onClick={() => setEditing({})}><Plus /> New user</Button></Can>} />
      {creds.length > 0 && <CredentialsNotice creds={creds} onDismiss={() => setCreds([])} />}
      <DataTable<any> path="/users" params={{ roleCode: role || undefined, status: status || undefined }} searchPlaceholder="Name or email"
        toolbar={<>
          <NativeSelect className="w-48" value={role} onChange={(e) => setRole(e.target.value)} aria-label="Role"><option value="">All roles</option>{roles.data?.map((r) => <option key={r.id} value={r.code}>{r.name}</option>)}</NativeSelect>
          <NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option>{['ACTIVE', 'INVITED', 'SUSPENDED', 'DISABLED'].map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}</NativeSelect>
        </>}
        columns={[
          { key: 'fullName', header: 'Name', cell: (u) => <div><p className="font-medium">{u.fullName}{u.id === me.id && <Badge variant="secondary" className="ms-2">you</Badge>}</p><p className="text-xs text-muted-foreground">{u.email}</p></div> },
          { key: 'roles', header: 'Roles', cell: (u) => <div className="flex flex-wrap gap-1">{u.roles.map((r: any, i: number) => <Badge key={i} variant="outline">{r.role.name}{r.campusId ? ` · ${me.campuses.find((c) => c.id === r.campusId)?.code ?? 'campus'}` : ''}</Badge>)}</div> },
          { key: 'status', header: 'Status', cell: (u) => <StatusBadge status={u.status} /> },
          { key: 'twoFactorEnabled', header: '2FA', cell: (u) => (u.twoFactorEnabled ? 'On' : '—') },
          { key: 'lastLoginAt', header: 'Last sign-in', cell: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'never') },
        ]}
        rowActions={(u) => <>
          <Can perm="users:update"><Button variant="ghost" size="icon" title="Edit" onClick={() => setEditing(u)}><Pencil className="h-4 w-4" /></Button></Can>
          {u.id !== me.id && <Can perm="users:update"><ConfirmButton variant="ghost" size="icon" title={`Reset ${u.fullName}'s password?`} description="A new temporary password is generated and shown to you once. The user is signed out everywhere and must change it at next sign-in." confirmLabel="Reset password"
            onConfirm={async () => { const r = await api.post<{ temporaryPassword: string }>(`/users/${u.id}/reset-password`); setCreds([{ role: u.roles.map((x: any) => x.role.name).join(', '), name: u.fullName, username: u.email, temporaryPassword: r.temporaryPassword }]); }}><KeyRound className="h-4 w-4" /></ConfirmButton></Can>}
          {u.id !== me.id && <Can perm="users:delete"><ConfirmButton variant="ghost" size="icon" destructive title={`Delete ${u.fullName}?`} description="The account is deactivated and its email released. Records the user created are kept." confirmLabel="Delete"
            onConfirm={async () => { await api.del(`/users/${u.id}`); toast.success('User deleted'); qc.invalidateQueries({ queryKey: ['/users'] }); }}><Trash2 className="h-4 w-4 text-destructive" /></ConfirmButton></Can>}
        </>} />
      {editing && <UserDialog user={editing} onClose={() => setEditing(null)} onCreds={setCreds} />}
    </RequirePerm>
  );
}
