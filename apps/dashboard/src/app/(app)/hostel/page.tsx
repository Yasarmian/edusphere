'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BedDouble, LogOut, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger, cn } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, ConfirmButton, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { StudentPicker, type StudentLite } from '@/components/pickers';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
function BedDialog({ hostel, bed, rooms, onClose, onDone }: { hostel: any; bed: any; rooms: any[]; onClose: () => void; onDone: () => void }) {
  const [student, setStudent] = useState<StudentLite | null>(null);
  const [date, setDate] = useState(todayPk());
  const [toBed, setToBed] = useState('');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, msg: string) => { setBusy(true); try { await fn(); toast.success(msg); onDone(); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } };
  const free = rooms.flatMap((r) => r.beds.filter((b: any) => !b.allocationId).map((b: any) => ({ id: b.id, label: `Room ${r.roomNo} – ${b.bedNo}` })));
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader><DialogTitle>{hostel.name} · bed {bed.bedNo}</DialogTitle></DialogHeader>
        <Field label="Date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        {bed.allocationId ? (
          <div className="space-y-3">
            <p className="text-sm">Occupied by <b>{bed.student.firstName} {bed.student.lastName}</b> ({bed.student.registrationNo})</p>
            <Can perm="hostel:update"><Field label="Move to another bed"><NativeSelect value={toBed} onChange={(e) => setToBed(e.target.value)}><option value="">Select a free bed…</option>{free.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</NativeSelect></Field>
              <div className="flex gap-2"><Button variant="outline" loading={busy} disabled={!toBed} onClick={() => act(() => api.post('/hostel/allocations/transfer', { studentId: bed.student.id, toBedId: toBed, date }), 'Student moved')}>Move</Button>
                <Button variant="destructive" loading={busy} onClick={() => act(() => api.post(`/hostel/allocations/${bed.allocationId}/vacate`, { date }), 'Bed vacated')}><LogOut /> Vacate</Button></div></Can>
          </div>
        ) : (
          <Can perm="hostel:create" fallback={<p className="text-sm text-muted-foreground">Free bed.</p>}>
            <StudentPicker value={student} onChange={setStudent} required />
            <Button loading={busy} disabled={!student} onClick={() => act(() => api.post('/hostel/allocations', { bedId: bed.id, studentId: student!.id, startDate: date }), 'Bed allocated; hostel and mess fees apply from the next challan')}><BedDouble /> Allocate</Button>
            <p className="text-xs text-muted-foreground">A student can hold only one active bed, and a bed only one student — enforced by the database.</p>
          </Can>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Occupancy() {
  const qc = useQueryClient();
  const { campusId } = useSession();
  const hostels = useQuery({ queryKey: ['options', 'hostel/hostels', campusId], queryFn: () => api.paged<any>('/hostel/hostels', { pageSize: 50, campusId: campusId || undefined }) });
  const [hostelId, setHostelId] = useState('');
  useEffect(() => { if (!hostelId && hostels.data?.data[0]) setHostelId(hostels.data.data[0].id); }, [hostels.data, hostelId]);
  const occ = useQuery({ queryKey: ['occupancy', hostelId], queryFn: () => api.get<any>(`/hostel/hostels/${hostelId}/occupancy`), enabled: !!hostelId });
  const [bed, setBed] = useState<any | null>(null);
  const o = occ.data;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Hostel" className="w-64"><NativeSelect value={hostelId} onChange={(e) => setHostelId(e.target.value)}>{hostels.data?.data.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</NativeSelect></Field>
        {o && <Badge variant="secondary" className="mb-2">{o.occupied} / {o.totalBeds} beds occupied</Badge>}
      </div>
      <QueryState q={occ}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{o?.rooms.map((r: any) => (
          <Card key={r.id}><CardHeader className="pb-2"><CardTitle className="text-sm">Room {r.roomNo} <span className="font-normal text-muted-foreground">· block {r.block ?? '—'}, floor {r.floor ?? '—'}</span></CardTitle></CardHeader>
            <CardContent className="grid grid-cols-2 gap-2">{r.beds.map((b: any) => (
              <button key={b.id} onClick={() => setBed(b)} className={cn('rounded-md border p-2 text-start text-xs transition hover:shadow', b.allocationId ? 'border-primary/40 bg-primary/10' : 'border-dashed text-muted-foreground')}>
                <p className="font-semibold">{b.bedNo}</p><p className="truncate">{b.student ? `${b.student.firstName} ${b.student.lastName}` : 'Free'}</p>
              </button>
            ))}</CardContent></Card>
        ))}</div>
      </QueryState>
      {bed && o && <BedDialog hostel={o.hostel} bed={bed} rooms={o.rooms} onClose={() => setBed(null)} onDone={() => qc.invalidateQueries({ queryKey: ['occupancy', hostelId] })} />}
    </div>
  );
}

function Visitors() {
  const [inside, setInside] = useState(true);
  const [adding, setAdding] = useState(false);
  const [student, setStudent] = useState<StudentLite | null>(null);
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['/hostel/visitors'] });
  return (
    <>
      <DataTable<any> path="/hostel/visitors" params={{ inside: inside || undefined }} searchable={false}
        toolbar={<><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={inside} onChange={(e) => setInside(e.target.checked)} /> Currently inside</label><Can perm="hostel:create"><Button size="sm" onClick={() => setAdding(true)}><Plus /> Check in visitor</Button></Can></>}
        columns={[{ key: 'visitorName', header: 'Visitor', cell: (v) => `${v.visitorName} (${v.relation})` }, { key: 'student', header: 'Visiting', cell: (v) => `${v.student.firstName} ${v.student.lastName} (${v.student.registrationNo})` }, { key: 'hostel', header: 'Hostel', cell: (v) => v.hostel.name }, { key: 'checkIn', header: 'In', cell: (v) => fmtDateTime(v.checkIn) }, { key: 'checkOut', header: 'Out', cell: (v) => (v.checkOut ? fmtDateTime(v.checkOut) : <Badge variant="warning">inside</Badge>) }]}
        rowActions={(v) => !v.checkOut ? <Can perm="hostel:update"><Button size="sm" variant="outline" onClick={async () => { await api.post(`/hostel/visitors/${v.id}/checkout`); toast.success('Checked out'); refresh(); }}>Check out</Button></Can> : null} />
      <FormDialog open={adding} onOpenChange={setAdding} title="Hostel visitor" fields={[{ name: 'hostelId', kind: 'relation', required: true, relation: { path: 'hostel/hostels', labelField: 'name' } }, { name: 'visitorName', kind: 'text', required: true }, { name: 'relation', kind: 'text', required: true, default: 'Father' }, { name: 'cnic', label: 'Visitor CNIC', kind: 'text', nullable: true, hint: 'Stored encrypted' }]}
        onSubmit={async (b) => { if (!student) throw new Error('Choose the resident'); await api.post('/hostel/visitors', { ...b, studentId: student.id }); toast.success('Visitor checked in'); setAdding(false); setStudent(null); refresh(); }}>
        <StudentPicker value={student} onChange={setStudent} label="Resident" required />
      </FormDialog>
    </>
  );
}

function Leaves() {
  const [status, setStatus] = useState('PENDING');
  const [adding, setAdding] = useState(false);
  const [student, setStudent] = useState<StudentLite | null>(null);
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ['/hostel/leaves'] });
  return (
    <>
      <DataTable<any> path="/hostel/leaves" params={{ status: status || undefined }} searchable={false}
        toolbar={<><NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All</option><option value="PENDING">Pending</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></NativeSelect><Can perm="hostel:create"><Button size="sm" onClick={() => setAdding(true)}><Plus /> Out-pass request</Button></Can></>}
        columns={[{ key: 'student', header: 'Resident', cell: (l) => `${l.student.firstName} ${l.student.lastName} (${l.student.registrationNo})` }, { key: 'from', header: 'From', cell: (l) => fmtDateTime(l.fromDate) }, { key: 'to', header: 'To', cell: (l) => fmtDateTime(l.toDate) }, { key: 'reason', header: 'Reason' }, { key: 'status', header: 'Status', cell: (l) => <StatusBadge status={l.status} /> }]}
        rowActions={(l) => l.status === 'PENDING' ? <Can perm="hostel:approve"><div className="flex gap-1"><ConfirmButton size="sm" variant="default" title="Approve out-pass?" onConfirm={async () => { await api.post(`/hostel/leaves/${l.id}/decision`, { approve: true }); toast.success('Approved'); refresh(); }}>Approve</ConfirmButton><ConfirmButton size="sm" title="Reject out-pass?" onConfirm={async () => { await api.post(`/hostel/leaves/${l.id}/decision`, { approve: false }); toast.success('Rejected'); refresh(); }}>Reject</ConfirmButton></div></Can> : null} />
      <FormDialog open={adding} onOpenChange={setAdding} title="Out-pass request" fields={[{ name: 'fromDate', kind: 'datetime', required: true }, { name: 'toDate', kind: 'datetime', required: true }, { name: 'reason', kind: 'textarea', required: true }]}
        onSubmit={async (b) => { if (!student) throw new Error('Choose the resident'); await api.post('/hostel/leaves', { ...b, studentId: student.id }); toast.success('Request recorded'); setAdding(false); setStudent(null); refresh(); }}>
        <StudentPicker value={student} onChange={setStudent} label="Resident" required />
      </FormDialog>
    </>
  );
}

export default function Hostel() {
  return (
    <RequirePerm perm="hostel:read">
      <PageHeader title="Hostel" crumbs={[{ label: 'Hostel' }]} />
      <Tabs defaultValue="beds"><TabsList><TabsTrigger value="beds">Rooms & beds</TabsTrigger><TabsTrigger value="visitors">Visitors</TabsTrigger><TabsTrigger value="leaves">Out-passes</TabsTrigger></TabsList>
        <TabsContent value="beds"><Occupancy /></TabsContent><TabsContent value="visitors"><Visitors /></TabsContent><TabsContent value="leaves"><Leaves /></TabsContent></Tabs>
    </RequirePerm>
  );
}
