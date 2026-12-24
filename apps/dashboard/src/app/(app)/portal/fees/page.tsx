'use client';
import { useQuery } from '@tanstack/react-query';
import { CreditCard, FileDown } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, CardContent, CardHeader, CardTitle, Stat, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { PageHeader, QueryState } from '@/components/page';
import { usePortalChild } from '@/components/portal';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, pkr } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Sends the browser to the gateway's hosted payment page with the signed fields from the API. */
function postToGateway(actionUrl: string, fields: Record<string, string>) {
  const form = document.createElement('form');
  form.method = 'POST'; form.action = actionUrl;
  for (const [k, v] of Object.entries(fields)) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; form.appendChild(i); }
  document.body.appendChild(form); form.submit();
}

function Fees() {
  const { child } = usePortalChild();
  const sp = useSearchParams();
  const inv = useQuery({ queryKey: ['portal-invoices', child.id], queryFn: () => api.paged<any>('/finance/invoices', { studentId: child.id, pageSize: 100 }) });
  const ledger = useQuery({ queryKey: ['portal-ledger', child.id], queryFn: () => api.get<any>(`/finance/students/${child.id}/ledger`) });
  const gw = useQuery({ queryKey: ['gateways'], queryFn: () => api.get<any>('/finance/gateways/status') });
  const [paying, setPaying] = useState('');
  useEffect(() => {
    const p = sp.get('payment');
    if (p === 'success') toast.success('Payment received. Your receipt is in the payment history below.');
    else if (p === 'failed') toast.error('The payment was not completed. No amount was recorded.');
    else if (p === 'unverified') toast.error('We could not verify the payment response. If money was deducted, contact the accounts office with your transaction reference.');
  }, [sp]);
  const online = gw.data && (gw.data.jazzcash.configured || gw.data.easypaisa.configured);
  const pay = async (provider: 'JAZZCASH' | 'EASYPAISA', invoiceId: string) => {
    setPaying(invoiceId + provider);
    try { const r = await api.post<{ actionUrl: string; fields: Record<string, string> }>(`/finance/gateways/${provider}/initiate`, { invoiceId }); postToGateway(r.actionUrl, r.fields); }
    catch (e) { toast.error(errorMessage(e)); setPaying(''); }
  };
  const open = inv.data?.data.filter((i) => ['UNPAID', 'PARTIAL'].includes(i.status)) ?? [];
  return (
    <>
      <PageHeader title="Fees" description={`${child.firstName} ${child.lastName} · ${child.registrationNo}`} />
      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Outstanding" value={pkr(child.outstanding)} tone={Number(child.outstanding) > 0 ? 'warning' : 'success'} />
        <Stat label="Unpaid challans" value={open.length} />
        <Stat label="Earliest due date" value={child.nextDue ? fmtDate(child.nextDue) : '—'} />
      </div>
      {!online && gw.data && <p className="mt-3 rounded-md bg-muted p-3 text-sm">Online payment is not enabled by the school. Download the challan and pay at any of the banks printed on it; payments appear here once the accounts office records them.</p>}
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Challans</CardTitle></CardHeader><CardContent>
        <QueryState q={inv}><SimpleTable<any> rows={inv.data?.data} empty="No challans" columns={[
          { key: 'challanNo', header: 'Challan' }, { key: 'description', header: 'Description' }, { key: 'dueDate', header: 'Due', cell: (i) => fmtDate(i.dueDate) },
          { key: 'total', header: 'Amount', cell: (i) => pkr(i.total) }, { key: 'balance', header: 'Balance', cell: (i) => pkr(i.balance) }, { key: 'status', header: 'Status', cell: (i) => <StatusBadge status={i.status} /> },
          { key: 'x', header: '', cell: (i) => <div className="flex justify-end gap-1">
            <Button size="sm" variant="outline" onClick={() => api.download(`/finance/invoices/${i.id}/challan.pdf`, undefined, { open: true })}><FileDown /> Challan</Button>
            {Number(i.balance) > 0 && gw.data?.jazzcash.configured && <Button size="sm" loading={paying === i.id + 'JAZZCASH'} onClick={() => pay('JAZZCASH', i.id)}><CreditCard /> JazzCash</Button>}
            {Number(i.balance) > 0 && gw.data?.easypaisa.configured && <Button size="sm" loading={paying === i.id + 'EASYPAISA'} onClick={() => pay('EASYPAISA', i.id)}><CreditCard /> Easypaisa</Button>}
          </div> },
        ]} /></QueryState>
      </CardContent></Card>
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Statement</CardTitle></CardHeader><CardContent>
        <QueryState q={ledger}><SimpleTable<any> rows={ledger.data?.rows} empty="No transactions" columns={[
          { key: 'date', header: 'Date', cell: (r) => fmtDate(r.date) }, { key: 'ref', header: 'Reference' }, { key: 'description', header: 'Description' },
          { key: 'debit', header: 'Charged', cell: (r) => (Number(r.debit) ? pkr(r.debit) : '') }, { key: 'credit', header: 'Paid', cell: (r) => (Number(r.credit) ? pkr(r.credit) : '') }, { key: 'balance', header: 'Balance', cell: (r) => pkr(r.balance) },
        ]} /></QueryState>
      </CardContent></Card>
    </>
  );
}
export default function Page() { return <Suspense><Fees /></Suspense>; }
