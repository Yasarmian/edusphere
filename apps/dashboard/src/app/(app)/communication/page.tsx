'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RotateCcw, Send } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Field, Input, NativeSelect, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@edusphere/ui';
import { DataTable, SimpleTable } from '@/components/data-table';
import { RelationSelect } from '@/components/form';
import { Can, ConfirmButton, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const AUDIENCES = [['SECTION', 'Parents of a section'], ['CLASS', 'Parents of a class'], ['CAMPUS', 'All parents of a campus'], ['ALL_PARENTS', 'All parents'], ['ALL_STAFF', 'All staff']] as const;
const LIMITS: Record<string, number> = { SMS: 459, WHATSAPP: 1000, EMAIL: 5000, IN_APP: 2000 };

function Compose() {
  const qc = useQueryClient();
  const [channel, setChannel] = useState('SMS');
  const [audience, setAudience] = useState('SECTION');
  const [targetId, setTargetId] = useState('');
  const [campusId, setCampusId] = useState('');
  const [title, setTitle] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const needsIds = audience === 'SECTION' || audience === 'CLASS';
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post<any>('/communication/send', { channel, title, subject: subject || undefined, body, audience: { type: audience, ids: needsIds ? [targetId] : undefined, campusId: audience === 'CAMPUS' ? campusId : undefined }, scheduledAt: when ? `${when}:00+05:00` : null });
      toast.success(`${r.recipients ?? r.total ?? 'Messages'} queued${when ? ' for ' + fmtDateTime(`${when}:00+05:00`) : ''}`);
      setTitle(''); setBody(''); qc.invalidateQueries({ queryKey: ['batches'] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const parts = channel === 'SMS' ? Math.max(1, Math.ceil(body.length / 153)) : 1;
  return (
    <Card><CardContent className="grid gap-4 p-5 lg:grid-cols-2">
      <div className="space-y-3">
        <Field label="Channel"><NativeSelect value={channel} onChange={(e) => setChannel(e.target.value)}><option value="SMS">SMS</option><option value="WHATSAPP">WhatsApp</option><option value="EMAIL">Email</option><option value="IN_APP">In-app notification</option></NativeSelect></Field>
        <Field label="Audience"><NativeSelect value={audience} onChange={(e) => { setAudience(e.target.value); setTargetId(''); }}>{AUDIENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</NativeSelect></Field>
        {audience === 'SECTION' && <Field label="Section" required><RelationSelect f={{ name: 'sectionId', kind: 'relation', required: true, relation: { path: 'sections', labelField: 'name' } }} value={targetId} onChange={setTargetId} /></Field>}
        {audience === 'CLASS' && <Field label="Class" required><RelationSelect f={{ name: 'classId', kind: 'relation', required: true, relation: { path: 'classes', labelField: 'name' } }} value={targetId} onChange={setTargetId} /></Field>}
        {audience === 'CAMPUS' && <Field label="Campus" required><RelationSelect f={{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' } }} value={campusId} onChange={setCampusId} /></Field>}
        <Field label="Schedule (optional)" hint="Empty = send now. Delivery runs in the background with automatic retries."><Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></Field>
      </div>
      <div className="space-y-3">
        <Field label="Title (for records)" required><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        {channel === 'EMAIL' && <Field label="Email subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>}
        <Field label="Message" required hint={`${body.length}/${LIMITS[channel]} characters${channel === 'SMS' ? ` · ${parts} SMS part(s) per recipient` : ''}`}><Textarea rows={7} value={body} maxLength={LIMITS[channel]} onChange={(e) => setBody(e.target.value)} /></Field>
        <ConfirmButton variant="default" size="default" disabled={!title || !body || (needsIds && !targetId) || (audience === 'CAMPUS' && !campusId)} title="Send this message?" description="It is delivered to everyone in the chosen audience who has contact details and hasn't opted out of this channel." onConfirm={send}><Send /> {busy ? 'Sending…' : when ? 'Schedule' : 'Send'}</ConfirmButton>
      </div>
    </CardContent></Card>
  );
}

function Batches() {
  const q = useQuery({ queryKey: ['batches'], queryFn: () => api.get<any[]>('/communication/batches'), refetchInterval: 20_000 });
  const qc = useQueryClient();
  return (
    <QueryState q={q}>
      <SimpleTable<any> rows={q.data} empty="No bulk messages sent yet" columns={[
        { key: 'title', header: 'Title' }, { key: 'channel', header: 'Channel' }, { key: 'createdAt', header: 'Created', cell: (b) => fmtDateTime(b.createdAt) }, { key: 'scheduledAt', header: 'Scheduled', cell: (b) => fmtDateTime(b.scheduledAt) },
        { key: 'delivery', header: 'Delivery', cell: (b) => <div className="flex flex-wrap gap-1">{Object.entries(b.delivery ?? {}).map(([k, v]) => <Badge key={k} variant={k === 'FAILED' ? 'destructive' : k === 'SENT' || k === 'DELIVERED' ? 'success' : 'secondary'}>{k.toLowerCase()}: {String(v)}</Badge>)}</div> },
        { key: 'r', header: '', cell: (b) => b.delivery?.FAILED ? <Can perm="communication:update"><Button size="sm" variant="outline" onClick={async () => { const r = await api.post<any>('/communication/retry', { batchId: b.id }); toast.success(`${r.requeued ?? 'Failed messages'} re-queued`); qc.invalidateQueries({ queryKey: ['batches'] }); }}><RotateCcw /> Retry failed</Button></Can> : null },
      ]} />
    </QueryState>
  );
}

function Messages() {
  const [status, setStatus] = useState('');
  const [channel, setChannel] = useState('');
  return (
    <DataTable<any> path="/communication/messages" params={{ status: status || undefined, channel: channel || undefined }} searchable={false}
      toolbar={<><NativeSelect className="w-36" value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Channel"><option value="">All channels</option>{['SMS', 'WHATSAPP', 'EMAIL', 'IN_APP'].map((c) => <option key={c}>{c}</option>)}</NativeSelect><NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{['QUEUED', 'SENDING', 'SENT', 'DELIVERED', 'FAILED', 'CANCELLED'].map((c) => <option key={c} value={c}>{c.toLowerCase()}</option>)}</NativeSelect></>}
      columns={[{ key: 'channel', header: 'Channel' }, { key: 'recipient', header: 'Recipient' }, { key: 'body', header: 'Message', cell: (m) => <span className="line-clamp-2 max-w-md">{m.body}</span> }, { key: 'templateCode', header: 'Template' }, { key: 'createdAt', header: 'Created', cell: (m) => fmtDateTime(m.createdAt) }, { key: 'status', header: 'Status', cell: (m) => <span title={m.lastError ?? ''}><StatusBadge status={m.status} /> {m.attempts > 0 && <span className="text-xs text-muted-foreground">×{m.attempts}</span>}</span> }]} />
  );
}

export default function Communication() {
  const { can } = useSession();
  return (
    <RequirePerm perm="communication:read">
      <PageHeader title="Communication" description="Without SMS/WhatsApp/SMTP credentials, messages are written to a local sandbox log instead of being sent — see the deployment guide." crumbs={[{ label: 'Communication' }]} />
      <Tabs defaultValue={can('communication:create') ? 'compose' : 'batches'}>
        <TabsList>{can('communication:create') && <TabsTrigger value="compose">Compose</TabsTrigger>}<TabsTrigger value="batches">Bulk sends</TabsTrigger><TabsTrigger value="log">Message log</TabsTrigger></TabsList>
        <TabsContent value="compose"><Compose /></TabsContent><TabsContent value="batches"><Batches /></TabsContent><TabsContent value="log"><Messages /></TabsContent>
      </Tabs>
    </RequirePerm>
  );
}
