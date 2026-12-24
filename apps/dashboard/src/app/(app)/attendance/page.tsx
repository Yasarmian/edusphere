'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, QrCode, Save } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Field, Input, NativeSelect, Switch, cn } from '@edusphere/ui';
import { FormDialog } from '@/components/form';
import { PageHeader, QueryState, RequirePerm } from '@/components/page';
import { ClassSectionPicker } from '@/components/pickers';
import { RelationSelect } from '@/components/form';
import { api } from '@/lib/api';
import { fmtDate, todayPk } from '@/lib/format';

interface SheetRow { id: string; registrationNo: string; firstName: string; lastName: string; status: string | null; rollNo: string | null; remarks: string | null; recordId: string | null; onApprovedLeave?: boolean }
interface Sheet { date: string; sessionId: string | null; holiday: string | null; isWorkingDay: boolean; students: SheetRow[] }

const STATUS: Array<{ v: string; short: string; cls: string }> = [
  { v: 'PRESENT', short: 'P', cls: 'bg-success text-white' }, { v: 'ABSENT', short: 'A', cls: 'bg-destructive text-white' }, { v: 'LATE', short: 'L', cls: 'bg-warning text-white' },
  { v: 'LEAVE', short: 'Lv', cls: 'bg-blue-600 text-white' }, { v: 'EXCUSED', short: 'E', cls: 'bg-slate-500 text-white' }, { v: 'HALF_DAY', short: '½', cls: 'bg-amber-700 text-white' },
];

function Mark() {
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [cs, setCs] = useState({ classId: '', sectionId: sp.get('sectionId') ?? '' });
  const [date, setDate] = useState(todayPk());
  const [scope, setScope] = useState<'DAILY' | 'SUBJECT'>('DAILY');
  const [subjectId, setSubjectId] = useState('');
  const [notify, setNotify] = useState(true);
  const [marks, setMarks] = useState<Record<string, { status: string; remarks?: string }>>({});
  const [qr, setQr] = useState('');
  const [correction, setCorrection] = useState<SheetRow | null>(null);
  const ready = !!cs.sectionId && (scope === 'DAILY' || !!subjectId);
  const params = { sectionId: cs.sectionId, date, scope, subjectId: scope === 'SUBJECT' ? subjectId : undefined };
  const q = useQuery({ queryKey: ['attendance-sheet', params], queryFn: () => api.get<Sheet>('/attendance/sheet', params), enabled: ready });
  useEffect(() => { setMarks(Object.fromEntries((q.data?.students ?? []).map((s) => [s.id, { status: s.status ?? (s.onApprovedLeave ? 'LEAVE' : ''), remarks: s.remarks ?? (s.onApprovedLeave && !s.status ? 'Approved leave' : undefined) }]))); }, [q.data]);
  const rows = q.data?.students ?? [];
  const marked = Object.values(marks).filter((m) => m.status).length;
  const counts = STATUS.map((s) => [s.short, Object.values(marks).filter((m) => m.status === s.v).length] as const);
  const already = rows.some((r) => r.recordId);
  const isPast = date < todayPk();
  const [saving, setSaving] = useState(false);
  const save = async () => {
    const records = rows.filter((r) => marks[r.id]?.status).map((r) => ({ studentId: r.id, status: marks[r.id].status, ...(marks[r.id].remarks ? { remarks: marks[r.id].remarks } : {}) }));
    if (records.length !== rows.length) return toast.error(`${rows.length - records.length} students are not marked yet`);
    setSaving(true);
    try {
      const r = await api.post<{ marked: number; parentsNotified: number }>('/attendance/mark', { ...params, records, notifyParents: notify });
      toast.success(`Saved ${r.marked} records${r.parentsNotified ? `; ${r.parentsNotified} parents notified` : ''}`);
      qc.invalidateQueries({ queryKey: ['attendance-sheet'] });
    } finally { setSaving(false); }
  };
  return (
    <RequirePerm perm="attendance:create">
      <PageHeader title="Mark attendance" description="One sheet per section per day (or per subject). Saving again the same day updates it; past days need an approved correction." crumbs={[{ label: 'Attendance' }, { label: 'Mark' }]} />
      <Card className="mb-4"><CardContent className="flex flex-wrap items-end gap-3 p-4">
        <ClassSectionPicker classId={cs.classId} sectionId={cs.sectionId} onChange={setCs} requireSection />
        <Field label="Date" className="w-40"><Input type="date" value={date} max={todayPk()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Type" className="w-36"><NativeSelect value={scope} onChange={(e) => setScope(e.target.value as 'DAILY')}><option value="DAILY">Daily</option><option value="SUBJECT">Subject-wise</option></NativeSelect></Field>
        {scope === 'SUBJECT' && <Field label="Subject" className="w-44"><RelationSelect key={cs.sectionId} f={{ name: 'subjectId', kind: 'relation', required: true, relation: { path: 'subjects', labelField: 'name', params: cs.sectionId ? { sectionId: cs.sectionId } : {} } }} value={subjectId} onChange={setSubjectId} /></Field>}
        <label className="flex h-9 items-center gap-2 text-sm"><Switch checked={notify} onCheckedChange={setNotify} /> Notify parents of absentees</label>
      </CardContent></Card>
      {!ready ? <p className="text-sm text-muted-foreground">Choose a class and section to load the register.</p> : (
        <QueryState q={q}>
          {q.data && (q.data.holiday || !q.data.isWorkingDay) ? (
            <Card><CardContent className="p-8 text-center"><p className="font-semibold">{q.data.holiday ? `Holiday: ${q.data.holiday}` : 'Not a working day'}</p><p className="text-sm text-muted-foreground">{fmtDate(date, { dateStyle: 'full' })}</p></CardContent></Card>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => setMarks(Object.fromEntries(rows.map((r) => [r.id, { ...marks[r.id], status: r.onApprovedLeave && !r.status ? 'LEAVE' : 'PRESENT' }])))}><CheckCheck /> Mark all present</Button>
                <form className="flex items-center gap-2" onSubmit={async (e) => { e.preventDefault(); if (!qr.trim()) return; try { const r = await api.post<{ name: string }>('/attendance/qr', { qrToken: qr.trim(), sectionId: cs.sectionId }); toast.success(`${r.name} marked present`); qc.invalidateQueries({ queryKey: ['attendance-sheet'] }); } finally { setQr(''); } }}>
                  <div className="relative"><QrCode className="absolute start-2 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="h-9 w-56 ps-8" value={qr} onChange={(e) => setQr(e.target.value)} placeholder="Scan ID card QR (today only)" disabled={date !== todayPk()} /></div>
                </form>
                <span className="ms-auto flex flex-wrap gap-1 text-xs">{counts.map(([k, n]) => <Badge key={k} variant="secondary">{k}: {n}</Badge>)}<Badge variant={marked === rows.length ? 'success' : 'warning'}>{marked}/{rows.length} marked</Badge></span>
              </div>
              {already && isPast && <p className="rounded-md bg-warning/10 p-2 text-sm">This day is already saved. To change a past record use “Correct” on that student — the change needs approval.</p>}
              <div className="overflow-x-auto rounded-lg border bg-card">
                <table className="w-full text-sm">
                  <thead className="border-b bg-muted/40 text-xs text-muted-foreground"><tr><th className="p-2 text-start">Roll</th><th className="p-2 text-start">Student</th><th className="p-2 text-start">Status</th><th className="p-2 text-start">Remarks</th><th /></tr></thead>
                  <tbody>{rows.map((r) => (
                    <tr key={r.id} className="border-b last:border-0">
                      <td className="p-2 tabular-nums">{r.rollNo ?? '—'}</td>
                      <td className="p-2"><p className="font-medium">{r.firstName} {r.lastName}</p><p className="text-xs text-muted-foreground">{r.registrationNo}{r.onApprovedLeave && <Badge variant="secondary" className="ms-2">on approved leave</Badge>}</p></td>
                      <td className="p-2"><div className="flex flex-wrap gap-1" role="radiogroup" aria-label={`Status for ${r.firstName}`}>{STATUS.map((s) => (
                        <button key={s.v} role="radio" aria-checked={marks[r.id]?.status === s.v} title={s.v.replace('_', ' ').toLowerCase()} disabled={already && isPast}
                          onClick={() => setMarks({ ...marks, [r.id]: { ...marks[r.id], status: s.v } })}
                          className={cn('h-8 min-w-8 rounded-md border px-2 text-xs font-semibold disabled:opacity-60', marks[r.id]?.status === s.v ? s.cls : 'hover:bg-secondary')}>{s.short}</button>
                      ))}</div></td>
                      <td className="p-2"><Input className="h-8" value={marks[r.id]?.remarks ?? ''} disabled={already && isPast} onChange={(e) => setMarks({ ...marks, [r.id]: { ...marks[r.id], remarks: e.target.value } })} /></td>
                      <td className="p-2">{r.recordId && isPast && <Button size="sm" variant="ghost" onClick={() => setCorrection(r)}>Correct</Button>}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              {!(already && isPast) && <Button onClick={save} loading={saving} disabled={!rows.length}><Save /> Save attendance</Button>}
            </div>
          )}
        </QueryState>
      )}
      <FormDialog open={!!correction} onOpenChange={() => setCorrection(null)} title={`Request correction – ${correction?.firstName ?? ''}`}
        fields={[{ name: 'requestedStatus', label: 'Correct status', kind: 'select', required: true, options: STATUS.map((s) => s.v) }, { name: 'reason', kind: 'textarea', required: true }]}
        onSubmit={async (b) => { await api.post('/attendance/corrections', { ...b, studentAttendanceId: correction!.recordId }); toast.success('Correction requested — awaiting approval'); setCorrection(null); }} />
    </RequirePerm>
  );
}

export default function Page() { return <Suspense><Mark /></Suspense>; }
