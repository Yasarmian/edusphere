'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, Field, NativeSelect, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { PageHeader, QueryState } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
function Book({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const kids = useQuery({ queryKey: ['portal-children'], queryFn: () => api.get<any[]>('/portal/children') });
  const [studentId, setStudentId] = useState('');
  const teachers = useQuery({ queryKey: ['child-teachers', studentId], queryFn: () => api.get<any[]>(`/portal/students/${studentId}/teachers`), enabled: !!studentId });
  const [teacherId, setTeacherId] = useState('');
  return (
    <FormDialog open onOpenChange={onClose} title="Request a parent–teacher meeting" fields={[{ name: 'scheduledAt', label: 'Preferred date & time', kind: 'datetime', required: true }, { name: 'agenda', kind: 'textarea' }]}
      onSubmit={async (b) => { if (!studentId || !teacherId) throw new Error('Choose your child and a teacher'); await api.post('/meetings', { ...b, studentId, teacherId }); toast.success('Request sent; the teacher will confirm'); qc.invalidateQueries({ queryKey: ['meetings'] }); onClose(); }}>
      <Field label="Child" required><NativeSelect value={studentId} onChange={(e) => { setStudentId(e.target.value); setTeacherId(''); }}><option value="">Select…</option>{kids.data?.map((k) => <option key={k.id} value={k.id}>{k.firstName} {k.lastName}</option>)}</NativeSelect></Field>
      <Field label="Teacher" required><NativeSelect value={teacherId} onChange={(e) => setTeacherId(e.target.value)} disabled={!studentId}><option value="">Select…</option>{teachers.data?.map((t) => <option key={t.teacherId + (t.subject ?? '')} value={t.teacherId}>{t.name}{t.subject ? ` – ${t.subject}` : ''}{t.isClassTeacher ? ' (class teacher)' : ''}</option>)}</NativeSelect></Field>
    </FormDialog>
  );
}

export default function Meetings() {
  const { me } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['meetings'], queryFn: () => api.get<any[]>('/meetings') });
  const [booking, setBooking] = useState(false);
  const [deciding, setDeciding] = useState<any | null>(null);
  const canDecide = !!me.teacherId || me.permissions.includes('communication:update');
  return (
    <>
      <PageHeader title="Parent–teacher meetings" crumbs={[{ label: 'Meetings' }]} actions={me.guardianId && <Button onClick={() => setBooking(true)}><CalendarPlus /> Request meeting</Button>} />
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="No meetings" columns={[
          { key: 'scheduledAt', header: 'When', cell: (m) => fmtDateTime(m.scheduledAt) }, { key: 'student', header: 'Student', cell: (m) => `${m.student.firstName} ${m.student.lastName}` },
          { key: 'guardian', header: 'Parent', cell: (m) => `${m.guardian.fullName}${me.guardianId ? '' : ` · ${m.guardian.phone ?? ''}`}` }, { key: 'teacher', header: 'Teacher', cell: (m) => `${m.teacher.employee.firstName} ${m.teacher.employee.lastName}` },
          { key: 'agenda', header: 'Agenda' }, { key: 'notes', header: 'Notes' }, { key: 'status', header: 'Status', cell: (m) => <StatusBadge status={m.status} /> },
          { key: 'x', header: '', cell: (m) => m.status === 'PENDING' && (canDecide || me.guardianId) ? <Button size="sm" variant="outline" onClick={() => setDeciding(m)}>{me.guardianId ? 'Cancel' : 'Respond'}</Button> : null },
        ]} />
      </QueryState>
      {booking && <Book onClose={() => setBooking(false)} />}
      <FormDialog open={!!deciding} onOpenChange={() => setDeciding(null)} title="Meeting response"
        fields={[{ name: 'status', kind: 'select', required: true, options: me.guardianId ? [{ value: 'CANCELLED', label: 'Cancel request' }] : [{ value: 'APPROVED', label: 'Confirm' }, { value: 'REJECTED', label: 'Decline' }, { value: 'CANCELLED', label: 'Cancel' }] }, { name: 'notes', kind: 'textarea' }]}
        onSubmit={async (b) => { await api.post(`/meetings/${deciding.id}/decision`, b); toast.success('Saved; the other party is notified'); setDeciding(null); qc.invalidateQueries({ queryKey: ['meetings'] }); }} />
    </>
  );
}
