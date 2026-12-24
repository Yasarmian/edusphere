'use client';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, NativeSelect, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog, type FieldSpec } from '@/components/form';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, humanize } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const CATEGORIES = ['MONTHLY_TEST', 'QUIZ', 'ASSIGNMENT', 'MIDTERM', 'FINAL', 'ANNUAL', 'PRACTICAL', 'INTERNAL', 'EXTERNAL', 'PROJECT'];

export default function Exams() {
  const router = useRouter();
  const { sessionId, campusId, me } = useSession();
  const [status, setStatus] = useState('');
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ['examinations', sessionId, campusId, status], queryFn: () => api.get<any[]>('/examinations', { sessionId, campusId: campusId || undefined, status: status || undefined }) });
  const scales = useQuery({ queryKey: ['grading-scales'], queryFn: () => api.get<any[]>('/grading-scales') });
  const fields: FieldSpec[] = [
    { name: 'name', kind: 'text', required: true, span: 2 }, { name: 'category', kind: 'select', required: true, options: CATEGORIES },
    { name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId || me.campuses[0]?.id },
    { name: 'sessionId', kind: 'relation', required: true, relation: { path: 'academic-sessions', labelField: 'name' }, default: sessionId },
    { name: 'termId', kind: 'relation', nullable: true, relation: { path: 'terms', labelField: 'name', dependsOn: ['sessionId'] } },
    { name: 'gradingScaleId', label: 'Grading scale', kind: 'select', required: true, options: (scales.data ?? []).map((s) => ({ value: s.id, label: s.name })), default: scales.data?.find((s) => s.isDefault)?.id },
    { name: 'startDate', kind: 'date', required: true }, { name: 'endDate', kind: 'date', required: true },
    { name: 'showPosition', label: 'Show class position on result cards', kind: 'boolean', default: true }, { name: 'isSupplementary', kind: 'boolean' },
  ];
  return (
    <RequirePerm perm="exams:read">
      <PageHeader title="Examinations" description="Draft → Scheduled → Ongoing → Marks entry → Verified → Approved → Published. Results stay private until published." crumbs={[{ label: 'Examinations' }]}
        actions={<Can perm="exams:create"><Button onClick={() => setAdding(true)}><Plus /> New examination</Button></Can>} />
      <NativeSelect className="mb-3 w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{['DRAFT', 'SCHEDULED', 'ONGOING', 'MARKS_ENTRY', 'VERIFIED', 'APPROVED', 'PUBLISHED'].map((s) => <option key={s} value={s}>{humanize(s.toLowerCase())}</option>)}</NativeSelect>
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="No examinations in this session" columns={[
          { key: 'name', header: 'Examination', cell: (e) => <button className="text-start font-medium text-primary hover:underline" onClick={() => router.push(`/exams/${e.id}`)}>{e.name}</button> },
          { key: 'category', header: 'Type', cell: (e) => humanize(e.category.toLowerCase()) },
          { key: 'dates', header: 'Dates', cell: (e) => `${fmtDate(e.startDate)} – ${fmtDate(e.endDate)}` },
          { key: 'papers', header: 'Papers', cell: (e) => e._count?.schedules ?? '—' },
          { key: 'scale', header: 'Grading', cell: (e) => e.gradingScale?.name },
          { key: 'status', header: 'Status', cell: (e) => <StatusBadge status={e.status} /> },
        ]} />
      </QueryState>
      <FormDialog open={adding} onOpenChange={setAdding} title="New examination" fields={fields} onSubmit={async (b) => { const r = await api.post<{ id: string }>('/examinations', b); toast.success('Examination created'); router.push(`/exams/${r.id}`); }} />
    </RequirePerm>
  );
}
