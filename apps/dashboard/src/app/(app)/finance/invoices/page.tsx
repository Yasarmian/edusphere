'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Clock, Eye, FilePlus2, Printer, XCircle } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Checkbox, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, StatusBadge } from '@edusphere/ui';
import { DataTable, SimpleTable } from '@/components/data-table';
import { FormDialog, RelationSelect } from '@/components/form';
import { Can, ConfirmButton, KeyValue, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { StudentPicker, type StudentLite } from '@/components/pickers';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, pkr, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
function InvoiceDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['invoice', id], queryFn: () => api.get<any>(`/finance/invoices/${id}`) });
  const i = q.data;
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent wide>
        <DialogHeader><DialogTitle>Challan {i?.challanNo}</DialogTitle></DialogHeader>
        <QueryState q={q}>{i && <div className="space-y-4">
          <KeyValue cols={3} items={[['Student', `${i.student.firstName} ${i.student.lastName} (${i.student.registrationNo})`], ['Father', i.student.fatherName], ['Status', <StatusBadge key="s" status={i.status} />], ['Period', i.period], ['Issued', fmtDate(i.issueDate)], ['Due', fmtDate(i.dueDate)]]} />
          <SimpleTable<any> rows={i.items} columns={[{ key: 'description', header: 'Item' }, { key: 'amount', header: 'Amount', cell: (r: any) => pkr(r.amount) }, { key: 'discount', header: 'Discount', cell: (r: any) => Number(r.discount) ? pkr(r.discount) : '' }, { key: 'netAmount', header: 'Net', cell: (r: any) => pkr(r.netAmount) }]} />
          <div className="ms-auto w-64 space-y-1 text-sm">
            <p className="flex justify-between"><span>Subtotal</span><span>{pkr(i.subtotal)}</span></p><p className="flex justify-between"><span>Discounts</span><span>−{pkr(i.discountTotal)}</span></p><p className="flex justify-between"><span>Fines</span><span>{pkr(i.fineTotal)}</span></p>
            <p className="flex justify-between border-t pt-1 font-semibold"><span>Total</span><span>{pkr(i.total)}</span></p><p className="flex justify-between"><span>Paid</span><span>{pkr(i.paidAmount)}</span></p><p className="flex justify-between font-bold text-destructive"><span>Balance</span><span>{pkr(i.balance)}</span></p>
          </div>
          {i.allocations.length > 0 && <div><p className="mb-1 text-sm font-medium">Payments</p><SimpleTable<any> rows={i.allocations} columns={[{ key: 'r', header: 'Receipt', cell: (a: any) => a.payment.receiptNo }, { key: 'd', header: 'Date', cell: (a: any) => fmtDateTime(a.payment.receivedAt) }, { key: 'amount', header: 'Allocated', cell: (a: any) => pkr(a.amount) }]} /></div>}
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => api.download(`/finance/invoices/${id}/challan.pdf`)}><Printer /> Challan (3 copies)</Button>
            {i.status === 'UNPAID' && <Can perm="fees:delete"><ConfirmButton title="Cancel this challan?" reason="Reason" description="A reversing ledger entry is posted. Challans with payments cannot be cancelled." onConfirm={async (reason) => { await api.post(`/finance/invoices/${id}/cancel`, { reason }); toast.success('Challan cancelled'); qc.invalidateQueries({ queryKey: ['/finance/invoices'] }); onClose(); }}><XCircle /> Cancel challan</ConfirmButton></Can>}
          </div>
        </div>}</QueryState>
      </DialogContent>
    </Dialog>
  );
}

function Generate({ onClose }: { onClose: () => void }) {
  const { campusId, sessionId, me } = useSession();
  const qc = useQueryClient();
  const month = todayPk().slice(0, 7);
  return (
    <FormDialog open onOpenChange={onClose} title="Generate fee challans" submitLabel="Generate"
      fields={[
        { name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId || me.campuses[0]?.id },
        { name: 'sessionId', kind: 'relation', required: true, relation: { path: 'academic-sessions', labelField: 'name' }, default: sessionId },
        { name: 'classId', label: 'Class (empty = all)', kind: 'relation', relation: { path: 'classes', labelField: 'name' } },
        { name: 'sectionId', label: 'Section (empty = all)', kind: 'relation', relation: { path: 'sections', labelField: 'name', dependsOn: ['classId', 'campusId'] } },
        { name: 'period', kind: 'text', required: true, default: month, hint: 'YYYY-MM, YYYY-Q1…Q4, YYYY-S1/S2 or YYYY-Y' },
        { name: 'frequencies', label: 'Include fee frequencies', kind: 'tags', default: 'MONTHLY', hint: 'Comma-separated: ONE_TIME, MONTHLY, QUARTERLY, SEMESTER, ANNUAL' },
        { name: 'issueDate', kind: 'date', required: true, default: todayPk() }, { name: 'dueDate', kind: 'date', required: true },
        { name: 'description', kind: 'text' }, { name: 'includePreviousBalance', label: 'Show previous unpaid balance on challan', kind: 'boolean', default: true },
      ]}
      onSubmit={async (b) => {
        const r = await api.post<{ created: number; skipped: number; failed: number }>('/finance/invoices/generate', { ...b, frequencies: (b.frequencies as string[]).map((f) => f.toUpperCase()) });
        toast.success(`${r.created} challans created${r.skipped ? `, ${r.skipped} skipped (already billed for this period)` : ''}`);
        qc.invalidateQueries({ queryKey: ['/finance/invoices'] }); onClose();
      }} />
  );
}

function Invoices() {
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [status, setStatus] = useState(sp.get('status') === 'OVERDUE' ? '' : sp.get('status') ?? '');
  const [overdue, setOverdue] = useState(sp.get('status') === 'OVERDUE');
  const [period, setPeriod] = useState('');
  const [student, setStudent] = useState<StudentLite | null>(null);
  const [open, setOpen] = useState<string | null>(sp.get('invoice'));
  const [gen, setGen] = useState(false);
  const studentParam = sp.get('studentId');
  useEffect(() => { if (studentParam) api.get<any>(`/students/${studentParam}`).then((s) => setStudent(s)).catch(() => undefined); }, [studentParam]);
  return (
    <RequirePerm perm="fees:read">
      <PageHeader title="Fee challans" description="Bank challans in three copies (bank, school, student). Payments allocate oldest-first." crumbs={[{ label: 'Finance', href: '/finance' }, { label: 'Challans' }]}
        actions={<>
          <Can perm="fees:update"><ConfirmButton size="default" title="Apply late-payment fines?" description="Adds the configured fine to every overdue unpaid challan that hasn't been fined yet. Safe to run more than once." onConfirm={async () => { const r = await api.post<{ updated: number }>('/finance/invoices/apply-late-fines'); toast.success(`Fines updated on ${r.updated} challans`); qc.invalidateQueries({ queryKey: ['/finance/invoices'] }); }}><Clock /> Apply late fines</ConfirmButton></Can>
          <Can perm="fees:create"><Button onClick={() => setGen(true)}><FilePlus2 /> Generate challans</Button></Can>
        </>} />
      <div className="mb-3 max-w-md"><StudentPicker value={student} onChange={setStudent} label="Filter by student" /></div>
      <DataTable<any> path="/finance/invoices" params={{ status: status || undefined, overdue: overdue || undefined, period: period || undefined, studentId: student?.id }} searchPlaceholder="Challan no., student, reg. no." exportPath={undefined}
        onRowClick={(r) => setOpen(r.id)}
        toolbar={<>
          <NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{['UNPAID', 'PARTIAL', 'PAID', 'CANCELLED'].map((s) => <option key={s} value={s}>{s.toLowerCase()}</option>)}</NativeSelect>
          <Input className="w-32" placeholder="Period" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Period" />
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={overdue} onCheckedChange={(c) => setOverdue(!!c)} /> Overdue only</label>
        </>}
        columns={[
          { key: 'challanNo', header: 'Challan', sort: 'challanNo' }, { key: 'student', header: 'Student', cell: (r) => `${r.student.firstName} ${r.student.lastName} (${r.student.registrationNo})` },
          { key: 'description', header: 'Description' }, { key: 'dueDate', header: 'Due', sort: 'dueDate', cell: (r) => <span className={r.status !== 'PAID' && r.dueDate < new Date().toISOString() ? 'text-destructive' : ''}>{fmtDate(r.dueDate)}</span> },
          { key: 'total', header: 'Total', cell: (r) => pkr(r.total) }, { key: 'balance', header: 'Balance', cell: (r) => Number(r.balance) ? <b>{pkr(r.balance)}</b> : '—' },
          { key: 'status', header: 'Status', cell: (r) => <span className="flex items-center gap-1"><StatusBadge status={r.status} />{Number(r.fineTotal) > 0 && <Badge variant="warning">fined</Badge>}</span> },
        ]}
        rowActions={(r) => <><Button variant="ghost" size="icon" title="View" onClick={() => setOpen(r.id)}><Eye className="h-4 w-4" /></Button><Button variant="ghost" size="icon" title="Print challan" onClick={() => api.download(`/finance/invoices/${r.id}/challan.pdf`)}><Printer className="h-4 w-4" /></Button></>} />
      {open && <InvoiceDialog id={open} onClose={() => setOpen(null)} />}
      {gen && <Generate onClose={() => setGen(false)} />}
    </RequirePerm>
  );
}
export default function Page() { return <Suspense><Invoices /></Suspense>; }
