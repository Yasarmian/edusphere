'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarPlus, FileBadge } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, CardContent, CardHeader, CardTitle, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { ConfirmButton, PageHeader, QueryState } from '@/components/page';
import { usePortalChild } from '@/components/portal';
import { api } from '@/lib/api';
import { fmtDate, fmtDateTime, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Requests() {
  const qc = useQueryClient();
  const { me } = useSession();
  const { child } = usePortalChild();
  const leaves = useQuery({ queryKey: ['student-leave', child.id], queryFn: () => api.paged<any>('/leave', { kind: 'STUDENT', pageSize: 100 }) });
  const certs = useQuery({ queryKey: ['cert-requests'], queryFn: () => api.paged<any>('/complaints', { pageSize: 50, search: 'Certificate request' }) });
  const [leave, setLeave] = useState(false);
  const [cert, setCert] = useState(false);
  return (
    <>
      <PageHeader title="Leave & requests" description={`For ${child.firstName} ${child.lastName}`} actions={<>
        <Button variant="outline" onClick={() => setCert(true)}><FileBadge /> Request certificate</Button>
        <Button onClick={() => setLeave(true)}><CalendarPlus /> Apply for leave</Button>
      </>} />
      <Card><CardHeader><CardTitle className="text-base">Leave applications</CardTitle></CardHeader><CardContent>
        <QueryState q={leaves}><SimpleTable<any> rows={leaves.data?.data.filter((l) => l.studentId === child.id)} empty="No leave applications" columns={[
          { key: 'fromDate', header: 'From', cell: (l) => fmtDate(l.fromDate) }, { key: 'toDate', header: 'To', cell: (l) => fmtDate(l.toDate) }, { key: 'reason', header: 'Reason' },
          { key: 'status', header: 'Status', cell: (l) => <StatusBadge status={l.status} /> }, { key: 'reviewNote', header: 'School note', cell: (l) => l.reviewNote ?? '' },
          { key: 'x', header: '', cell: (l) => l.status === 'PENDING' && l.appliedById === me.id && <ConfirmButton title="Cancel this leave application?" confirmLabel="Cancel application" onConfirm={async () => { await api.post(`/leave/${l.id}/cancel`); toast.success('Application cancelled'); qc.invalidateQueries({ queryKey: ['student-leave'] }); }}>Cancel</ConfirmButton> },
        ]} /></QueryState>
      </CardContent></Card>
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Certificate requests</CardTitle></CardHeader><CardContent>
        <QueryState q={certs}><SimpleTable<any> rows={certs.data?.data.filter((c) => c.category === 'CERTIFICATE_REQUEST')} empty="No certificate requests" columns={[
          { key: 'ticketNo', header: 'Ticket', cell: (c) => <Link className="text-primary hover:underline" href={`/complaints/${c.id}`}>{c.ticketNo}</Link> }, { key: 'subject', header: 'Request' },
          { key: 'createdAt', header: 'Submitted', cell: (c) => fmtDateTime(c.createdAt) }, { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.status} /> },
        ]} /></QueryState>
        <p className="mt-2 text-xs text-muted-foreground">Issued certificates can be collected from the office; each carries a QR code anyone can scan to verify it.</p>
      </CardContent></Card>
      <FormDialog open={leave} onOpenChange={setLeave} title="Apply for leave" submitLabel="Submit"
        initial={{ fromDate: todayPk(), toDate: todayPk() }}
        fields={[{ name: 'fromDate', label: 'From', kind: 'date', required: true }, { name: 'toDate', label: 'To', kind: 'date', required: true }, { name: 'reason', kind: 'textarea', required: true, hint: 'e.g. fever, family wedding. The school reviews it; approved days are recorded as leave, not absence.' }]}
        onSubmit={async (b) => { await api.post('/leave', { ...b, studentId: child.id }); toast.success('Leave application sent to the school'); setLeave(false); qc.invalidateQueries({ queryKey: ['student-leave'] }); }} />
      <FormDialog open={cert} onOpenChange={setCert} title="Request a certificate" submitLabel="Submit"
        fields={[{ name: 'type', kind: 'select', required: true, options: ['Bonafide certificate', 'Character certificate', 'School leaving certificate', 'Fee clearance certificate', 'Other'].map((v) => ({ value: v, label: v })) }, { name: 'reason', kind: 'textarea', required: true, hint: 'Why is it needed? e.g. visa application, scholarship, admission elsewhere.' }]}
        onSubmit={async (b) => { await api.post('/portal/certificate-requests', { ...b, studentId: child.id }); toast.success('Request submitted; you can follow it under Complaints & requests'); setCert(false); qc.invalidateQueries({ queryKey: ['cert-requests'] }); }} />
    </>
  );
}
