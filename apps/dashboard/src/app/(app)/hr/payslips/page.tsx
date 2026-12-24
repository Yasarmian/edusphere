'use client';
import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import { Button, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { PageHeader, QueryState } from '@/components/page';
import { api } from '@/lib/api';
import { pkr } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function MyPayslips() {
  const q = useQuery({ queryKey: ['my-slips'], queryFn: () => api.get<any[]>('/payroll/slips/mine') });
  return (
    <>
      <PageHeader title="My payslips" description="Payslips appear once payroll is approved." crumbs={[{ label: 'HR' }, { label: 'My payslips' }]} />
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="No payslips yet" columns={[
          { key: 'month', header: 'Month', cell: (p) => p.run.month }, { key: 'grossPay', header: 'Gross', cell: (p) => pkr(p.grossPay) }, { key: 'tax', header: 'Tax', cell: (p) => pkr(p.tax) },
          { key: 'deductions', header: 'Deductions', cell: (p) => pkr(p.deductions) }, { key: 'netPay', header: 'Net', cell: (p) => <b>{pkr(p.netPay)}</b> }, { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.run.status} /> },
          { key: 'pdf', header: '', cell: (p) => <Button size="sm" variant="outline" onClick={() => api.download(`/payroll/slips/${p.id}/pdf`)}><FileText /> PDF</Button> },
        ]} />
      </QueryState>
    </>
  );
}
