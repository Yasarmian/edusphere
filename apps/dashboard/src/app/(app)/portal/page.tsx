'use client';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck, GraduationCap, Megaphone, Wallet } from 'lucide-react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle, Stat } from '@edusphere/ui';
import { PageHeader } from '@/components/page';
import { usePortalChild } from '@/components/portal';
import { api } from '@/lib/api';
import { fmtDate, pkr } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function PortalHome() {
  const { me } = useSession();
  const { child } = usePortalChild();
  const ann = useQuery({ queryKey: ['portal-announcements'], queryFn: () => api.get<any[]>('/portal/announcements') });
  const att = Number(child.attendance30d ?? NaN);
  const due = Number(child.outstanding);
  return (
    <>
      <PageHeader title={me.guardianId ? `${child.firstName}'s overview` : `Welcome, ${child.firstName}`} description={child.enrollment ? `${child.enrollment.class.name} ${child.enrollment.section.name} · Roll ${child.enrollment.rollNo ?? '—'} · ${child.registrationNo} · Session ${child.enrollment.session.name}` : child.registrationNo} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/portal/attendance"><Stat label="Attendance (last 30 days)" value={Number.isNaN(att) ? '—' : `${att.toFixed(1)}%`} icon={<CalendarCheck className="h-5 w-5" />} tone={Number.isNaN(att) ? 'default' : att < 75 ? 'destructive' : 'success'} /></Link>
        <Link href="/portal/fees"><Stat label="Fee outstanding" value={pkr(child.outstanding)} icon={<Wallet className="h-5 w-5" />} tone={due > 0 ? 'warning' : 'success'} hint={due > 0 && child.nextDue ? `Earliest due ${fmtDate(child.nextDue)}` : 'Nothing due'} /></Link>
        <Link href="/portal/results"><Stat label="Latest result" value={child.latestResult ? `${Number(child.latestResult.percentage).toFixed(1)}% · ${child.latestResult.grade}` : '—'} icon={<GraduationCap className="h-5 w-5" />} hint={child.latestResult?.examination.name ?? 'No published result yet'} /></Link>
        <Stat label="Notices" value={child.announcements} icon={<Megaphone className="h-5 w-5" />} />
      </div>
      <Card className="mt-4"><CardHeader><CardTitle className="text-base">Notices</CardTitle></CardHeader><CardContent className="space-y-3">
        {ann.data?.length === 0 && <p className="text-sm text-muted-foreground">No current notices.</p>}
        {ann.data?.map((a) => (
          <div key={a.id} className={`rounded-md border p-3 ${a.isEmergency ? 'border-destructive bg-destructive/5' : ''}`}>
            <p className="font-medium">{a.title}</p>{a.body && <p className="text-sm text-muted-foreground">{a.body}</p>}
            {a.link && /^(https?:\/\/|\/)/.test(a.link) && <a href={a.link} className="text-sm text-primary underline" target="_blank" rel="noopener noreferrer">More</a>}
          </div>
        ))}
      </CardContent></Card>
    </>
  );
}
