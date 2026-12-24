'use client';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Field, Input, Tabs, TabsContent, TabsList, TabsTrigger, cn } from '@edusphere/ui';
import { ChartCard } from '@/components/charts';
import { SimpleTable } from '@/components/data-table';
import { PageHeader, QueryState, RequirePerm } from '@/components/page';
import { ClassSectionPicker } from '@/components/pickers';
import { api } from '@/lib/api';
import { humanize, todayPk } from '@/lib/format';
import { useScopeParams } from '@/lib/session';

interface Monthly { month: string; days: string[]; rows: Array<Record<string, string>> }
const CELL: Record<string, string> = { P: '', A: 'bg-destructive/15 text-destructive font-semibold', L: 'bg-warning/15', Lv: 'bg-blue-500/10', E: 'bg-muted', H: 'bg-muted' };

function MonthlyRegister() {
  const [cs, setCs] = useState({ classId: '', sectionId: '' });
  const [month, setMonth] = useState(todayPk().slice(0, 7));
  const q = useQuery({ queryKey: ['att-monthly', cs.sectionId, month], queryFn: () => api.get<Monthly>('/attendance/reports/monthly', { sectionId: cs.sectionId, month }), enabled: !!cs.sectionId });
  const dl = (format: string) => api.download('/attendance/reports/monthly', { sectionId: cs.sectionId, month, format }, { open: format === 'pdf' });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <ClassSectionPicker classId={cs.classId} sectionId={cs.sectionId} onChange={setCs} requireSection />
        <Field label="Month" className="w-40"><Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
        {cs.sectionId && <><Button variant="outline" size="sm" onClick={() => dl('pdf')}><Printer /> PDF</Button><Button variant="outline" size="sm" onClick={() => dl('xlsx')}><Download /> Excel</Button><Button variant="outline" size="sm" onClick={() => dl('csv')}>CSV</Button></>}
      </div>
      {cs.sectionId && <QueryState q={q}>{q.data && (
        <div className="overflow-x-auto rounded-lg border bg-card"><table className="text-xs">
          <thead className="bg-muted/40"><tr><th className="sticky start-0 bg-muted p-2 text-start">Student</th>{q.data.days.map((d) => <th key={d} className="p-1 text-center font-normal">{d.slice(8)}</th>)}<th className="p-2">%</th></tr></thead>
          <tbody>{q.data.rows.map((r) => (
            <tr key={r.registrationNo} className="border-t"><td className="sticky start-0 whitespace-nowrap bg-card p-2">{r.rollNo} · {r.name}</td>
              {q.data!.days.map((d) => { const v = r[d.slice(8)] ?? ''; return <td key={d} className={cn('p-1 text-center', CELL[v])}>{v}</td>; })}
              <td className={cn('p-2 text-end font-semibold', r.short && 'text-destructive')}>{r.percent}</td></tr>
          ))}</tbody>
        </table></div>
      )}</QueryState>}
    </div>
  );
}

function Daily() {
  const scope = useScopeParams();
  const [date, setDate] = useState(todayPk());
  const q = useQuery({ queryKey: ['att-daily', date, scope.campusId], queryFn: () => api.get<{ students: Record<string, number>; employees: Record<string, number> }>('/attendance/reports/daily', { date, campusId: scope.campusId }) });
  const toRows = (o?: Record<string, number>) => Object.entries(o ?? {}).map(([status, count]) => ({ status: humanize(status.toLowerCase()), count }));
  return (
    <div className="space-y-3">
      <Field label="Date" className="w-40"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Students" data={toRows(q.data?.students)} xKey="status" series={[{ key: 'count', label: 'Students' }]} />
        <ChartCard title="Staff" data={toRows(q.data?.employees)} xKey="status" series={[{ key: 'count', label: 'Staff' }]} />
      </div>
    </div>
  );
}

function Shortage() {
  const scope = useScopeParams();
  const q = useQuery({ queryKey: ['att-shortage', scope], queryFn: () => api.get<Array<{ studentId: string; name: string; registrationNo: string; class: string; percent: string; workingDays: number }>>('/attendance/reports/shortage', scope) });
  return (
    <QueryState q={q}>
      <Card><CardHeader><CardTitle className="text-base">Students below the minimum attendance <Badge variant="destructive" className="ms-2">{q.data?.length ?? 0}</Badge></CardTitle></CardHeader><CardContent>
        <SimpleTable<any> rows={q.data} rowKey={(r) => r.studentId} empty="No students below the minimum" columns={[{ key: 'name', header: 'Student', cell: (r) => <Link className="text-primary hover:underline" href={`/students/${r.studentId}`}>{r.name}</Link> }, { key: 'registrationNo', header: 'Reg. no.' }, { key: 'class', header: 'Class' }, { key: 'percent', header: 'Attendance %', cell: (r) => <b className="text-destructive">{r.percent}%</b> }, { key: 'workingDays', header: 'Working days' }]} />
      </CardContent></Card>
    </QueryState>
  );
}

export default function AttendanceReports() {
  return (
    <RequirePerm perm="attendance:read">
      <PageHeader title="Attendance reports" crumbs={[{ label: 'Attendance' }, { label: 'Reports' }]} />
      <Tabs defaultValue="monthly">
        <TabsList><TabsTrigger value="monthly">Monthly register</TabsTrigger><TabsTrigger value="daily">Daily summary</TabsTrigger><TabsTrigger value="shortage">Shortage list</TabsTrigger></TabsList>
        <TabsContent value="monthly"><MonthlyRegister /></TabsContent>
        <TabsContent value="daily"><Daily /></TabsContent>
        <TabsContent value="shortage"><Shortage /></TabsContent>
      </Tabs>
    </RequirePerm>
  );
}
