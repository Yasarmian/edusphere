'use client';
import { Clock, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Textarea, cn } from '@edusphere/ui';
import { ConfirmButton, PageHeader, QueryState } from '@/components/page';
import { api, errorMessage } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Ans = Record<string, { selectedOptionId?: string | null; text?: string | null }>;

/**
 * Timed quiz. The countdown is derived from the server's expiresAt and the server's clock offset;
 * the server rejects answers after the deadline (plus a short grace period) whatever this page shows.
 */
export default function Attempt({ params }: { params: Promise<{ attemptId: string }> }) {
  const { attemptId } = use(params);
  const router = useRouter();
  const [data, setData] = useState<any | null>(null);
  const [answers, setAnswers] = useState<Ans>({});
  const [left, setLeft] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const offset = useRef(0);
  const finished = useRef(false);

  useEffect(() => {
    // re-opening an attempt returns the same in-progress attempt (no new attempt is consumed)
    api.get<any>(`/lms/attempts/${attemptId}`).then((d) => {
      setData(d);
      offset.current = new Date(d.serverTime).getTime() - Date.now();
      setAnswers(Object.fromEntries(d.questions.filter((x: any) => x.saved).map((x: any) => [x.id, { selectedOptionId: x.saved.selectedOptionId, text: x.saved.text }])));
    }).catch((e) => { toast.error(errorMessage(e)); router.replace(`/lms/review/${attemptId}`); });
  }, [attemptId, router]);

  const payload = useCallback(() => ({ answers: Object.entries(answers).map(([questionId, a]) => ({ questionId, selectedOptionId: a.selectedOptionId ?? null, text: a.text ?? null })) }), [answers]);
  const submit = useCallback(async (auto = false) => {
    if (finished.current) return;
    finished.current = true;
    try { await api.post(`/lms/attempts/${attemptId}/submit`, payload()); toast.success(auto ? 'Time is up – your answers were submitted' : 'Quiz submitted'); }
    catch (e) { toast.error(errorMessage(e)); }
    router.replace(`/lms/review/${attemptId}`);
  }, [attemptId, payload, router]);

  useEffect(() => {
    if (!data) return;
    const tick = () => {
      const ms = new Date(data.expiresAt).getTime() - (Date.now() + offset.current);
      setLeft(Math.max(0, Math.floor(ms / 1000)));
      if (ms <= 0) submit(true);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [data, submit]);

  // autosave every 20 seconds when something changed
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(async () => { try { await api.put(`/lms/attempts/${attemptId}/answers`, payload()); setDirty(false); } catch (e) { toast.error(errorMessage(e)); } }, 20_000);
    return () => clearTimeout(t);
  }, [dirty, attemptId, payload]);

  const set = (qid: string, v: { selectedOptionId?: string | null; text?: string | null }) => { setAnswers({ ...answers, [qid]: { ...answers[qid], ...v } }); setDirty(true); };
  if (!data) return <p className="text-sm text-muted-foreground">Loading quiz…</p>;
  const mm = left !== null ? `${String(Math.floor(left / 60)).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}` : '--:--';
  const answered = data.questions.filter((x: any) => answers[x.id]?.selectedOptionId || answers[x.id]?.text).length;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={data.quizTitle} actions={<Badge variant={left !== null && left < 60 ? 'destructive' : 'secondary'} className="px-3 py-1.5 text-base"><Clock className="me-1 h-4 w-4" /> {mm}</Badge>} />
      <div className="space-y-4">
        {data.questions.map((qq: any, i: number) => (
          <Card key={qq.id}><CardContent className="space-y-3 p-5">
            <p className="font-medium">{i + 1}. <span dangerouslySetInnerHTML={{ __html: qq.text }} /> <span className="text-xs text-muted-foreground">({Number(qq.marks)} marks)</span></p>
            {['MCQ', 'TRUE_FALSE'].includes(qq.type) ? (
              <div className="space-y-2" role="radiogroup">{qq.options.map((o: any) => (
                <label key={o.id} className={cn('flex cursor-pointer items-center gap-3 rounded-md border p-3 text-sm', answers[qq.id]?.selectedOptionId === o.id && 'border-primary bg-primary/5')}>
                  <input type="radio" name={qq.id} checked={answers[qq.id]?.selectedOptionId === o.id} onChange={() => set(qq.id, { selectedOptionId: o.id })} />{o.text}
                </label>
              ))}</div>
            ) : <Textarea rows={qq.type === 'SHORT' ? 2 : 6} value={answers[qq.id]?.text ?? ''} onChange={(e) => set(qq.id, { text: e.target.value })} />}
          </CardContent></Card>
        ))}
      </div>
      <div className="sticky bottom-0 mt-4 flex items-center justify-between border-t bg-background py-3">
        <span className="text-sm text-muted-foreground">{answered} of {data.questions.length} answered{dirty ? ' · unsaved changes' : ' · saved'}</span>
        <div className="flex gap-2">
          <Button variant="outline" onClick={async () => { try { await api.put(`/lms/attempts/${attemptId}/answers`, payload()); setDirty(false); toast.success('Saved'); } catch (e) { toast.error(errorMessage(e)); } }}>Save</Button>
          <ConfirmButton variant="default" size="default" title="Submit your answers?" description={answered < data.questions.length ? `${data.questions.length - answered} question(s) are unanswered.` : 'You cannot change answers after submitting.'} onConfirm={() => submit(false)}><Send /> Submit</ConfirmButton>
        </div>
      </div>
    </div>
  );
}
