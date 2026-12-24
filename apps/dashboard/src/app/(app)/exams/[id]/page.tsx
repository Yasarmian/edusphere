'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Calculator, FileText, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, NativeSelect, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from '@edusphere/ui';
import { ChartCard, pct } from '@/components/charts';
import { SimpleTable } from '@/components/data-table';
import { FormDialog, type FieldSpec } from '@/components/form';
import { Can, ConfirmButton, KeyValue, PageHeader, QueryState, useAction } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, humanize } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FLOW = ['DRAFT', 'SCHEDULED', 'ONGOING', 'MARKS_ENTRY', 'VERIFIED', 'APPROVED', 'PUBLISHED'];
const scheduleFields: FieldSpec[] = [
  { name: 'classId', kind: 'relation', required: true, relation: { path: 'classes', labelField: 'name' } },
  { name: 'subjectId', kind: 'relation', required: true, relation: { path: 'subjects', labelField: 'name' } },
  { name: 'examDate', kind: 'date', required: true }, { name: 'startTime', kind: 'time', required: true, default: '09:00' }, { name: 'endTime', kind: 'time', required: true, default: '12:00' },
  { name: 'classroomId', label: 'Room', kind: 'relation', nullable: true, relation: { path: 'classrooms', labelField: 'name' } },
  { name: 'totalMarks', kind: 'number', required: true, default: '100' }, { name: 'passMarks', kind: 'number', required: true, default: '33' },
  { name: 'practicalMarks', label: 'of which practical', kind: 'number', default: '0' }, { name: 'creditHours', kind: 'number', default: '0', hint: 'For GPA/CGPA weighting (college programs)' },
];

function Results({ exam }: { exam: any }) {
  const [sectionId, setSectionId] = useState('');
  const q = useQuery({ queryKey: ['exam-results', exam.id, sectionId], queryFn: () => api.get<any[]>(`/examinations/${exam.id}/results`, { sectionId: sectionId || undefined }) });
  const summary = useQuery({ queryKey: ['exam-summary', exam.id], queryFn: () => api.get<any>(`/examinations/${exam.id}/summary`) });
  const s = summary.data;
  return (
    <div className="space-y-4">
      {s && s.students > 0 && <>
        <div className="grid gap-3 sm:grid-cols-4">
          <Card className="p-4"><p className="text-xs text-muted-foreground">Students</p><p className="text-2xl font-bold">{s.students}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Passed</p><p className="text-2xl font-bold text-success">{s.passed}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Failed / supplementary</p><p className="text-2xl font-bold text-destructive">{s.failed}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Pass ratio</p><p className="text-2xl font-bold">{s.passRatio}%</p></Card>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard title="Grade distribution" data={Object.entries(s.gradeDistribution).map(([grade, count]) => ({ grade, count }))} xKey="grade" series={[{ key: 'count', label: 'Students' }]} />
          <ChartCard title="Subject averages" data={s.subjects.map((x: any) => ({ ...x, average: Number(x.average) }))} xKey="subject" horizontal height={Math.max(220, s.subjects.length * 26)} series={[{ key: 'average', label: 'Average %', format: pct }]} />
        </div>
      </>}
      <div className="flex items-center gap-2">
        <NativeSelect className="w-56" value={sectionId} onChange={(e) => setSectionId(e.target.value)} aria-label="Section"><option value="">All sections</option>{[...new Map(exam.schedules.map((x: any) => [x.classId, x.className])).entries()].map(([cid, cname]) => <SectionOptions key={cid as string} classId={cid as string} className={cname as string} campusId={exam.campusId} />)}</NativeSelect>
      </div>
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="No results computed yet" columns={[
          { key: 'position', header: 'Pos.' }, { key: 'student', header: 'Student', cell: (r) => `${r.student.firstName} ${r.student.lastName} (${r.student.registrationNo})` },
          { key: 'marks', header: 'Marks', cell: (r) => `${Number(r.obtainedMarks)} / ${Number(r.totalMarks)}` }, { key: 'percentage', header: '%', cell: (r) => Number(r.percentage).toFixed(2) },
          { key: 'grade', header: 'Grade' }, { key: 'gpa', header: 'GPA' }, { key: 'status', header: 'Result', cell: (r) => <StatusBadge status={r.status} /> },
          { key: 'card', header: '', cell: (r) => <Button size="sm" variant="ghost" onClick={() => api.download(`/results/${r.id}/card.pdf`)}><FileText /> Card</Button> },
        ]} />
      </QueryState>
    </div>
  );
}

function SectionOptions({ classId, className, campusId }: { classId: string; className: string; campusId: string }) {
  const q = useQuery({ queryKey: ['options', 'sections', classId, campusId], queryFn: () => api.paged<any>('/sections', { classId, campusId, pageSize: 50 }) });
  return <>{q.data?.data.map((s) => <option key={s.id} value={s.id}>{className} {s.name}</option>)}</>;
}

export default function ExamDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['exam', id], queryFn: () => api.get<any>(`/examinations/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['exam', id] }); qc.invalidateQueries({ queryKey: ['exam-results', id] }); qc.invalidateQueries({ queryKey: ['exam-summary', id] }); };
  const [adding, setAdding] = useState(false);
  const setStatus = useAction((status: string) => api.post(`/examinations/${id}/status`, { status }), { success: 'Status updated', onSuccess: refresh });
  const removePaper = useAction((sid: string) => api.del(`/exam-schedules/${sid}`), { success: 'Paper removed', onSuccess: refresh });
  const e = q.data;
  const idx = e ? FLOW.indexOf(e.status) : -1;
  const next = idx >= 0 && idx < FLOW.length - 2 ? FLOW[idx + 1] : null;
  const prev = idx > 0 && e?.status !== 'PUBLISHED' ? FLOW[idx - 1] : null;
  return (
    <QueryState q={q}>
      {e && (
        <div>
          <PageHeader crumbs={[{ label: 'Examinations', href: '/exams' }, { label: e.name }]} title={<span className="flex items-center gap-3">{e.name} <StatusBadge status={e.status} /></span>}
            description={`${humanize(e.category.toLowerCase())} · ${fmtDate(e.startDate)} – ${fmtDate(e.endDate)} · ${e.gradingScale.name}`}
            actions={<>
              <Button variant="outline" onClick={() => api.download(`/examinations/${id}/date-sheet.pdf`)}><FileText /> Date sheet</Button>
              <Can perm="exams:print"><Button variant="outline" onClick={() => api.download(`/examinations/${id}/roll-slips.pdf`)}><FileText /> Roll-number slips</Button></Can>
              {e.status === 'MARKS_ENTRY' && <Button asChild><Link href={`/exams/marks?examinationId=${id}`}>Enter marks</Link></Button>}
            </>} />
          <Card className="mb-4"><CardContent className="flex flex-wrap items-center gap-2 p-4">
            {FLOW.map((s, i) => <span key={s} className="flex items-center gap-1 text-xs">{i > 0 && <ArrowRight className="h-3 w-3 text-muted-foreground" />}<Badge variant={i < idx ? 'success' : i === idx ? 'default' : 'secondary'}>{humanize(s.toLowerCase())}</Badge></span>)}
            <div className="ms-auto flex flex-wrap gap-2">
              {prev && can('exams:update') && <ConfirmButton title={`Move back to ${humanize(prev.toLowerCase())}?`} onConfirm={() => setStatus.mutateAsync(prev)}><Undo2 /> Back</ConfirmButton>}
              {['MARKS_ENTRY', 'VERIFIED'].includes(e.status) && <Can perm="results:update"><ConfirmButton title="Compute results?" description="Totals, percentages, grades, GPA and positions are recalculated from the entered marks. Results stay private." onConfirm={async () => { const r = await api.post<any>(`/examinations/${id}/results/compute`); toast.success(`Computed ${r.computed}: ${r.passed} pass, ${r.failed} fail, ${r.supplementary} supplementary`); refresh(); }}><Calculator /> Compute results</ConfirmButton></Can>}
              {next && can('exams:update') && <ConfirmButton variant="default" title={`Move to ${humanize(next.toLowerCase())}?`} description={next === 'VERIFIED' ? 'All marks must be verified first.' : next === 'APPROVED' ? 'Results must be computed first.' : undefined} onConfirm={() => setStatus.mutateAsync(next)}>{humanize(next.toLowerCase())} <ArrowRight /></ConfirmButton>}
              {e.status === 'APPROVED' && <Can perm="results:publish"><ConfirmButton variant="default" title="Publish results?" description="Students and parents can see results and download cards. They are notified." onConfirm={async () => { const r = await api.post<any>(`/examinations/${id}/results/publish`, {}); toast.success(`Published; ${r.notifiedStudents} students notified`); refresh(); }}><Send /> Publish results</ConfirmButton></Can>}
              {e.status === 'PUBLISHED' && <Can perm="results:publish"><ConfirmButton title="Unpublish results?" reason="Reason (recorded)" description="Results become private again." onConfirm={async (reason) => { await api.post(`/examinations/${id}/results/unpublish`, { reason }); toast.success('Unpublished'); refresh(); }}>Unpublish</ConfirmButton></Can>}
            </div>
          </CardContent></Card>
          <Tabs defaultValue="papers">
            <TabsList><TabsTrigger value="papers">Date sheet ({e.schedules.length})</TabsTrigger>{can('results:read') && <TabsTrigger value="results">Results</TabsTrigger>}<TabsTrigger value="info">Details</TabsTrigger></TabsList>
            <TabsContent value="papers" className="space-y-3">
              {['DRAFT', 'SCHEDULED'].includes(e.status) && <Can perm="exams:update"><Button size="sm" onClick={() => setAdding(true)}><Plus /> Add paper</Button></Can>}
              <SimpleTable<any> rows={e.schedules} empty="No papers yet" columns={[
                { key: 'examDate', header: 'Date', cell: (s) => fmtDate(s.examDate, { weekday: 'short', day: 'numeric', month: 'short' }) }, { key: 'time', header: 'Time', cell: (s) => `${s.startTime}–${s.endTime}` },
                { key: 'className', header: 'Class' }, { key: 'subjectName', header: 'Subject' }, { key: 'marks', header: 'Total / pass', cell: (s) => `${Number(s.totalMarks)} / ${Number(s.passMarks)}${Number(s.practicalMarks) ? ` (P ${Number(s.practicalMarks)})` : ''}` },
                { key: 'x', header: '', cell: (s) => ['DRAFT', 'SCHEDULED'].includes(e.status) && can('exams:update') ? <ConfirmButton variant="ghost" size="icon" title="Remove this paper?" onConfirm={() => removePaper.mutateAsync(s.id)}><Trash2 className="h-4 w-4 text-destructive" /></ConfirmButton> : null },
              ]} />
            </TabsContent>
            <TabsContent value="results"><Results exam={e} /></TabsContent>
            <TabsContent value="info"><Card><CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader><CardContent><KeyValue cols={3} items={[
              ['Grading', `${e.gradingScale.name} (${e.gradingScale.type}, pass ${e.gradingScale.passPercentage}%)`], ['Show position', e.showPosition ? 'Yes' : 'No'], ['Supplementary', e.isSupplementary ? 'Yes' : 'No'],
              ['Published', e.publishedAt ? fmtDateTime(e.publishedAt) : 'Not published'], ['Publication log', e.publications?.length ? e.publications.map((p: any) => `published ${fmtDateTime(p.publishedAt)}${p.revokedAt ? ` (revoked ${fmtDateTime(p.revokedAt)})` : ''}${p.note ? ` – ${p.note}` : ''}`).join('; ') : '—'],
            ]} /></CardContent></Card></TabsContent>
          </Tabs>
          <FormDialog open={adding} onOpenChange={setAdding} title="Add paper" fields={scheduleFields} onSubmit={async (b) => { await api.post(`/examinations/${id}/schedules`, b); toast.success('Paper added'); setAdding(false); refresh(); }} />
        </div>
      )}
    </QueryState>
  );
}
