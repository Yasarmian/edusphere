'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Field, NativeSelect } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { RelationSelect } from '@/components/form';
import { ConfirmButton, PageHeader, RequirePerm } from '@/components/page';
import { ClassSectionPicker, type StudentLite } from '@/components/pickers';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';

type Action = 'PROMOTE' | 'DEMOTE' | 'RETAIN' | 'GRADUATE';

export default function Promotions() {
  const { me } = useSession();
  const current = me.sessions.find((s) => s.isCurrent)?.id ?? '';
  const [fromSessionId, setFrom] = useState(me.sessions.find((s) => !s.isCurrent)?.id ?? current);
  const [toSessionId, setTo] = useState(current);
  const [src, setSrc] = useState({ classId: '', sectionId: '' });
  const [dst, setDst] = useState({ classId: '', sectionId: '' });
  const [actions, setActions] = useState<Record<string, Action>>({});
  const [result, setResult] = useState<Record<string, { ok: boolean; message?: string }>>({});
  const students = useQuery({
    queryKey: ['promotion-students', fromSessionId, src.sectionId],
    queryFn: () => api.paged<StudentLite>('/students', { sessionId: fromSessionId, sectionId: src.sectionId, status: 'ACTIVE', pageSize: 200, sort: 'firstName', order: 'asc' }),
    enabled: !!src.sectionId && !!fromSessionId,
  });
  useEffect(() => { setActions(Object.fromEntries((students.data?.data ?? []).map((s) => [s.id, 'PROMOTE' as Action]))); setResult({}); }, [students.data]);
  const rows = students.data?.data ?? [];
  const submit = async () => {
    const items = rows.map((s) => ({ studentId: s.id, action: actions[s.id], ...(['PROMOTE', 'DEMOTE'].includes(actions[s.id]) ? { toClassId: dst.classId, toSectionId: dst.sectionId } : {}) }));
    if (items.some((i) => ['PROMOTE', 'DEMOTE'].includes(i.action)) && !dst.sectionId) { toast.error('Choose the target class and section'); return; }
    const r = await api.post<{ succeeded: number; processed: number; results: Array<{ studentId: string; ok: boolean; message?: string }> }>('/students/promotions', { fromSessionId, toSessionId, items });
    setResult(Object.fromEntries(r.results.map((x) => [x.studentId, x])));
    toast[r.succeeded === r.processed ? 'success' : 'warning'](`${r.succeeded} of ${r.processed} processed successfully`);
  };
  const counts = Object.values(actions).reduce<Record<string, number>>((a, v) => ({ ...a, [v]: (a[v] ?? 0) + 1 }), {});
  return (
    <RequirePerm perm="students:update">
      <PageHeader title="Promotions" description="Move a whole section to the next session. History is kept: the old enrollment is closed and a new one is created. Each student is processed in its own transaction." crumbs={[{ label: 'Students', href: '/students' }, { label: 'Promotions' }]} />
      <Card className="mb-4"><CardContent className="flex flex-wrap items-end gap-3 p-4">
        <Field label="From session" className="w-40"><RelationSelect f={{ name: 'fromSessionId', kind: 'relation', required: true, relation: { path: 'academic-sessions', labelField: 'name' } }} value={fromSessionId} onChange={setFrom} /></Field>
        <ClassSectionPicker classId={src.classId} sectionId={src.sectionId} onChange={setSrc} requireSection />
        <span className="pb-2 text-muted-foreground">→</span>
        <Field label="To session" className="w-40"><RelationSelect f={{ name: 'toSessionId', kind: 'relation', required: true, relation: { path: 'academic-sessions', labelField: 'name' } }} value={toSessionId} onChange={setTo} /></Field>
        <ClassSectionPicker classId={dst.classId} sectionId={dst.sectionId} onChange={setDst} requireSection />
      </CardContent></Card>
      {src.sectionId && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">Set all to:</span>
            {(['PROMOTE', 'RETAIN', 'GRADUATE'] as Action[]).map((a) => <Button key={a} size="sm" variant="outline" onClick={() => setActions(Object.fromEntries(rows.map((s) => [s.id, a])))}>{a[0] + a.slice(1).toLowerCase()}</Button>)}
            <span className="ms-auto text-sm">{Object.entries(counts).map(([k, v]) => <Badge key={k} variant="secondary" className="ms-1">{k.toLowerCase()}: {v}</Badge>)}</span>
            <ConfirmButton variant="default" size="default" disabled={!rows.length || fromSessionId === toSessionId} title={`Process ${rows.length} students?`} description="Promoted students get a new enrollment in the target session; graduated students are closed. This is recorded in each student's history." confirmLabel="Process" onConfirm={submit}>Process promotions</ConfirmButton>
          </div>
          <SimpleTable<any> rows={rows} empty={students.isLoading ? 'Loading…' : 'No active students in this section for the chosen session'} columns={[
            { key: 'registrationNo', header: 'Reg. no.' }, { key: 'name', header: 'Student', cell: (s) => `${s.firstName} ${s.lastName}` },
            { key: 'action', header: 'Action', cell: (s) => <NativeSelect className="h-8 w-36" value={actions[s.id] ?? 'PROMOTE'} onChange={(e) => setActions({ ...actions, [s.id]: e.target.value as Action })}>{['PROMOTE', 'DEMOTE', 'RETAIN', 'GRADUATE'].map((a) => <option key={a} value={a}>{a[0] + a.slice(1).toLowerCase()}</option>)}</NativeSelect> },
            { key: 'result', header: 'Result', cell: (s) => result[s.id] ? (result[s.id].ok ? <Badge variant="success">Done</Badge> : <Badge variant="destructive" title={result[s.id].message}>{result[s.id].message}</Badge>) : null },
          ]} />
        </div>
      )}
    </RequirePerm>
  );
}
