'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ListOrdered, Pencil, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Dialog, DialogContent, DialogHeader, DialogTitle, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog, type FieldSpec } from '@/components/form';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, pkr } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
const fields: FieldSpec[] = [
  { name: 'title', kind: 'text', required: true, span: 2 }, { name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' } },
  { name: 'sessionId', kind: 'relation', required: true, relation: { path: 'academic-sessions', labelField: 'name' } }, { name: 'programId', kind: 'relation', nullable: true, relation: { path: 'programs', labelField: 'name' } },
  { name: 'classId', kind: 'relation', required: true, relation: { path: 'classes', labelField: 'name', dependsOn: ['programId'] } },
  { name: 'openDate', kind: 'date', required: true }, { name: 'deadline', kind: 'date', required: true }, { name: 'seats', kind: 'number', required: true, min: 1 }, { name: 'applicationFee', kind: 'money', default: '0' },
  { name: 'minAge', label: 'Minimum age (years)', kind: 'number' }, { name: 'maxAge', label: 'Maximum age (years)', kind: 'number' }, { name: 'minPrev', label: 'Minimum previous %', kind: 'number' },
  { name: 'wPrev', label: 'Merit weight: previous result', kind: 'number', default: 60 }, { name: 'wTest', label: 'Merit weight: test', kind: 'number', default: 40 }, { name: 'wInt', label: 'Merit weight: interview', kind: 'number', default: 0 },
  { name: 'requiresTest', kind: 'boolean' }, { name: 'requiresInterview', kind: 'boolean' }, { name: 'isOpen', label: 'Open for applications (shown on website)', kind: 'boolean', default: true },
];
const toBody = (b: Record<string, any>) => {
  const { minAge, maxAge, minPrev, wPrev, wTest, wInt, ...rest } = b;
  const eligibility = Object.fromEntries(Object.entries({ minAgeYears: minAge, maxAgeYears: maxAge, minPreviousPercent: minPrev }).filter(([, v]) => v !== undefined && v !== null));
  return { ...rest, eligibility: Object.keys(eligibility).length ? eligibility : null, meritWeights: { previous: wPrev ?? 0, test: wTest ?? 0, interview: wInt ?? 0 } };
};
const toForm = (c: any) => c && ({ ...c, minAge: c.eligibility?.minAgeYears, maxAge: c.eligibility?.maxAgeYears, minPrev: c.eligibility?.minPreviousPercent, wPrev: c.meritWeights?.previous, wTest: c.meritWeights?.test, wInt: c.meritWeights?.interview });

function MeritLists({ cycle, onClose }: { cycle: any; onClose: () => void }) {
  const qc = useQueryClient();
  const lists = useQuery({ queryKey: ['merit-lists', cycle.id], queryFn: () => api.get<any[]>(`/admissions/cycles/${cycle.id}/merit-lists`) });
  const [open, setOpen] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['merit-list', open], queryFn: () => api.get<any>(`/admissions/merit-lists/${open}`), enabled: !!open });
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent wide>
        <DialogHeader><DialogTitle>Merit lists – {cycle.title}</DialogTitle></DialogHeader>
        <p className="text-sm text-muted-foreground">Generating ranks eligible applicants by the cycle's merit weights. The top {cycle.seats} become shortlisted, the rest go to the waiting list.</p>
        <Can perm="admissions:approve"><div className="flex gap-2">
          <Button loading={busy} onClick={async () => { setBusy(true); try { const r = await api.post<any>(`/admissions/cycles/${cycle.id}/merit-lists`, { title: `Merit list ${fmtDate(new Date())}`, publish: false }); toast.success(`Ranked ${r.ranked}: ${r.selected} selected, ${r.waiting} waiting`); qc.invalidateQueries({ queryKey: ['merit-lists', cycle.id] }); setOpen(r.meritListId); } finally { setBusy(false); } }}><ListOrdered /> Generate merit list</Button>
        </div></Can>
        <div className="flex flex-wrap gap-2">{lists.data?.map((l) => <Button key={l.id} size="sm" variant={open === l.id ? 'default' : 'outline'} onClick={() => setOpen(l.id)}>{l.title} ({l._count.entries})</Button>)}</div>
        {list.data && <div className="max-h-96 overflow-y-auto"><SimpleTable<any> rows={list.data.entries} columns={[{ key: 'rank', header: 'Rank' }, { key: 'app', header: 'Applicant', cell: (e: any) => `${e.application.firstName} ${e.application.lastName} (${e.application.applicationNo})` }, { key: 'score', header: 'Score' }, { key: 'category', header: 'Category', cell: (e: any) => <Badge variant={e.category === 'SELECTED' ? 'success' : 'secondary'}>{e.category.toLowerCase()}</Badge> }, { key: 'status', header: 'Status', cell: (e: any) => <StatusBadge status={e.application.status} /> }]} /></div>}
      </DialogContent>
    </Dialog>
  );
}

export default function Cycles() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admission-cycles'], queryFn: () => api.get<any[]>('/admissions/cycles') });
  const [edit, setEdit] = useState<any | null>(null);
  const [creating, setCreating] = useState(false);
  const [merit, setMerit] = useState<any | null>(null);
  const done = () => { qc.invalidateQueries({ queryKey: ['admission-cycles'] }); setEdit(null); setCreating(false); };
  return (
    <RequirePerm perm="admissions:read">
      <PageHeader title="Admission cycles" description="Each cycle is one intake for a class at a campus. Open cycles appear on the website's admission form." crumbs={[{ label: 'Admissions', href: '/admissions' }, { label: 'Cycles' }]} actions={<Can perm="admissions:create"><Button onClick={() => setCreating(true)}><Plus /> New cycle</Button></Can>} />
      <QueryState q={q}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {q.data?.map((c) => (
            <Card key={c.id}><CardContent className="space-y-2 p-5 text-sm">
              <div className="flex items-start justify-between gap-2"><p className="font-semibold">{c.title}</p>{c.isOpen && new Date(c.deadline) >= new Date(new Date().toDateString()) ? <Badge variant="success">Open</Badge> : <Badge variant="secondary">Closed</Badge>}</div>
              <p className="text-muted-foreground">{fmtDate(c.openDate)} – {fmtDate(c.deadline)} · {c.seats} seats · fee {pkr(c.applicationFee)}</p>
              <p>{c._count.applications} applications{c.requiresTest ? ' · entry test' : ''}{c.requiresInterview ? ' · interview' : ''}</p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="outline" asChild><Link href={`/admissions?cycleId=${c.id}`}>Applications</Link></Button>
                <Button size="sm" variant="outline" onClick={() => setMerit(c)}><ListOrdered /> Merit</Button>
                <Can perm="admissions:update"><Button size="sm" variant="ghost" onClick={() => setEdit(c)}><Pencil /> Edit</Button></Can>
              </div>
              <p className="text-xs text-muted-foreground">Updated {fmtDateTime(c.updatedAt)}</p>
            </CardContent></Card>
          ))}
        </div>
      </QueryState>
      <FormDialog open={creating} onOpenChange={setCreating} title="New admission cycle" fields={fields} columns={3} onSubmit={async (b) => { await api.post('/admissions/cycles', toBody(b)); toast.success('Cycle created'); done(); }} />
      <FormDialog open={!!edit} onOpenChange={() => setEdit(null)} title="Edit admission cycle" fields={fields} columns={3} initial={toForm(edit)} onSubmit={async (b) => { await api.put(`/admissions/cycles/${edit.id}`, toBody(b)); toast.success('Cycle updated'); done(); }} />
      {merit && <MeritLists cycle={merit} onClose={() => setMerit(null)} />}
    </RequirePerm>
  );
}
