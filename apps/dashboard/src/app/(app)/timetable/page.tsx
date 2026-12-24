'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Wand2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Dialog, DialogContent, DialogHeader, DialogTitle, Field, NativeSelect, StatusBadge, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { RelationSelect } from '@/components/form';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';
import { TimetableGrid } from './grid';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Conflict { code: string; message: string; sectionName?: string; subjectName?: string; teacherName?: string }

function Generate({ onClose }: { onClose: () => void }) {
  const { campusId: c0, sessionId, me } = useSession();
  const qc = useQueryClient();
  const [campusId, setCampusId] = useState(c0 || me.campuses[0]?.id || '');
  const sections = useQuery({ queryKey: ['options', 'sections', campusId], queryFn: () => api.paged<any>('/sections', { campusId, pageSize: 200 }), enabled: !!campusId });
  const [picked, setPicked] = useState<string[]>([]);
  const [dryRun, setDryRun] = useState(true);
  const [result, setResult] = useState<{ ok: boolean; saved: boolean; conflicts?: Conflict[]; stats?: Record<string, number> } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true); setResult(null);
    try {
      const r = await api.post<any>('/timetables/generate', { campusId, sessionId, sectionIds: picked.length ? picked : undefined, dryRun });
      setResult(r);
      if (r.saved) { toast.success(`Generated ${r.timetableIds.length} draft timetables`); qc.invalidateQueries({ queryKey: ['timetables'] }); }
      else if (r.ok) toast.success('A valid timetable exists for these constraints. Untick “check only” to save it.');
      else toast.error('No valid timetable — see the conflicts below. Nothing was saved.');
    } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent wide>
        <DialogHeader><DialogTitle>Generate timetables</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">The solver places every curriculum period without teacher, room or section clashes and respects teacher availability. If it cannot, it reports why and saves nothing. Published timetables of other sections are treated as fixed.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Campus"><RelationSelect f={{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' } }} value={campusId} onChange={(v) => { setCampusId(v); setPicked([]); }} /></Field>
          <label className="flex items-end gap-2 pb-2 text-sm"><Switch checked={dryRun} onCheckedChange={setDryRun} /> Check only (don't save)</label>
        </div>
        <div className="max-h-48 overflow-y-auto rounded border p-2 text-sm">
          <p className="mb-1 text-xs text-muted-foreground">Sections (none ticked = all sections of the campus)</p>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">{sections.data?.data.map((s) => <label key={s.id} className="flex items-center gap-2"><input type="checkbox" checked={picked.includes(s.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, s.id] : picked.filter((x) => x !== s.id))} />{s.class?.name} {s.name}</label>)}</div>
        </div>
        <Button onClick={run} loading={busy}><Wand2 /> {dryRun ? 'Check feasibility' : 'Generate & save drafts'}</Button>
        {result && (
          <div className="space-y-2">
            <p className="text-sm">{result.ok ? <Badge variant="success">Feasible</Badge> : <Badge variant="destructive">Not feasible</Badge>} {result.stats && <span className="text-xs text-muted-foreground">{Object.entries(result.stats).map(([k, v]) => `${k}: ${v}`).join(' · ')}</span>}</p>
            {!!result.conflicts?.length && <div className="max-h-64 overflow-y-auto"><SimpleTable<any> rows={result.conflicts} rowKey={(_, i) => String(i)} columns={[{ key: 'code', header: 'Problem', cell: (c) => c.code.replace(/_/g, ' ').toLowerCase() }, { key: 'message', header: 'Details' }]} /></div>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Views() {
  const { sessionId } = useSession();
  const [kind, setKind] = useState<'teacher' | 'room'>('teacher');
  const [id, setId] = useState('');
  const teachers = useQuery({ queryKey: ['workload', sessionId], queryFn: () => api.get<Array<{ teacherId: string; name: string }>>('/teachers/workload', { sessionId }), enabled: kind === 'teacher' });
  const view = useQuery({ queryKey: ['tt-view', kind, id, sessionId], queryFn: () => api.get<any[]>(`/timetables/view/${kind}/${id}`, { sessionId }), enabled: !!id });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="View by" className="w-36"><NativeSelect value={kind} onChange={(e) => { setKind(e.target.value as 'teacher'); setId(''); }}><option value="teacher">Teacher</option><option value="room">Room</option></NativeSelect></Field>
        <Field label={kind === 'teacher' ? 'Teacher' : 'Room'} className="w-64">
          {kind === 'teacher' ? <NativeSelect value={id} onChange={(e) => setId(e.target.value)}><option value="">Select…</option>{teachers.data?.map((t) => <option key={t.teacherId} value={t.teacherId}>{t.name}</option>)}</NativeSelect>
            : <RelationSelect f={{ name: 'classroomId', kind: 'relation', required: true, relation: { path: 'classrooms', labelField: 'name' } }} value={id} onChange={setId} />}
        </Field>
      </div>
      {id && <QueryState q={view}>{view.data && <TimetableGrid slots={view.data.map((s) => ({ ...s, label: s.subjectName, sub: `${s.section}${kind === 'teacher' ? ` · ${s.room ?? ''}` : ` · ${s.teacherName ?? ''}`}`, warn: s.isSubstitute }))} />}</QueryState>}
    </div>
  );
}

export default function Timetables() {
  const { sessionId, campusId } = useSession();
  const [gen, setGen] = useState(false);
  const q = useQuery({ queryKey: ['timetables', sessionId, campusId], queryFn: () => api.get<any[]>('/timetables', { sessionId, campusId: campusId || undefined }), enabled: !!sessionId });
  return (
    <RequirePerm perm="timetable:read">
      <PageHeader title="Timetables" description="Generated timetables start as drafts. Review and adjust them, then publish." crumbs={[{ label: 'Timetable' }]} actions={<Can perm="timetable:create"><Button onClick={() => setGen(true)}><Wand2 /> Generate</Button></Can>} />
      <Tabs defaultValue="sections">
        <TabsList><TabsTrigger value="sections">Section timetables</TabsTrigger><TabsTrigger value="views">Teacher & room views</TabsTrigger></TabsList>
        <TabsContent value="sections">
          <QueryState q={q}>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {q.data?.map((t) => (
                <Link key={t.id} href={`/timetable/${t.id}`}><Card className="h-full transition hover:shadow-md"><CardContent className="space-y-1 p-4">
                  <div className="flex items-center justify-between"><p className="font-semibold">{t.section.class?.name} {t.section.name}</p><StatusBadge status={t.status} /></div>
                  <p className="text-xs text-muted-foreground">{t.name} · {t.generatedBy === 'AUTO' ? 'generated' : 'manual'} · {fmtDateTime(t.updatedAt)}</p>
                </CardContent></Card></Link>
              ))}
              {q.data?.length === 0 && <p className="text-sm text-muted-foreground">No timetables for this session yet. Use Generate.</p>}
            </div>
          </QueryState>
        </TabsContent>
        <TabsContent value="views"><Views /></TabsContent>
      </Tabs>
      {gen && <Generate onClose={() => setGen(false)} />}
    </RequirePerm>
  );
}
