'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, FileText, Landmark } from 'lucide-react';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, ConfirmButton, PageHeader, QueryState } from '@/components/page';
import { api } from '@/lib/api';
import { pkr } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function PayrollRun({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['payroll-run', id], queryFn: () => api.get<any>(`/payroll/runs/${id}`) });
  const [paying, setPaying] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ['payroll-run', id] }); qc.invalidateQueries({ queryKey: ['payroll-runs'] }); };
  const r = q.data;
  const sum = (k: string) => pkr(((r?.payrolls ?? []).reduce((a: number, p: any) => a + Math.round(Number(p[k]) * 100), 0) / 100).toFixed(2));
  return (
    <QueryState q={q}>{r && (
      <div>
        <PageHeader crumbs={[{ label: 'Payroll', href: '/hr/payroll' }, { label: r.month }]} title={<span className="flex items-center gap-3">Payroll {r.month} <StatusBadge status={r.status} /></span>}
          actions={<>
            {r.status === 'DRAFT' && <Can perm="payroll:approve"><ConfirmButton variant="default" size="default" title="Approve this payroll?" description="Salary expense, tax withheld and deductions are posted to the ledger. The run can no longer be regenerated." onConfirm={async () => { await api.post(`/payroll/runs/${id}/approve`); toast.success('Payroll approved and posted'); refresh(); }}><CheckCircle2 /> Approve</ConfirmButton></Can>}
            {r.status === 'APPROVED' && <Can perm="payroll:approve"><Button onClick={() => setPaying(true)}><Landmark /> Mark as paid</Button></Can>}
          </>} />
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <Card className="p-4"><p className="text-xs text-muted-foreground">Employees</p><p className="text-xl font-bold">{r.payrolls.length}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Gross</p><p className="text-xl font-bold">{sum('grossPay')}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Tax withheld</p><p className="text-xl font-bold">{sum('tax')}</p></Card>
          <Card className="p-4"><p className="text-xs text-muted-foreground">Net payable</p><p className="text-xl font-bold">{sum('netPay')}</p></Card>
        </div>
        <SimpleTable<any> rows={r.payrolls} columns={[
          { key: 'emp', header: 'Employee', cell: (p) => `${p.employee.firstName} ${p.employee.lastName} (${p.employee.employeeNo})` }, { key: 'basicSalary', header: 'Basic', cell: (p) => pkr(p.basicSalary) },
          { key: 'allowances', header: 'Allowances', cell: (p) => pkr(p.allowances) }, { key: 'deductions', header: 'Deductions', cell: (p) => pkr(p.deductions) }, { key: 'tax', header: 'Tax', cell: (p) => pkr(p.tax) },
          { key: 'netPay', header: 'Net', cell: (p) => <b>{pkr(p.netPay)}</b> }, { key: 'bank', header: 'Account', cell: (p) => p.employee.bankAccountNo ?? 'Cash/cheque' },
          { key: 'slip', header: '', cell: (p) => <Button size="sm" variant="ghost" onClick={() => api.download(`/payroll/slips/${p.id}/pdf`)}><FileText /> Slip</Button> },
        ]} />
        <FormDialog open={paying} onOpenChange={setPaying} title="Pay salaries" submitLabel="Record payment" fields={[{ name: 'bankAccountId', label: 'Paid from bank account (empty = cash)', kind: 'relation', nullable: true, relation: { path: 'finance/bank-accounts', labelField: 'title' } }]}
          onSubmit={async (b) => { await api.post(`/payroll/runs/${id}/pay`, b); toast.success('Salaries marked as paid and posted'); setPaying(false); refresh(); }} />
      </div>
    )}</QueryState>
  );
}
