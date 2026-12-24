'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, Switch } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { RelationSelect } from '@/components/form';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { humanize, pkr } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const FREQ = ['ONE_TIME', 'MONTHLY', 'QUARTERLY', 'SEMESTER', 'ANNUAL'];

function Editor({ fs, onClose }: { fs: any | null; onClose: () => void }) {
  const { campusId, sessionId, me } = useSession();
  const qc = useQueryClient();
  const types = useQuery({ queryKey: ['options', 'finance/fee-types'], queryFn: () => api.paged<any>('/finance/fee-types', { pageSize: 100 }) });
  const [f, setF] = useState(() => fs ? { campusId: fs.campusId, sessionId: fs.sessionId, classId: fs.classId ?? '', programId: fs.programId ?? '', name: fs.name, showOnWebsite: fs.showOnWebsite, items: fs.items.map((i: any) => ({ feeTypeId: i.feeTypeId, amount: String(Number(i.amount)), frequency: i.frequency })) }
    : { campusId: campusId || me.campuses[0]?.id || '', sessionId, classId: '', programId: '', name: '', showOnWebsite: true, items: [{ feeTypeId: '', amount: '', frequency: 'MONTHLY' }] });
  const [busy, setBusy] = useState(false);
  const setItem = (i: number, patch: Record<string, string>) => setF({ ...f, items: f.items.map((x: any, j: number) => (j === i ? { ...x, ...patch } : x)) });
  const save = async () => {
    setBusy(true);
    const body = { ...f, classId: f.classId || null, programId: f.programId || null };
    try { if (fs) await api.put(`/finance/fee-structures/${fs.id}`, body); else await api.post('/finance/fee-structures', body); toast.success('Fee structure saved'); qc.invalidateQueries({ queryKey: ['fee-structures'] }); onClose(); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent wide>
        <DialogHeader><DialogTitle>{fs ? 'Edit fee structure' : 'New fee structure'}</DialogTitle></DialogHeader>
        {fs && <p className="rounded-md bg-muted p-2 text-xs">Saving creates a new version; challans already issued keep their amounts.</p>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Campus" required><RelationSelect f={{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' } }} value={f.campusId} onChange={(v) => setF({ ...f, campusId: v })} /></Field>
          <Field label="Session" required><RelationSelect f={{ name: 'sessionId', kind: 'relation', required: true, relation: { path: 'academic-sessions', labelField: 'name' } }} value={f.sessionId} onChange={(v) => setF({ ...f, sessionId: v })} /></Field>
          <Field label="Program (optional)"><RelationSelect f={{ name: 'programId', kind: 'relation', relation: { path: 'programs', labelField: 'name' } }} value={f.programId} onChange={(v) => setF({ ...f, programId: v })} /></Field>
          <Field label="Class (optional)"><RelationSelect f={{ name: 'classId', kind: 'relation', relation: { path: 'classes', labelField: 'name', params: f.programId ? { programId: f.programId } : undefined } }} value={f.classId} onChange={(v) => setF({ ...f, classId: v })} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><Switch checked={f.showOnWebsite} onCheckedChange={(v) => setF({ ...f, showOnWebsite: v })} /> Show on the website's fee structure page</label>
        <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="p-1 text-start">Fee type</th><th className="p-1 text-start">Amount (Rs.)</th><th className="p-1 text-start">Frequency</th><th /></tr></thead>
          <tbody>{f.items.map((it: any, i: number) => (
            <tr key={i}>
              <td className="p-1"><NativeSelect value={it.feeTypeId} onChange={(e) => setItem(i, { feeTypeId: e.target.value })}><option value="">Select…</option>{types.data?.data.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</NativeSelect></td>
              <td className="p-1"><Input value={it.amount} inputMode="decimal" onChange={(e) => setItem(i, { amount: e.target.value.replace(/[^\d.]/g, '') })} /></td>
              <td className="p-1"><NativeSelect value={it.frequency} onChange={(e) => setItem(i, { frequency: e.target.value })}>{FREQ.map((x) => <option key={x} value={x}>{humanize(x.toLowerCase())}</option>)}</NativeSelect></td>
              <td className="p-1"><Button variant="ghost" size="icon" disabled={f.items.length < 2} onClick={() => setF({ ...f, items: f.items.filter((_: any, j: number) => j !== i) })} aria-label="Remove item"><Trash2 className="h-4 w-4" /></Button></td>
            </tr>
          ))}</tbody></table>
        <Button variant="outline" size="sm" className="self-start" onClick={() => setF({ ...f, items: [...f.items, { feeTypeId: '', amount: '', frequency: 'MONTHLY' }] })}><Plus /> Add fee item</Button>
        <Button onClick={save} loading={busy}>Save</Button>
      </DialogContent>
    </Dialog>
  );
}

export default function FeeStructures() {
  const { sessionId, campusId } = useSession();
  const q = useQuery({ queryKey: ['fee-structures', sessionId, campusId], queryFn: () => api.get<any[]>('/finance/fee-structures', { sessionId, campusId: campusId || undefined }) });
  const [edit, setEdit] = useState<any | null | undefined>(undefined);
  return (
    <RequirePerm perm="fees:read">
      <PageHeader title="Fee structures" description="Fees per class or program for a session. Discounts and scholarships are applied per student when challans are generated." crumbs={[{ label: 'Finance', href: '/finance' }, { label: 'Fee structures' }]} actions={<Can perm="fees:create"><Button onClick={() => setEdit(null)}><Plus /> New structure</Button></Can>} />
      <QueryState q={q}>
        <div className="grid gap-4 lg:grid-cols-2">{q.data?.map((s) => (
          <Card key={s.id}><CardHeader className="flex-row items-start justify-between"><div><CardTitle className="text-base">{s.name}</CardTitle><p className="text-xs text-muted-foreground">{s.isActive ? 'Active' : 'Inactive'}{s.showOnWebsite && ' · on website'}</p></div><Can perm="fees:update"><Button size="sm" variant="ghost" onClick={() => setEdit(s)}><Pencil /> Edit</Button></Can></CardHeader>
            <CardContent><SimpleTable<any> rows={s.items} columns={[{ key: 'feeType', header: 'Fee', cell: (i: any) => i.feeType.name }, { key: 'frequency', header: 'Frequency', cell: (i: any) => <Badge variant="secondary">{humanize(i.frequency.toLowerCase())}</Badge> }, { key: 'amount', header: 'Amount', cell: (i: any) => pkr(i.amount) }]} /></CardContent></Card>
        ))}</div>
      </QueryState>
      {edit !== undefined && <Editor fs={edit} onClose={() => setEdit(undefined)} />}
    </RequirePerm>
  );
}
