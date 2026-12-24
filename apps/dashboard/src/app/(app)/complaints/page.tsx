'use client';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, NativeSelect, StatusBadge } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const PRIORITY: Record<string, 'secondary' | 'warning' | 'destructive'> = { LOW: 'secondary', MEDIUM: 'secondary', HIGH: 'warning', URGENT: 'destructive' };

export default function Complaints() {
  const router = useRouter();
  const { me, campusId } = useSession();
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [adding, setAdding] = useState(false);
  return (
    <RequirePerm perm="complaints:read">
      <PageHeader title="Complaints & requests" description="Every ticket gets a number and full history. Anonymous tickets never reveal the submitter." crumbs={[{ label: 'Complaints' }]} actions={<Can perm="complaints:create"><Button onClick={() => setAdding(true)}><Plus /> New ticket</Button></Can>} />
      <DataTable<any> path="/complaints" params={{ status: status || undefined, priority: priority || undefined }} searchPlaceholder="Ticket no. or subject" onRowClick={(c) => router.push(`/complaints/${c.id}`)}
        toolbar={<><NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'REOPENED'].map((s) => <option key={s} value={s}>{s.replace('_', ' ').toLowerCase()}</option>)}</NativeSelect><NativeSelect className="w-32" value={priority} onChange={(e) => setPriority(e.target.value)} aria-label="Priority"><option value="">Any priority</option>{Object.keys(PRIORITY).map((p) => <option key={p} value={p}>{p.toLowerCase()}</option>)}</NativeSelect></>}
        columns={[{ key: 'ticketNo', header: 'Ticket' }, { key: 'subject', header: 'Subject' }, { key: 'category', header: 'Category', cell: (c) => c.category.replace(/_/g, ' ').toLowerCase() }, { key: 'priority', header: 'Priority', cell: (c) => <Badge variant={PRIORITY[c.priority]}>{c.priority.toLowerCase()}</Badge> }, { key: 'createdAt', header: 'Raised', cell: (c) => fmtDateTime(c.createdAt) }, { key: 'escalationLevel', header: 'Esc.', cell: (c) => c.escalationLevel || '' }, { key: 'status', header: 'Status', cell: (c) => <StatusBadge status={c.status} /> }]} />
      <FormDialog open={adding} onOpenChange={setAdding} title="New complaint / request"
        fields={[{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId || me.campuses[0]?.id }, { name: 'category', kind: 'select', required: true, options: ['ACADEMIC', 'FEES', 'TRANSPORT', 'HOSTEL', 'FACILITIES', 'DISCIPLINE', 'STAFF', 'OTHER'], default: 'ACADEMIC' }, { name: 'priority', kind: 'select', options: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'], default: 'MEDIUM' }, { name: 'subject', kind: 'text', required: true, span: 2 }, { name: 'description', kind: 'textarea', required: true }, { name: 'isAnonymous', label: 'Submit anonymously', kind: 'boolean' }]}
        onSubmit={async (b) => { const r = await api.post<any>('/complaints', b); toast.success(`Ticket ${r.ticketNo} created`); setAdding(false); router.push(`/complaints/${r.id}`); }} />
    </RequirePerm>
  );
}
