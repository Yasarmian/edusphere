'use client';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Banknote, FileText, Receipt, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, CardContent, CardHeader, CardTitle, Field, Input, NativeSelect, Stat } from '@edusphere/ui';
import { ChartCard, money } from '@/components/charts';
import { SimpleTable } from '@/components/data-table';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { humanize, monthStartPk, pkr, pkr0, todayPk } from '@/lib/format';
import { useScopeParams } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function FinanceOverview() {
  const scope = useScopeParams();
  const [from, setFrom] = useState(monthStartPk());
  const [to, setTo] = useState(todayPk());
  const [groupBy, setGroupBy] = useState<'day' | 'month' | 'method'>('day');
  const coll = useQuery({ queryKey: ['collection', from, to, groupBy, scope.campusId], queryFn: () => api.get<{ rows: Array<{ key: string; count: number; amount: string }>; total: string }>('/finance/reports/collection', { from, to, groupBy, campusId: scope.campusId }) });
  const acc = useQuery({ queryKey: ['dashboard', 'accountant', scope], queryFn: () => api.get<any>('/dashboard/accountant', scope) });
  const def = useQuery({ queryKey: ['defaulters', scope.campusId], queryFn: () => api.get<any[]>('/finance/reports/defaulters', { campusId: scope.campusId, minDays: 1 }) });
  const today = acc.data?.todayByMethod?.reduce((s: number, m: any) => s + Number(m.amount), 0) ?? 0;
  return (
    <RequirePerm perm="fees:read">
      <PageHeader title="Fees & finance" description="All amounts are exact decimals posted to a double-entry ledger." crumbs={[{ label: 'Finance' }]}
        actions={<><Can perm="payments:create"><Button asChild><Link href="/finance/payments"><Banknote /> Collect payment</Link></Button></Can><Button variant="outline" asChild><Link href="/finance/invoices"><Receipt /> Challans</Link></Button><Button variant="outline" asChild><Link href="/finance/reports"><FileText /> Reports</Link></Button></>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Collected today" value={pkr0(today)} icon={<Wallet className="h-5 w-5" />} tone="success" />
        <Stat label="Collected in period" value={coll.data ? pkr0(coll.data.total) : '…'} icon={<Banknote className="h-5 w-5" />} />
        <Stat label="Overdue challans" value={acc.data?.overdue.invoices ?? '…'} icon={<AlertCircle className="h-5 w-5" />} tone="destructive" hint={acc.data && pkr0(acc.data.overdue.amount)} />
        <Stat label="Defaulters" value={def.data?.length ?? '…'} icon={<AlertCircle className="h-5 w-5" />} tone="warning" hint={def.data && pkr0(def.data.reduce((s, d) => s + Number(d.outstanding), 0))} />
      </div>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="From" className="w-40"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To" className="w-40"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label="Group by" className="w-36"><NativeSelect value={groupBy} onChange={(e) => setGroupBy(e.target.value as 'day')}><option value="day">Day</option><option value="month">Month</option><option value="method">Payment method</option></NativeSelect></Field>
        <Button variant="outline" size="sm" onClick={() => api.download('/finance/reports/collection', { from, to, groupBy, campusId: scope.campusId, format: 'pdf' })}>PDF</Button>
        <Button variant="outline" size="sm" onClick={() => api.download('/finance/reports/collection', { from, to, groupBy, campusId: scope.campusId, format: 'xlsx' })}>Excel</Button>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <ChartCard title="Fee collection" data={coll.data?.rows.map((r) => ({ ...r, key: groupBy === 'method' ? humanize(r.key.toLowerCase()) : r.key, amount: Number(r.amount) }))} xKey="key" kind={groupBy === 'day' ? 'line' : 'bar'} series={[{ key: 'amount', label: 'Collected', format: money }]} />
        <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Top defaulters</CardTitle><Button size="sm" variant="ghost" asChild><Link href="/finance/reports?tab=defaulters">All</Link></Button></CardHeader><CardContent>
          <QueryState q={def}><SimpleTable<any> rows={def.data?.slice(0, 8)} rowKey={(r) => r.studentId} columns={[{ key: 'name', header: 'Student', cell: (r) => <Link href={`/students/${r.studentId}`} className="text-primary hover:underline">{r.name}</Link> }, { key: 'class', header: 'Class' }, { key: 'daysOverdue', header: 'Days' }, { key: 'outstanding', header: 'Due', cell: (r) => pkr(r.outstanding) }]} /></QueryState>
        </CardContent></Card>
      </div>
    </RequirePerm>
  );
}
