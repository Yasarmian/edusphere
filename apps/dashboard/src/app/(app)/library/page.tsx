'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookDown, BookUp, RefreshCw, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Field, Input, NativeSelect, Stat, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { StudentPicker, type StudentLite } from '@/components/pickers';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, pkr } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const who = (m: any) => m?.student ? `${m.student.firstName} ${m.student.lastName} (${m.student.registrationNo})` : m?.employee ? `${m.employee.firstName} ${m.employee.lastName} (${m.employee.employeeNo})` : '—';

function Desk() {
  const qc = useQueryClient();
  const [issue, setIssue] = useState({ copyBarcode: '', memberCardNo: '', dueDate: '' });
  const [ret, setRet] = useState({ copyBarcode: '', condition: 'OK' });
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<any>, ok: (r: any) => string) => { setBusy(true); try { const r = await fn(); toast.success(ok(r)); qc.invalidateQueries({ queryKey: ['/library/issues'] }); qc.invalidateQueries({ queryKey: ['library-report'] }); return true; } catch (e) { toast.error(errorMessage(e)); return false; } finally { setBusy(false); } };
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><BookUp className="h-4 w-4" /> Issue a book</CardTitle></CardHeader><CardContent>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.post('/library/issue', { ...issue, dueDate: issue.dueDate || undefined }), (r) => `Issued; due ${fmtDate(r.dueDate)}`)) setIssue({ copyBarcode: '', memberCardNo: issue.memberCardNo, dueDate: '' }); }}>
          <Field label="Member card no." required><Input value={issue.memberCardNo} onChange={(e) => setIssue({ ...issue, memberCardNo: e.target.value })} placeholder="Scan or type, e.g. LIB-SCH-2026-0050" /></Field>
          <Field label="Copy barcode" required><Input value={issue.copyBarcode} onChange={(e) => setIssue({ ...issue, copyBarcode: e.target.value })} placeholder="Scan the book barcode" /></Field>
          <Field label="Due date" hint="Empty = member's loan period"><Input type="date" value={issue.dueDate} onChange={(e) => setIssue({ ...issue, dueDate: e.target.value })} /></Field>
          <Button type="submit" loading={busy} disabled={!issue.copyBarcode || !issue.memberCardNo}>Issue</Button>
        </form>
      </CardContent></Card>
      <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><BookDown className="h-4 w-4" /> Return a book</CardTitle></CardHeader><CardContent>
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.post('/library/return', ret), (r) => r.fines?.length ? `Returned ${r.daysLate ? `${r.daysLate} day(s) late` : ''}; fines ${r.fines.map((f: any) => pkr(f.amount)).join(' + ')}` : 'Returned on time')) setRet({ copyBarcode: '', condition: 'OK' }); }}>
          <Field label="Copy barcode" required><Input value={ret.copyBarcode} onChange={(e) => setRet({ ...ret, copyBarcode: e.target.value })} placeholder="Scan the book barcode" /></Field>
          <Field label="Condition"><NativeSelect value={ret.condition} onChange={(e) => setRet({ ...ret, condition: e.target.value })}><option value="OK">Good</option><option value="DAMAGED">Damaged</option><option value="LOST">Lost (charges replacement)</option></NativeSelect></Field>
          <Button type="submit" loading={busy} disabled={!ret.copyBarcode}>Return</Button>
        </form>
      </CardContent></Card>
    </div>
  );
}

function Issues() {
  const [overdue, setOverdue] = useState(false);
  const [status, setStatus] = useState('ISSUED');
  const qc = useQueryClient();
  return (
    <DataTable<any> path="/library/issues" params={{ status: status || undefined, overdue: overdue || undefined }} searchable={false}
      toolbar={<><NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All</option><option value="ISSUED">Issued</option><option value="RETURNED">Returned</option><option value="LOST">Lost</option></NativeSelect><label className="flex items-center gap-2 text-sm"><Checkbox checked={overdue} onCheckedChange={(c) => setOverdue(!!c)} /> Overdue only</label></>}
      columns={[
        { key: 'book', header: 'Book', cell: (i) => <div><p className="font-medium">{i.copy.book.title}</p><p className="text-xs text-muted-foreground">{i.copy.barcode}</p></div> },
        { key: 'member', header: 'Member', cell: (i) => <div><p>{who(i.member)}</p><p className="text-xs text-muted-foreground">{i.member.cardNo}</p></div> },
        { key: 'issuedAt', header: 'Issued', cell: (i) => fmtDate(i.issuedAt) }, { key: 'dueDate', header: 'Due', cell: (i) => <span className={!i.returnedAt && i.dueDate < new Date().toISOString() ? 'font-semibold text-destructive' : ''}>{fmtDate(i.dueDate)}</span> },
        { key: 'returnedAt', header: 'Returned', cell: (i) => fmtDate(i.returnedAt) }, { key: 'fine', header: 'Fine', cell: (i) => i.fines?.length ? i.fines.map((f: any) => <Badge key={f.id} variant={f.status === 'PAID' ? 'success' : 'warning'}>{pkr(f.amount)}</Badge>) : '' },
        { key: 'status', header: 'Status', cell: (i) => <StatusBadge status={i.status} /> },
      ]}
      rowActions={(i) => i.status === 'ISSUED' ? <Can perm="library:update"><Button size="sm" variant="ghost" onClick={async () => { try { const r = await api.post<any>(`/library/issues/${i.id}/renew`); toast.success(`Renewed to ${fmtDate(r.dueDate)}`); qc.invalidateQueries({ queryKey: ['/library/issues'] }); } catch (e) { toast.error(errorMessage(e)); } }}><RefreshCw /> Renew</Button></Can> : null} />
  );
}

function Members() {
  const { campusId, me } = useSession();
  const [adding, setAdding] = useState(false);
  const [student, setStudent] = useState<StudentLite | null>(null);
  const qc = useQueryClient();
  return (
    <>
      <DataTable<any> path="/library/members" params={{ campusId: campusId || undefined }} searchPlaceholder="Card no., name, reg./employee no."
        toolbar={<Can perm="library:create"><Button size="sm" onClick={() => setAdding(true)}><UserPlus /> New member</Button></Can>}
        columns={[{ key: 'cardNo', header: 'Card no.' }, { key: 'who', header: 'Member', cell: (m) => who(m) }, { key: 'kind', header: 'Type', cell: (m) => (m.student ? 'Student' : 'Staff') }, { key: 'limits', header: 'Limits', cell: (m) => `${m.maxBooks} books · ${m.loanDays} days` }, { key: 'out', header: 'Books out', cell: (m) => m._count.issues }, { key: 'isActive', header: 'Active', cell: (m) => (m.isActive ? 'Yes' : 'No') }]} />
      <FormDialog open={adding} onOpenChange={setAdding} title="New library member (student)" fields={[{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId || me.campuses[0]?.id }, { name: 'maxBooks', kind: 'number', default: 3 }, { name: 'loanDays', kind: 'number', default: 14 }]}
        onSubmit={async (b) => { if (!student) throw new Error('Choose a student'); const r = await api.post<any>('/library/members', { ...b, studentId: student.id }); toast.success(`Card ${r.cardNo} created`); setAdding(false); setStudent(null); qc.invalidateQueries({ queryKey: ['/library/members'] }); }}>
        <StudentPicker value={student} onChange={setStudent} required />
      </FormDialog>
    </>
  );
}

export default function Library() {
  const rep = useQuery({ queryKey: ['library-report'], queryFn: () => api.get<any>('/library/report') });
  const { can } = useSession();
  return (
    <RequirePerm perm="library:read">
      <PageHeader title="Library" description="Issue and return by scanning barcodes. Late fines are calculated on return from the library settings." crumbs={[{ label: 'Library' }]} />
      <div className="mb-4 grid gap-4 sm:grid-cols-4">
        <Stat label="Available copies" value={rep.data?.copies?.AVAILABLE ?? '…'} /><Stat label="Issued" value={rep.data?.copies?.ISSUED ?? '…'} />
        <Stat label="Overdue" value={rep.data?.overdue ?? '…'} tone="warning" /><Stat label="Unpaid fines" value={rep.data ? pkr(rep.data.fines?.UNPAID ?? '0') : '…'} tone="destructive" />
      </div>
      <Tabs defaultValue={can('library:create') ? 'desk' : 'issues'}>
        <TabsList>{can('library:create') && <TabsTrigger value="desk">Issue / return</TabsTrigger>}<TabsTrigger value="issues">Circulation</TabsTrigger><TabsTrigger value="members">Members</TabsTrigger></TabsList>
        <TabsContent value="desk"><Desk /></TabsContent>
        <TabsContent value="issues"><Issues /></TabsContent>
        <TabsContent value="members"><Members /></TabsContent>
      </Tabs>
    </RequirePerm>
  );
}
