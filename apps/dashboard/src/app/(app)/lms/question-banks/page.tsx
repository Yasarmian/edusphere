'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, Textarea } from '@edusphere/ui';
import { FormDialog } from '@/components/form';
import { PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
function QuestionEditor({ bankId, onClose }: { bankId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [type, setType] = useState('MCQ');
  const [text, setText] = useState('');
  const [marks, setMarks] = useState('1');
  const [explanation, setExplanation] = useState('');
  const [accepted, setAccepted] = useState('');
  const [options, setOptions] = useState([{ text: '', isCorrect: true }, { text: '', isCorrect: false }]);
  const [busy, setBusy] = useState(false);
  const opts = type === 'TRUE_FALSE' ? [{ text: 'True', isCorrect: options[0]?.isCorrect ?? true }, { text: 'False', isCorrect: !(options[0]?.isCorrect ?? true) }] : options;
  return (
    <Dialog open onOpenChange={onClose}><DialogContent wide><DialogHeader><DialogTitle>New question</DialogTitle></DialogHeader>
      <div className="grid gap-3 sm:grid-cols-3"><Field label="Type"><NativeSelect value={type} onChange={(e) => setType(e.target.value)}><option value="MCQ">Multiple choice</option><option value="TRUE_FALSE">True / false</option><option value="SHORT">Short answer (auto-marked)</option><option value="DESCRIPTIVE">Descriptive (teacher-marked)</option></NativeSelect></Field><Field label="Marks"><Input value={marks} onChange={(e) => setMarks(e.target.value)} inputMode="decimal" /></Field></div>
      <Field label="Question" required><Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} /></Field>
      {type === 'MCQ' && <div className="space-y-2"><p className="text-sm font-medium">Options (select the correct one)</p>{options.map((o, i) => (
        <div key={i} className="flex items-center gap-2"><input type="radio" name="correct" checked={o.isCorrect} onChange={() => setOptions(options.map((x, j) => ({ ...x, isCorrect: j === i })))} aria-label="Correct option" /><Input value={o.text} onChange={(e) => setOptions(options.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} placeholder={`Option ${i + 1}`} /><Button variant="ghost" size="icon" disabled={options.length < 3} onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label="Remove option"><Trash2 className="h-4 w-4" /></Button></div>
      ))}<Button variant="outline" size="sm" onClick={() => setOptions([...options, { text: '', isCorrect: false }])}><Plus /> Option</Button></div>}
      {type === 'TRUE_FALSE' && <Field label="Correct answer"><NativeSelect value={opts[0].isCorrect ? 'T' : 'F'} onChange={(e) => setOptions([{ text: 'True', isCorrect: e.target.value === 'T' }, { text: 'False', isCorrect: e.target.value === 'F' }])}><option value="T">True</option><option value="F">False</option></NativeSelect></Field>}
      {type === 'SHORT' && <Field label="Accepted answers" hint="Comma-separated; matching ignores case and extra spaces"><Input value={accepted} onChange={(e) => setAccepted(e.target.value)} /></Field>}
      <Field label="Explanation (shown after answers are released)"><Input value={explanation} onChange={(e) => setExplanation(e.target.value)} /></Field>
      <Button loading={busy} onClick={async () => { setBusy(true); try { await api.post(`/lms/question-banks/${bankId}/questions`, { type, text, marks, explanation: explanation || undefined, acceptedAnswers: accepted.split(',').map((s) => s.trim()).filter(Boolean), options: ['MCQ', 'TRUE_FALSE'].includes(type) ? opts : [] }); toast.success('Question added'); qc.invalidateQueries({ queryKey: ['bank-questions', bankId] }); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}>Save question</Button>
    </DialogContent></Dialog>
  );
}

export default function Banks() {
  const qc = useQueryClient();
  const banks = useQuery({ queryKey: ['question-banks'], queryFn: () => api.get<any[]>('/lms/question-banks') });
  const [bankId, setBankId] = useState('');
  const qs = useQuery({ queryKey: ['bank-questions', bankId], queryFn: () => api.get<any[]>(`/lms/question-banks/${bankId}/questions`), enabled: !!bankId });
  const [newBank, setNewBank] = useState(false);
  const [newQ, setNewQ] = useState(false);
  return (
    <RequirePerm perm="lms:create">
      <PageHeader title="Question banks" description="Reusable questions for quizzes. Correct answers are never sent to students before release." crumbs={[{ label: 'LMS', href: '/lms' }, { label: 'Question banks' }]} actions={<Button onClick={() => setNewBank(true)}><Plus /> New bank</Button>} />
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <QueryState q={banks}><div className="space-y-1">{banks.data?.map((b) => <button key={b.id} onClick={() => setBankId(b.id)} className={`block w-full rounded-md border p-3 text-start text-sm ${bankId === b.id ? 'border-primary bg-primary/5' : 'hover:bg-secondary'}`}><p className="font-medium">{b.name}</p><p className="text-xs text-muted-foreground">{b.subject?.name ?? ''} · {b._count?.questions ?? 0} questions</p></button>)}</div></QueryState>
        <Card><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">Questions</CardTitle>{bankId && <Button size="sm" onClick={() => setNewQ(true)}><Plus /> Question</Button>}</CardHeader><CardContent className="space-y-2">
          {!bankId ? <p className="text-sm text-muted-foreground">Select a bank.</p> : <QueryState q={qs}>{qs.data?.map((q, i) => <div key={q.id} className="rounded border p-3 text-sm"><p><Badge variant="secondary">{q.type}</Badge> {i + 1}. {q.text.replace(/<[^>]+>/g, '')} <span className="text-xs text-muted-foreground">({Number(q.marks)})</span></p>{q.options?.length > 0 && <ul className="ms-6 mt-1 list-disc text-xs">{q.options.map((o: any) => <li key={o.id} className={o.isCorrect ? 'font-semibold text-success' : ''}>{o.text}</li>)}</ul>}</div>)}{qs.data?.length === 0 && <p className="text-sm text-muted-foreground">No questions yet.</p>}</QueryState>}
        </CardContent></Card>
      </div>
      <FormDialog open={newBank} onOpenChange={setNewBank} title="New question bank" fields={[{ name: 'name', kind: 'text', required: true }, { name: 'subjectId', kind: 'relation', required: true, relation: { path: 'subjects', labelField: 'name' } }]} onSubmit={async (b) => { const r = await api.post<any>('/lms/question-banks', b); toast.success('Bank created'); setNewBank(false); qc.invalidateQueries({ queryKey: ['question-banks'] }); setBankId(r.id); }} />
      {newQ && <QuestionEditor bankId={bankId} onClose={() => setNewQ(false)} />}
    </RequirePerm>
  );
}
