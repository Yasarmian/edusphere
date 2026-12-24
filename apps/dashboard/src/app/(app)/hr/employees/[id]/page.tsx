'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, IdCard, Pencil, Plus, UserMinus } from 'lucide-react';
import Link from 'next/link';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { Avatar, Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, Field, Input, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from '@edusphere/ui';
import { CredentialsNotice } from '@/components/credentials';
import { SimpleTable } from '@/components/data-table';
import { employeeFields } from '@/components/employee-fields';
import { FormDialog, type FieldSpec } from '@/components/form';
import { Can, KeyValue, PageHeader, QueryState } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, humanize, pkr, todayPk } from '@/lib/format';
import { takeCredentials } from '@/lib/one-time';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const CLEARANCE = ['library', 'accounts', 'it', 'hostel', 'transport', 'assets', 'department'];
const EVAL_CRITERIA = ['Subject knowledge', 'Teaching delivery', 'Punctuality', 'Student results', 'Teamwork'];

function SalaryEditor({ emp, onDone, onClose }: { emp: any; onDone: () => void; onClose: () => void }) {
  const comps = useQuery({ queryKey: ['options', 'salary-components'], queryFn: () => api.paged<any>('/salary-components', { pageSize: 100 }) });
  const cur = emp.salaryStructures[0];
  const [basic, setBasic] = useState(cur ? String(Number(cur.basicSalary)) : '');
  const [from, setFrom] = useState(todayPk().slice(0, 8) + '01');
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries((cur?.items ?? []).map((i: any) => [i.componentId, String(Number(i.value))])));
  const [busy, setBusy] = useState(false);
  return (
    <FormDialog open onOpenChange={onClose} title="Salary structure" fields={[]} submitLabel="Save new structure"
      onSubmit={async () => {
        setBusy(true);
        try { await api.put(`/employees/${emp.id}/salary`, { effectiveFrom: from, basicSalary: basic, items: Object.entries(vals).filter(([, v]) => v !== '' && Number(v) !== 0).map(([componentId, value]) => ({ componentId, value })) }); toast.success('Salary structure saved; it applies from the next payroll'); onDone(); onClose(); } finally { setBusy(false); }
      }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Effective from" required><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Basic salary (Rs.)" required><Input value={basic} inputMode="decimal" onChange={(e) => setBasic(e.target.value.replace(/[^\d.]/g, ''))} /></Field>
      </div>
      <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="text-start">Component</th><th className="text-start">Type</th><th className="text-start">Value</th></tr></thead>
        <tbody>{comps.data?.data.filter((c) => c.isActive).map((c) => (
          <tr key={c.id}><td className="py-1">{c.name}</td><td className="text-xs text-muted-foreground">{humanize(c.type.toLowerCase())} · {c.calcType === 'PERCENT_OF_BASIC' ? '% of basic' : 'fixed Rs.'}</td>
            <td className="py-1"><Input className="h-8 w-32" inputMode="decimal" value={vals[c.id] ?? ''} placeholder={String(Number(c.defaultValue))} onChange={(e) => setVals({ ...vals, [c.id]: e.target.value.replace(/[^\d.]/g, '') })} /></td></tr>
        ))}</tbody></table>
      {busy && <p className="text-xs text-muted-foreground">Saving…</p>}
    </FormDialog>
  );
}

export default function EmployeeProfile({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();
  const qc = useQueryClient();
  const [creds, setCreds] = useState(() => takeCredentials(id));
  const [dlg, setDlg] = useState<null | 'edit' | 'qual' | 'salary' | 'loan' | 'separate' | 'eval'>(null);
  const q = useQuery({ queryKey: ['employee', id], queryFn: () => api.get<any>(`/employees/${id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['employee', id] });
  const e = q.data;
  const save = (fn: (b: Record<string, unknown>) => Promise<unknown>, msg: string) => async (b: Record<string, unknown>) => { await fn(b); toast.success(msg); setDlg(null); refresh(); };
  const sal = e?.salaryStructures?.[0];
  return (
    <QueryState q={q}>
      {e && (
        <div>
          <PageHeader crumbs={[{ label: 'Employees', href: '/hr/employees' }, { label: e.employeeNo }]} title={<span className="flex items-center gap-3"><Avatar name={`${e.firstName} ${e.lastName}`} />{e.firstName} {e.lastName} <StatusBadge status={e.status} /></span>}
            description={`${e.employeeNo} · ${e.designation?.name ?? humanize(e.type.toLowerCase())} · ${e.department?.name ?? ''} · ${e.campus.name}`}
            actions={<DropdownMenu><DropdownMenuTrigger asChild><Button>Actions <ChevronDown /></Button></DropdownMenuTrigger><DropdownMenuContent align="end">
              {can('employees:update') && <DropdownMenuItem onClick={() => setDlg('edit')}><Pencil className="h-4 w-4" /> Edit</DropdownMenuItem>}
              {can('payroll:update') && <DropdownMenuItem onClick={() => setDlg('salary')}>Salary structure</DropdownMenuItem>}
              {can('payroll:create') && <DropdownMenuItem onClick={() => setDlg('loan')}>Loan / advance</DropdownMenuItem>}
              {can('employees:update') && <DropdownMenuItem onClick={() => setDlg('eval')}>Performance evaluation</DropdownMenuItem>}
              {can('employees:update') && !e.separation && <DropdownMenuItem onClick={() => setDlg('separate')}><UserMinus className="h-4 w-4" /> Resignation / separation</DropdownMenuItem>}
              {can('employees:print') && <DropdownMenuItem onClick={() => api.download(`/employees/${id}/id-card.pdf`)}><IdCard className="h-4 w-4" /> ID card</DropdownMenuItem>}
            </DropdownMenuContent></DropdownMenu>} />
          <CredentialsNotice creds={creds} onDismiss={() => setCreds([])} />
          <Tabs defaultValue="overview">
            <TabsList className="flex-wrap"><TabsTrigger value="overview">Overview</TabsTrigger>{e.teacher && <TabsTrigger value="teaching">Teaching</TabsTrigger>}<TabsTrigger value="leave">Leave</TabsTrigger>{sal && <TabsTrigger value="salary">Salary</TabsTrigger>}<TabsTrigger value="records">Records</TabsTrigger></TabsList>
            <TabsContent value="overview"><Card><CardContent className="p-6"><KeyValue cols={3} items={[
              ['Father', e.fatherName], ['Gender', e.gender && humanize(e.gender.toLowerCase())], ['Date of birth', fmtDate(e.dateOfBirth)], ['CNIC', e.cnicMasked], ['Phone', e.phone], ['Email', e.email],
              ['Address', e.address], ['Employment', humanize(e.employmentType.toLowerCase())], ['Joined', fmtDate(e.joiningDate)], ['Bank', e.bankName ? `${e.bankName} ${e.bankAccountNo ?? ''}` : null],
              ['Staff login', e.user ? `${e.user.email} (${e.user.status.toLowerCase()})` : 'None'], ['On website', e.showOnWebsite ? 'Yes' : 'No'],
            ]} /></CardContent></Card></TabsContent>
            <TabsContent value="teaching"><Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Assignments</CardTitle><Button size="sm" variant="outline" asChild><Link href="/academics/assignments">Manage</Link></Button></CardHeader><CardContent>
              <p className="mb-2 text-sm text-muted-foreground">Specialization: {e.teacher?.specialization ?? '—'} · max {e.teacher?.maxWeeklyPeriods} periods/week</p>
              <SimpleTable<any> rows={e.teacher?.assignments} columns={[{ key: 'session', header: 'Session', cell: (a) => a.session?.name }, { key: 'section', header: 'Class', cell: (a) => `${a.section.class.name} – ${a.section.name}` }, { key: 'subject', header: 'Subject', cell: (a) => a.subject?.name ?? '—' }, { key: 'ct', header: '', cell: (a) => a.isClassTeacher ? <Badge variant="accent">Class teacher</Badge> : null }]} />
            </CardContent></Card></TabsContent>
            <TabsContent value="leave"><Card><CardHeader><CardTitle className="text-base">Leave balances</CardTitle></CardHeader><CardContent>
              <SimpleTable<any> rows={e.leaveBalances} columns={[{ key: 'type', header: 'Leave type', cell: (b) => b.leaveType.name }, { key: 'year', header: 'Year' }, { key: 'allocated', header: 'Allocated', cell: (b) => Number(b.allocated) }, { key: 'used', header: 'Used', cell: (b) => Number(b.used) }, { key: 'left', header: 'Remaining', cell: (b) => <b>{Number(b.allocated) - Number(b.used)}</b> }]} />
            </CardContent></Card></TabsContent>
            {sal && <TabsContent value="salary" className="space-y-4">
              <Card><CardHeader><CardTitle className="text-base">Current structure (from {fmtDate(sal.effectiveFrom)})</CardTitle></CardHeader><CardContent>
                <p className="mb-2">Basic salary: <b>{pkr(sal.basicSalary)}</b></p>
                <SimpleTable<any> rows={sal.items} columns={[{ key: 'c', header: 'Component', cell: (i) => i.component.name }, { key: 't', header: 'Type', cell: (i) => humanize(i.component.type.toLowerCase()) }, { key: 'v', header: 'Value', cell: (i) => i.component.calcType === 'PERCENT_OF_BASIC' ? `${Number(i.value)}% of basic` : pkr(i.value) }]} />
              </CardContent></Card>
              {e.loans.length > 0 && <Card><CardHeader><CardTitle className="text-base">Loans & advances</CardTitle></CardHeader><CardContent><SimpleTable<any> rows={e.loans} columns={[{ key: 'type', header: 'Type' }, { key: 'issuedOn', header: 'Issued', cell: (l) => fmtDate(l.issuedOn) }, { key: 'principal', header: 'Principal', cell: (l) => pkr(l.principal) }, { key: 'installment', header: 'Monthly', cell: (l) => pkr(l.installment) }, { key: 'balance', header: 'Balance', cell: (l) => <b>{pkr(l.balance)}</b> }, { key: 'status', header: 'Status', cell: (l) => <StatusBadge status={l.status} /> }]} /></CardContent></Card>}
            </TabsContent>}
            <TabsContent value="records" className="grid gap-4 lg:grid-cols-3">
              <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Qualifications</CardTitle><Can perm="employees:update"><Button size="sm" variant="outline" onClick={() => setDlg('qual')}><Plus /> Add</Button></Can></CardHeader><CardContent className="space-y-2 text-sm">
                {e.qualifications.length ? e.qualifications.map((x: any) => <p key={x.id}><b>{x.degree}</b><br /><span className="text-muted-foreground">{x.institution}{x.year ? `, ${x.year}` : ''}{x.grade ? ` · ${x.grade}` : ''}</span></p>) : <p className="text-muted-foreground">None recorded.</p>}
              </CardContent></Card>
              <Card><CardHeader><CardTitle className="text-base">Evaluations</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
                {e.evaluations?.length ? e.evaluations.map((v: any) => <div key={v.id} className="rounded border p-2"><p className="font-medium">{v.period} · {Number(v.overall).toFixed(2)} / 5</p>{v.comments && <p className="text-muted-foreground">{v.comments}</p>}</div>) : <p className="text-muted-foreground">No evaluations.</p>}
              </CardContent></Card>
              <Card><CardHeader><CardTitle className="text-base">Separation</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
                {e.separation ? <>
                  <p>{humanize(e.separation.type.toLowerCase())} · last day {fmtDate(e.separation.lastWorkingDay)} <StatusBadge status={e.separation.status} /></p>
                  <p className="text-xs font-medium">Clearance</p>
                  {CLEARANCE.map((k) => <label key={k} className="flex items-center gap-2"><Checkbox disabled={!can('employees:update')} checked={!!e.separation.clearance?.[k]} onCheckedChange={async (c) => { await api.put(`/employees/${id}/clearance`, { ...(e.separation.clearance ?? {}), [k]: !!c }); refresh(); }} />{humanize(k)}</label>)}
                </> : <p className="text-muted-foreground">Active employee.</p>}
              </CardContent></Card>
            </TabsContent>
          </Tabs>
          <FormDialog open={dlg === 'edit'} onOpenChange={() => setDlg(null)} title="Edit employee" columns={3} initial={e}
            fields={[...employeeFields(e.campusId).filter((f) => !['createPortalAccount', 'basicSalary', 'cnic'].includes(f.name)), { name: 'cnic', label: 'CNIC (leave empty to keep)', kind: 'text' }, { name: 'bankName', kind: 'text' }, { name: 'bankAccountNo', kind: 'text' }, { name: 'isManagement', label: 'Show on website management page', kind: 'boolean' }, { name: 'status', kind: 'select', options: ['ACTIVE', 'ON_LEAVE'] }]}
            onSubmit={save((b) => api.patch(`/employees/${id}`, Object.fromEntries(Object.entries(b).filter(([k, v]) => !(k === 'cnic' && !v)))), 'Employee updated')} />
          <FormDialog open={dlg === 'qual'} onOpenChange={() => setDlg(null)} title="Add qualification" fields={[{ name: 'degree', kind: 'text', required: true }, { name: 'institution', kind: 'text', required: true }, { name: 'year', kind: 'number' }, { name: 'grade', kind: 'text' }]} onSubmit={save((b) => api.post(`/employees/${id}/qualifications`, b), 'Qualification added')} />
          <FormDialog open={dlg === 'loan'} onOpenChange={() => setDlg(null)} title="Loan / salary advance" fields={[{ name: 'type', kind: 'select', required: true, options: ['ADVANCE', 'LOAN'] }, { name: 'principal', kind: 'money', required: true }, { name: 'installment', label: 'Monthly deduction', kind: 'money', required: true }, { name: 'issuedOn', kind: 'date', required: true, default: todayPk() }, { name: 'bankAccountId', label: 'Paid from bank (empty = cash)', kind: 'relation', nullable: true, relation: { path: 'finance/bank-accounts', labelField: 'title' } }]} onSubmit={save((b) => api.post(`/employees/${id}/loans`, b), 'Loan recorded; deductions start with the next payroll')} />
          <FormDialog open={dlg === 'separate'} onOpenChange={() => setDlg(null)} title="Separation" fields={[{ name: 'type', kind: 'select', required: true, options: ['RESIGNATION', 'RETIREMENT', 'TERMINATION'] }, { name: 'noticeDate', kind: 'date', required: true, default: todayPk() }, { name: 'lastWorkingDay', kind: 'date', required: true }, { name: 'reason', kind: 'textarea' }]} onSubmit={save((b) => api.post(`/employees/${id}/separation`, b), 'Separation recorded')} />
          <FormDialog open={dlg === 'eval'} onOpenChange={() => setDlg(null)} title="Performance evaluation (0–5)"
            fields={[{ name: 'period', kind: 'text', required: true, default: `${todayPk().slice(0, 4)}-H${Number(todayPk().slice(5, 7)) <= 6 ? 1 : 2}` }, ...EVAL_CRITERIA.map<FieldSpec>((c) => ({ name: c, kind: 'number', required: true, min: 0, max: 5 })), { name: 'comments', kind: 'textarea' }]}
            onSubmit={save((b) => api.post(`/employees/${id}/evaluations`, { period: b.period, comments: b.comments, scores: Object.fromEntries(EVAL_CRITERIA.map((c) => [c, Number(b[c])])) }), 'Evaluation saved')} />
          {dlg === 'salary' && <SalaryEditor emp={e} onDone={refresh} onClose={() => setDlg(null)} />}
        </div>
      )}
    </QueryState>
  );
}
