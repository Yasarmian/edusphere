'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, RotateCcw, Trash2 } from 'lucide-react';
import { Fragment, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog, RelationSelect } from '@/components/form';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, humanize, pkr, todayPk } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
const toPaisa = (v: string) => Math.round(Number(v || 0) * 100);

function NewJournal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const accounts = useQuery({ queryKey: ['options', 'finance/accounts', 'all'], queryFn: () => api.paged<any>('/finance/accounts', { pageSize: 200, sort: 'code', order: 'asc' }) });
  const [date, setDate] = useState(todayPk());
  const [description, setDescription] = useState('');
  const [campusId, setCampusId] = useState('');
  const [lines, setLines] = useState([{ accountId: '', debit: '', credit: '', memo: '' }, { accountId: '', debit: '', credit: '', memo: '' }]);
  const [busy, setBusy] = useState(false);
  const dr = lines.reduce((a, l) => a + toPaisa(l.debit), 0);
  const cr = lines.reduce((a, l) => a + toPaisa(l.credit), 0);
  const set = (i: number, patch: Partial<(typeof lines)[0]>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const save = async () => {
    if (dr !== cr || dr === 0) return toast.error('Debits and credits must be equal and non-zero');
    setBusy(true);
    try {
      await api.post('/finance/journals', { entryDate: date, description, campusId: campusId || null, lines: lines.filter((l) => l.accountId && (toPaisa(l.debit) || toPaisa(l.credit))).map((l) => ({ accountId: l.accountId, debit: l.debit || '0', credit: l.credit || '0', memo: l.memo || undefined })) });
      toast.success('Journal posted'); qc.invalidateQueries({ queryKey: ['/finance/journals'] }); onClose();
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent wide>
        <DialogHeader><DialogTitle>Manual journal entry</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Date" required><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Campus"><RelationSelect f={{ name: 'campusId', kind: 'relation', relation: { path: 'campuses', labelField: 'name' } }} value={campusId} onChange={setCampusId} placeholder="Institution-wide" /></Field>
          <Field label="Description" required><Input value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        </div>
        <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="p-1 text-start">Account</th><th className="p-1 text-start">Debit</th><th className="p-1 text-start">Credit</th><th className="p-1 text-start">Memo</th><th /></tr></thead>
          <tbody>{lines.map((l, i) => (
            <tr key={i}>
              <td className="p-1"><NativeSelect value={l.accountId} onChange={(e) => set(i, { accountId: e.target.value })}><option value="">Select…</option>{accounts.data?.data.filter((a) => a.isActive).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</NativeSelect></td>
              <td className="p-1"><Input value={l.debit} inputMode="decimal" onChange={(e) => set(i, { debit: e.target.value.replace(/[^\d.]/g, ''), credit: '' })} /></td>
              <td className="p-1"><Input value={l.credit} inputMode="decimal" onChange={(e) => set(i, { credit: e.target.value.replace(/[^\d.]/g, ''), debit: '' })} /></td>
              <td className="p-1"><Input value={l.memo} onChange={(e) => set(i, { memo: e.target.value })} /></td>
              <td className="p-1"><Button variant="ghost" size="icon" disabled={lines.length < 3} onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></Button></td>
            </tr>
          ))}</tbody>
          <tfoot><tr className="border-t font-semibold"><td className="p-1 text-end">Totals</td><td className="p-1">{pkr((dr / 100).toFixed(2))}</td><td className="p-1">{pkr((cr / 100).toFixed(2))}</td><td colSpan={2} className="p-1">{dr === cr && dr > 0 ? <Badge variant="success">Balanced</Badge> : <Badge variant="destructive">Difference {pkr((Math.abs(dr - cr) / 100).toFixed(2))}</Badge>}</td></tr></tfoot>
        </table>
        <Button variant="outline" size="sm" className="self-start" onClick={() => setLines([...lines, { accountId: '', debit: '', credit: '', memo: '' }])}><Plus /> Add line</Button>
        <Button onClick={save} loading={busy} disabled={dr !== cr || !dr || description.length < 3}>Post journal</Button>
      </DialogContent>
    </Dialog>
  );
}

export default function Journals() {
  const [source, setSource] = useState('');
  const [creating, setCreating] = useState(false);
  const [reversing, setReversing] = useState<any | null>(null);
  const qc = useQueryClient();
  return (
    <RequirePerm perm="accounting:read">
      <PageHeader title="Journal entries" description="Every financial event posts a balanced entry here. Entries are immutable; corrections are made by reversal." crumbs={[{ label: 'Finance', href: '/finance' }, { label: 'Journals' }]} actions={<Can perm="accounting:create"><Button onClick={() => setCreating(true)}><Plus /> Manual journal</Button></Can>} />
      <DataTable<any> path="/finance/journals" params={{ sourceType: source || undefined }} searchPlaceholder="Entry no. or description"
        toolbar={<NativeSelect className="w-44" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source"><option value="">All sources</option>{['INVOICE', 'PAYMENT', 'LATE_FINE', 'EXPENSE', 'INCOME', 'PAYROLL', 'PAYROLL_PAYMENT', 'REFUND', 'STAFF_LOAN', 'MANUAL', 'REVERSAL', 'OPENING'].map((s) => <option key={s} value={s}>{humanize(s.toLowerCase())}</option>)}</NativeSelect>}
        columns={[
          { key: 'entryNo', header: 'Entry' }, { key: 'entryDate', header: 'Date', cell: (r) => fmtDate(r.entryDate) }, { key: 'description', header: 'Description' }, { key: 'sourceType', header: 'Source', cell: (r) => <Badge variant="secondary">{humanize(r.sourceType.toLowerCase())}</Badge> },
          { key: 'lines', header: 'Lines', cell: (r) => <div className="space-y-0.5 text-xs">{r.lines.map((l: any) => <Fragment key={l.id}><p className={Number(l.credit) ? 'ps-4' : ''}>{l.account.code} {l.account.name}: {Number(l.debit) ? `Dr ${pkr(l.debit)}` : `Cr ${pkr(l.credit)}`}</p></Fragment>)}</div> },
          { key: 'reversed', header: '', cell: (r) => r.reversalOfId ? <Badge variant="warning">reversal</Badge> : null },
        ]}
        rowActions={(r) => r.sourceType === 'MANUAL' ? <Can perm="accounting:approve"><Button variant="ghost" size="icon" title="Reverse" onClick={() => setReversing(r)}><RotateCcw className="h-4 w-4" /></Button></Can> : null} />
      {creating && <NewJournal onClose={() => setCreating(false)} />}
      <FormDialog open={!!reversing} onOpenChange={() => setReversing(null)} title={`Reverse ${reversing?.entryNo ?? ''}`} submitLabel="Post reversal" fields={[{ name: 'reason', kind: 'textarea', required: true }]}
        onSubmit={async (b) => { await api.post(`/finance/journals/${reversing.id}/reverse`, b); toast.success('Reversal posted'); setReversing(null); qc.invalidateQueries({ queryKey: ['/finance/journals'] }); }} />
    </RequirePerm>
  );
}
