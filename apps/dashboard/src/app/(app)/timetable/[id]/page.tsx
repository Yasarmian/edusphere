'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Printer, Send } from 'lucide-react';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, NativeSelect, StatusBadge } from '@edusphere/ui';
import { RelationSelect } from '@/components/form';
import { Can, ConfirmButton, PageHeader, QueryState } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';
import { TimetableGrid } from '../grid';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Cell { day: string; period: number; slot?: any }

function EditCell({ tt, cell, onClose, onDone }: { tt: any; cell: Cell; onClose: () => void; onDone: () => void }) {
  const { sessionId, can } = useSession();
  const curriculum = useQuery({ queryKey: ['options', 'curriculum', tt.section.classId], queryFn: () => api.paged<any>('/curriculum', { classId: tt.section.classId, pageSize: 100 }) });
  const teachers = useQuery({ queryKey: ['workload', sessionId], queryFn: () => api.get<Array<{ teacherId: string; name: string }>>('/teachers/workload', { sessionId }) });
  const [subjectId, setSubjectId] = useState(cell.slot?.subjectId ?? '');
  const [teacherId, setTeacherId] = useState(cell.slot?.teacherId ?? '');
  const [roomId, setRoomId] = useState(cell.slot?.classroomId ?? tt.section.roomId ?? '');
  const [sub, setSub] = useState(cell.slot?.substituteTeacherId ?? '');
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, msg: string) => { setBusy(true); try { await fn(); toast.success(msg); onDone(); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent>
        <DialogHeader><DialogTitle>{cell.day} · period {cell.period}</DialogTitle></DialogHeader>
        <Field label="Subject" required><NativeSelect value={subjectId} onChange={(e) => setSubjectId(e.target.value)}><option value="">Select…</option>{curriculum.data?.data.map((c) => <option key={c.subjectId} value={c.subjectId}>{c.subject?.name ?? c.subjectId}</option>)}</NativeSelect></Field>
        <Field label="Teacher"><NativeSelect value={teacherId} onChange={(e) => setTeacherId(e.target.value)}><option value="">— None —</option>{teachers.data?.map((t) => <option key={t.teacherId} value={t.teacherId}>{t.name}</option>)}</NativeSelect></Field>
        <Field label="Room"><RelationSelect f={{ name: 'classroomId', kind: 'relation', relation: { path: 'classrooms', labelField: 'name' } }} value={roomId} onChange={setRoomId} /></Field>
        <div className="flex flex-wrap gap-2">
          <Button loading={busy} disabled={!subjectId} onClick={() => act(() => api.put(`/timetables/${tt.id}/slots`, { day: cell.day, periodNo: cell.period, subjectId, teacherId: teacherId || null, classroomId: roomId || null }), 'Lesson saved')}>Save lesson</Button>
          {cell.slot && <Button variant="outline" loading={busy} onClick={() => act(() => api.del(`/timetables/${tt.id}/slots/${cell.day}/${cell.period}`), 'Lesson removed')}>Clear</Button>}
        </div>
        {cell.slot && can('timetable:assign') && (
          <div className="space-y-2 border-t pt-3">
            <Field label="Substitute teacher (for an absent teacher)"><NativeSelect value={sub} onChange={(e) => setSub(e.target.value)}><option value="">— No substitute —</option>{teachers.data?.filter((t) => t.teacherId !== cell.slot.teacherId).map((t) => <option key={t.teacherId} value={t.teacherId}>{t.name}</option>)}</NativeSelect></Field>
            <Button variant="outline" size="sm" loading={busy} onClick={() => act(() => api.put(`/timetables/slots/${cell.slot.id}/substitute`, { teacherId: sub || null }), sub ? 'Substitute assigned' : 'Substitute removed')}>Save substitute</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

export default function TimetableDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['timetable', id], queryFn: () => api.get<any>(`/timetables/${id}`) });
  const [cell, setCell] = useState<Cell | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['timetable', id] });
  const t = q.data;
  const editable = can('timetable:update');
  return (
    <QueryState q={q}>
      {t && (
        <div>
          <PageHeader crumbs={[{ label: 'Timetables', href: '/timetable' }, { label: `${t.section.class.name} ${t.section.name}` }]} title={<span className="flex items-center gap-3">{t.section.class.name} {t.section.name} <StatusBadge status={t.status} /></span>}
            description={editable ? 'Click a period to edit it, or drag a lesson to an empty period. Every change is checked for teacher and room clashes.' : undefined}
            actions={<>
              <Can perm="timetable:print"><Button variant="outline" onClick={() => api.download(`/timetables/${id}/pdf`)}><Printer /> PDF</Button></Can>
              {t.status !== 'PUBLISHED' && <Can perm="timetable:publish"><ConfirmButton variant="default" size="default" title="Publish this timetable?" description="It becomes visible to teachers, students and parents. A final clash check runs against all published timetables." onConfirm={async () => { await api.post(`/timetables/${id}/publish`); toast.success('Published'); refresh(); }}><Send /> Publish</ConfirmButton></Can>}
            </>} />
          <TimetableGrid periods={t.periods}
            slots={t.slots.map((s: any) => ({ ...s, label: s.subjectName, sub: [s.substituteName ? `Sub: ${s.substituteName}` : s.teacherName, s.roomName].filter(Boolean).join(' · '), warn: !!s.substituteTeacherId }))}
            onCellClick={editable ? (day, period, slot) => setCell({ day, period, slot }) : undefined}
            onMove={editable ? async (from, to) => { try { await api.post(`/timetables/${id}/slots/move`, { fromDay: from.day, fromPeriod: from.period, toDay: to.day, toPeriod: to.period }); toast.success('Lesson moved'); refresh(); } catch (e) { toast.error(errorMessage(e)); } } : undefined} />
          {cell && <EditCell tt={t} cell={cell} onClose={() => setCell(null)} onDone={refresh} />}
        </div>
      )}
    </QueryState>
  );
}
