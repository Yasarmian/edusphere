'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, MapPin, UserPlus, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Field, NativeSelect } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, ConfirmButton, KeyValue, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { StudentPicker, type StudentLite } from '@/components/pickers';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, pkr, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Transport() {
  const { campusId } = useSession();
  const qc = useQueryClient();
  const routes = useQuery({ queryKey: ['options', 'transport/routes', campusId], queryFn: () => api.paged<any>('/transport/routes', { pageSize: 100, campusId: campusId || undefined }) });
  const [routeId, setRouteId] = useState('');
  useEffect(() => { if (!routeId && routes.data?.data[0]) setRouteId(routes.data.data[0].id); }, [routes.data, routeId]);
  const roster = useQuery({ queryKey: ['roster', routeId], queryFn: () => api.get<any>(`/transport/routes/${routeId}/roster`), enabled: !!routeId });
  const docs = useQuery({ queryKey: ['expiring-docs'], queryFn: () => api.get<any>('/transport/expiring-documents', { days: 45 }) });
  const gps = useQuery({ queryKey: ['gps'], queryFn: () => api.get<any[]>('/transport/gps'), refetchInterval: 15_000 });
  const [adding, setAdding] = useState(false);
  const [student, setStudent] = useState<StudentLite | null>(null);
  const r = roster.data;
  const refresh = () => qc.invalidateQueries({ queryKey: ['roster', routeId] });
  return (
    <RequirePerm perm="transport:read">
      <PageHeader title="Transport" description="Route rosters, seat capacity and document expiry. Transport fees are added to fee challans for allocated students." crumbs={[{ label: 'Transport' }]} />
      {(docs.data?.vehicles?.length > 0 || docs.data?.drivers?.length > 0) && (
        <Card className="mb-4 border-warning/50"><CardContent className="flex flex-wrap items-start gap-3 p-4 text-sm"><AlertTriangle className="h-5 w-5 text-warning" /><div className="space-y-1">
          <p className="font-semibold">Documents expiring within 45 days</p>
          {[...(docs.data.vehicles ?? []).map((d: any) => `${d.vehicle}: ${d.document}`), ...(docs.data.drivers ?? []).map((d: any) => `${d.driver}: ${d.document}`)].map((t, i) => <p key={i}>{t} – {fmtDate([...(docs.data.vehicles ?? []), ...(docs.data.drivers ?? [])][i].expires)}{[...(docs.data.vehicles ?? []), ...(docs.data.drivers ?? [])][i].expired && <Badge variant="destructive" className="ms-2">expired</Badge>}</p>)}
        </div></CardContent></Card>
      )}
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Route" className="w-72"><NativeSelect value={routeId} onChange={(e) => setRouteId(e.target.value)}>{routes.data?.data.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</NativeSelect></Field>
            <Can perm="transport:create"><Button onClick={() => setAdding(true)} disabled={!routeId}><UserPlus /> Allocate rider</Button></Can>
          </div>
          <QueryState q={roster}>{r && <>
            <Card><CardContent className="p-4"><KeyValue cols={4} items={[['Vehicle', r.vehicle ? `${r.vehicle.registrationNo} (${r.vehicle.capacity} seats)` : 'Not assigned'], ['Driver', r.driver ? `${r.driver.fullName} · ${r.driver.phone ?? ''}` : 'Not assigned'], ['Monthly fee', pkr(r.monthlyFee)], ['Riders', <Badge key="o" variant={r.vehicle && r.allocations.length >= r.vehicle.capacity ? 'destructive' : 'secondary'}>{r.allocations.length}{r.vehicle ? ` / ${r.vehicle.capacity}` : ''}</Badge>]]} /></CardContent></Card>
            <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
              <Card><CardHeader><CardTitle className="text-base">Stops</CardTitle></CardHeader><CardContent><ol className="space-y-2 border-s ps-4 text-sm">{r.stops.map((s: any) => <li key={s.id}><p className="font-medium">{s.name}</p><p className="text-xs text-muted-foreground">Pick-up {s.pickupTime ?? '—'} · drop {s.dropTime ?? '—'}{s.feeOverride ? ` · ${pkr(s.feeOverride)}` : ''}</p></li>)}</ol></CardContent></Card>
              <SimpleTable<any> rows={r.allocations} empty="No riders on this route" columns={[
                { key: 'who', header: 'Rider', cell: (a) => a.student ? `${a.student.firstName} ${a.student.lastName} (${a.student.registrationNo})` : a.employee ? `${a.employee.firstName} ${a.employee.lastName} – staff` : '—' },
                { key: 'stop', header: 'Stop', cell: (a) => a.stop?.name ?? '—' }, { key: 'startDate', header: 'Since', cell: (a) => fmtDate(a.startDate) },
                { key: 'x', header: '', cell: (a) => <Can perm="transport:update"><ConfirmButton variant="ghost" size="icon" title="End this allocation today?" description="Transport fee stops from the next challan." onConfirm={async () => { await api.post(`/transport/allocations/${a.id}/end`, { date: todayPk() }); toast.success('Allocation ended'); refresh(); }}><UserX className="h-4 w-4 text-destructive" /></ConfirmButton></Can> },
              ]} />
            </div>
          </>}</QueryState>
        </div>
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><MapPin className="h-4 w-4" /> Live vehicle positions</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
          <p className="text-xs text-muted-foreground">GPS trackers post positions to the API (POST /transport/gps). Positions are kept in memory and refresh every 15 seconds.</p>
          {gps.data?.map((g) => <div key={g.deviceId} className="rounded border p-2"><p className="font-medium">{g.vehicle} <span className="text-xs text-muted-foreground">({g.deviceId})</span></p>
            {g.position ? <p className="text-xs"><a className="text-primary underline" target="_blank" rel="noopener noreferrer" href={`https://www.openstreetmap.org/?mlat=${g.position.lat}&mlon=${g.position.lng}#map=16/${g.position.lat}/${g.position.lng}`}>{Number(g.position.lat).toFixed(5)}, {Number(g.position.lng).toFixed(5)}</a> · {g.position.speed ?? 0} km/h · {fmtDateTime(g.position.at)}</p> : <p className="text-xs text-muted-foreground">No position received yet</p>}</div>)}
        </CardContent></Card>
      </div>
      <FormDialog open={adding} onOpenChange={setAdding} title="Allocate rider" fields={[{ name: 'stopId', label: 'Stop', kind: 'select', options: (r?.stops ?? []).map((s: any) => ({ value: s.id, label: s.name })) }, { name: 'startDate', kind: 'date', required: true, default: todayPk() }]}
        onSubmit={async (b) => { if (!student) throw new Error('Choose a student'); await api.post('/transport/allocations', { ...b, routeId, studentId: student.id }); toast.success('Rider allocated'); setAdding(false); setStudent(null); refresh(); }}>
        <StudentPicker value={student} onChange={setStudent} required />
      </FormDialog>
    </RequirePerm>
  );
}
