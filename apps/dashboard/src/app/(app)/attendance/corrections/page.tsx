'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { NativeSelect, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { ConfirmButton, PageHeader, QueryState, RequirePerm, useAction } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Corrections() {
  const [status, setStatus] = useState('PENDING');
  const q = useQuery({ queryKey: ['att-corrections', status], queryFn: () => api.get<any[]>('/attendance/corrections', { status }) });
  const decide = useAction(({ id, approve }: { id: string; approve: boolean }) => api.post(`/attendance/corrections/${id}/decision`, { approve }), { success: 'Decision saved', invalidate: [['att-corrections']] });
  return (
    <RequirePerm perm="attendance:approve">
      <PageHeader title="Attendance corrections" description="Changes to past attendance are requested by teachers and applied only after approval. The original value is kept in the audit log." crumbs={[{ label: 'Attendance' }, { label: 'Corrections' }]}
        actions={<NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)}><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></NativeSelect>} />
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="Nothing here" columns={[
          { key: 'student', header: 'Student', cell: (c) => `${c.record.student.firstName} ${c.record.student.lastName} (${c.record.student.registrationNo})` },
          { key: 'date', header: 'Date', cell: (c) => fmtDate(c.record.session.date) },
          { key: 'change', header: 'Change', cell: (c) => <span className="flex items-center gap-1"><StatusBadge status={c.record.status} /> → <StatusBadge status={c.requestedStatus} /></span> },
          { key: 'reason', header: 'Reason' }, { key: 'createdAt', header: 'Requested', cell: (c) => fmtDateTime(c.createdAt) },
          { key: 'act', header: '', cell: (c) => c.status === 'PENDING' ? <div className="flex gap-1">
            <ConfirmButton size="sm" variant="default" title="Approve this correction?" description="The attendance record will be changed." onConfirm={() => decide.mutateAsync({ id: c.id, approve: true })}>Approve</ConfirmButton>
            <ConfirmButton size="sm" title="Reject this correction?" onConfirm={() => decide.mutateAsync({ id: c.id, approve: false })}>Reject</ConfirmButton>
          </div> : <StatusBadge status={c.status} /> },
        ]} />
      </QueryState>
    </RequirePerm>
  );
}
