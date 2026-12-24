'use client';
import { useQuery } from '@tanstack/react-query';
import { FileDown, ScrollText } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, StatusBadge } from '@edusphere/ui';
import { FormDialog } from '@/components/form';
import { PageHeader, QueryState } from '@/components/page';
import { usePortalChild } from '@/components/portal';
import { api } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function PortalResults() {
  const { child } = usePortalChild();
  const q = useQuery({ queryKey: ['portal-results', child.id], queryFn: () => api.get<any[]>(`/students/${child.id}/results`) });
  const [recheck, setRecheck] = useState<any | null>(null);
  return (
    <>
      <PageHeader title="Results" description="Only results the examination office has published are shown."
        actions={(q.data?.length ?? 0) > 0 && <Button variant="outline" onClick={() => api.download(`/students/${child.id}/transcript.pdf`, undefined, { open: true })}><ScrollText /> Transcript</Button>} />
      <QueryState q={q}>
        {q.data?.length === 0 && <p className="text-sm text-muted-foreground">No published results yet.</p>}
        <div className="space-y-4">{q.data?.map((r) => (
          <Card key={r.id}><CardHeader className="flex-row flex-wrap items-center gap-3 space-y-0">
            <CardTitle className="text-base">{r.examination.name}</CardTitle><StatusBadge status={r.status} />
            <span className="text-sm text-muted-foreground">{Number(r.obtainedMarks)} / {Number(r.totalMarks)} · {Number(r.percentage).toFixed(2)}% · Grade {r.grade} · GPA {Number(r.gpa).toFixed(2)}{r.position ? ` · Position ${r.position}` : ''}</span>
            <Button size="sm" variant="outline" className="ms-auto" onClick={() => api.download(`/results/${r.id}/card.pdf`, undefined, { open: true })}><FileDown /> Result card</Button>
          </CardHeader>
          <CardContent className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground"><tr><th className="p-2 text-start">Subject</th><th className="p-2 text-end">Marks</th><th className="p-2 text-end">%</th><th className="p-2">Grade</th><th /></tr></thead>
            <tbody>{r.items.map((i: any) => (
              <tr key={i.id} className="border-t"><td className="p-2">{i.subjectName}</td><td className="p-2 text-end tabular-nums">{i.isAbsent ? 'Absent' : `${Number(i.obtainedMarks)} / ${Number(i.totalMarks)}`}</td><td className="p-2 text-end tabular-nums">{Number(i.percentage).toFixed(1)}</td>
                <td className="p-2 text-center">{i.isPass ? i.grade : <Badge variant="destructive">{i.grade}</Badge>}</td>
                <td className="p-2 text-end"><Button size="sm" variant="ghost" onClick={() => setRecheck({ ...i, exam: r.examination.name })}>Request recheck</Button></td></tr>
            ))}</tbody>
          </table></CardContent></Card>
        ))}</div>
      </QueryState>
      <FormDialog open={!!recheck} onOpenChange={() => setRecheck(null)} title={`Recheck: ${recheck?.subjectName ?? ''}`} submitLabel="Submit request"
        fields={[{ name: 'reason', kind: 'textarea', required: true, hint: 'Explain why you believe the marks should be reviewed. The examination office may charge a rechecking fee.' }]}
        onSubmit={async (b) => { await api.post(`/result-items/${recheck.id}/recheck`, b); toast.success('Recheck request submitted'); setRecheck(null); }} />
    </>
  );
}
