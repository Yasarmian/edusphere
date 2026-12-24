'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, History, PackageCheck, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger } from '@edusphere/ui';
import { DataTable, SimpleTable } from '@/components/data-table';
import { FormDialog, RelationSelect } from '@/components/form';
import { Can, ConfirmButton, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { fmtDate, fmtDateTime, num, pkr, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
function Stock() {
  const { campusId } = useSession();
  const qc = useQueryClient();
  const [move, setMove] = useState<any | null>(null);
  const [ledger, setLedger] = useState<any | null>(null);
  const led = useQuery({ queryKey: ['item-ledger', ledger?.id], queryFn: () => api.get<any>(`/inventory/items/${ledger.id}/ledger`), enabled: !!ledger });
  const low = useQuery({ queryKey: ['low-stock', campusId], queryFn: () => api.get<any[]>('/inventory/low-stock') });
  return (
    <div className="space-y-4">
      {low.data && low.data.length > 0 && <Card className="border-warning/50"><CardContent className="p-4 text-sm"><p className="font-semibold">Below reorder level</p><p>{low.data.map((i) => `${i.name} (${num(i.quantityOnHand)} ${i.unit})`).join(' · ')}</p></CardContent></Card>}
      <DataTable<any> path="/inventory/items" params={{ campusId: campusId || undefined }} searchPlaceholder="Name or SKU"
        columns={[{ key: 'sku', header: 'SKU' }, { key: 'name', header: 'Item' }, { key: 'category', header: 'Category' }, { key: 'qty', header: 'On hand', cell: (i) => <b className={Number(i.quantityOnHand) <= Number(i.reorderLevel) ? 'text-destructive' : ''}>{num(i.quantityOnHand, 2)} {i.unit}</b> }, { key: 'reorderLevel', header: 'Reorder at', cell: (i) => num(i.reorderLevel, 2) }, { key: 'isAsset', header: 'Asset', cell: (i) => (i.isAsset ? 'Yes' : '') }]}
        rowActions={(i) => <><Can perm="inventory:update"><Button variant="ghost" size="icon" title="Stock movement" onClick={() => setMove(i)}><ArrowLeftRight className="h-4 w-4" /></Button></Can><Button variant="ghost" size="icon" title="Stock ledger" onClick={() => setLedger(i)}><History className="h-4 w-4" /></Button></>} />
      <FormDialog open={!!move} onOpenChange={() => setMove(null)} title={`Stock movement – ${move?.name ?? ''}`}
        fields={[{ name: 'type', kind: 'select', required: true, options: ['RECEIVE', 'ISSUE', 'RETURN', 'ADJUST', 'DAMAGE', 'DISPOSE'], default: 'ISSUE' }, { name: 'quantity', kind: 'number', required: true, hint: 'Positive number; ADJUST may be negative' }, { name: 'unitCost', kind: 'money', showIf: { field: 'type', in: ['RECEIVE'] } }, { name: 'issuedTo', kind: 'text', showIf: { field: 'type', in: ['ISSUE'] } }, { name: 'reference', kind: 'text' }]}
        onSubmit={async (b) => { await api.post('/inventory/transactions', { ...b, itemId: move.id }); toast.success('Stock updated'); setMove(null); qc.invalidateQueries({ queryKey: ['/inventory/items'] }); qc.invalidateQueries({ queryKey: ['low-stock'] }); }} />
      <Dialog open={!!ledger} onOpenChange={() => setLedger(null)}><DialogContent wide><DialogHeader><DialogTitle>Stock ledger – {ledger?.name}</DialogTitle></DialogHeader>
        <QueryState q={led}><div className="max-h-[60vh] overflow-y-auto"><SimpleTable<any> rows={led.data?.transactions} columns={[{ key: 'createdAt', header: 'When', cell: (t) => fmtDateTime(t.createdAt) }, { key: 'type', header: 'Type', cell: (t) => <Badge variant="secondary">{t.type.toLowerCase()}</Badge> }, { key: 'quantity', header: 'Qty', cell: (t) => num(t.quantity, 2) }, { key: 'balanceAfter', header: 'Balance', cell: (t) => t.balanceAfter != null ? num(t.balanceAfter, 2) : '' }, { key: 'issuedTo', header: 'To / ref.', cell: (t) => [t.issuedTo, t.reference].filter(Boolean).join(' · ') }]} /></div></QueryState>
      </DialogContent></Dialog>
    </div>
  );
}

function NewPO({ onClose }: { onClose: () => void }) {
  const { campusId, me } = useSession();
  const qc = useQueryClient();
  const [campus, setCampus] = useState(campusId || me.campuses[0]?.id || '');
  const items = useQuery({ queryKey: ['options', 'inventory/items', campus], queryFn: () => api.paged<any>('/inventory/items', { campusId: campus, pageSize: 200 }), enabled: !!campus });
  const [supplierId, setSupplier] = useState('');
  const [orderDate, setDate] = useState(todayPk());
  const [lines, setLines] = useState([{ itemId: '', quantity: '1', unitCost: '' }]);
  const [busy, setBusy] = useState(false);
  const total = lines.reduce((a, l) => a + Math.round(Number(l.quantity || 0) * Number(l.unitCost || 0) * 100), 0) / 100;
  return (
    <Dialog open onOpenChange={onClose}><DialogContent wide><DialogHeader><DialogTitle>New purchase order</DialogTitle></DialogHeader>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Campus"><RelationSelect f={{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' } }} value={campus} onChange={setCampus} /></Field>
        <Field label="Supplier" required><RelationSelect f={{ name: 'supplierId', kind: 'relation', required: true, relation: { path: 'inventory/suppliers', labelField: 'name' } }} value={supplierId} onChange={setSupplier} /></Field>
        <Field label="Order date"><Input type="date" value={orderDate} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="text-start">Item</th><th className="text-start">Qty</th><th className="text-start">Unit cost</th><th /></tr></thead><tbody>{lines.map((l, i) => (
        <tr key={i}><td className="p-1"><NativeSelect value={l.itemId} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}><option value="">Select…</option>{items.data?.data.map((it) => <option key={it.id} value={it.id}>{it.name} ({it.sku})</option>)}</NativeSelect></td>
          <td className="p-1"><Input className="w-24" value={l.quantity} inputMode="decimal" onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} /></td>
          <td className="p-1"><Input className="w-32" value={l.unitCost} inputMode="decimal" onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitCost: e.target.value.replace(/[^\d.]/g, '') } : x)))} /></td>
          <td className="p-1"><Button variant="ghost" size="icon" disabled={lines.length < 2} onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 className="h-4 w-4" /></Button></td></tr>
      ))}</tbody></table>
      <div className="flex items-center justify-between"><Button variant="outline" size="sm" onClick={() => setLines([...lines, { itemId: '', quantity: '1', unitCost: '' }])}><Plus /> Add line</Button><p className="font-semibold">Total {pkr(total.toFixed(2))}</p></div>
      <Button loading={busy} disabled={!supplierId || lines.some((l) => !l.itemId || !l.unitCost)} onClick={async () => { setBusy(true); try { await api.post('/inventory/purchase-orders', { campusId: campus, supplierId, orderDate, items: lines.map((l) => ({ itemId: l.itemId, quantity: Number(l.quantity), unitCost: l.unitCost })) }); toast.success('Purchase order created; awaiting approval'); qc.invalidateQueries({ queryKey: ['purchase-orders'] }); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>Create PO</Button>
    </DialogContent></Dialog>
  );
}

function Receive({ po, onClose }: { po: any; onClose: () => void }) {
  const qc = useQueryClient();
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(po.items.map((i: any) => [i.id, String(Number(i.quantity) - Number(i.receivedQty))])));
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={onClose}><DialogContent><DialogHeader><DialogTitle>Receive goods – {po.poNo}</DialogTitle></DialogHeader>
      {po.items.map((i: any) => <Field key={i.id} label={`${i.item.name} (ordered ${num(i.quantity)}, received ${num(i.receivedQty)})`}><Input value={qty[i.id]} inputMode="decimal" onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} /></Field>)}
      <Button loading={busy} onClick={async () => { setBusy(true); try { await api.post(`/inventory/purchase-orders/${po.id}/receive`, { lines: Object.entries(qty).filter(([, v]) => Number(v) > 0).map(([poItemId, v]) => ({ poItemId, quantity: Number(v) })) }); toast.success('Goods received into stock'); qc.invalidateQueries({ queryKey: ['purchase-orders'] }); qc.invalidateQueries({ queryKey: ['/inventory/items'] }); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}><PackageCheck /> Receive</Button>
    </DialogContent></Dialog>
  );
}

function Purchasing() {
  const qc = useQueryClient();
  const pos = useQuery({ queryKey: ['purchase-orders'], queryFn: () => api.get<any[]>('/inventory/purchase-orders') });
  const [creating, setCreating] = useState(false);
  const [receiving, setReceiving] = useState<any | null>(null);
  const decide = async (id: string, approve: boolean) => { await api.post(`/inventory/purchase-orders/${id}/decision`, { approve }); toast.success(approve ? 'Approved' : 'Rejected'); qc.invalidateQueries({ queryKey: ['purchase-orders'] }); };
  return (
    <div className="space-y-4">
      <Can perm="inventory:create"><Button onClick={() => setCreating(true)}><Plus /> New purchase order</Button></Can>
      <QueryState q={pos}><SimpleTable<any> rows={pos.data} empty="No purchase orders" columns={[
        { key: 'poNo', header: 'PO' }, { key: 'supplier', header: 'Supplier', cell: (p) => p.supplier.name }, { key: 'orderDate', header: 'Date', cell: (p) => fmtDate(p.orderDate) },
        { key: 'items', header: 'Items', cell: (p) => p.items.map((i: any) => `${i.item.name} × ${num(i.quantity)}`).join(', ') }, { key: 'total', header: 'Total', cell: (p) => pkr(p.total) }, { key: 'status', header: 'Status', cell: (p) => <StatusBadge status={p.status} /> },
        { key: 'act', header: '', cell: (p) => <div className="flex gap-1">
          {p.status === 'SUBMITTED' && <Can perm="inventory:approve"><ConfirmButton size="sm" variant="default" title="Approve this purchase order?" onConfirm={() => decide(p.id, true)}>Approve</ConfirmButton><ConfirmButton size="sm" title="Reject this purchase order?" onConfirm={() => decide(p.id, false)}>Reject</ConfirmButton></Can>}
          {['APPROVED', 'ORDERED'].includes(p.status) && <Can perm="inventory:update"><Button size="sm" variant="outline" onClick={() => setReceiving(p)}>Receive</Button></Can>}
        </div> },
      ]} /></QueryState>
      {creating && <NewPO onClose={() => setCreating(false)} />}
      {receiving && <Receive po={receiving} onClose={() => setReceiving(null)} />}
    </div>
  );
}

function Requests() {
  const qc = useQueryClient();
  return (
    <DataTable<any> path="/inventory/purchase-requests" searchPlaceholder="Title"
      columns={[{ key: 'title', header: 'Request' }, { key: 'items', header: 'Items', cell: (r) => Array.isArray(r.items) ? r.items.map((i: any) => `${i.name ?? i.item} × ${i.quantity}`).join(', ') : '' }, { key: 'justification', header: 'Justification' }, { key: 'createdAt', header: 'Raised', cell: (r) => fmtDate(r.createdAt) }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> }]}
      rowActions={(r) => r.status === 'SUBMITTED' ? <Can perm="inventory:approve"><div className="flex gap-1">{[true, false].map((ok) => <ConfirmButton key={String(ok)} size="sm" variant={ok ? 'default' : 'outline'} title={`${ok ? 'Approve' : 'Reject'} this request?`} onConfirm={async () => { await api.post(`/inventory/purchase-requests/${r.id}/decision`, { approve: ok }); toast.success('Done'); qc.invalidateQueries({ queryKey: ['/inventory/purchase-requests'] }); }}>{ok ? 'Approve' : 'Reject'}</ConfirmButton>)}</div></Can> : null} />
  );
}

export default function Inventory() {
  return (
    <RequirePerm perm="inventory:read">
      <PageHeader title="Inventory & purchasing" description="Stock is moved only through transactions, so every quantity has an audit trail." crumbs={[{ label: 'Inventory' }]} />
      <Tabs defaultValue="stock"><TabsList><TabsTrigger value="stock">Stock</TabsTrigger><TabsTrigger value="po">Purchase orders</TabsTrigger><TabsTrigger value="req">Purchase requests</TabsTrigger></TabsList>
        <TabsContent value="stock"><Stock /></TabsContent><TabsContent value="po"><Purchasing /></TabsContent><TabsContent value="req"><Requests /></TabsContent></Tabs>
    </RequirePerm>
  );
}
