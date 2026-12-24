'use client';
import { useState } from 'react';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { PageHeader, RequirePerm } from '@/components/page';
import { fmtDateTime, monthStartPk, todayPk } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
const MODULES = ['auth', 'users', 'roles', 'settings', 'students', 'admissions', 'attendance', 'exams', 'fees', 'finance', 'hr', 'payroll', 'library', 'transport', 'hostel', 'inventory', 'website', 'communication', 'complaints', 'certificates', 'lms', 'reports', 'backup'];

export default function Audit() {
  const [f, setF] = useState({ module: '', action: '', from: monthStartPk(), to: todayPk() });
  const [open, setOpen] = useState<any | null>(null);
  return (
    <RequirePerm perm="audit:read">
      <PageHeader title="Audit log" description="Who did what and when: sign-ins, record changes, approvals, permission changes, exports and backups." crumbs={[{ label: 'Administration' }, { label: 'Audit log' }]} />
      <DataTable<any> path="/system/audit-logs" searchable={false} params={{ module: f.module || undefined, action: f.action || undefined, from: f.from || undefined, to: f.to || undefined }}
        toolbar={<div className="flex flex-wrap gap-2">
          <NativeSelect className="w-40" value={f.module} onChange={(e) => setF({ ...f, module: e.target.value })} aria-label="Module"><option value="">All modules</option>{MODULES.map((m) => <option key={m}>{m}</option>)}</NativeSelect>
          <Input className="w-40" placeholder="Action contains…" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })} />
          <Field className="w-40"><Input type="date" aria-label="From" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
          <Field className="w-40"><Input type="date" aria-label="To" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
        </div>}
        columns={[
          { key: 'createdAt', header: 'When', cell: (a) => fmtDateTime(a.createdAt) }, { key: 'user', header: 'User', cell: (a) => a.user?.fullName ?? 'system' },
          { key: 'action', header: 'Action', cell: (a) => <code className="text-xs">{a.action}</code> }, { key: 'module', header: 'Module' }, { key: 'recordId', header: 'Record', cell: (a) => <span className="font-mono text-xs">{a.recordId?.slice(0, 13)}</span> },
          { key: 'ipAddress', header: 'IP', cell: (a) => a.ipAddress ?? '' },
          { key: 'x', header: '', cell: (a) => (a.oldValues || a.newValues) && <Button size="sm" variant="ghost" onClick={() => setOpen(a)}>Details</Button> },
        ]} />
      <Dialog open={!!open} onOpenChange={() => setOpen(null)}><DialogContent wide><DialogHeader><DialogTitle>{open?.action} · {open?.module}</DialogTitle></DialogHeader>
        <div className="grid gap-3 md:grid-cols-2">
          <div><p className="mb-1 text-xs font-medium text-muted-foreground">Before</p><pre className="max-h-96 overflow-auto rounded bg-muted p-2 text-xs">{open?.oldValues ? JSON.stringify(open.oldValues, null, 2) : '—'}</pre></div>
          <div><p className="mb-1 text-xs font-medium text-muted-foreground">After</p><pre className="max-h-96 overflow-auto rounded bg-muted p-2 text-xs">{open?.newValues ? JSON.stringify(open.newValues, null, 2) : '—'}</pre></div>
        </div>
        <p className="text-xs text-muted-foreground">{open?.userAgent}</p>
      </DialogContent></Dialog>
    </RequirePerm>
  );
}
