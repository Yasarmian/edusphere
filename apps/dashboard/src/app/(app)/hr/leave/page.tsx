'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, NativeSelect, StatusBadge } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, ConfirmButton, PageHeader, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Leave() {
  const { me, can } = useSession();
  const qc = useQueryClient();
  const [status, setStatus] = useState('PENDING');
  const [kind, setKind] = useState('');
  const [mine, setMine] = useState(!can('leave:approve'));
  const [applying, setApplying] = useState(false);
  const [deciding, setDeciding] = useState<any | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['/leave'] });
  return (
    <RequirePerm perm="leave:read">
      <PageHeader title="Leave" description="Staff leave is deducted from yearly balances on approval. Students' leave (applied by parents or class teachers) marks attendance as Leave." crumbs={[{ label: 'HR' }, { label: 'Leave' }]}
        actions={me.employeeId && <Can perm="leave:create"><Button onClick={() => setApplying(true)}><Plus /> Apply for leave</Button></Can>} />
      <DataTable<any> path="/leave" params={{ status: status || undefined, kind: kind || undefined, mine: mine || undefined }} searchable={false}
        toolbar={<>
          <NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All</option>{['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}</NativeSelect>
          <NativeSelect className="w-36" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Applicant"><option value="">Staff & students</option><option value="EMPLOYEE">Staff</option><option value="STUDENT">Students</option></NativeSelect>
          {can('leave:approve') && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Only my applications</label>}
        </>}
        columns={[
          { key: 'who', header: 'Applicant', cell: (l) => l.employee ? `${l.employee.firstName} ${l.employee.lastName} (${l.employee.employeeNo})` : l.student ? `${l.student.firstName} ${l.student.lastName} (${l.student.registrationNo})` : '—' },
          { key: 'type', header: 'Type', cell: (l) => l.leaveType?.name ?? 'Student leave' }, { key: 'dates', header: 'Dates', cell: (l) => `${fmtDate(l.fromDate)} – ${fmtDate(l.toDate)}` }, { key: 'days', header: 'Days', cell: (l) => Number(l.days) },
          { key: 'reason', header: 'Reason' }, { key: 'createdAt', header: 'Applied', cell: (l) => fmtDateTime(l.createdAt) }, { key: 'status', header: 'Status', cell: (l) => <span title={l.reviewNote ?? ''}><StatusBadge status={l.status} /></span> },
        ]}
        rowActions={(l) => l.status === 'PENDING' ? <>
          {l.appliedById === me.id && <ConfirmButton size="sm" variant="ghost" title="Cancel this leave application?" confirmLabel="Cancel application" onConfirm={async () => { await api.post(`/leave/${l.id}/cancel`); toast.success('Application cancelled'); refresh(); }}>Cancel</ConfirmButton>}
          {!(l.appliedById === me.id && l.employeeId) && <Can perm="leave:approve"><Button size="sm" variant="outline" onClick={() => setDeciding(l)}>Decide</Button></Can>}
        </> : null} />
      <FormDialog open={applying} onOpenChange={setApplying} title="Apply for leave"
        fields={[{ name: 'leaveTypeId', label: 'Leave type', kind: 'relation', required: true, relation: { path: 'leave-types', labelField: 'name' } }, { name: 'fromDate', kind: 'date', required: true }, { name: 'toDate', kind: 'date', required: true }, { name: 'reason', kind: 'textarea', required: true }]}
        onSubmit={async (b) => { await api.post('/leave', b); toast.success('Leave application submitted'); setApplying(false); refresh(); }} />
      <FormDialog open={!!deciding} onOpenChange={() => setDeciding(null)} title="Leave decision" fields={[{ name: 'status', kind: 'select', required: true, options: [{ value: 'APPROVED', label: 'Approve' }, { value: 'REJECTED', label: 'Reject' }] }, { name: 'note', kind: 'textarea' }]}
        onSubmit={async (b) => { await api.post(`/leave/${deciding.id}/decision`, b); toast.success('Decision saved; the applicant is notified'); setDeciding(null); refresh(); }} />
    </RequirePerm>
  );
}
