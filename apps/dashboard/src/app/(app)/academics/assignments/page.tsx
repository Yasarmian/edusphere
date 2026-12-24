'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Card, CardContent, CardHeader, CardTitle, Button } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, ConfirmButton, PageHeader, QueryState, RequirePerm, useAction } from '@/components/page';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Load { teacherId: string; employeeId: string; employeeNo: string; name: string; sections: number; weeklyPeriods: number; maxWeeklyPeriods: number; overloaded: boolean }

function TeacherAssignments({ load, sessionId }: { load: Load; sessionId: string }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['employee', load.employeeId], queryFn: () => api.get<any>(`/employees/${load.employeeId}`) });
  const [adding, setAdding] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['employee', load.employeeId] }); qc.invalidateQueries({ queryKey: ['workload'] }); };
  const remove = useAction((id: string) => api.post(`/teacher-assignments/${id}/remove`), { success: 'Assignment removed', onSuccess: refresh });
  const rows = (q.data?.teacher?.assignments ?? []).filter((a: any) => a.sessionId === sessionId);
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">{load.name} · {load.employeeNo}</CardTitle><Can perm="teachers:assign"><Button size="sm" onClick={() => setAdding(true)}><Plus /> Assign</Button></Can></CardHeader>
      <CardContent>
        <QueryState q={q}>
          <SimpleTable<any> rows={rows} empty="No assignments in this session" columns={[
            { key: 'section', header: 'Class / section', cell: (a: any) => `${a.section.class.name} – ${a.section.name} (${a.section.campus.name})` },
            { key: 'subject', header: 'Subject', cell: (a: any) => a.subject?.name ?? '—' },
            { key: 'ct', header: 'Role', cell: (a: any) => a.isClassTeacher ? <Badge variant="accent">Class teacher</Badge> : 'Subject teacher' },
            { key: 'x', header: '', cell: (a: any) => <Can perm="teachers:assign"><ConfirmButton variant="ghost" size="icon" title="Remove this assignment?" description="The teacher loses access to this class/subject. Existing marks and attendance remain." onConfirm={() => remove.mutateAsync(a.id)}><Trash2 className="h-4 w-4 text-destructive" /></ConfirmButton></Can> },
          ]} />
        </QueryState>
      </CardContent>
      <FormDialog open={adding} onOpenChange={setAdding} title={`Assign ${load.name}`}
        fields={[
          { name: 'classId', label: 'Class', kind: 'relation', required: true, relation: { path: 'classes', labelField: 'name' } },
          { name: 'sectionId', label: 'Section', kind: 'relation', required: true, relation: { path: 'sections', labelField: 'name', dependsOn: ['classId'] } },
          { name: 'subjectId', label: 'Subject (leave empty for class-teacher only)', kind: 'relation', nullable: true, relation: { path: 'subjects', labelField: 'name' } },
          { name: 'isClassTeacher', label: 'Class teacher of this section', kind: 'boolean' },
        ]}
        onSubmit={async (b) => { const { classId: _c, ...rest } = b; await api.post(`/teachers/${load.teacherId}/assignments`, { ...rest, sessionId }); toast.success('Assigned'); setAdding(false); refresh(); }} />
    </Card>
  );
}

export default function Assignments() {
  const { sessionId } = useSession();
  const q = useQuery({ queryKey: ['workload', sessionId], queryFn: () => api.get<Load[]>('/teachers/workload', { sessionId }), enabled: !!sessionId });
  const [sel, setSel] = useState<Load | null>(null);
  return (
    <RequirePerm perm="teachers:read">
      <PageHeader title="Teacher assignments & workload" description="Teachers only see and work with the classes and subjects assigned here. Workload counts weekly periods from the curriculum." crumbs={[{ label: 'Academics' }, { label: 'Teacher assignments' }]} />
      <div className="grid gap-4 xl:grid-cols-[1fr_1.2fr]">
        <QueryState q={q}>
          <SimpleTable<any> rows={q.data} rowKey={(r) => r.teacherId} columns={[
            { key: 'name', header: 'Teacher', cell: (r) => <button className="text-start font-medium text-primary hover:underline" onClick={() => setSel(r)}>{r.name}<span className="block text-xs text-muted-foreground">{r.employeeNo}</span></button> },
            { key: 'sections', header: 'Sections' },
            { key: 'load', header: 'Weekly periods', cell: (r) => <span className={r.overloaded ? 'font-semibold text-destructive' : ''}>{r.weeklyPeriods} / {r.maxWeeklyPeriods}</span> },
            { key: 'st', header: '', cell: (r) => r.overloaded ? <Badge variant="destructive">Overloaded</Badge> : r.weeklyPeriods === 0 ? <Badge variant="warning">Unassigned</Badge> : null },
          ]} />
        </QueryState>
        <div>{sel ? <TeacherAssignments key={sel.teacherId} load={sel} sessionId={sessionId} /> : <Card><CardContent className="p-10 text-center text-sm text-muted-foreground">Select a teacher to view and change assignments.</CardContent></Card>}</div>
      </div>
    </RequirePerm>
  );
}
