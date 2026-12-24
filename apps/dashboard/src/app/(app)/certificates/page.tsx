'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, FileBadge, Printer } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { StudentPicker, type StudentLite } from '@/components/pickers';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, humanize } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Variables that are filled automatically from the student/employee record. */
const AUTO = new Set(['student_name', 'father_name', 'registration_no', 'institution', 'class', 'section', 'session', 'dob', 'date', 'son_daughter', 'his_her', 'he_she', 'campus', 'admission_date', 'employee_name', 'designation', 'joining_date', 'certificate_no', 'gender', 'cnic', 'department', 'result', 'grade', 'percentage', 'leaving_date', 'conduct']);

function Issue({ initialStudentId, onClose }: { initialStudentId: string | null; onClose: () => void }) {
  const qc = useQueryClient();
  const tpl = useQuery({ queryKey: ['options', 'certificates/templates'], queryFn: () => api.paged<any>('/certificates/templates', { pageSize: 100 }) });
  const [templateId, setTemplateId] = useState('');
  const [student, setStudent] = useState<StudentLite | null>(null);
  const [extra, setExtra] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (initialStudentId) api.get<any>(`/students/${initialStudentId}`).then(setStudent).catch(() => undefined); }, [initialStudentId]);
  const t = tpl.data?.data.find((x) => x.id === templateId);
  const vars = useMemo(() => [...new Set([...(t?.body ?? '').matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))].filter((v) => !AUTO.has(v)), [t]);
  return (
    <Dialog open onOpenChange={onClose}><DialogContent wide><DialogHeader><DialogTitle>Issue certificate</DialogTitle></DialogHeader>
      <Field label="Certificate type" required><NativeSelect value={templateId} onChange={(e) => setTemplateId(e.target.value)}><option value="">Select…</option>{tpl.data?.data.filter((x) => x.isActive !== false).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</NativeSelect></Field>
      <StudentPicker value={student} onChange={setStudent} required />
      {vars.length > 0 && <div className="grid gap-3 sm:grid-cols-2">{vars.map((v) => <Field key={v} label={humanize(v)}><Input value={extra[v] ?? ''} onChange={(e) => setExtra({ ...extra, [v]: e.target.value })} /></Field>)}</div>}
      <p className="text-xs text-muted-foreground">Name, class, dates and other details are filled from the student's record. Each certificate gets a serial number and a QR code that verifies it publicly showing only minimal details.</p>
      <Button loading={busy} disabled={!templateId || !student} onClick={async () => { setBusy(true); try { const r = await api.post<any>('/certificates', { templateId, studentId: student!.id, extra }); toast.success(`Certificate ${r.certificateNo} issued`); qc.invalidateQueries({ queryKey: ['/certificates'] }); api.download(`/certificates/${r.id}/pdf`, undefined, { open: true }).catch(() => undefined); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}><FileBadge /> Issue & print</Button>
    </DialogContent></Dialog>
  );
}

function Certificates() {
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [issuing, setIssuing] = useState(!!sp.get('studentId'));
  const [revoking, setRevoking] = useState<any | null>(null);
  const [type, setType] = useState('');
  return (
    <RequirePerm perm="certificates:read">
      <PageHeader title="Certificates" description="Bonafide, character, leaving, experience and other certificates from editable templates." crumbs={[{ label: 'Certificates' }]} actions={<Can perm="certificates:create"><Button onClick={() => setIssuing(true)}><FileBadge /> Issue certificate</Button></Can>} />
      <DataTable<any> path="/certificates" params={{ type: type || undefined }} searchPlaceholder="Certificate no. or name"
        toolbar={<NativeSelect className="w-44" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">All types</option>{['BONAFIDE', 'CHARACTER', 'LEAVING', 'SCHOOL_LEAVING', 'MIGRATION', 'EXPERIENCE', 'ACHIEVEMENT', 'PARTICIPATION', 'SPORTS', 'COURSE_COMPLETION', 'FEE_CLEARANCE', 'NOC'].map((t) => <option key={t} value={t}>{humanize(t.toLowerCase())}</option>)}</NativeSelect>}
        columns={[{ key: 'certificateNo', header: 'No.' }, { key: 'type', header: 'Type', cell: (c) => humanize(c.type.toLowerCase()) }, { key: 'name', header: 'Issued to', cell: (c) => c.publicData?.name }, { key: 'issuedAt', header: 'Issued', cell: (c) => fmtDate(c.issuedAt ?? c.createdAt) }, { key: 'verificationCode', header: 'Verification code', cell: (c) => <code className="text-xs">{c.verificationCode}</code> }, { key: 'status', header: '', cell: (c) => (c.revokedAt ? <Badge variant="destructive">revoked</Badge> : <Badge variant="success">valid</Badge>) }]}
        rowActions={(c) => <>
          <Button variant="ghost" size="icon" title="Print" onClick={() => api.download(`/certificates/${c.id}/pdf`, undefined, { open: true })}><Printer className="h-4 w-4" /></Button>
          {!c.revokedAt && <Can perm="certificates:delete"><Button variant="ghost" size="icon" title="Revoke" onClick={() => setRevoking(c)}><Ban className="h-4 w-4 text-destructive" /></Button></Can>}
        </>} />
      {issuing && <Issue initialStudentId={sp.get('studentId')} onClose={() => setIssuing(false)} />}
      <FormDialog open={!!revoking} onOpenChange={() => setRevoking(null)} title={`Revoke ${revoking?.certificateNo ?? ''}`} submitLabel="Revoke" fields={[{ name: 'reason', kind: 'textarea', required: true, hint: 'The public verification page will show the certificate as not valid.' }]}
        onSubmit={async (b) => { await api.post(`/certificates/${revoking.id}/revoke`, b); toast.success('Certificate revoked'); setRevoking(null); qc.invalidateQueries({ queryKey: ['/certificates'] }); }} />
    </RequirePerm>
  );
}
export default function Page() { return <Suspense><Certificates /></Suspense>; }
