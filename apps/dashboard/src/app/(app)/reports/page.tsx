'use client';
import { useQuery } from '@tanstack/react-query';
import { FileBarChart } from 'lucide-react';
import Link from 'next/link';
import { Card, CardContent } from '@edusphere/ui';
import { PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import type { ReportInfo } from '@/lib/format';

const GROUPS: Array<[string, RegExp]> = [['Students', /^(student|new-admissions|withdrawn|promotion|gender|merit|attendance-shortage|admissions)/], ['Finance', /fees|collection|expenses|scholarships|salary/], ['Staff', /staff|employee|leave|teacher/], ['Operations', /library|transport|hostel|inventory/], ['System', /audit/]];

export default function Reports() {
  const q = useQuery({ queryKey: ['reports'], queryFn: () => api.get<ReportInfo[]>('/reports') });
  const grouped = GROUPS.map(([g, re]) => [g, (q.data ?? []).filter((r) => re.test(r.key) && GROUPS.find(([, r2]) => r2.test(r.key))?.[0] === g)] as const);
  return (
    <RequirePerm perm="reports:read">
      <PageHeader title="Reports" description="Every report is filtered, searchable, sortable and exportable to PDF, Excel and CSV with your institution's branding." crumbs={[{ label: 'Reports' }]} />
      <QueryState q={q}>
        <div className="space-y-6">{grouped.filter(([, rs]) => rs.length).map(([g, rs]) => (
          <section key={g}><h2 className="mb-2 text-sm font-semibold text-muted-foreground">{g}</h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{rs.map((r) => (
              <Link key={r.key} href={`/reports/${r.key}`}><Card className="h-full transition hover:border-primary"><CardContent className="flex items-start gap-3 p-4"><FileBarChart className="mt-0.5 h-5 w-5 text-primary" /><div><p className="font-medium">{r.title}</p><p className="text-xs text-muted-foreground">{r.columns.length} columns{r.filters.length ? ` · filter by ${r.filters.filter((f) => f !== 'to').map((f) => f.replace('Id', '').replace('from', 'date')).join(', ')}` : ''}</p></div></CardContent></Card></Link>
            ))}</div></section>
        ))}</div>
      </QueryState>
    </RequirePerm>
  );
}
