'use client';
import { useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, Field, Input, Tabs, TabsContent, TabsList, TabsTrigger } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog, type FieldSpec } from '@/components/form';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, humanize, monthStartPk, pkr, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const common = (campusId: string): FieldSpec[] => [
  { name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId },
  { name: 'amount', kind: 'money', required: true },
  { name: 'method', kind: 'select', required: true, options: ['CASH', 'BANK_TRANSFER', 'CHEQUE'], default: 'CASH' },
  { name: 'bankAccountId', label: 'Bank account (empty = campus default)', kind: 'relation', nullable: true, relation: { path: 'finance/bank-accounts', labelField: 'title' }, showIf: { field: 'method', in: ['BANK_TRANSFER', 'CHEQUE'] } },
];

export default function Expenses() {
  const { campusId, me } = useSession();
  const qc = useQueryClient();
  const [from, setFrom] = useState(monthStartPk());
  const [to, setTo] = useState(todayPk());
  const [dlg, setDlg] = useState<'expense' | 'income' | null>(null);
  const c0 = campusId || me.campuses[0]?.id || '';
  const params = { from, to, campusId: campusId || undefined };
  const range = <><Field label="From" className="w-40"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field><Field label="To" className="w-40"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field></>;
  return (
    <RequirePerm perm="expenses:read">
      <PageHeader title="Expenses & other income" description="Each entry posts a balanced journal entry. Entries cannot be deleted; correct mistakes with a reversing journal." crumbs={[{ label: 'Finance', href: '/finance' }, { label: 'Expenses & income' }]}
        actions={<Can perm="expenses:create"><Button variant="outline" onClick={() => setDlg('income')}><Plus /> Income</Button><Button onClick={() => setDlg('expense')}><Plus /> Expense</Button></Can>} />
      <Tabs defaultValue="expenses">
        <TabsList><TabsTrigger value="expenses">Expenses</TabsTrigger><TabsTrigger value="income">Other income</TabsTrigger></TabsList>
        <TabsContent value="expenses"><DataTable<any> path="/finance/expenses" params={params} searchPlaceholder="Payee, description, reference" toolbar={range}
          columns={[{ key: 'expenseDate', header: 'Date', cell: (r) => fmtDate(r.expenseDate) }, { key: 'payee', header: 'Payee' }, { key: 'account', header: 'Account', cell: (r) => `${r.expenseAccount.code} ${r.expenseAccount.name}` }, { key: 'campus', header: 'Campus', cell: (r) => r.campus.name }, { key: 'method', header: 'Method', cell: (r) => humanize(r.method.toLowerCase()) + (r.bankAccount ? ` · ${r.bankAccount.title}` : '') }, { key: 'amount', header: 'Amount', cell: (r) => <b>{pkr(r.amount)}</b> }, { key: 'je', header: 'Journal', cell: (r) => r.journalEntry?.entryNo }]} /></TabsContent>
        <TabsContent value="income"><DataTable<any> path="/finance/income" params={params} searchPlaceholder="Source" toolbar={range}
          columns={[{ key: 'incomeDate', header: 'Date', cell: (r) => fmtDate(r.incomeDate) }, { key: 'source', header: 'Source' }, { key: 'account', header: 'Account', cell: (r) => `${r.incomeAccount.code} ${r.incomeAccount.name}` }, { key: 'campus', header: 'Campus', cell: (r) => r.campus.name }, { key: 'method', header: 'Method', cell: (r) => humanize(r.method.toLowerCase()) }, { key: 'amount', header: 'Amount', cell: (r) => <b>{pkr(r.amount)}</b> }, { key: 'je', header: 'Journal', cell: (r) => r.journalEntry?.entryNo }]} /></TabsContent>
      </Tabs>
      <FormDialog open={dlg === 'expense'} onOpenChange={() => setDlg(null)} title="Record expense"
        fields={[{ name: 'expenseDate', kind: 'date', required: true, default: todayPk() }, { name: 'expenseAccountId', label: 'Expense account', kind: 'relation', required: true, relation: { path: 'finance/accounts', labelField: 'name', params: { type: 'EXPENSE' }, label: (a) => `${a.code} ${a.name}` } }, { name: 'payee', kind: 'text', required: true }, ...common(c0), { name: 'reference', kind: 'text' }, { name: 'description', kind: 'text', span: 2 }]}
        onSubmit={async (b) => { await api.post('/finance/expenses', b); toast.success('Expense recorded and posted'); setDlg(null); qc.invalidateQueries({ queryKey: ['/finance/expenses'] }); }} />
      <FormDialog open={dlg === 'income'} onOpenChange={() => setDlg(null)} title="Record other income"
        fields={[{ name: 'incomeDate', kind: 'date', required: true, default: todayPk() }, { name: 'incomeAccountId', label: 'Income account', kind: 'relation', required: true, relation: { path: 'finance/accounts', labelField: 'name', params: { type: 'INCOME' }, label: (a) => `${a.code} ${a.name}` } }, { name: 'source', kind: 'text', required: true }, ...common(c0)]}
        onSubmit={async (b) => { await api.post('/finance/income', b); toast.success('Income recorded and posted'); setDlg(null); qc.invalidateQueries({ queryKey: ['/finance/income'] }); }} />
    </RequirePerm>
  );
}
