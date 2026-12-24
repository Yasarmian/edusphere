'use client';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle, Banknote, CalendarCheck, CheckCircle2, ClipboardList, Clock, GraduationCap, Layers, School, TrendingDown, UserPlus, Users, Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Field, Input, NativeSelect, Stat, StatusBadge } from '@edusphere/ui';
import { ChartCard, money, pct } from '@/components/charts';
import { SimpleTable } from '@/components/data-table';
import { PageHeader, QueryState } from '@/components/page';
import { RelationSelect } from '@/components/form';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, humanize, monthStartPk, pkr, pkr0, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

interface AdminDash {
  kpis: { totalStudents: number; activeStudents: number; newAdmissions: number; teachers: number; employees: number; classes: number; sections: number; campuses: number; pendingAdmissions: number;
    attendanceToday: { present: number; absent: number; leave: number; marked: number }; feeCollection: string; outstandingFees: string; todayIncome: string; expenses: string };
  upcomingExams: Array<{ id: string; name: string; startDate: string }>; upcomingEvents: Array<{ id: string; title: string; startsAt: string; venue: string | null }>;
  birthdays: Array<{ id: string; name: string; kind: string; dob: string }>; pendingApprovals: Record<string, number>;
  recentActivity: Array<{ id: string; action: string; module: string; createdAt: string; user: string | null }>;
  charts: Record<string, Array<Record<string, unknown>>>;
}

function AdminDashboard() {
  const { me, campusId, sessionId } = useSession();
  const [from, setFrom] = useState(monthStartPk());
  const [to, setTo] = useState(todayPk());
  const [classId, setClassId] = useState('');
  const [programId, setProgramId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const params = { campusId: campusId || undefined, sessionId: sessionId || undefined, from, to, classId: classId || undefined, programId: programId || undefined, departmentId: departmentId || undefined };
  const q = useQuery({ queryKey: ['dashboard', 'admin', params], queryFn: () => api.get<AdminDash>('/dashboard/admin', params) });
  const d = q.data;
  const k = d?.kpis;
  const att = k?.attendanceToday;
  const attPct = att && att.marked ? (att.present / att.marked) * 100 : null;
  return (
    <>
      <PageHeader title={`Welcome, ${me.fullName.split(' ')[0]}`} description="Live figures from the database for the selected campus, session and period." />
      <div className="mb-5 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        <Field label="From" className="w-40"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To" className="w-40"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Program" className="w-44"><RelationSelect f={{ name: 'programId', kind: 'relation', relation: { path: 'programs', labelField: 'name' } }} value={programId} onChange={setProgramId} placeholder="All programs" /></Field>
        <Field label="Class" className="w-44"><RelationSelect f={{ name: 'classId', kind: 'relation', relation: { path: 'classes', labelField: 'name', params: programId ? { programId } : undefined } }} value={classId} onChange={setClassId} placeholder="All classes" /></Field>
        <Field label="Department" className="w-44"><RelationSelect f={{ name: 'departmentId', kind: 'relation', relation: { path: 'departments', labelField: 'name' } }} value={departmentId} onChange={setDepartmentId} placeholder="All departments" /></Field>
        <Button variant="ghost" size="sm" onClick={() => { setFrom(monthStartPk()); setTo(todayPk()); setClassId(''); setProgramId(''); setDepartmentId(''); }}>Reset</Button>
      </div>
      <QueryState q={q}>
        {d && k && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Active students" value={k.activeStudents.toLocaleString()} icon={<Users className="h-5 w-5" />} hint={`${k.newAdmissions} new in period`} />
              <Stat label="Teachers / staff" value={`${k.teachers} / ${k.employees}`} icon={<GraduationCap className="h-5 w-5" />} hint={`${k.classes} classes · ${k.sections} sections`} />
              <Stat label="Attendance today" value={attPct === null ? 'Not marked' : pct(attPct)} icon={<CalendarCheck className="h-5 w-5" />} tone={attPct !== null && attPct < 75 ? 'warning' : 'success'} hint={att?.marked ? `${att.present} present · ${att.absent} absent · ${att.leave} leave` : 'No sheets marked yet today'} />
              <Stat label="Pending admissions" value={k.pendingAdmissions} icon={<UserPlus className="h-5 w-5" />} tone="accent" hint={<Link href="/admissions" className="underline">Review applications</Link>} />
              <Stat label="Fees collected" value={pkr0(k.feeCollection)} icon={<Wallet className="h-5 w-5" />} tone="success" hint={`${fmtDate(from)} – ${fmtDate(to)}`} />
              <Stat label="Outstanding fees" value={pkr0(k.outstandingFees)} icon={<AlertCircle className="h-5 w-5" />} tone="destructive" hint={<Link href="/finance/invoices?status=OVERDUE" className="underline">Defaulters</Link>} />
              <Stat label="Today's income" value={pkr0(k.todayIncome)} icon={<Banknote className="h-5 w-5" />} />
              <Stat label="Expenses" value={pkr0(k.expenses)} icon={<TrendingDown className="h-5 w-5" />} hint="In selected period" />
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard title="Fee billed vs collected" description="Per month, current year" data={d.charts.collectionTrend} xKey="month" kind="line" series={[{ key: 'billed', label: 'Billed', format: money }, { key: 'collected', label: 'Collected', format: money }]} />
              <ChartCard title="Income vs expense" description="Posted to the ledger" data={d.charts.incomeExpense} xKey="month" series={[{ key: 'income', label: 'Income', format: money }, { key: 'expense', label: 'Expense', format: money }]} />
              <ChartCard title="Daily attendance" description="Students present, % of marked" data={d.charts.attendanceTrend} xKey="date" kind="line" series={[{ key: 'percent', label: 'Present %', format: pct }]} />
              <ChartCard title="New admissions" description="By month of admission" data={d.charts.enrollmentTrend} xKey="month" series={[{ key: 'admissions', label: 'Admissions' }]} />
              <ChartCard title="Students by class" data={d.charts.classWise} xKey="class" horizontal height={Math.max(260, (d.charts.classWise?.length ?? 0) * 26)} series={[{ key: 'count', label: 'Students' }]} />
              <div className="grid gap-4">
                <ChartCard title="Gender distribution" data={d.charts.gender?.map((g) => ({ ...g, gender: humanize(String(g.gender).toLowerCase()) }))} xKey="gender" horizontal height={140} series={[{ key: 'count', label: 'Students' }]} />
                <ChartCard title="Campus comparison" data={d.charts.campusStats} xKey="campus" height={200} series={[{ key: 'students', label: 'Students' }, { key: 'teachers', label: 'Teachers' }]} />
              </div>
              <ChartCard title="Exam performance" description="Average % and pass rate of published exams" data={d.charts.examPerformance?.map((e, i) => ({ ...e, exam: `${e.exam}${d.charts.examPerformance.filter((x) => x.exam === e.exam).length > 1 ? ` (${i + 1})` : ''}` }))} xKey="exam" series={[{ key: 'average', label: 'Average %', format: pct }, { key: 'passRate', label: 'Pass rate', format: pct }]} />
              <ChartCard title="Subject averages" description="Lowest and highest subjects, latest published exams" data={d.charts.subjectPerformance} xKey="subject" horizontal height={Math.max(260, (d.charts.subjectPerformance?.length ?? 0) * 26)} series={[{ key: 'average', label: 'Average %', format: pct }]} />
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <Card>
                <CardHeader><CardTitle className="text-base">Pending approvals</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {([['leaves', 'Leave requests', '/hr/leave'], ['admissions', 'Admission applications', '/admissions'], ['refunds', 'Refund requests', '/finance/payments'], ['attendanceCorrections', 'Attendance corrections', '/attendance/corrections'], ['payroll', 'Payroll runs', '/hr/payroll']] as const).map(([key, label, href]) => (
                    <Link key={key} href={href} className="flex items-center justify-between rounded-md px-2 py-1.5 hover:bg-secondary"><span>{label}</span><Badge variant={(d.pendingApprovals[key] ?? 0) > 0 ? 'warning' : 'secondary'}>{d.pendingApprovals[key] ?? 0}</Badge></Link>
                  ))}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Upcoming</CardTitle></CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {[...d.upcomingExams.map((e) => ({ id: e.id, title: e.name, when: e.startDate, icon: <ClipboardList className="h-4 w-4" /> })), ...d.upcomingEvents.map((e) => ({ id: e.id, title: e.title, when: e.startsAt, icon: <School className="h-4 w-4" /> }))].map((x) => (
                    <div key={x.id} className="flex items-start gap-2"><span className="mt-0.5 text-primary">{x.icon}</span><div><p className="font-medium">{x.title}</p><p className="text-xs text-muted-foreground">{fmtDate(x.when)}</p></div></div>
                  ))}
                  {!d.upcomingExams.length && !d.upcomingEvents.length && <p className="text-muted-foreground">Nothing scheduled.</p>}
                  {d.birthdays.length > 0 && <div className="border-t pt-3"><p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Birthdays this week</p>{d.birthdays.slice(0, 6).map((b) => <p key={b.id} className="text-sm">🎂 {b.name} <span className="text-xs text-muted-foreground">({b.kind.toLowerCase()}, {fmtDate(b.dob, { day: 'numeric', month: 'short' })})</span></p>)}</div>}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Recent activity</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {d.recentActivity.slice(0, 8).map((a) => <div key={a.id} className="flex items-start gap-2"><Clock className="mt-0.5 h-3.5 w-3.5 text-muted-foreground" /><div><p>{humanize(a.action.toLowerCase())} <span className="text-muted-foreground">· {a.module}</span></p><p className="text-xs text-muted-foreground">{a.user ?? 'System'} · {fmtDateTime(a.createdAt)}</p></div></div>)}
                  {me.permissions.includes('audit:read') && <Link href="/admin/audit" className="text-xs text-primary underline">Full audit log</Link>}
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </QueryState>
    </>
  );
}

interface TeacherDash {
  classes: Array<{ assignmentId: string; sectionId: string; class: string; subject: string | null; subjectId: string | null; isClassTeacher: boolean; students: number; attendanceMarkedToday: boolean }>;
  todaySchedule: Array<{ period: number; startTime: string; endTime: string; section: string; subject: string; room: string | null }>; pendingGrading: number;
  leaves: Array<{ id: string; status: string; fromDate: string; toDate: string; leaveType?: { name: string } }>;
}
function TeacherDashboard() {
  const { me } = useSession();
  const q = useQuery({ queryKey: ['dashboard', 'teacher'], queryFn: () => api.get<TeacherDash>('/dashboard/teacher') });
  const d = q.data;
  return (
    <>
      <PageHeader title={`Welcome, ${me.fullName.split(' ')[0]}`} description="Your classes and tasks for today." actions={<><Button asChild><Link href="/attendance">Mark attendance</Link></Button><Button asChild variant="outline"><Link href="/exams/marks">Enter marks</Link></Button></>} />
      <QueryState q={q}>
        {d && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <Stat label="Assigned classes" value={d.classes.length} icon={<Layers className="h-5 w-5" />} />
              <Stat label="Attendance pending today" value={d.classes.filter((c) => c.isClassTeacher && !c.attendanceMarkedToday).length} icon={<CalendarCheck className="h-5 w-5" />} tone="warning" />
              <Stat label="Submissions to grade" value={d.pendingGrading} icon={<CheckCircle2 className="h-5 w-5" />} hint={<Link href="/lms" className="underline">Open courses</Link>} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card><CardHeader><CardTitle className="text-base">Today's timetable</CardTitle></CardHeader><CardContent>
                {d.todaySchedule.length ? <SimpleTable<any> rows={d.todaySchedule} rowKey={(r) => String(r.period)} columns={[{ key: 'period', header: '#' }, { key: 'time', header: 'Time', cell: (r) => `${r.startTime}–${r.endTime}` }, { key: 'section', header: 'Class' }, { key: 'subject', header: 'Subject' }, { key: 'room', header: 'Room' }]} /> : <p className="text-sm text-muted-foreground">No periods today.</p>}
              </CardContent></Card>
              <Card><CardHeader><CardTitle className="text-base">My classes</CardTitle></CardHeader><CardContent>
                <SimpleTable<any> rows={d.classes} rowKey={(r) => r.assignmentId} columns={[
                  { key: 'class', header: 'Class' }, { key: 'subject', header: 'Subject', cell: (r) => r.isClassTeacher ? <Badge variant="accent">Class teacher</Badge> : r.subject }, { key: 'students', header: 'Students' },
                  { key: 'att', header: 'Today', cell: (r) => r.isClassTeacher ? (r.attendanceMarkedToday ? <Badge variant="success">Marked</Badge> : <Link href={`/attendance?sectionId=${r.sectionId}`} className="text-primary underline">Mark</Link>) : null },
                ]} />
              </CardContent></Card>
            </div>
            {d.leaves.length > 0 && <Card><CardHeader><CardTitle className="text-base">My leave requests</CardTitle></CardHeader><CardContent className="space-y-1 text-sm">{d.leaves.map((l) => <p key={l.id}>{l.leaveType?.name} · {fmtDate(l.fromDate)} – {fmtDate(l.toDate)} <StatusBadge status={l.status} /></p>)}</CardContent></Card>}
          </div>
        )}
      </QueryState>
    </>
  );
}

interface AccDash { todayByMethod: Array<{ method: string; amount: string; count: number }>; overdue: { invoices: number; amount: string }; pendingRefunds: Array<{ id: string; amount: string; reason: string }>; recentPayments: Array<{ id: string; receiptNo: string; amount: string; method: string; receivedAt: string; student: { firstName: string; lastName: string; registrationNo: string } }>; charts: Record<string, Array<Record<string, unknown>>> }
function AccountantDashboard() {
  const { campusId, sessionId } = useSession();
  const params = { campusId: campusId || undefined, sessionId: sessionId || undefined };
  const q = useQuery({ queryKey: ['dashboard', 'accountant', params], queryFn: () => api.get<AccDash>('/dashboard/accountant', params) });
  const d = q.data;
  const today = d?.todayByMethod.reduce((s, m) => s + Number(m.amount), 0) ?? 0;
  return (
    <>
      <PageHeader title="Finance desk" actions={<><Button asChild><Link href="/finance/payments">Collect payment</Link></Button><Button asChild variant="outline"><Link href="/finance/invoices">Challans</Link></Button></>} />
      <QueryState q={q}>
        {d && (
          <div className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-3">
              <Stat label="Collected today" value={pkr0(today.toFixed(2))} icon={<Wallet className="h-5 w-5" />} tone="success" hint={d.todayByMethod.map((m) => `${humanize(m.method.toLowerCase())}: ${pkr(m.amount)}`).join(' · ') || 'No payments yet today'} />
              <Stat label="Overdue challans" value={d.overdue.invoices} icon={<AlertCircle className="h-5 w-5" />} tone="destructive" hint={pkr0(d.overdue.amount)} />
              <Stat label="Refunds awaiting approval" value={d.pendingRefunds.length} icon={<Clock className="h-5 w-5" />} tone="warning" />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartCard title="Fee billed vs collected" data={d.charts.collectionTrend} xKey="month" kind="line" series={[{ key: 'billed', label: 'Billed', format: money }, { key: 'collected', label: 'Collected', format: money }]} />
              <ChartCard title="Income vs expense" data={d.charts.incomeExpense} xKey="month" series={[{ key: 'income', label: 'Income', format: money }, { key: 'expense', label: 'Expense', format: money }]} />
            </div>
            <Card><CardHeader><CardTitle className="text-base">Recent payments</CardTitle></CardHeader><CardContent>
              <SimpleTable<any> rows={d.recentPayments} columns={[{ key: 'receiptNo', header: 'Receipt' }, { key: 's', header: 'Student', cell: (r) => `${r.student.firstName} ${r.student.lastName} (${r.student.registrationNo})` }, { key: 'method', header: 'Method', cell: (r) => humanize(r.method.toLowerCase()) }, { key: 'amount', header: 'Amount', cell: (r) => pkr(r.amount) }, { key: 'receivedAt', header: 'Received', cell: (r) => fmtDateTime(r.receivedAt) }]} />
            </CardContent></Card>
          </div>
        )}
      </QueryState>
    </>
  );
}

export default function Home() {
  const { can, me, isPortalUser } = useSession();
  const router = useRouter();
  const [view, setView] = useState<'admin' | 'teacher' | 'accountant' | null>(null);
  useEffect(() => { if (isPortalUser) router.replace('/portal'); }, [isPortalUser, router]);
  if (isPortalUser) return null;
  const options = [can('reports:read') && 'admin', me.teacherId && 'teacher', can('fees:read') && can('payments:create') && 'accountant'].filter(Boolean) as Array<'admin' | 'teacher' | 'accountant'>;
  const current = view ?? options[0];
  const switcher = options.length > 1 && (
    <NativeSelect className="mb-4 w-52" value={current} onChange={(e) => setView(e.target.value as typeof current)} aria-label="Dashboard view">
      {options.map((o) => <option key={o} value={o}>{o === 'admin' ? 'Institution overview' : o === 'teacher' ? 'My teaching' : 'Finance desk'}</option>)}
    </NativeSelect>
  );
  return (
    <>
      {switcher}
      {current === 'admin' ? <AdminDashboard /> : current === 'teacher' ? <TeacherDashboard /> : current === 'accountant' ? <AccountantDashboard /> : (
        <PageHeader title={`Welcome, ${me.fullName}`} description="Use the menu to open the modules you have access to." />
      )}
    </>
  );
}
