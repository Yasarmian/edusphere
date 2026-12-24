'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, XCircle } from 'lucide-react';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Input, StatusBadge, cn } from '@edusphere/ui';
import { PageHeader, QueryState } from '@/components/page';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Review({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = use(params);
  const { can, isPortalUser } = useSession();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['review', attemptId], queryFn: () => api.get<any>(`/lms/attempts/${attemptId}/review`) });
  const [marks, setMarks] = useState<Record<string, string>>({});
  const r = q.data;
  return (
    <QueryState q={q}>{r && (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Quiz result" description={r.answersRevealed ? undefined : 'Correct answers will be shown after the teacher releases them.'} actions={<span className="flex items-center gap-2"><StatusBadge status={r.status} />{r.score != null && <Badge className="text-base">{Number(r.score)} / {Number(r.maxScore)}</Badge>}</span>} />
        <div className="space-y-3">{r.questions.map((qq: any, i: number) => (
          <Card key={qq.id}><CardContent className="space-y-2 p-5">
            <p className="font-medium">{i + 1}. <span dangerouslySetInnerHTML={{ __html: qq.text }} /> <span className="text-xs text-muted-foreground">({Number(qq.marks)} marks{qq.yourAnswer?.awardedMarks != null ? ` · awarded ${Number(qq.yourAnswer.awardedMarks)}` : ''})</span></p>
            {qq.options.length > 0 ? qq.options.map((o: any) => (
              <div key={o.id} className={cn('flex items-center gap-2 rounded border p-2 text-sm', qq.yourAnswer?.selectedOptionId === o.id && 'border-primary', o.isCorrect && 'bg-success/10')}>
                {o.isCorrect === true ? <CheckCircle2 className="h-4 w-4 text-success" /> : qq.yourAnswer?.selectedOptionId === o.id && o.isCorrect === false ? <XCircle className="h-4 w-4 text-destructive" /> : <span className="w-4" />}{o.text}{qq.yourAnswer?.selectedOptionId === o.id && <Badge variant="secondary" className="ms-auto">answer</Badge>}
              </div>
            )) : <div className="rounded border bg-muted/30 p-2 text-sm">{qq.yourAnswer?.text || <span className="text-muted-foreground">No answer</span>}</div>}
            {qq.explanation && <p className="text-xs text-muted-foreground">Explanation: {qq.explanation}</p>}
            {!isPortalUser && can('lms:update') && qq.yourAnswer && qq.options.length === 0 && (
              <div className="flex items-center gap-2"><Input className="h-8 w-28" placeholder="Marks" value={marks[qq.id] ?? ''} onChange={(e) => setMarks({ ...marks, [qq.id]: e.target.value })} />
                <Button size="sm" onClick={async () => { await api.put(`/lms/answers/${qq.yourAnswer.answerId}/grade`, { marks: marks[qq.id] }); toast.success('Marks saved'); qc.invalidateQueries({ queryKey: ['review', attemptId] }); }}>Award</Button></div>
            )}
          </CardContent></Card>
        ))}</div>
      </div>
    )}</QueryState>
  );
}
