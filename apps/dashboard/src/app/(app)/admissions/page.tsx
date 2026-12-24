'use client';
import { useQuery } from '@tanstack/react-query';
import { CalendarPlus, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, StatusBadge } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog, type FieldSpec } from '@/components/form';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime } from '@/lib/format';

const ADMISSION_STATUSES = ['SUBMITTED', 'UNDER_REVIEW', 'TEST_SCHEDULED', 'INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED', 'ENROLLED'];
interface Cycle { id: string; title: string; isOpen: boolean }
interface App { id: string; applicationNo: string; firstName: string; lastName: string; fatherName: string; guardianPhone: string; status: string; previousPercentage: string | null; testMarks: string | null; meritScore: string | null; submittedAt: string; cycle: { title: string } }

const manualFields = (cycles: Cycle[]): FieldSpec[] => [
  { name: 'cycleId', label: 'Admission cycle', kind: 'select', required: true, options: cycles.map((c) => ({ value: c.id, label: c.title })) },
  { name: 'firstName', kind: 'text', required: true }, { name: 'lastName', kind: 'text', required: true }, { name: 'fatherName', kind: 'text', required: true },
  { name: 'gender', kind: 'select', required: true, options: ['MALE', 'FEMALE'] }, { name: 'dateOfBirth', kind: 'date', required: true }, { name: 'bForm', label: 'B-Form', kind: 'text', nullable: true },
  { name: 'phone', kind: 'text', required: true, placeholder: '03XXXXXXXXX' }, { name: 'email', kind: 'email', nullable: true }, { name: 'address', kind: 'text', nullable: true },
  { name: 'guardianName', kind: 'text', required: true }, { name: 'guardianRelation', kind: 'text', required: true, default: 'Father' }, { name: 'guardianPhone', kind: 'text', required: true },
  { name: 'guardianCnic', label: 'Guardian CNIC', kind: 'text', nullable: true }, { name: 'previousInstitution', kind: 'text', nullable: true }, { name: 'previousPercentage', label: 'Previous result %', kind: 'text', nullable: true },
  { name: 'needsTransport', kind: 'boolean' }, { name: 'needsHostel', kind: 'boolean' },
];

function Applications() {
  const router = useRouter();
  const sp = useSearchParams();
  const [cycleId, setCycleId] = useState(sp.get('cycleId') ?? '');
  const [status, setStatus] = useState(sp.get('status') ?? '');
  const [adding, setAdding] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const cycles = useQuery({ queryKey: ['admission-cycles'], queryFn: () => api.get<Cycle[]>('/admissions/cycles') });
  return (
    <RequirePerm perm="admissions:read">
      <PageHeader title="Admission applications" description="Online and walk-in applications. Open an application to review, score, approve and enrol." crumbs={[{ label: 'Admissions' }]}
        actions={<>
          <Can perm="admissions:update"><Button variant="outline" disabled={!cycleId} title={cycleId ? '' : 'Choose a cycle first'} onClick={() => setTestOpen(true)}><CalendarPlus /> Schedule test</Button></Can>
          <Can perm="admissions:create"><Button onClick={() => setAdding(true)}><Plus /> Walk-in application</Button></Can>
        </>} />
      <DataTable<App> path="/admissions/applications" params={{ cycleId: cycleId || undefined, status: status || undefined }} searchPlaceholder="Name, application no., phone" onRowClick={(r) => router.push(`/admissions/${r.id}`)}
        toolbar={<>
          <NativeSelect className="w-56" value={cycleId} onChange={(e) => setCycleId(e.target.value)} aria-label="Cycle"><option value="">All cycles</option>{cycles.data?.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</NativeSelect>
          <NativeSelect className="w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{ADMISSION_STATUSES.map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ').toLowerCase()}</option>)}</NativeSelect>
        </>}
        columns={[
          { key: 'applicationNo', header: 'Application', sort: 'applicationNo' },
          { key: 'name', header: 'Applicant', cell: (r) => <div><p className="font-medium">{r.firstName} {r.lastName}</p><p className="text-xs text-muted-foreground">s/d/o {r.fatherName}</p></div> },
          { key: 'cycle', header: 'Cycle', cell: (r) => r.cycle.title },
          { key: 'guardianPhone', header: 'Guardian phone' },
          { key: 'scores', header: 'Prev % / Test / Merit', cell: (r) => [r.previousPercentage, r.testMarks, r.meritScore].map((x) => x ?? '—').join(' / ') },
          { key: 'submittedAt', header: 'Submitted', sort: 'submittedAt', cell: (r) => fmtDateTime(r.submittedAt) },
          { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        ]} />
      <FormDialog open={adding} onOpenChange={setAdding} title="Walk-in application" fields={manualFields((cycles.data ?? []).filter((c) => c.isOpen))} columns={3}
        onSubmit={async (b) => { const r = await api.post<{ id: string; applicationNo: string }>('/admissions/applications', b); toast.success(`Application ${r.applicationNo} created`); setAdding(false); router.push(`/admissions/${r.id}`); }} />
      {testOpen && <ScheduleTest cycleId={cycleId} onClose={() => setTestOpen(false)} />}
    </RequirePerm>
  );
}

function ScheduleTest({ cycleId, onClose }: { cycleId: string; onClose: () => void }) {
  const apps = useQuery({ queryKey: ['test-candidates', cycleId], queryFn: () => api.paged<App>('/admissions/applications', { cycleId, pageSize: 200 }) });
  const eligible = (apps.data?.data ?? []).filter((a) => ['SUBMITTED', 'UNDER_REVIEW'].includes(a.status));
  const [picked, setPicked] = useState<string[] | null>(null);
  const sel = picked ?? eligible.map((a) => a.id);
  const [f, setF] = useState({ title: 'Entry test', testDate: '', venue: '', totalMarks: '100' });
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent wide>
        <DialogHeader><DialogTitle>Schedule admission test</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" required><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Date & time" required><Input type="datetime-local" value={f.testDate} onChange={(e) => setF({ ...f, testDate: e.target.value })} /></Field>
          <Field label="Venue"><Input value={f.venue} onChange={(e) => setF({ ...f, venue: e.target.value })} /></Field>
          <Field label="Total marks" required><Input value={f.totalMarks} onChange={(e) => setF({ ...f, totalMarks: e.target.value })} inputMode="decimal" /></Field>
        </div>
        <p className="text-sm text-muted-foreground">Applicants (submitted / under review) — each guardian gets an SMS with the schedule.</p>
        <div className="max-h-64 space-y-1 overflow-y-auto rounded border p-2 text-sm">
          {eligible.map((a) => <label key={a.id} className="flex items-center gap-2"><input type="checkbox" checked={sel.includes(a.id)} onChange={(e) => setPicked(e.target.checked ? [...sel, a.id] : sel.filter((x) => x !== a.id))} />{a.applicationNo} · {a.firstName} {a.lastName}</label>)}
          {!eligible.length && <p className="text-muted-foreground">No applicants awaiting a test in this cycle.</p>}
        </div>
        <Button loading={busy} disabled={!sel.length || !f.testDate} onClick={async () => {
          setBusy(true);
          try { const r = await api.post<{ scheduled: number }>(`/admissions/cycles/${cycleId}/tests`, { ...f, testDate: `${f.testDate}:00+05:00`, venue: f.venue || undefined, applicationIds: sel }); toast.success(`Test scheduled for ${r.scheduled} applicants`); onClose(); } finally { setBusy(false); }
        }}>Schedule for {sel.length}</Button>
      </DialogContent>
    </Dialog>
  );
}

export default function Page() { return <Suspense><Applications /></Suspense>; }
