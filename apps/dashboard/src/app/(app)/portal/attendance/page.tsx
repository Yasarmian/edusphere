'use client';
import { useQuery } from '@tanstack/react-query';
import { Stat } from '@edusphere/ui';
import { ChartCard } from '@/components/charts';
import { PageHeader, QueryState } from '@/components/page';
import { usePortalChild } from '@/components/portal';
import { api } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function PortalAttendance() {
  const { child } = usePortalChild();
  const q = useQuery({ queryKey: ['att-summary', child.id], queryFn: () => api.get<any>(`/attendance/students/${child.id}/summary`) });
  const d = q.data;
  const months = (d?.monthly ?? []).map((m: any) => ({ month: m.month, Present: m.PRESENT + m.LATE + m.HALF_DAY, Absent: m.ABSENT, Leave: m.LEAVE + m.EXCUSED }));
  return (
    <>
      <PageHeader title="Attendance" description={`${child.firstName} ${child.lastName} · current session`} />
      <QueryState q={q}>{d && <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Attendance" value={`${Number(d.percent).toFixed(1)}%`} tone={d.isShort ? 'destructive' : 'success'} hint={d.isShort ? `Below the required ${d.minimumPercent}%` : `Required: ${d.minimumPercent}%`} />
          <Stat label="Working days" value={d.workingDays} /><Stat label="Absent" value={d.counts.ABSENT} tone={d.counts.ABSENT ? 'warning' : 'default'} /><Stat label="Late" value={d.counts.LATE} />
        </div>
        <div className="mt-4"><ChartCard title="Month by month (days)" data={months} xKey="month" series={[{ key: 'Present', label: 'Present' }, { key: 'Absent', label: 'Absent' }, { key: 'Leave', label: 'Leave' }]} /></div>
      </>}</QueryState>
    </>
  );
}
