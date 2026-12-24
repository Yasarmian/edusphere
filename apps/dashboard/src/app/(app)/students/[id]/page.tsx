'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, ChevronDown, FileText, IdCard, Pencil, Plus, Trash2, UserMinus } from 'lucide-react';
import Link from 'next/link';
import { use, useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  Avatar, Badge, Button, Card, CardContent, CardHeader, CardTitle, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
  StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger,
} from '@edusphere/ui';
import { ChartCard, pct } from '@/components/charts';
import { CredentialsNotice } from '@/components/credentials';
import { SimpleTable } from '@/components/data-table';
import { FormDialog, type FieldSpec } from '@/components/form';
import { uploadFile } from '@/components/media';
import { Can, ConfirmButton, KeyValue, PageHeader, QueryState, useAction } from '@/components/page';
import { openPrivateFile, usePrivateFileUrl } from '@/components/pickers';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, fmtDateTime, humanize, pkr } from '@/lib/format';
import { takeCredentials, type IssuedCredential } from '@/lib/one-time';
import { useSession } from '@/lib/session';
import { studentFields } from '@/components/student-fields';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Profile = Record<string, any>;

const statusFields: FieldSpec[] = [
  { name: 'status', kind: 'select', required: true, options: ['ACTIVE', 'SUSPENDED', 'WITHDRAWN', 'GRADUATED', 'ALUMNI'] },
  { name: 'effectiveDate', kind: 'date', required: true },
  { name: 'reason', kind: 'textarea', required: true, max: 500 },
];
const guardianFields: FieldSpec[] = [
  { name: 'fullName', kind: 'text', required: true }, { name: 'relation', kind: 'text', required: true, default: 'Father' }, { name: 'phone', kind: 'text', required: true, placeholder: '03XXXXXXXXX' },
  { name: 'cnic', label: 'CNIC', kind: 'text', nullable: true }, { name: 'email', kind: 'email', nullable: true }, { name: 'occupation', kind: 'text', nullable: true }, { name: 'address', kind: 'text', nullable: true },
  { name: 'isPrimary', kind: 'boolean' }, { name: 'createPortalAccount', label: 'Create parent portal login', kind: 'boolean' },
];
const medicalFields: FieldSpec[] = [{ name: 'recordDate', kind: 'date', required: true }, { name: 'condition', kind: 'text', required: true }, { name: 'allergies', kind: 'text' }, { name: 'notes', kind: 'textarea', hint: 'Stored encrypted' }];
const disciplineFields: FieldSpec[] = [{ name: 'incidentDate', kind: 'date', required: true }, { name: 'category', kind: 'select', required: true, options: ['Late arrival', 'Uniform', 'Misconduct', 'Bullying', 'Academic dishonesty', 'Property damage', 'Other'].map((v) => ({ value: v, label: v })) }, { name: 'description', kind: 'textarea', required: true }, { name: 'actionTaken', kind: 'text' }, { name: 'notifyParent', kind: 'boolean', default: true }];

function Photo({ s, canEdit, onChange }: { s: Profile; canEdit: boolean; onChange: () => void }) {
  const url = usePrivateFileUrl(s.photoFileId);
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="relative">
      {url.data ? <img src={url.data} alt="" className="h-24 w-24 rounded-xl object-cover" /> : <Avatar name={`${s.firstName} ${s.lastName}`} className="h-24 w-24 rounded-xl text-2xl" />}
      {canEdit && <>
        <input ref={ref} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={async (e) => {
          const f = e.target.files?.[0]; if (!f) return;
          setBusy(true);
          try { const m = await uploadFile(f, f.name, { folder: 'students', visibility: 'PRIVATE' }); await api.patch(`/students/${s.id}/photo`, { fileId: m.id }); toast.success('Photo updated'); onChange(); } catch (err) { toast.error(errorMessage(err)); } finally { setBusy(false); }
        }} />
        <button onClick={() => ref.current?.click()} disabled={busy} className="absolute -bottom-1 -end-1 rounded-full border bg-background p-1.5 shadow" aria-label="Change photo"><Camera className="h-3.5 w-3.5" /></button>
      </>}
    </div>
  );
}

export default function StudentProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();
  const qc = useQueryClient();
  const [creds, setCreds] = useState(() => takeCredentials(id));
  const [dlg, setDlg] = useState<null | 'edit' | 'status' | 'transfer' | 'guardian' | 'medical' | 'discipline' | 'document'>(null);
  const q = useQuery({ queryKey: ['student', id], queryFn: () => api.get<Profile>(`/students/${id}`) });
  const results = useQuery({ queryKey: ['student', id, 'results'], queryFn: () => api.get<Profile[]>(`/students/${id}/results`), enabled: can('results:read') });
  const att = useQuery({ queryKey: ['student', id, 'attendance'], queryFn: () => api.get<Profile>(`/attendance/students/${id}/summary`), enabled: can('attendance:read') });
  const ledger = useQuery({ queryKey: ['student', id, 'ledger'], queryFn: () => api.get<{ rows: Profile[]; balance?: string }>(`/finance/students/${id}/ledger`), enabled: can('fees:read') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['student', id] });
  const removeGuardian = useAction((gid: string) => api.del(`/students/${id}/guardians/${gid}`), { success: 'Guardian unlinked', onSuccess: refresh });
  const s = q.data;
  const enr = s?.currentEnrollment;
  const save = (fn: (b: Record<string, unknown>) => Promise<unknown>, msg: string) => async (b: Record<string, unknown>) => { const r = await fn(b); toast.success(msg); setDlg(null); refresh(); return r; };
  const editFields = studentFields('', '').filter((f) => !['campusId', 'sessionId', 'classId', 'sectionId', 'programId', 'admissionDate', 'createPortalAccount'].includes(f.name));
  const transferFields: FieldSpec[] = [
    { name: 'type', kind: 'select', required: true, options: ['SECTION', 'CLASS', 'CAMPUS', 'PROGRAM'] },
    { name: 'toCampusId', label: 'To campus', kind: 'relation', relation: { path: 'campuses', labelField: 'name' }, showIf: { field: 'type', in: ['CAMPUS'] } },
    { name: 'toClassId', label: 'To class', kind: 'relation', relation: { path: 'classes', labelField: 'name' }, showIf: { field: 'type', in: ['CLASS', 'CAMPUS', 'PROGRAM'] } },
    { name: 'toProgramId', label: 'To program', kind: 'relation', nullable: true, relation: { path: 'programs', labelField: 'name' }, showIf: { field: 'type', in: ['PROGRAM'] } },
    { name: 'toSectionId', label: 'To section', kind: 'relation', required: true, relation: { path: 'sections', labelField: 'name', dependsOn: ['toClassId:classId', 'toCampusId:campusId'] } },
    { name: 'effectiveDate', kind: 'date', required: true }, { name: 'reason', kind: 'text' },
  ];
  return (
    <QueryState q={q}>
      {s && (
        <div>
          <PageHeader crumbs={[{ label: 'Students', href: '/students' }, { label: s.registrationNo }]}
            title={<span className="flex items-center gap-3">{s.firstName} {s.lastName} <StatusBadge status={s.status} /></span>}
            description={`${s.registrationNo} · ${enr ? `${enr.class.name} – ${enr.section.name} · Roll ${enr.rollNo ?? '—'} · ${enr.session.name}` : 'Not enrolled in a current session'} · ${s.campus.name}`}
            actions={
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button>Actions <ChevronDown /></Button></DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  {can('students:update') && <DropdownMenuItem onClick={() => setDlg('edit')}><Pencil className="h-4 w-4" /> Edit details</DropdownMenuItem>}
                  {can('students:update') && <DropdownMenuItem onClick={() => setDlg('transfer')}>Transfer section / class / campus</DropdownMenuItem>}
                  {can('students:update') && <DropdownMenuItem onClick={() => setDlg('status')}><UserMinus className="h-4 w-4" /> Change status / withdraw</DropdownMenuItem>}
                  <DropdownMenuSeparator />
                  {can('students:print') && <DropdownMenuItem onClick={() => api.download(`/students/${id}/id-card.pdf`)}><IdCard className="h-4 w-4" /> ID card (PDF)</DropdownMenuItem>}
                  {can('results:read') && <DropdownMenuItem onClick={() => api.download(`/students/${id}/transcript.pdf`)}><FileText className="h-4 w-4" /> Transcript (PDF)</DropdownMenuItem>}
                  {can('certificates:create') && <DropdownMenuItem asChild><Link href={`/certificates?studentId=${id}`}>Issue certificate</Link></DropdownMenuItem>}
                  {can('fees:read') && <DropdownMenuItem asChild><Link href={`/finance/invoices?studentId=${id}`}>Fee challans</Link></DropdownMenuItem>}
                </DropdownMenuContent>
              </DropdownMenu>
            } />
          <CredentialsNotice creds={creds} onDismiss={() => setCreds([])} />
          <div className="mb-6 grid gap-4 md:grid-cols-[auto_1fr]">
            <Photo s={s} canEdit={can('students:update')} onChange={refresh} />
            <div className="grid gap-3 sm:grid-cols-4">
              <Card className="p-4"><p className="text-xs text-muted-foreground">Attendance</p><p className={`text-xl font-bold ${Number(s.attendance?.percent ?? 100) < 75 ? 'text-destructive' : ''}`}>{s.attendance ? `${s.attendance.percent}%` : '—'}</p><p className="text-xs text-muted-foreground">{s.attendance?.workingDays ?? 0} working days</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Outstanding fees</p><p className={`text-xl font-bold ${Number(s.outstandingFees) > 0 ? 'text-destructive' : 'text-success'}`}>{pkr(s.outstandingFees)}</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Latest result</p><p className="text-xl font-bold">{results.data?.[0] ? `${Number(results.data[0].percentage).toFixed(1)}% · ${results.data[0].grade}` : '—'}</p><p className="text-xs text-muted-foreground">{results.data?.[0]?.examination?.name}</p></Card>
              <Card className="p-4"><p className="text-xs text-muted-foreground">Portal login</p><p className="text-sm font-semibold">{s.user ? s.user.username : 'Not created'}</p><p className="text-xs text-muted-foreground">{s.user?.lastLoginAt ? `Last sign-in ${fmtDateTime(s.user.lastLoginAt)}` : ''}</p></Card>
            </div>
          </div>

          <Tabs defaultValue="overview">
            <TabsList className="flex-wrap">
              <TabsTrigger value="overview">Overview</TabsTrigger><TabsTrigger value="guardians">Guardians ({s.guardians.length})</TabsTrigger><TabsTrigger value="academics">Academics</TabsTrigger>
              {can('attendance:read') && <TabsTrigger value="attendance">Attendance</TabsTrigger>}{can('fees:read') && <TabsTrigger value="fees">Fees</TabsTrigger>}<TabsTrigger value="records">Records</TabsTrigger>
            </TabsList>
            <TabsContent value="overview"><Card><CardContent className="p-6"><KeyValue cols={3} items={[
              ['Father', s.fatherName], ['Mother', s.motherName], ['Gender', humanize(s.gender.toLowerCase())], ['Date of birth', fmtDate(s.dateOfBirth)], ['B-Form', s.bFormMasked], ['Blood group', s.bloodGroup],
              ['Religion', s.religion], ['Nationality', s.nationality], ['Phone', s.phone], ['Email', s.email], ['City', s.city], ['Admission date', fmtDate(s.admissionDate)],
              ['Present address', s.presentAddress], ['Permanent address', s.permanentAddress], ['Emergency contact', s.emergencyName ? `${s.emergencyName} (${s.emergencyPhone ?? ''})` : null],
              ['Previous institution', s.previousInstitution], ['Transport', s.needsTransport ? 'Required' : 'No'], ['Hostel', s.needsHostel ? 'Required' : 'No'],
              ['Siblings', s.siblings?.length ? s.siblings.map((x: Profile) => <Link key={x.id} href={`/students/${x.id}`} className="me-2 text-primary underline">{x.firstName} ({x.registrationNo})</Link>) : 'None'],
            ]} /></CardContent></Card></TabsContent>

            <TabsContent value="guardians" className="space-y-3">
              <Can perm="guardians:create"><Button size="sm" onClick={() => setDlg('guardian')}><Plus /> Link guardian</Button></Can>
              <div className="grid gap-3 md:grid-cols-2">{s.guardians.map((g: Profile) => (
                <Card key={g.guardianId}><CardContent className="space-y-1 p-4 text-sm">
                  <div className="flex items-center justify-between"><p className="font-semibold">{g.guardian.fullName} {g.isPrimary && <Badge variant="accent">Primary</Badge>}</p>
                    <Can perm="guardians:delete"><ConfirmButton variant="ghost" size="icon" title="Unlink this guardian?" description="The guardian record is kept; only the link to this student is removed." onConfirm={() => removeGuardian.mutateAsync(g.guardianId)}><Trash2 className="h-4 w-4 text-destructive" /></ConfirmButton></Can></div>
                  <p className="text-muted-foreground">{g.relation} · {g.guardian.occupation ?? '—'}</p><p>{g.guardian.phone} {g.guardian.email && `· ${g.guardian.email}`}</p>
                  <p className="text-xs text-muted-foreground">CNIC {g.guardian.cnicMasked ?? '—'} · {g.guardian.userId ? 'Has portal login' : 'No portal login'}{g.canPickup ? ' · Authorised for pickup' : ''}</p>
                </CardContent></Card>
              ))}</div>
            </TabsContent>

            <TabsContent value="academics" className="space-y-4">
              <Card><CardHeader><CardTitle className="text-base">Enrollment history</CardTitle></CardHeader><CardContent>
                <SimpleTable<any> rows={s.enrollments} columns={[{ key: 'session', header: 'Session', cell: (r: Profile) => r.session.name }, { key: 'class', header: 'Class', cell: (r: Profile) => `${r.class.name} – ${r.section.name}` }, { key: 'program', header: 'Program', cell: (r: Profile) => r.program?.name ?? '—' }, { key: 'campus', header: 'Campus', cell: (r: Profile) => r.campus.name }, { key: 'rollNo', header: 'Roll' }, { key: 'startDate', header: 'From', cell: (r: Profile) => fmtDate(r.startDate) }, { key: 'endDate', header: 'To', cell: (r: Profile) => fmtDate(r.endDate) }, { key: 'status', header: 'Status', cell: (r: Profile) => <StatusBadge status={r.status} /> }]} />
              </CardContent></Card>
              {(s.promotions.length > 0 || s.transfers.length > 0) && <Card><CardHeader><CardTitle className="text-base">Promotions & transfers</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">
                {s.promotions.map((p: Profile) => <p key={p.id}>{fmtDate(p.createdAt)} · {humanize(p.type.toLowerCase())}{p.remarks ? ` – ${p.remarks}` : ''}</p>)}
                {s.transfers.map((t: Profile) => <p key={t.id}>{fmtDate(t.effectiveDate)} · {humanize(t.type.toLowerCase())} transfer{t.reason ? ` – ${t.reason}` : ''}</p>)}
              </CardContent></Card>}
              {can('results:read') && <Card><CardHeader><CardTitle className="text-base">Published results</CardTitle></CardHeader><CardContent>
                <SimpleTable<any> rows={results.data} empty="No published results" columns={[
                  { key: 'exam', header: 'Examination', cell: (r: Profile) => r.examination.name }, { key: 'marks', header: 'Marks', cell: (r: Profile) => `${Number(r.obtainedMarks)} / ${Number(r.totalMarks)}` },
                  { key: 'percentage', header: '%', cell: (r: Profile) => Number(r.percentage).toFixed(2) }, { key: 'grade', header: 'Grade' }, { key: 'gpa', header: 'GPA' }, { key: 'position', header: 'Position' },
                  { key: 'status', header: 'Result', cell: (r: Profile) => <StatusBadge status={r.status} /> },
                  { key: 'card', header: '', cell: (r: Profile) => <Button size="sm" variant="outline" onClick={() => api.download(`/results/${r.id}/card.pdf`)}>Result card</Button> },
                ]} />
              </CardContent></Card>}
            </TabsContent>

            <TabsContent value="attendance">
              {att.data && <div className="space-y-4">
                <div className="flex flex-wrap gap-2">{Object.entries(att.data.counts as Record<string, number>).map(([k, v]) => <Badge key={k} variant="secondary">{humanize(k.toLowerCase())}: {v}</Badge>)}{att.data.isShort && <Badge variant="destructive">Below {att.data.minimumPercent}% minimum</Badge>}</div>
                <ChartCard title="Monthly attendance" data={(att.data.monthly as Profile[]).map((m) => ({ ...m, percent: Number(m.percent) }))} xKey="month" series={[{ key: 'percent', label: 'Present %', format: pct }]} />
              </div>}
            </TabsContent>

            <TabsContent value="fees">
              <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Fee ledger</CardTitle><Can perm="payments:create"><Button size="sm" asChild><Link href={`/finance/payments?studentId=${id}`}>Collect payment</Link></Button></Can></CardHeader><CardContent>
                <SimpleTable<any> rows={ledger.data?.rows} rowKey={(_, i) => String(i)} empty="No fee activity" columns={[{ key: 'date', header: 'Date', cell: (r: Profile) => fmtDate(r.date) }, { key: 'type', header: 'Type', cell: (r: Profile) => humanize(r.type.toLowerCase()) }, { key: 'ref', header: 'Reference' }, { key: 'description', header: 'Description' }, { key: 'debit', header: 'Debit', cell: (r: Profile) => Number(r.debit) ? pkr(r.debit) : '' }, { key: 'credit', header: 'Credit', cell: (r: Profile) => Number(r.credit) ? pkr(r.credit) : '' }, { key: 'balance', header: 'Balance', cell: (r: Profile) => <b>{pkr(r.balance)}</b> }]} />
              </CardContent></Card>
            </TabsContent>

            <TabsContent value="records" className="grid gap-4 lg:grid-cols-3">
              <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Documents</CardTitle><Can perm="students:update"><Button size="sm" variant="outline" onClick={() => setDlg('document')}><Plus /> Upload</Button></Can></CardHeader><CardContent className="space-y-2 text-sm">
                {s.documents.length ? s.documents.map((d: Profile) => <button key={d.id} className="flex w-full items-center justify-between rounded-md border p-2 text-start hover:bg-secondary" onClick={() => openPrivateFile(d.fileId).catch((e) => toast.error(errorMessage(e)))}><span><b>{d.title}</b><br /><span className="text-xs text-muted-foreground">{d.type} · {fmtDate(d.createdAt)}</span></span><FileText className="h-4 w-4" /></button>) : <p className="text-muted-foreground">No documents uploaded.</p>}
              </CardContent></Card>
              <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Medical</CardTitle><Can perm="students:update"><Button size="sm" variant="outline" onClick={() => setDlg('medical')}><Plus /> Add</Button></Can></CardHeader><CardContent className="space-y-2 text-sm">
                {s.medicalRecords.length ? s.medicalRecords.map((m: Profile) => <div key={m.id} className="rounded-md border p-2"><p className="font-medium">{m.condition}</p><p className="text-xs text-muted-foreground">{fmtDate(m.recordDate)}{m.allergies ? ` · Allergies: ${m.allergies}` : ''}</p>{m.notes && <p className="mt-1 text-xs">{m.notes}</p>}</div>) : <p className="text-muted-foreground">No medical records.</p>}
              </CardContent></Card>
              <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Disciplinary</CardTitle><Can perm="students:update"><Button size="sm" variant="outline" onClick={() => setDlg('discipline')}><Plus /> Add</Button></Can></CardHeader><CardContent className="space-y-2 text-sm">
                {s.disciplinary.length ? s.disciplinary.map((d: Profile) => <div key={d.id} className="rounded-md border p-2"><p className="font-medium">{d.category}</p><p className="text-xs text-muted-foreground">{fmtDate(d.incidentDate)}</p><p className="mt-1">{d.description}</p>{d.actionTaken && <p className="text-xs">Action: {d.actionTaken}</p>}</div>) : <p className="text-muted-foreground">No incidents recorded.</p>}
              </CardContent></Card>
            </TabsContent>
          </Tabs>

          <FormDialog open={dlg === 'edit'} onOpenChange={() => setDlg(null)} title="Edit student" fields={[...editFields, { name: 'status', kind: 'select', options: ['ACTIVE', 'SUSPENDED'] }]} initial={{ ...s, bForm: undefined }} columns={3}
            onSubmit={save((b) => api.patch(`/students/${id}`, Object.fromEntries(Object.entries(b).filter(([k, v]) => !(k === 'bForm' && !v)))), 'Student updated')} />
          <FormDialog open={dlg === 'status'} onOpenChange={() => setDlg(null)} title="Change status" fields={statusFields} initial={{ status: s.status }} onSubmit={save((b) => api.post(`/students/${id}/status`, b), 'Status changed')} />
          <FormDialog open={dlg === 'transfer'} onOpenChange={() => setDlg(null)} title="Transfer student" fields={transferFields} initial={{ type: 'SECTION' }} onSubmit={save((b) => api.post(`/students/${id}/transfer`, b), 'Transfer recorded')} />
          <FormDialog open={dlg === 'guardian'} onOpenChange={() => setDlg(null)} title="Link guardian" fields={guardianFields} initial={{ isPrimary: false }} onSubmit={save(async (b) => { const r = await api.post<{ credential: IssuedCredential | null }>(`/students/${id}/guardians`, b); if (r.credential) setCreds([r.credential]); }, 'Guardian linked')} />
          <FormDialog open={dlg === 'medical'} onOpenChange={() => setDlg(null)} title="Medical record" fields={medicalFields} onSubmit={save((b) => api.post(`/students/${id}/medical`, b), 'Saved')} />
          <FormDialog open={dlg === 'discipline'} onOpenChange={() => setDlg(null)} title="Disciplinary record" fields={disciplineFields} onSubmit={save((b) => api.post(`/students/${id}/disciplinary`, b), 'Saved')} />
          <DocumentDialog open={dlg === 'document'} onClose={() => setDlg(null)} studentId={id} onDone={refresh} />
        </div>
      )}
    </QueryState>
  );
}

function DocumentDialog({ open, onClose, studentId, onDone }: { open: boolean; onClose: () => void; studentId: string; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  return (
    <FormDialog open={open} onOpenChange={onClose} title="Upload document" fields={[{ name: 'type', kind: 'select', required: true, options: ['B-Form', 'Birth certificate', 'Previous result', 'School leaving', 'Medical', 'Photo', 'Other'].map((v) => ({ value: v, label: v })) }, { name: 'title', kind: 'text', required: true }]}
      onSubmit={async (b) => {
        if (!file) throw new Error('Choose a file');
        const m = await uploadFile(file, file.name, { folder: 'students', visibility: 'PRIVATE' });
        await api.post(`/students/${studentId}/documents`, { ...b, fileId: m.id });
        toast.success('Document uploaded'); setFile(null); onClose(); onDone();
      }}>
      <input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" aria-label="Document file" />
    </FormDialog>
  );
}
