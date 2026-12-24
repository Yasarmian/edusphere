'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, StatusBadge, Textarea, cn } from '@edusphere/ui';
import { FormDialog } from '@/components/form';
import { Can, KeyValue, PageHeader, QueryState } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Ticket({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { can, isPortalUser, me } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['complaint', id], queryFn: () => api.get<any>(`/complaints/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['complaint', id] }); qc.invalidateQueries({ queryKey: ['/complaints'] }); };
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [manage, setManage] = useState(false);
  const c = q.data;
  const staff = can('complaints:update') && !isPortalUser;
  const mine = c && c.submittedById === me.id;
  return (
    <QueryState q={q}>{c && (
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div>
          <PageHeader crumbs={[{ label: 'Complaints', href: '/complaints' }, { label: c.ticketNo }]} title={<span className="flex items-center gap-3">{c.subject} <StatusBadge status={c.status} /></span>} description={`${c.ticketNo} · ${c.category.replace(/_/g, ' ').toLowerCase()} · raised ${fmtDateTime(c.createdAt)}${c.submittedBy ? ` by ${c.submittedBy.fullName}` : c.isAnonymous ? ' anonymously' : ''}`} />
          <Card className="mb-4"><CardContent className="whitespace-pre-wrap p-5 text-sm">{c.description}</CardContent></Card>
          <div className="space-y-3">{c.comments.map((m: any) => (
            <div key={m.id} className={cn('rounded-lg border p-3 text-sm', m.isInternal && 'border-warning/50 bg-warning/5')}>
              <p className="mb-1 text-xs text-muted-foreground">{m.author?.fullName ?? 'User'} · {fmtDateTime(m.createdAt)} {m.isInternal && <Badge variant="warning">internal note</Badge>}</p><p className="whitespace-pre-wrap">{m.body}</p>
            </div>
          ))}</div>
          {!['CLOSED'].includes(c.status) && <div className="mt-4 space-y-2">
            <Textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a reply" />
            <div className="flex items-center justify-between">{staff ? <label className="flex items-center gap-2 text-sm"><Checkbox checked={internal} onCheckedChange={(v) => setInternal(!!v)} /> Internal note (staff only)</label> : <span />}
              <Button disabled={!body.trim()} onClick={async () => { await api.post(`/complaints/${id}/comments`, { body, isInternal: internal }); setBody(''); setInternal(false); refresh(); }}>Post</Button></div>
          </div>}
        </div>
        <div className="space-y-4">
          <Card><CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader><CardContent className="space-y-3">
            <KeyValue cols={2} items={[['Priority', c.priority.toLowerCase()], ['Campus', c.campus?.name], ['Assigned to', c.assignedTo?.fullName ?? 'Unassigned'], ['Department', c.department?.name], ['Escalation', c.escalationLevel ? `Level ${c.escalationLevel}` : 'None'], ['Resolved', fmtDateTime(c.resolvedAt)]]} />
            {c.resolution && <p className="rounded bg-success/10 p-2 text-sm"><b>Resolution:</b> {c.resolution}</p>}
            {staff && <Button className="w-full" variant="outline" onClick={() => setManage(true)}>Update ticket</Button>}
            {mine && ['RESOLVED', 'CLOSED'].includes(c.status) && <Can perm="complaints:create"><Button className="w-full" variant="outline" onClick={async () => { await api.post(`/complaints/${id}/reopen`); toast.success('Ticket reopened'); refresh(); }}>Reopen</Button></Can>}
          </CardContent></Card>
          {mine && c.status === 'RESOLVED' && !c.feedbackRating && <Card><CardHeader><CardTitle className="text-base">Rate the resolution</CardTitle></CardHeader><CardContent className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} aria-label={`${n} stars`} onClick={async () => { await api.post(`/complaints/${id}/feedback`, { rating: n }); toast.success('Thank you for your feedback'); refresh(); }}><Star className="h-6 w-6 text-warning hover:fill-warning" /></button>)}</CardContent></Card>}
          {c.feedbackRating && <p className="text-sm">Feedback: {'★'.repeat(c.feedbackRating)}{'☆'.repeat(5 - c.feedbackRating)}</p>}
        </div>
        <FormDialog open={manage} onOpenChange={setManage} title="Update ticket" initial={{ status: c.status, priority: c.priority, assignedToId: c.assignedTo?.id ?? null, departmentId: c.departmentId, resolution: c.resolution }}
          fields={[{ name: 'status', kind: 'select', options: ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] }, { name: 'priority', kind: 'select', options: ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] }, { name: 'assignedToId', label: 'Assign to', kind: 'relation', nullable: true, relation: { path: 'users/staff-lookup', labelField: 'fullName' } }, { name: 'departmentId', kind: 'relation', nullable: true, relation: { path: 'departments', labelField: 'name' } }, { name: 'resolution', kind: 'textarea', showIf: { field: 'status', in: ['RESOLVED', 'CLOSED'] } }, { name: 'escalate', label: 'Escalate to the next level', kind: 'boolean' }]}
          onSubmit={async (b) => { await api.put(`/complaints/${id}`, b); toast.success('Ticket updated'); setManage(false); refresh(); }} />
      </div>
    )}</QueryState>
  );
}
