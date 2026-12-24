'use client';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Button } from '@edusphere/ui';
import { PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Rechecks() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['rechecks'], queryFn: () => api.get<any[]>('/rechecks') });
  const [sel, setSel] = useState<{ r: any; approve: boolean } | null>(null);
  return (
    <RequirePerm perm="results:approve">
      <PageHeader title="Re-check requests" description="Students and parents can request a re-check of a published subject result. Approving records the outcome; any mark change is made through a mark correction." crumbs={[{ label: 'Examinations', href: '/exams' }, { label: 'Re-checks' }]} />
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="No re-check requests" columns={[
          { key: 'student', header: 'Student', cell: (r) => `${r.resultItem.result.student.firstName} ${r.resultItem.result.student.lastName} (${r.resultItem.result.student.registrationNo})` },
          { key: 'exam', header: 'Exam / subject', cell: (r) => `${r.resultItem.result.examination.name} – ${r.resultItem.subjectName}` },
          { key: 'marks', header: 'Marks', cell: (r) => `${Number(r.resultItem.obtainedMarks)} / ${Number(r.resultItem.totalMarks)}` },
          { key: 'reason', header: 'Reason' }, { key: 'createdAt', header: 'Requested', cell: (r) => fmtDateTime(r.createdAt) },
          { key: 'status', header: 'Status', cell: (r) => r.status === 'PENDING' ? <div className="flex gap-1"><Button size="sm" onClick={() => setSel({ r, approve: true })}>Approve</Button><Button size="sm" variant="outline" onClick={() => setSel({ r, approve: false })}>Reject</Button></div> : <span><StatusBadge status={r.status} /> <span className="text-xs text-muted-foreground">{r.outcome}</span></span> },
        ]} />
      </QueryState>
      <FormDialog open={!!sel} onOpenChange={() => setSel(null)} title={sel?.approve ? 'Approve re-check' : 'Reject re-check'} fields={[{ name: 'outcome', kind: 'textarea', required: true, hint: 'Shown to the student/parent' }]}
        onSubmit={async (b) => { await api.post(`/rechecks/${sel!.r.id}/decision`, { approve: sel!.approve, outcome: b.outcome }); toast.success('Decision saved'); setSel(null); qc.invalidateQueries({ queryKey: ['rechecks'] }); }} />
    </RequirePerm>
  );
}
