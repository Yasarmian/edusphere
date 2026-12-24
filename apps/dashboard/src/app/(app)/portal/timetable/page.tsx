'use client';
import { useQuery } from '@tanstack/react-query';
import { Card } from '@edusphere/ui';
import { PageHeader, QueryState } from '@/components/page';
import { usePortalChild } from '@/components/portal';
import { api } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const DAY_NAME: Record<string, string> = { MON: 'Monday', TUE: 'Tuesday', WED: 'Wednesday', THU: 'Thursday', FRI: 'Friday', SAT: 'Saturday', SUN: 'Sunday' };

export default function PortalTimetable() {
  const { child } = usePortalChild();
  const q = useQuery({ queryKey: ['portal-tt', child.id], queryFn: () => api.get<any>(`/portal/students/${child.id}/timetable`) });
  const t = q.data;
  const days = t ? DAYS.filter((d) => t.slots.some((s: any) => s.day === d)) : [];
  const periodNos: number[] = t ? [...new Set<number>([...t.slots.map((s: any) => s.periodNo), ...t.periods.filter((p: any) => !p.day).map((p: any) => p.periodNo)])].sort((a, b) => a - b) : [];
  const time = (day: string, n: number) => { const p = t.periods.find((x: any) => x.periodNo === n && x.day === day) ?? t.periods.find((x: any) => x.periodNo === n && !x.day); return p ? `${p.startTime}–${p.endTime}` : ''; };
  const isBreak = (n: number) => t.periods.some((p: any) => p.periodNo === n && p.isBreak && !p.day);
  return (
    <>
      <PageHeader title="Timetable" description={child.enrollment ? `${child.enrollment.class.name} ${child.enrollment.section.name}` : undefined} />
      <QueryState q={q}>
        {!t ? <p className="text-sm text-muted-foreground">The timetable for this class has not been published yet.</p> : (
          <Card className="overflow-x-auto"><table className="w-full min-w-[640px] text-sm">
            <thead className="bg-muted/50 text-xs"><tr><th className="p-2 text-start">Period</th>{days.map((d) => <th key={d} className="p-2 text-start">{DAY_NAME[d]}</th>)}</tr></thead>
            <tbody>{periodNos.map((n) => isBreak(n) ? (
              <tr key={n} className="border-t bg-muted/30"><td className="p-2 text-xs">{time('', n)}</td><td colSpan={days.length} className="p-2 text-center text-xs text-muted-foreground">Break</td></tr>
            ) : (
              <tr key={n} className="border-t align-top"><td className="p-2"><p className="font-medium">{n}</p><p className="text-xs text-muted-foreground">{time('', n)}</p></td>
                {days.map((d) => { const s = t.slots.find((x: any) => x.day === d && x.periodNo === n); return <td key={d} className="p-2">{s ? <><p className="font-medium">{s.subject}</p><p className="text-xs text-muted-foreground">{s.teacher ?? ''}{s.room ? ` · ${s.room}` : ''}</p>{time(d, n) !== time('', n) && <p className="text-xs text-muted-foreground">{time(d, n)}</p>}</> : <span className="text-muted-foreground">—</span>}</td>; })}
              </tr>
            ))}</tbody>
          </table></Card>
        )}
      </QueryState>
    </>
  );
}
