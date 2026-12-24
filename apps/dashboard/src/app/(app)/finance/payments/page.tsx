'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, Printer, RotateCcw } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Field, Input, NativeSelect, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from '@edusphere/ui';
import { DataTable, SimpleTable } from '@/components/data-table';
import { FormDialog, RelationSelect } from '@/components/form';
import { Can, ConfirmButton, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { StudentPicker, type StudentLite } from '@/components/pickers';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, fmtDateTime, humanize, pkr } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const METHODS = ['CASH', 'BANK_CHALLAN', 'BANK_TRANSFER', 'CHEQUE', 'EASYPAISA', 'JAZZCASH'];
const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
/** decimal-string addition in paisa so no floating-point error reaches the user */
const sumMoney = (vals: string[]) => (vals.reduce((a, v) => a + Math.round(Number(v) * 100), 0) / 100).toFixed(2);

function Collect({ initialStudentId }: { initialStudentId: string | null }) {
  const qc = useQueryClient();
  const [student, setStudent] = useState<StudentLite | null>(null);
  useEffect(() => { if (initialStudentId) api.get<any>(`/students/${initialStudentId}`).then(setStudent).catch(() => undefined); }, [initialStudentId]);
  const open = useQuery({ queryKey: ['open-invoices', student?.id], queryFn: () => api.paged<any>('/finance/invoices', { studentId: student!.id, pageSize: 50, sort: 'dueDate', order: 'asc' }), enabled: !!student });
  const invoices = useMemo(() => (open.data?.data ?? []).filter((i) => ['UNPAID', 'PARTIAL'].includes(i.status)), [open.data]);
  const [picked, setPicked] = useState<string[]>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('CASH');
  const [bankAccountId, setBank] = useState('');
  const [reference, setReference] = useState('');
  const [key, setKey] = useState(newKey);
  const [last, setLast] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPicked(invoices.map((i) => i.id)); setAmount(sumMoney(invoices.map((i) => i.balance))); setLast(null); }, [invoices]);
  const selectedDue = sumMoney(invoices.filter((i) => picked.includes(i.id)).map((i) => i.balance));
  const submit = async () => {
    if (!student) return;
    if (!(Number(amount) > 0)) return toast.error('Enter an amount');
    if (method !== 'CASH' && !reference.trim()) return toast.error('Enter the transaction / cheque / challan reference');
    setBusy(true);
    try {
      // the same idempotency key is reused if this exact submission is retried, so a double click or a network retry can never post twice
      const p = await api.post<any>('/finance/payments', { studentId: student.id, amount, method, reference: reference || null, bankAccountId: bankAccountId || null, invoiceIds: picked.length ? picked : undefined, idempotencyKey: key });
      setLast(p); setKey(newKey()); setReference('');
      toast.success(`Receipt ${p.receiptNo} – ${pkr(p.amount)}`);
      qc.invalidateQueries({ queryKey: ['open-invoices'] }); qc.invalidateQueries({ queryKey: ['/finance/payments'] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_380px]">
      <Card><CardHeader><CardTitle className="text-base">Open challans</CardTitle></CardHeader><CardContent className="space-y-3">
        <StudentPicker value={student} onChange={(s) => { setStudent(s); setKey(newKey()); }} required />
        {student && <QueryState q={open}>
          {invoices.length ? <SimpleTable<any> rows={invoices} columns={[
            { key: 'sel', header: '', cell: (i) => <Checkbox checked={picked.includes(i.id)} onCheckedChange={(c) => setPicked(c ? [...picked, i.id] : picked.filter((x) => x !== i.id))} aria-label={`Select ${i.challanNo}`} /> },
            { key: 'challanNo', header: 'Challan' }, { key: 'description', header: 'For' }, { key: 'dueDate', header: 'Due', cell: (i) => fmtDate(i.dueDate) },
            { key: 'total', header: 'Total', cell: (i) => pkr(i.total) }, { key: 'balance', header: 'Balance', cell: (i) => <b>{pkr(i.balance)}</b> },
          ]} /> : <p className="text-sm text-muted-foreground">No open challans. Any amount received is kept as an advance and used for the next challan.</p>}
          {invoices.length > 0 && <p className="text-sm">Selected due: <b>{pkr(selectedDue)}</b> <Button size="sm" variant="link" onClick={() => setAmount(selectedDue)}>Use this amount</Button></p>}
        </QueryState>}
      </CardContent></Card>
      <Card><CardHeader><CardTitle className="text-base">Receive payment</CardTitle></CardHeader><CardContent className="space-y-3">
        <Field label="Amount (Rs.)" required><Input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} inputMode="decimal" className="text-lg font-semibold" /></Field>
        <Field label="Method" required><NativeSelect value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{humanize(m.toLowerCase())}</option>)}</NativeSelect></Field>
        {method !== 'CASH' && <>
          <Field label="Bank account" hint="Empty = the campus's default bank account"><RelationSelect f={{ name: 'bankAccountId', kind: 'relation', relation: { path: 'finance/bank-accounts', labelField: 'title' } }} value={bankAccountId} onChange={setBank} /></Field>
          <Field label="Reference" required hint="Transaction ID, cheque no. or stamped challan no."><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
        </>}
        <Button className="w-full" size="lg" onClick={submit} loading={busy} disabled={!student}><Banknote /> Record payment</Button>
        {last && <div className="rounded-md border border-success/40 bg-success/5 p-3 text-sm">
          <p className="font-semibold">Receipt {last.receiptNo}</p><p>{pkr(last.amount)} · {humanize(last.method.toLowerCase())}{Number(last.unallocated) > 0 ? ` · advance ${pkr(last.unallocated)}` : ''}</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={() => api.download(`/finance/payments/${last.id}/receipt.pdf`)}><Printer /> Print receipt</Button>
        </div>}
        <p className="text-xs text-muted-foreground">Online JazzCash/Easypaisa payments are confirmed by the gateway callback, not entered here, unless reconciling a payment you have verified in the merchant portal.</p>
      </CardContent></Card>
    </div>
  );
}

function PaymentHistory() {
  const [method, setMethod] = useState('');
  const [reversing, setReversing] = useState<any | null>(null);
  const qc = useQueryClient();
  return (
    <>
      <DataTable<any> path="/finance/payments" params={{ method: method || undefined }} searchPlaceholder="Receipt no., student, reference"
        toolbar={<NativeSelect className="w-40" value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Method"><option value="">All methods</option>{[...METHODS, 'ONLINE_GATEWAY'].map((m) => <option key={m} value={m}>{humanize(m.toLowerCase())}</option>)}</NativeSelect>}
        columns={[
          { key: 'receiptNo', header: 'Receipt' }, { key: 'student', header: 'Student', cell: (p) => `${p.student.firstName} ${p.student.lastName} (${p.student.registrationNo})` },
          { key: 'receivedAt', header: 'Received', cell: (p) => fmtDateTime(p.receivedAt) }, { key: 'method', header: 'Method', cell: (p) => humanize(p.method.toLowerCase()) },
          { key: 'reference', header: 'Ref.' }, { key: 'amount', header: 'Amount', cell: (p) => <b>{pkr(p.amount)}</b> }, { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
        ]}
        rowActions={(p) => <>
          <Button variant="ghost" size="icon" title="Receipt" onClick={() => api.download(`/finance/payments/${p.id}/receipt.pdf`)}><Printer className="h-4 w-4" /></Button>
          {p.status === 'COMPLETED' && <Can perm="payments:approve"><Button variant="ghost" size="icon" title="Reverse" onClick={() => setReversing(p)}><RotateCcw className="h-4 w-4 text-destructive" /></Button></Can>}
        </>} />
      <FormDialog open={!!reversing} onOpenChange={() => setReversing(null)} title={`Reverse receipt ${reversing?.receiptNo ?? ''}`} submitLabel="Reverse payment"
        fields={[{ name: 'reason', kind: 'textarea', required: true, hint: 'Posted transactions are never deleted: a reversing journal entry is created and the challans reopen.' }]}
        onSubmit={async (b) => { await api.post(`/finance/payments/${reversing.id}/reverse`, b); toast.success('Payment reversed'); setReversing(null); qc.invalidateQueries({ queryKey: ['/finance/payments'] }); }} />
    </>
  );
}

function Refunds() {
  const [status, setStatus] = useState('PENDING');
  const [requesting, setRequesting] = useState(false);
  const [student, setStudent] = useState<StudentLite | null>(null);
  const [deciding, setDeciding] = useState<any | null>(null);
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['/finance/refunds'] });
  return (
    <>
      <DataTable<any> path="/finance/refunds" params={{ status: status || undefined }} searchable={false}
        toolbar={<><NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All</option><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></NativeSelect><Can perm="fees:create"><Button size="sm" onClick={() => setRequesting(true)}>Request refund</Button></Can></>}
        columns={[
          { key: 'student', header: 'Student', cell: (r) => `${r.student.firstName} ${r.student.lastName} (${r.student.registrationNo})` }, { key: 'type', header: 'Type', cell: (r) => humanize(r.type.toLowerCase()) },
          { key: 'payment', header: 'Receipt', cell: (r) => r.payment?.receiptNo ?? '—' }, { key: 'amount', header: 'Amount', cell: (r) => pkr(r.amount) }, { key: 'reason', header: 'Reason' },
          { key: 'createdAt', header: 'Requested', cell: (r) => fmtDate(r.createdAt) }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        ]}
        rowActions={(r) => r.status === 'PENDING' ? <Can perm="fees:approve"><Button size="sm" variant="outline" onClick={() => setDeciding(r)}>Decide</Button></Can> : null} />
      <FormDialog open={requesting} onOpenChange={setRequesting} title="Request refund" fields={[{ name: 'type', kind: 'select', required: true, options: ['FEE_REFUND', 'SECURITY_DEPOSIT'], default: 'FEE_REFUND' }, { name: 'amount', kind: 'money', required: true }, { name: 'reason', kind: 'textarea', required: true }]}
        onSubmit={async (b) => { if (!student) throw new Error('Choose a student'); await api.post('/finance/refunds', { ...b, studentId: student.id }); toast.success('Refund requested; it needs approval'); setRequesting(false); setStudent(null); refresh(); }}>
        <StudentPicker value={student} onChange={setStudent} required />
      </FormDialog>
      <FormDialog open={!!deciding} onOpenChange={() => setDeciding(null)} title={`Refund ${deciding ? pkr(deciding.amount) : ''}`}
        fields={[{ name: 'decision', kind: 'select', required: true, options: [{ value: 'approve', label: 'Approve and pay' }, { value: 'reject', label: 'Reject' }] }, { name: 'bankAccountId', label: 'Paid from bank account (empty = cash)', kind: 'relation', relation: { path: 'finance/bank-accounts', labelField: 'title' }, showIf: { field: 'decision', in: ['approve'] } }]}
        onSubmit={async (b) => { await api.post(`/finance/refunds/${deciding.id}/decision`, { approve: b.decision === 'approve', bankAccountId: b.bankAccountId ?? null }); toast.success('Decision saved'); setDeciding(null); refresh(); }} />
    </>
  );
}

function Payments() {
  const sp = useSearchParams();
  const { can } = useSession();
  return (
    <RequirePerm perm="payments:read">
      <PageHeader title="Payments" crumbs={[{ label: 'Finance', href: '/finance' }, { label: 'Payments' }]} />
      <Tabs defaultValue={can('payments:create') ? 'collect' : 'history'}>
        <TabsList>{can('payments:create') && <TabsTrigger value="collect">Collect</TabsTrigger>}<TabsTrigger value="history">Receipts</TabsTrigger><TabsTrigger value="refunds">Refunds</TabsTrigger></TabsList>
        <TabsContent value="collect"><Collect initialStudentId={sp.get('studentId')} /></TabsContent>
        <TabsContent value="history"><PaymentHistory /></TabsContent>
        <TabsContent value="refunds"><Refunds /></TabsContent>
      </Tabs>
    </RequirePerm>
  );
}
export default function Page() { return <Suspense><Payments /></Suspense>; }
