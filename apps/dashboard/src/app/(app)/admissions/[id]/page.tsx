'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, GraduationCap } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Field, Input, NativeSelect, StatusBadge, Textarea } from '@edusphere/ui';
import { FormDialog } from '@/components/form';
import { Can, KeyValue, PageHeader, QueryState } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, todayPk } from '@/lib/format';
import { putCredentials, type IssuedCredential } from '@/lib/one-time';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const NEXT: Record<string, string[]> = {
  SUBMITTED: ['UNDER_REVIEW', 'REJECTED'], UNDER_REVIEW: ['TEST_SCHEDULED', 'INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED'],
  TEST_SCHEDULED: ['INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED'], INTERVIEW_SCHEDULED: ['SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED'],
  SHORTLISTED: ['APPROVED', 'WAITING_LIST', 'REJECTED'], WAITING_LIST: ['SHORTLISTED', 'APPROVED', 'REJECTED'], APPROVED: ['REJECTED'], REJECTED: ['UNDER_REVIEW'], ENROLLED: [],
};

export default function Application({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['application', id], queryFn: () => api.get<any>(`/admissions/applications/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['application', id] }); qc.invalidateQueries({ queryKey: ['/admissions/applications'] }); };
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const [scores, setScores] = useState<{ testMarks?: string; interviewScore?: string }>({});
  const [dlg, setDlg] = useState<null | 'interview' | 'enroll' | { evaluate: string }>(null);
  const [busy, setBusy] = useState(false);
  const a = q.data;
  const decide = async () => {
    if (!status) return;
    setBusy(true);
    try { await api.post(`/admissions/applications/${id}/status`, { status, note: note || undefined }); toast.success('Status updated; the guardian is notified by SMS'); setStatus(''); setNote(''); refresh(); } finally { setBusy(false); }
  };
  return (
    <QueryState q={q}>
      {a && (
        <div>
          <PageHeader crumbs={[{ label: 'Admissions', href: '/admissions' }, { label: a.applicationNo }]} title={<span className="flex items-center gap-3">{a.firstName} {a.lastName} <StatusBadge status={a.status} /></span>}
            description={`${a.applicationNo} · ${a.cycle.title} · ${a.source === 'ONLINE' ? 'Online' : 'Walk-in'} · submitted ${fmtDateTime(a.submittedAt)}`}
            actions={<>
              <Can perm="admissions:print"><Button variant="outline" onClick={() => api.download(`/admissions/applications/${id}/application-form.pdf`)}><FileText /> Form</Button></Can>
              {['APPROVED', 'ENROLLED'].includes(a.status) && <Can perm="admissions:print"><Button variant="outline" onClick={() => api.download(`/admissions/applications/${id}/admission-letter.pdf`)}><FileText /> Admission letter</Button></Can>}
              {a.status === 'APPROVED' && <Can perm={['admissions:approve', 'students:create']}><Button onClick={() => setDlg('enroll')}><GraduationCap /> Enrol as student</Button></Can>}
              {a.studentId && <Button asChild><Link href={`/students/${a.studentId}`}>Open student record</Link></Button>}
            </>} />
          <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
            <div className="space-y-4">
              <Card><CardHeader><CardTitle className="text-base">Applicant</CardTitle></CardHeader><CardContent><KeyValue cols={3} items={[
                ['Father', a.fatherName], ['Mother', a.motherName], ['Gender', a.gender], ['Date of birth', fmtDate(a.dateOfBirth)], ['B-Form', a.bForm], ['Religion', a.religion],
                ['Phone', a.phone], ['Email', a.email], ['Address', a.address], ['Previous institution', a.previousInstitution], ['Previous result', a.previousPercentage ? `${a.previousPercentage}%` : null],
                ['Services', [a.needsTransport && 'Transport', a.needsHostel && 'Hostel'].filter(Boolean).join(', ') || 'None'],
              ]} /></CardContent></Card>
              <Card><CardHeader><CardTitle className="text-base">Guardian</CardTitle></CardHeader><CardContent><KeyValue cols={3} items={[['Name', a.guardianName], ['Relation', a.guardianRelation], ['Phone', a.guardianPhone], ['CNIC', a.guardianCnic], ['Email', a.guardianEmail], ['Occupation', a.guardianOccupation]]} /></CardContent></Card>
              <Card><CardHeader><CardTitle className="text-base">History</CardTitle></CardHeader><CardContent><ol className="space-y-2 border-s ps-4 text-sm">
                {a.history.map((h: any) => <li key={h.id}><p><StatusBadge status={h.toStatus} /> <span className="text-xs text-muted-foreground">{fmtDateTime(h.createdAt)}</span></p>{h.note && <p className="text-muted-foreground">{h.note}</p>}</li>)}
              </ol></CardContent></Card>
            </div>
            <div className="space-y-4">
              {can('admissions:update') && NEXT[a.status]?.length > 0 && (
                <Card><CardHeader><CardTitle className="text-base">Decision</CardTitle></CardHeader><CardContent className="space-y-3">
                  <Field label="Move to"><NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Choose…</option>{NEXT[a.status].map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ').toLowerCase()}</option>)}</NativeSelect></Field>
                  <Field label="Note (kept in history)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
                  <Button className="w-full" onClick={decide} loading={busy} disabled={!status}>Update status</Button>
                  <p className="text-xs text-muted-foreground">Approving needs the “approve” permission and checks seat availability.</p>
                </CardContent></Card>
              )}
              <Card><CardHeader><CardTitle className="text-base">Scores</CardTitle></CardHeader><CardContent className="space-y-3">
                <KeyValue items={[['Test marks', a.testMarks], ['Interview score', a.interviewScore], ['Merit score', a.meritScore]]} />
                {can('admissions:update') && a.status !== 'ENROLLED' && <>
                  <div className="grid grid-cols-2 gap-2"><Input placeholder="Test marks" value={scores.testMarks ?? ''} onChange={(e) => setScores({ ...scores, testMarks: e.target.value })} inputMode="decimal" /><Input placeholder="Interview" value={scores.interviewScore ?? ''} onChange={(e) => setScores({ ...scores, interviewScore: e.target.value })} inputMode="decimal" /></div>
                  <Button variant="outline" size="sm" onClick={async () => { await api.put(`/admissions/applications/${id}/scores`, { testMarks: scores.testMarks || undefined, interviewScore: scores.interviewScore || undefined }); toast.success('Scores saved'); setScores({}); refresh(); }}>Save scores</Button>
                </>}
              </CardContent></Card>
              <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Interviews</CardTitle>{can('admissions:update') && a.status !== 'ENROLLED' && <Button size="sm" variant="outline" onClick={() => setDlg('interview')}>Schedule</Button>}</CardHeader><CardContent className="space-y-2 text-sm">
                {a.interviews.length ? a.interviews.map((i: any) => <div key={i.id} className="rounded border p-2"><p>{fmtDateTime(i.scheduledAt)} {i.panel && `· ${i.panel}`}</p>{i.score != null ? <p className="text-xs">Score {i.score}{i.remarks ? ` – ${i.remarks}` : ''}</p> : can('admissions:update') && <Button size="sm" variant="ghost" onClick={() => setDlg({ evaluate: i.id })}>Record result</Button>}</div>) : <p className="text-muted-foreground">None scheduled.</p>}
              </CardContent></Card>
              {a.documents.length > 0 && <Card><CardHeader><CardTitle className="text-base">Documents</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">{a.documents.map((d: any) => <p key={d.id}>{d.type} {d.verified && <Badge variant="success">Verified</Badge>}</p>)}</CardContent></Card>}
            </div>
          </div>
          <FormDialog open={dlg === 'interview'} onOpenChange={() => setDlg(null)} title="Schedule interview" fields={[{ name: 'scheduledAt', label: 'Date & time', kind: 'datetime', required: true }, { name: 'panel', kind: 'text' }]}
            onSubmit={async (b) => { await api.post(`/admissions/applications/${id}/interviews`, b); toast.success('Interview scheduled'); setDlg(null); refresh(); }} />
          <FormDialog open={typeof dlg === 'object' && dlg !== null} onOpenChange={() => setDlg(null)} title="Interview result" fields={[{ name: 'score', kind: 'text', required: true, hint: '0–100' }, { name: 'remarks', kind: 'textarea' }]}
            onSubmit={async (b) => { await api.put(`/admissions/interviews/${(dlg as { evaluate: string }).evaluate}`, b); toast.success('Saved'); setDlg(null); refresh(); }} />
          <FormDialog open={dlg === 'enroll'} onOpenChange={() => setDlg(null)} title="Enrol as student" submitLabel="Create student"
            fields={[{ name: 'sectionId', label: 'Section', kind: 'relation', required: true, relation: { path: 'sections', labelField: 'name', params: { classId: a.cycle.classId, campusId: a.cycle.campusId } } }, { name: 'admissionDate', kind: 'date', required: true, default: todayPk() }, { name: 'createPortalAccounts', label: 'Create student & parent portal logins', kind: 'boolean', default: true }]}
            onSubmit={async (b) => { const r = await api.post<{ student: { id: string; registrationNo: string }; credentials: IssuedCredential[] }>(`/admissions/applications/${id}/enroll`, b); putCredentials(r.student.id, r.credentials); toast.success(`Enrolled as ${r.student.registrationNo}`); router.push(`/students/${r.student.id}`); }} />
        </div>
      )}
    </QueryState>
  );
}
