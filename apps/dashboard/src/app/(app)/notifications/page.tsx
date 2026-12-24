'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button, Card, CardContent, CardHeader, CardTitle, Switch, cn } from '@edusphere/ui';
import { PageHeader, QueryState } from '@/components/page';
import { PushCard } from '@/components/push';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Each row groups the notification codes the system sends (see MessagingService.toUser). */
const CATEGORIES: Array<[string[], string]> = [
  [['STUDENT_ABSENT'], 'Attendance alerts'], [['FEE_GENERATED', 'FEE_OVERDUE', 'FEE_PAYMENT'], 'Fee challans & receipts'], [['RESULT_PUBLISHED'], 'Results'],
  [['ASSIGNMENT_NEW', 'ASSIGNMENT_DEADLINE', 'COURSE_ANNOUNCEMENT'], 'Assignments & courses'], [['PTM_REQUEST', 'PTM_DECISION'], 'Parent–teacher meetings'],
  [['COMPLAINT_ASSIGNED', 'COMPLAINT_STATUS'], 'Complaints'], [['LEAVE_DECISION', 'SALARY_PAID'], 'Leave & salary'],
];
const CHANNELS = ['IN_APP', 'PUSH', 'EMAIL', 'SMS', 'WHATSAPP'] as const;

export default function Notifications() {
  const qc = useQueryClient();
  const router = useRouter();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ items: any[]; unread: number }>('/notifications') });
  const prefs = useQuery({ queryKey: ['notification-prefs'], queryFn: () => api.get<Array<{ category: string; channel: string; enabled: boolean }>>('/notifications/preferences') });
  const enabled = (cats: string[], ch: string) => cats.some((cat) => prefs.data?.find((p) => p.category === cat && p.channel === ch)?.enabled ?? true);
  const setPref = async (cats: string[], ch: string, on: boolean) => { await api.put('/notifications/preferences', { preferences: cats.map((category) => ({ category, channel: ch, enabled: on })) }); qc.invalidateQueries({ queryKey: ['notification-prefs'] }); toast.success('Preference saved'); };
  const read = async (ids: string[] | 'all') => { await api.post('/notifications/read', { ids }); qc.invalidateQueries({ queryKey: ['notifications'] }); };
  return (
    <>
      <PageHeader title="Notifications" crumbs={[{ label: 'Notifications' }]} actions={(q.data?.unread ?? 0) > 0 && <Button variant="outline" onClick={() => read('all')}><CheckCheck /> Mark all read</Button>} />
      <div className="grid items-start gap-4 lg:grid-cols-[1fr_400px]">
        <QueryState q={q}><div className="space-y-2">{q.data?.items.map((n) => (
          <button key={n.id} onClick={() => { if (!n.readAt) read([n.id]); if (n.link) router.push(n.link); }} className={cn('block w-full rounded-lg border bg-card p-4 text-start hover:bg-secondary', !n.readAt && 'border-primary/40')}>
            <p className={cn('text-sm', !n.readAt && 'font-semibold')}>{n.title}</p><p className="text-sm text-muted-foreground">{n.body}</p><p className="mt-1 text-xs text-muted-foreground">{fmtDateTime(n.createdAt)}</p>
          </button>
        ))}{q.data?.items.length === 0 && <p className="text-sm text-muted-foreground">No notifications.</p>}</div></QueryState>
        <div className="space-y-4">
        <Card className="h-fit"><CardHeader><CardTitle className="text-base">Delivery preferences</CardTitle></CardHeader><CardContent>
          <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr><th /><th>App</th><th>Push</th><th>Email</th><th>SMS</th><th>WhatsApp</th></tr></thead>
            <tbody>{CATEGORIES.map(([cat, label]) => <tr key={label} className="border-t"><td className="py-2">{label}</td>{CHANNELS.map((ch) => <td key={ch} className="text-center"><Switch checked={enabled(cat, ch)} onCheckedChange={(v) => setPref(cat, ch, v)} aria-label={`${label} by ${ch}`} /></td>)}</tr>)}</tbody></table>
          <p className="mt-2 text-xs text-muted-foreground">Security messages (password resets, sign-in alerts) are always sent. Push goes to devices you turned on below.</p>
        </CardContent></Card>
        <PushCard />
        </div>
      </div>
    </>
  );
}
