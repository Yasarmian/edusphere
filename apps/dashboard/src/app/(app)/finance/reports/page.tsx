'use client';
import { useQuery } from '@tanstack/react-query';
import { Download, Printer } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Field, Input, NativeSelect, Tabs, TabsContent, TabsList, TabsTrigger } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { PageHeader, QueryState, RequirePerm } from '@/components/page';
import { ClassSectionPicker } from '@/components/pickers';
import { api } from '@/lib/api';
import { fmtDate, humanize, pkr, todayPk } from '@/lib/format';
import { useScopeParams, useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const fyStart = () => { const t = todayPk(); const y = Number(t.slice(0, 4)) - (Number(t.slice(5, 7)) < 7 ? 1 : 0); return `${y}-07-01`; };
const Amount = ({ v }: { v: string }) => <span className={`tabular-nums ${Number(v) < 0 ? 'text-destructive' : ''}`}>{pkr(v)}</span>;

function Range({ from, to, setFrom, setTo }: { from: string; to: string; setFrom: (v: string) => void; setTo: (v: string) => void }) {
  return <><Field label="From" className="w-40"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To" className="w-40"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></>;
}

function Defaulters() {
  const scope = useScopeParams();
  const [cs, setCs] = useState({ classId: '', sectionId: '' });
  const [minDays, setMinDays] = useState('1');
  const params = { campusId: scope.campusId, classId: cs.classId || undefined, sectionId: cs.sectionId || undefined, minDays };
  const q = useQuery({ queryKey: ['defaulters', params], queryFn: () => api.get<any[]>('/finance/reports/defaulters', params) });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3"><ClassSectionPicker classId={cs.classId} sectionId={cs.sectionId} onChange={setCs} />
        <Field label="Overdue at least (days)" className="w-44"><Input type="number" min={0} value={minDays} onChange={(e) => setMinDays(e.target.value)} /></Field>
        <Button variant="outline" size="sm" onClick={() => api.download('/finance/reports/defaulters', { ...params, format: 'pdf' })}><Printer /> PDF</Button><Button variant="outline" size="sm" onClick={() => api.download('/finance/reports/defaulters', { ...params, format: 'xlsx' })}><Download /> Excel</Button><Button variant="outline" size="sm" onClick={() => api.download('/finance/reports/defaulters', { ...params, format: 'csv' })}>CSV</Button>
      </div>
      <QueryState q={q}>
        <p className="text-sm">{q.data?.length} students · total outstanding <b>{pkr((q.data ?? []).reduce((a, r) => a + Math.round(Number(r.outstanding) * 100), 0) / 100)}</b></p>
        <SimpleTable<any> rows={q.data} rowKey={(r) => r.studentId} columns={[{ key: 'registrationNo', header: 'Reg. no.' }, { key: 'name', header: 'Student', cell: (r) => <Link href={`/students/${r.studentId}`} className="text-primary hover:underline">{r.name}</Link> }, { key: 'fatherName', header: 'Father' }, { key: 'class', header: 'Class' }, { key: 'phone', header: 'Phone' }, { key: 'invoices', header: 'Challans' }, { key: 'oldestDue', header: 'Oldest due', cell: (r) => fmtDate(r.oldestDue) }, { key: 'daysOverdue', header: 'Days' }, { key: 'outstanding', header: 'Outstanding', cell: (r) => <b>{pkr(r.outstanding)}</b> }]} />
      </QueryState>
    </div>
  );
}

function TrialBalance() {
  const scope = useScopeParams();
  const [asOf, setAsOf] = useState(todayPk());
  const q = useQuery({ queryKey: ['tb', asOf, scope.campusId], queryFn: () => api.get<any>('/finance/reports/trial-balance', { asOf, campusId: scope.campusId }) });
  const tot = (k: 'debit' | 'credit') => ((q.data?.accounts ?? []).reduce((a: number, r: any) => a + Math.round(Number(r[k]) * 100), 0) / 100).toFixed(2);
  return (
    <div className="space-y-3">
      <Field label="As of" className="w-40"><Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data?.accounts} columns={[{ key: 'code', header: 'Code' }, { key: 'name', header: 'Account' }, { key: 'type', header: 'Type', cell: (r) => humanize(r.type.toLowerCase()) }, { key: 'debit', header: 'Debit', cell: (r) => Number(r.debit) ? <Amount v={r.debit} /> : '' }, { key: 'credit', header: 'Credit', cell: (r) => Number(r.credit) ? <Amount v={r.credit} /> : '' }]} />
        <p className="text-end text-sm font-semibold">Totals: Dr {pkr(tot('debit'))} · Cr {pkr(tot('credit'))} {tot('debit') === tot('credit') ? <Badge variant="success">Balanced</Badge> : <Badge variant="destructive">Out of balance</Badge>}</p>
      </QueryState>
    </div>
  );
}

function Section({ title, rows, total }: { title: string; rows: Array<{ code: string; name: string; amount: string }>; total?: string }) {
  return (
    <Card><CardHeader><CardTitle className="text-base">{title}</CardTitle></CardHeader><CardContent>
      <table className="w-full text-sm"><tbody>{rows.map((r) => <tr key={r.code} className="border-b last:border-0"><td className="py-1.5 text-muted-foreground">{r.code}</td><td>{r.name}</td><td className="text-end"><Amount v={r.amount} /></td></tr>)}</tbody>
        {total !== undefined && <tfoot><tr className="font-semibold"><td /><td className="pt-2">Total</td><td className="pt-2 text-end"><Amount v={total} /></td></tr></tfoot>}</table>
    </CardContent></Card>
  );
}

function ProfitLoss() {
  const scope = useScopeParams();
  const [from, setFrom] = useState(fyStart());
  const [to, setTo] = useState(todayPk());
  const q = useQuery({ queryKey: ['pl', from, to, scope.campusId], queryFn: () => api.get<any>('/finance/reports/profit-loss', { from, to, campusId: scope.campusId }) });
  return (
    <div className="space-y-3">
      <div className="flex gap-3"><Range from={from} to={to} setFrom={setFrom} setTo={setTo} /></div>
      <QueryState q={q}>{q.data && <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Income" rows={q.data.income} total={q.data.totalIncome} />
        <Section title="Expenses" rows={q.data.expenses} total={q.data.totalExpenses} />
        <Card className="lg:col-span-2"><CardContent className="flex justify-between p-4 text-lg font-semibold"><span>Net {Number(q.data.netSurplus ?? q.data.net) >= 0 ? 'surplus' : 'deficit'}</span><Amount v={q.data.netSurplus ?? q.data.net} /></CardContent></Card>
      </div>}</QueryState>
    </div>
  );
}

function BalanceSheet() {
  const scope = useScopeParams();
  const [asOf, setAsOf] = useState(todayPk());
  const q = useQuery({ queryKey: ['bs', asOf, scope.campusId], queryFn: () => api.get<any>('/finance/reports/balance-sheet', { asOf, campusId: scope.campusId }) });
  return (
    <div className="space-y-3">
      <Field label="As of" className="w-40"><Input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
      <QueryState q={q}>{q.data && <div className="grid gap-4 lg:grid-cols-3">
        <Section title="Assets" rows={q.data.assets} total={q.data.totalAssets} />
        <Section title="Liabilities" rows={q.data.liabilities} />
        <Section title="Equity" rows={q.data.equity} />
        <Card className="lg:col-span-3"><CardContent className="flex flex-wrap justify-between gap-2 p-4 font-semibold"><span>Total assets {pkr(q.data.totalAssets)}</span><span>Liabilities + equity {pkr(q.data.totalLiabilitiesAndEquity)}</span>{q.data.balanced ? <Badge variant="success">Balanced</Badge> : <Badge variant="destructive">Not balanced</Badge>}</CardContent></Card>
      </div>}</QueryState>
    </div>
  );
}

function CashFlow() {
  const scope = useScopeParams();
  const [from, setFrom] = useState(fyStart());
  const [to, setTo] = useState(todayPk());
  const q = useQuery({ queryKey: ['cf', from, to, scope.campusId], queryFn: () => api.get<any>('/finance/reports/cash-flow', { from, to, campusId: scope.campusId }) });
  return (
    <div className="space-y-3">
      <div className="flex gap-3"><Range from={from} to={to} setFrom={setFrom} setTo={setTo} /></div>
      <QueryState q={q}>{q.data && <>
        <SimpleTable<any> rows={q.data.lines} rowKey={(r) => r.source} columns={[{ key: 'source', header: 'Source', cell: (r) => humanize(r.source.toLowerCase()) }, { key: 'inflow', header: 'Inflow', cell: (r) => <Amount v={r.inflow} /> }, { key: 'outflow', header: 'Outflow', cell: (r) => <Amount v={r.outflow} /> }, { key: 'net', header: 'Net', cell: (r) => <b><Amount v={r.net} /></b> }]} />
        <p className="text-end font-semibold">Net cash flow: <Amount v={q.data.netCashFlow} /></p>
      </>}</QueryState>
    </div>
  );
}

function GeneralLedger() {
  const accounts = useQuery({ queryKey: ['options', 'finance/accounts', 'all'], queryFn: () => api.paged<any>('/finance/accounts', { pageSize: 200, sort: 'code', order: 'asc' }) });
  const [accountId, setAccountId] = useState('');
  const [from, setFrom] = useState(fyStart());
  const [to, setTo] = useState(todayPk());
  const q = useQuery({ queryKey: ['gl', accountId, from, to], queryFn: () => api.get<any>(`/finance/reports/general-ledger/${accountId}`, { from, to }), enabled: !!accountId });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Account" className="w-72"><NativeSelect value={accountId} onChange={(e) => setAccountId(e.target.value)}><option value="">Select…</option>{accounts.data?.data.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</NativeSelect></Field>
        <Range from={from} to={to} setFrom={setFrom} setTo={setTo} />
      </div>
      {accountId && <QueryState q={q}>{q.data && <>
        <p className="text-sm">Opening balance: <b><Amount v={q.data.openingBalance} /></b></p>
        <SimpleTable<any> rows={q.data.rows} rowKey={(_, i) => String(i)} columns={[{ key: 'date', header: 'Date', cell: (r) => fmtDate(r.date) }, { key: 'entryNo', header: 'Entry' }, { key: 'description', header: 'Description' }, { key: 'debit', header: 'Debit', cell: (r) => Number(r.debit) ? pkr(r.debit) : '' }, { key: 'credit', header: 'Credit', cell: (r) => Number(r.credit) ? pkr(r.credit) : '' }, { key: 'balance', header: 'Balance', cell: (r) => <b><Amount v={r.balance} /></b> }]} />
      </>}</QueryState>}
    </div>
  );
}

function Reports() {
  const sp = useSearchParams();
  const { can } = useSession();
  return (
    <RequirePerm perm="fees:read">
      <PageHeader title="Financial reports" description="Generated live from posted journal entries." crumbs={[{ label: 'Finance', href: '/finance' }, { label: 'Reports' }]} />
      <Tabs defaultValue={sp.get('tab') ?? 'defaulters'}>
        <TabsList className="flex-wrap"><TabsTrigger value="defaulters">Defaulters</TabsTrigger>{can('accounting:read') && <><TabsTrigger value="tb">Trial balance</TabsTrigger><TabsTrigger value="pl">Income & expenditure</TabsTrigger><TabsTrigger value="bs">Balance sheet</TabsTrigger><TabsTrigger value="cf">Cash flow</TabsTrigger><TabsTrigger value="gl">General ledger</TabsTrigger></>}</TabsList>
        <TabsContent value="defaulters"><Defaulters /></TabsContent>
        <TabsContent value="tb"><TrialBalance /></TabsContent>
        <TabsContent value="pl"><ProfitLoss /></TabsContent>
        <TabsContent value="bs"><BalanceSheet /></TabsContent>
        <TabsContent value="cf"><CashFlow /></TabsContent>
        <TabsContent value="gl"><GeneralLedger /></TabsContent>
      </Tabs>
    </RequirePerm>
  );
}
export default function Page() { return <Suspense><Reports /></Suspense>; }
