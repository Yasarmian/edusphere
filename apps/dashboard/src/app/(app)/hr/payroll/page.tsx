'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime, pkr, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Payroll() {
  const router = useRouter();
  const qc = useQueryClient();
  const { campusId, me } = useSession();
  const q = useQuery({ queryKey: ['payroll-runs', campusId], queryFn: () => api.get<any[]>('/payroll/runs', { campusId: campusId || undefined }) });
  const [gen, setGen] = useState(false);
  return (
    <RequirePerm perm="payroll:read">
      <PageHeader title="Payroll" description="Draft → Approved (salary expense posted) → Paid (bank/cash payment posted). Tax, allowances, deductions and loan installments come from configuration, not code." crumbs={[{ label: 'HR' }, { label: 'Payroll' }]}
        actions={<Can perm="payroll:create"><Button onClick={() => setGen(true)}><Plus /> Generate payroll</Button></Can>} />
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="No payroll runs yet" columns={[
          { key: 'month', header: 'Month', cell: (r) => <button className="font-medium text-primary hover:underline" onClick={() => router.push(`/hr/payroll/${r.id}`)}>{r.month}</button> },
          { key: 'campus', header: 'Campus', cell: (r) => me.campuses.find((c) => c.id === r.campusId)?.name ?? '—' }, { key: 'n', header: 'Employees', cell: (r) => r._count.payrolls },
          { key: 'totalGross', header: 'Gross', cell: (r) => pkr(r.totalGross) }, { key: 'totalNet', header: 'Net', cell: (r) => <b>{pkr(r.totalNet)}</b> },
          { key: 'approvedAt', header: 'Approved', cell: (r) => r.approvedAt ? fmtDateTime(r.approvedAt) : '—' }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        ]} />
      </QueryState>
      <FormDialog open={gen} onOpenChange={setGen} title="Generate payroll" submitLabel="Generate draft"
        fields={[{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId || me.campuses[0]?.id }, { name: 'month', kind: 'text', required: true, default: todayPk().slice(0, 7), hint: 'YYYY-MM. Regenerating a draft month recalculates it.' }]}
        onSubmit={async (b) => { const r = await api.post<{ id: string }>('/payroll/runs', b); toast.success('Payroll generated'); qc.invalidateQueries({ queryKey: ['payroll-runs'] }); router.push(`/hr/payroll/${r.id}`); }} />
    </RequirePerm>
  );
}
