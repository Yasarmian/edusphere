'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileUp, Lock, Save, Send } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Checkbox, Field, Input, NativeSelect, StatusBadge } from '@edusphere/ui';
import { FormDialog } from '@/components/form';
import { ConfirmButton, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface SheetRow { id: string; firstName: string; lastName: string; registrationNo: string; rollNo: string | null; markId: string | null; obtained: string | null; isAbsent: boolean; status: string | null }

function Marks() {
  const sp = useSearchParams();
  const { sessionId, campusId, me, can } = useSession();
  const qc = useQueryClient();
  const [examId, setExamId] = useState(sp.get('examinationId') ?? '');
  const [paperId, setPaperId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [component, setComponent] = useState<'THEORY' | 'PRACTICAL'>('THEORY');
  const exams = useQuery({ queryKey: ['examinations', sessionId, campusId, 'MARKS_ENTRY+'], queryFn: () => api.get<any[]>('/examinations', { sessionId, campusId: campusId || undefined }) });
  const exam = useQuery({ queryKey: ['exam', examId], queryFn: () => api.get<any>(`/examinations/${examId}`), enabled: !!examId });
  // teachers only see the papers and sections they are assigned to
  const mine = useQuery({ queryKey: ['dashboard', 'teacher'], queryFn: () => api.get<{ classes: Array<{ sectionId: string; subjectId: string | null; isClassTeacher: boolean }> }>('/dashboard/teacher'), enabled: !!me.teacherId && me.dataScope === 'OWN_CLASSES' });
  const paper = exam.data?.schedules.find((s: any) => s.id === paperId);
  const sections = useQuery({ queryKey: ['options', 'sections', paper?.classId, exam.data?.campusId], queryFn: () => api.paged<any>('/sections', { classId: paper.classId, campusId: exam.data.campusId, pageSize: 50 }), enabled: !!paper });
  const allowedSections = useMemo(() => {
    const all = sections.data?.data ?? [];
    if (!mine.data) return all;
    return all.filter((s) => mine.data!.classes.some((c) => c.sectionId === s.id && (c.subjectId === paper?.subjectId || c.isClassTeacher)));
  }, [sections.data, mine.data, paper]);
  const papers = (exam.data?.schedules ?? []).filter((s: any) => !mine.data || mine.data.classes.some((c) => c.subjectId === s.subjectId || c.isClassTeacher));
  const sheetParams = { examScheduleId: paperId, sectionId, component };
  const sheet = useQuery({ queryKey: ['marks-sheet', sheetParams], queryFn: () => api.get<{ paper: any; locked: boolean; students: SheetRow[] }>('/marks/sheet', sheetParams), enabled: !!paperId && !!sectionId });
  const [vals, setVals] = useState<Record<string, { obtained: string; absent: boolean }>>({});
  useEffect(() => setVals(Object.fromEntries((sheet.data?.students ?? []).map((s) => [s.id, { obtained: s.obtained != null ? String(Number(s.obtained)) : '', absent: s.isAbsent }]))), [sheet.data]);
  const [busy, setBusy] = useState(false);
  const [correction, setCorrection] = useState<SheetRow | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const total = Number(sheet.data?.paper.totalMarks ?? 0);
  const rows = sheet.data?.students ?? [];
  const locked = !!sheet.data?.locked || rows.some((r) => r.status === 'VERIFIED');
  const open = exam.data?.status === 'MARKS_ENTRY';
  const invalid = rows.filter((r) => { const v = vals[r.id]; return v && !v.absent && v.obtained !== '' && (Number.isNaN(Number(v.obtained)) || Number(v.obtained) < 0 || Number(v.obtained) > total); });
  const refresh = () => qc.invalidateQueries({ queryKey: ['marks-sheet'] });
  const save = async (submit: boolean) => {
    const entries = rows.filter((r) => vals[r.id]?.absent || vals[r.id]?.obtained !== '').map((r) => ({ studentId: r.id, isAbsent: vals[r.id].absent, obtained: vals[r.id].absent ? null : vals[r.id].obtained }));
    if (invalid.length) return toast.error(`${invalid.length} value(s) are out of range 0–${total}`);
    if (!entries.length) return toast.error('Enter at least one mark');
    if (submit && entries.length < rows.length) return toast.error(`${rows.length - entries.length} students have no marks; mark them absent or enter marks before submitting`);
    setBusy(true);
    try { const r = await api.post<{ changed: number }>('/marks', { ...sheetParams, entries, submit }); toast.success(submit ? 'Marks submitted for verification' : `Saved (${r.changed} changed)`); refresh(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const importFile = async (f: File) => {
    const fd = new FormData(); fd.append('file', f, f.name);
    try { const r = await api.post<{ changed: number }>(`/marks/import?examScheduleId=${paperId}&sectionId=${sectionId}&component=${component}`, fd); toast.success(`Imported; ${r.changed} marks changed`); refresh(); } catch (e) { toast.error(errorMessage(e)); }
  };
  const counts = { entered: rows.filter((r) => vals[r.id]?.obtained !== '' || vals[r.id]?.absent).length, absent: rows.filter((r) => vals[r.id]?.absent).length };
  return (
    <RequirePerm perm="results:read">
      <PageHeader title="Marks entry" description="Teachers can enter marks only for their assigned subjects while the exam is in Marks entry. Every change after the first save is kept in mark history." crumbs={[{ label: 'Examinations', href: '/exams' }, { label: 'Marks entry' }]} />
      <Card className="mb-4"><CardContent className="flex flex-wrap items-end gap-3 p-4">
        <Field label="Examination" className="w-72"><NativeSelect value={examId} onChange={(e) => { setExamId(e.target.value); setPaperId(''); setSectionId(''); }}><option value="">Select…</option>{exams.data?.filter((e) => ['MARKS_ENTRY', 'VERIFIED', 'APPROVED', 'PUBLISHED'].includes(e.status)).map((e) => <option key={e.id} value={e.id}>{e.name} ({e.status.replace('_', ' ').toLowerCase()})</option>)}</NativeSelect></Field>
        <Field label="Paper" className="w-72"><NativeSelect value={paperId} onChange={(e) => { setPaperId(e.target.value); setSectionId(''); }} disabled={!examId}><option value="">Select…</option>{papers.map((s: any) => <option key={s.id} value={s.id}>{s.className} – {s.subjectName} ({fmtDate(s.examDate, { day: 'numeric', month: 'short' })})</option>)}</NativeSelect></Field>
        <Field label="Section" className="w-36"><NativeSelect value={sectionId} onChange={(e) => setSectionId(e.target.value)} disabled={!paper}><option value="">Select…</option>{allowedSections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</NativeSelect></Field>
        {paper && Number(paper.practicalMarks) > 0 && <Field label="Component" className="w-36"><NativeSelect value={component} onChange={(e) => setComponent(e.target.value as 'THEORY')}><option value="THEORY">Theory</option><option value="PRACTICAL">Practical</option></NativeSelect></Field>}
      </CardContent></Card>
      {paperId && sectionId && (
        <QueryState q={sheet}>
          {sheet.data && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <Badge variant="secondary">Max {total}</Badge><Badge variant="secondary">Pass {Number(sheet.data.paper.passMarks)}</Badge><Badge variant={counts.entered === rows.length ? 'success' : 'warning'}>{counts.entered}/{rows.length} entered</Badge><Badge variant="secondary">{counts.absent} absent</Badge>
                {locked && <Badge variant="accent"><Lock className="me-1 h-3 w-3" /> Verified & locked</Badge>}
                {!open && <Badge variant="secondary">Entry closed – exam is {exam.data?.status.toLowerCase().replace('_', ' ')}</Badge>}
                <span className="ms-auto flex gap-2">
                  {open && !locked && can('results:import') && <><input ref={fileRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && importFile(e.target.files[0])} /><Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} title="Columns: registrationNo, obtained (A = absent)"><FileUp /> Import</Button></>}
                  {open && !locked && can('results:approve') && <ConfirmButton size="sm" title="Verify and lock these marks?" description="All students must have marks. After verification, changes need a correction with a reason." onConfirm={async () => { await api.post('/marks/verify', { examScheduleId: paperId, sectionId }); toast.success('Marks verified and locked'); refresh(); }}><CheckCircle2 /> Verify & lock</ConfirmButton>}
                </span>
              </div>
              <div className="overflow-x-auto rounded-lg border bg-card"><table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground"><tr><th className="p-2 text-start">Roll</th><th className="p-2 text-start">Student</th><th className="w-32 p-2 text-start">Marks / {total}</th><th className="p-2 text-start">Absent</th><th className="p-2 text-start">Status</th><th /></tr></thead>
                <tbody>{rows.map((r, i) => {
                  const v = vals[r.id] ?? { obtained: '', absent: false };
                  const bad = invalid.includes(r);
                  return (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="p-2 tabular-nums">{r.rollNo}</td><td className="p-2"><p className="font-medium">{r.firstName} {r.lastName}</p><p className="text-xs text-muted-foreground">{r.registrationNo}</p></td>
                      <td className="p-2"><Input className={`h-8 ${bad ? 'border-destructive' : ''}`} inputMode="decimal" value={v.absent ? '' : v.obtained} disabled={v.absent || locked || !open} aria-label={`Marks for ${r.firstName}`} data-row={i}
                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); (document.querySelector(`[data-row="${i + 1}"]`) as HTMLInputElement | null)?.focus(); } if (e.key === 'ArrowUp') (document.querySelector(`[data-row="${i - 1}"]`) as HTMLInputElement | null)?.focus(); }}
                        onChange={(e) => setVals({ ...vals, [r.id]: { ...v, obtained: e.target.value } })} /></td>
                      <td className="p-2"><Checkbox checked={v.absent} disabled={locked || !open} onCheckedChange={(c) => setVals({ ...vals, [r.id]: { obtained: '', absent: !!c } })} aria-label="Absent" /></td>
                      <td className="p-2">{r.status && <StatusBadge status={r.status} />}</td>
                      <td className="p-2">{r.markId && r.status === 'VERIFIED' && can('results:approve') && exam.data?.status !== 'PUBLISHED' && <Button size="sm" variant="ghost" onClick={() => setCorrection(r)}>Correct</Button>}</td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
              {open && !locked && <div className="flex gap-2"><Button variant="outline" onClick={() => save(false)} loading={busy}><Save /> Save draft</Button><Button onClick={() => save(true)} loading={busy}><Send /> Submit for verification</Button></div>}
            </div>
          )}
        </QueryState>
      )}
      <FormDialog open={!!correction} onOpenChange={() => setCorrection(null)} title={`Correct marks – ${correction?.firstName ?? ''} ${correction?.lastName ?? ''}`}
        fields={[{ name: 'obtained', kind: 'number', nullable: true, hint: `0 – ${total}; leave empty if absent` }, { name: 'isAbsent', kind: 'boolean' }, { name: 'reason', kind: 'textarea', required: true }]}
        initial={correction ? { obtained: correction.obtained, isAbsent: correction.isAbsent } : null}
        onSubmit={async (b) => { await api.put(`/marks/${correction!.markId}/correction`, { ...b, obtained: b.obtained == null ? null : String(b.obtained) }); toast.success('Correction saved; recompute results to apply it'); setCorrection(null); refresh(); }} />
    </RequirePerm>
  );
}

export default function Page() { return <Suspense><Marks /></Suspense>; }
