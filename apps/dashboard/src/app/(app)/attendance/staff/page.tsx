'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Field, Input, cn } from '@edusphere/ui';
import { RelationSelect } from '@/components/form';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

interface Row { id: string; employeeNo: string; name: string; type: string; status: string | null; checkIn: string | null; checkOut: string | null }
const STATUS = [['PRESENT', 'P', 'bg-success text-white'], ['ABSENT', 'A', 'bg-destructive text-white'], ['LATE', 'L', 'bg-warning text-white'], ['LEAVE', 'Lv', 'bg-blue-600 text-white'], ['HALF_DAY', '½', 'bg-amber-700 text-white']] as const;
/** ISO timestamp → "HH:MM" in Pakistan time, and back */
const toHm = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() + 5 * 3600_000).toISOString().slice(11, 16) : '');
const fromHm = (date: string, hm: string) => (hm ? `${date}T${hm}:00+05:00` : null);

export default function StaffAttendance() {
  const { campusId: c0, me } = useSession();
  const qc = useQueryClient();
  const [campusId, setCampusId] = useState(c0 || me.campuses[0]?.id || '');
  const [date, setDate] = useState(todayPk());
  const q = useQuery({ queryKey: ['staff-sheet', campusId, date], queryFn: () => api.get<Row[]>('/attendance/employees/sheet', { campusId, date }), enabled: !!campusId });
  const [rows, setRows] = useState<Record<string, { status: string; in: string; out: string }>>({});
  useEffect(() => setRows(Object.fromEntries((q.data ?? []).map((r) => [r.id, { status: r.status ?? '', in: toHm(r.checkIn), out: toHm(r.checkOut) }]))), [q.data]);
  const [busy, setBusy] = useState(false);
  const list = q.data ?? [];
  const save = async () => {
    const records = list.filter((r) => rows[r.id]?.status).map((r) => ({ employeeId: r.id, status: rows[r.id].status, checkIn: fromHm(date, rows[r.id].in), checkOut: fromHm(date, rows[r.id].out) }));
    if (!records.length) return toast.error('Mark at least one employee');
    setBusy(true);
    try { await api.post('/attendance/employees', { date, records, source: 'MANUAL' }); toast.success(`Saved ${records.length} records`); qc.invalidateQueries({ queryKey: ['staff-sheet'] }); } finally { setBusy(false); }
  };
  return (
    <RequirePerm perm={['attendance:read', 'employees:read']}>
      <PageHeader title="Staff attendance" description="Manual entry. Biometric/RFID devices can post punches to the API (POST /attendance/biometric/punches); the first punch is check-in, the last is check-out." crumbs={[{ label: 'Attendance' }, { label: 'Staff' }]} />
      <Card className="mb-4"><CardContent className="flex flex-wrap items-end gap-3 p-4">
        <Field label="Campus" className="w-56"><RelationSelect f={{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' } }} value={campusId} onChange={setCampusId} /></Field>
        <Field label="Date" className="w-40"><Input type="date" value={date} max={todayPk()} onChange={(e) => setDate(e.target.value)} /></Field>
        <Can perm="attendance:create"><Button variant="outline" onClick={() => setRows(Object.fromEntries(list.map((r) => [r.id, { ...rows[r.id], status: rows[r.id]?.status || 'PRESENT' }])))}><CheckCheck /> Unmarked → present</Button></Can>
        <span className="ms-auto text-xs">{STATUS.map(([v, s]) => <Badge key={v} variant="secondary" className="ms-1">{s}: {Object.values(rows).filter((x) => x.status === v).length}</Badge>)}</span>
      </CardContent></Card>
      <QueryState q={q}>
        <div className="overflow-x-auto rounded-lg border bg-card"><table className="w-full text-sm">
          <thead className="border-b bg-muted/40 text-xs text-muted-foreground"><tr><th className="p-2 text-start">Employee</th><th className="p-2 text-start">Status</th><th className="p-2 text-start">Check-in</th><th className="p-2 text-start">Check-out</th></tr></thead>
          <tbody>{list.map((r) => (
            <tr key={r.id} className="border-b last:border-0">
              <td className="p-2"><p className="font-medium">{r.name}</p><p className="text-xs text-muted-foreground">{r.employeeNo} · {r.type.toLowerCase().replace('_', ' ')}</p></td>
              <td className="p-2"><div className="flex gap-1">{STATUS.map(([v, s, cls]) => <button key={v} title={v.toLowerCase()} aria-pressed={rows[r.id]?.status === v} onClick={() => setRows({ ...rows, [r.id]: { ...rows[r.id], status: v } })} className={cn('h-8 min-w-8 rounded-md border px-2 text-xs font-semibold', rows[r.id]?.status === v ? cls : 'hover:bg-secondary')}>{s}</button>)}</div></td>
              <td className="p-2"><Input type="time" className="h-8 w-28" value={rows[r.id]?.in ?? ''} onChange={(e) => setRows({ ...rows, [r.id]: { ...rows[r.id], in: e.target.value } })} /></td>
              <td className="p-2"><Input type="time" className="h-8 w-28" value={rows[r.id]?.out ?? ''} onChange={(e) => setRows({ ...rows, [r.id]: { ...rows[r.id], out: e.target.value } })} /></td>
            </tr>
          ))}</tbody>
        </table></div>
        <Can perm="attendance:create"><Button className="mt-3" onClick={save} loading={busy}><Save /> Save</Button></Can>
      </QueryState>
    </RequirePerm>
  );
}
