'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FileText, MessageSquare, Play, Plus, Send } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, StatusBadge, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { uploadFile } from '@/components/media';
import { Can, PageHeader, QueryState } from '@/components/page';
import { openPrivateFile } from '@/components/pickers';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime, humanize } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const Html = ({ html }: { html?: string | null }) => (html ? <div className="prose-content text-sm" dangerouslySetInnerHTML={{ __html: html }} /> : null); // sanitised by the API

function Submissions({ a, onClose }: { a: any; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['submissions', a.id], queryFn: () => api.get<any[]>(`/lms/assignments/${a.id}/submissions`) });
  const [grading, setGrading] = useState<any | null>(null);
  return (
    <Dialog open onOpenChange={onClose}><DialogContent wide><DialogHeader><DialogTitle>Submissions – {a.title}</DialogTitle></DialogHeader>
      <QueryState q={q}><div className="max-h-[65vh] overflow-y-auto"><SimpleTable<any> rows={q.data} columns={[
        { key: 'rollNo', header: 'Roll' }, { key: 'name', header: 'Student', cell: (s) => `${s.firstName} ${s.lastName}` },
        { key: 'sub', header: 'Submitted', cell: (s) => s.submission ? <span>{fmtDateTime(s.submission.submittedAt)} {s.submission.isLate && <Badge variant="warning">late</Badge>}</span> : <span className="text-muted-foreground">Not submitted</span> },
        { key: 'work', header: 'Work', cell: (s) => s.submission ? <div className="flex gap-1">{s.submission.text && <Badge variant="secondary">text</Badge>}{s.submission.fileId && <Button size="sm" variant="ghost" onClick={() => openPrivateFile(s.submission.fileId).catch((e) => toast.error(errorMessage(e)))}><FileText /> File</Button>}</div> : null },
        { key: 'marks', header: 'Marks', cell: (s) => s.submission?.finalMarks != null ? `${Number(s.submission.finalMarks)} / ${Number(a.maxMarks)}` : '—' },
        { key: 'g', header: '', cell: (s) => s.submission ? <Button size="sm" variant="outline" onClick={() => setGrading(s)}>Grade</Button> : null },
      ]} /></div></QueryState>
      <FormDialog open={!!grading} onOpenChange={() => setGrading(null)} title={`Grade – ${grading?.firstName ?? ''}`} initial={grading?.submission ? { rawMarks: grading.submission.rawMarks, feedback: grading.submission.feedback } : null}
        fields={[{ name: 'rawMarks', label: `Marks (out of ${Number(a.maxMarks)})`, kind: 'number', required: true, hint: a.latePenaltyPercent > 0 ? `Late submissions lose ${Number(a.latePenaltyPercent)}% automatically` : undefined }, { name: 'feedback', kind: 'textarea' }]}
        onSubmit={async (b) => { await api.put(`/lms/submissions/${grading.submission.id}/grade`, { ...b, rawMarks: String(b.rawMarks) }); toast.success('Graded; the student is notified'); setGrading(null); qc.invalidateQueries({ queryKey: ['submissions', a.id] }); }}>
        {grading?.submission?.text && <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded border bg-muted/30 p-2 text-sm">{grading.submission.text}</div>}
      </FormDialog>
    </DialogContent></Dialog>
  );
}

function Submit({ a, onClose, onDone }: { a: any; onClose: () => void; onDone: () => void }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Dialog open onOpenChange={onClose}><DialogContent><DialogHeader><DialogTitle>Submit – {a.title}</DialogTitle></DialogHeader>
      <Html html={a.instructions} />
      <Field label="Your answer"><Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <Field label="Attach a file (PDF or image)"><input type="file" accept="application/pdf,image/jpeg,image/png" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" /></Field>
      <p className="text-xs text-muted-foreground">Due {fmtDateTime(a.dueAt)}.{a.allowLate ? ` Late work accepted until ${fmtDateTime(a.lateCutoffAt)} with a ${Number(a.latePenaltyPercent)}% penalty.` : ' Late work is not accepted.'}</p>
      <Button loading={busy} disabled={!text.trim() && !file} onClick={async () => { setBusy(true); try { const fileId = file ? (await uploadFile(file, file.name, { folder: 'lms', visibility: 'PRIVATE' })).id : null; await api.post(`/lms/assignments/${a.id}/submit`, { text: text || null, fileId }); toast.success('Submitted'); onDone(); onClose(); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); } }}><Send /> Submit</Button>
    </DialogContent></Dialog>
  );
}

function Thread({ id, onClose }: { id: string; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['thread', id], queryFn: () => api.get<any>(`/lms/threads/${id}`) });
  const [body, setBody] = useState('');
  return (
    <Dialog open onOpenChange={onClose}><DialogContent wide><DialogHeader><DialogTitle>{q.data?.title ?? 'Discussion'}</DialogTitle></DialogHeader>
      <QueryState q={q}>{q.data && <div className="max-h-[55vh] space-y-3 overflow-y-auto">
        <div className="rounded border p-3"><Html html={q.data.body} /><p className="mt-1 text-xs text-muted-foreground">{q.data.author} · {fmtDateTime(q.data.createdAt)}</p></div>
        {q.data.posts?.map((p: any) => <div key={p.id} className="ms-6 rounded border p-3"><Html html={p.body} /><p className="mt-1 text-xs text-muted-foreground">{p.author} · {fmtDateTime(p.createdAt)}</p></div>)}
      </div>}</QueryState>
      <div className="flex gap-2"><Input value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a reply" /><Button disabled={!body.trim()} onClick={async () => { await api.post(`/lms/threads/${id}/posts`, { body: `<p>${body.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!)}</p>` }); setBody(''); qc.invalidateQueries({ queryKey: ['thread', id] }); }}>Reply</Button></div>
    </DialogContent></Dialog>
  );
}

function NewQuiz({ courseId, onClose, onDone }: { courseId: string; onClose: () => void; onDone: () => void }) {
  const banks = useQuery({ queryKey: ['question-banks'], queryFn: () => api.get<any[]>('/lms/question-banks') });
  const [bankId, setBankId] = useState('');
  const qs = useQuery({ queryKey: ['bank-questions', bankId], queryFn: () => api.get<any[]>(`/lms/question-banks/${bankId}/questions`), enabled: !!bankId });
  const [picked, setPicked] = useState<string[]>([]);
  return (
    <FormDialog open onOpenChange={onClose} title="New quiz" wide
      fields={[{ name: 'title', kind: 'text', required: true }, { name: 'instructions', kind: 'textarea' }, { name: 'timeLimitMinutes', kind: 'number', required: true, default: 20 }, { name: 'maxAttempts', kind: 'number', required: true, default: 1 }, { name: 'opensAt', kind: 'datetime', required: true }, { name: 'closesAt', kind: 'datetime', required: true }, { name: 'answersVisibleAt', label: 'Show correct answers from', kind: 'datetime', nullable: true, hint: 'Empty = never shown to students' }, { name: 'randomize', label: 'Shuffle question order per attempt', kind: 'boolean', default: true }]}
      onSubmit={async (b) => { if (!picked.length) throw new Error('Pick at least one question'); await api.post('/lms/quizzes', { ...b, courseId, questionIds: picked }); toast.success('Quiz created as draft — publish it when ready'); onDone(); onClose(); }}>
      <Field label="Question bank"><select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={bankId} onChange={(e) => { setBankId(e.target.value); setPicked([]); }}><option value="">Select…</option>{banks.data?.map((bk) => <option key={bk.id} value={bk.id}>{bk.name}</option>)}</select></Field>
      {qs.data && <div className="max-h-56 space-y-1 overflow-y-auto rounded border p-2 text-sm">{qs.data.map((qq) => <label key={qq.id} className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={picked.includes(qq.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, qq.id] : picked.filter((x) => x !== qq.id))} /><span><Badge variant="secondary">{qq.type}</Badge> {qq.text.replace(/<[^>]+>/g, '').slice(0, 120)} <span className="text-xs text-muted-foreground">({Number(qq.marks)} marks)</span></span></label>)}</div>}
    </FormDialog>
  );
}

export default function Course({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { isPortalUser, me } = useSession();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['course', id], queryFn: () => api.get<any>(`/lms/courses/${id}`) });
  const progress = useQuery({ queryKey: ['course-progress', id], queryFn: () => api.get<any[]>(`/lms/courses/${id}/progress`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['course', id] });
  const [dlg, setDlg] = useState<null | 'module' | 'resource' | 'assignment' | 'quiz' | 'announce' | 'thread'>(null);
  const [moduleId, setModuleId] = useState('');
  const [subs, setSubs] = useState<any | null>(null);
  const [submit, setSubmit] = useState<any | null>(null);
  const [thread, setThread] = useState<string | null>(null);
  const c = q.data;
  const isStudent = me.dataScope === 'SELF';
  const start = async (quizId: string) => { try { const r = await api.post<any>(`/lms/quizzes/${quizId}/attempts`); router.push(`/lms/attempt/${r.attemptId}`); } catch (e) { toast.error(errorMessage(e)); } };
  return (
    <QueryState q={q}>{c && (
      <div>
        <PageHeader crumbs={[{ label: 'LMS', href: '/lms' }, { label: c.title }]} title={c.title} />
        <Tabs defaultValue="content">
          <TabsList className="flex-wrap"><TabsTrigger value="content">Content</TabsTrigger><TabsTrigger value="assignments">Assignments ({c.assignments.length})</TabsTrigger><TabsTrigger value="quizzes">Quizzes ({c.quizzes.length})</TabsTrigger><TabsTrigger value="news">Announcements</TabsTrigger><TabsTrigger value="forum">Discussion</TabsTrigger><TabsTrigger value="progress">Progress</TabsTrigger></TabsList>
          <TabsContent value="content" className="space-y-3">
            {!isPortalUser && <Can perm="lms:create"><Button size="sm" onClick={() => setDlg('module')}><Plus /> Add week / module</Button></Can>}
            {c.modules.map((m: any) => (
              <Card key={m.id}><CardHeader className="flex-row items-center justify-between pb-2"><CardTitle className="text-base">Week {m.week}: {m.title}</CardTitle>{!isPortalUser && <Can perm="lms:create"><Button size="sm" variant="ghost" onClick={() => { setModuleId(m.id); setDlg('resource'); }}><Plus /> Resource</Button></Can>}</CardHeader>
                <CardContent className="space-y-2">{m.resources.map((r: any) => (
                  <div key={r.id} className="rounded border p-3"><p className="flex items-center gap-2 text-sm font-medium"><Badge variant="secondary">{humanize(r.type.toLowerCase())}</Badge>{r.title}</p>
                    {r.type === 'NOTE' && <Html html={r.body} />}
                    {r.url && <a className="mt-1 inline-flex items-center gap-1 text-sm text-primary underline" href={r.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-3 w-3" /> Open</a>}
                    {r.fileId && <Button size="sm" variant="ghost" onClick={() => openPrivateFile(r.fileId).catch((e) => toast.error(errorMessage(e)))}><FileText /> Download</Button>}
                  </div>
                ))}{m.resources.length === 0 && <p className="text-sm text-muted-foreground">No materials yet.</p>}</CardContent></Card>
            ))}
          </TabsContent>
          <TabsContent value="assignments" className="space-y-3">
            {!isPortalUser && <Can perm="lms:create"><Button size="sm" onClick={() => setDlg('assignment')}><Plus /> New assignment</Button></Can>}
            {c.assignments.map((a: any) => { const mine = a.submissions?.[0]; return (
              <Card key={a.id}><CardContent className="space-y-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="font-semibold">{a.title} {!a.isPublished && <Badge variant="secondary">draft</Badge>}</p><p className="text-xs text-muted-foreground">Due {fmtDateTime(a.dueAt)} · {Number(a.maxMarks)} marks</p></div>
                <Html html={a.instructions} />
                {isPortalUser ? (mine ? <p className="text-sm">Submitted {fmtDateTime(mine.submittedAt)} {mine.isLate && <Badge variant="warning">late</Badge>} {mine.finalMarks != null && <b>· {Number(mine.finalMarks)} / {Number(a.maxMarks)}</b>}{mine.feedback && <span className="block text-muted-foreground">Feedback: {mine.feedback}</span>}</p>
                  : isStudent && <Button size="sm" onClick={() => setSubmit(a)}><Send /> Submit</Button>)
                  : <Button size="sm" variant="outline" onClick={() => setSubs(a)}>Submissions ({a._count?.submissions ?? 0})</Button>}
              </CardContent></Card>
            ); })}
          </TabsContent>
          <TabsContent value="quizzes" className="space-y-3">
            {!isPortalUser && <Can perm="lms:create"><Button size="sm" onClick={() => setDlg('quiz')}><Plus /> New quiz</Button></Can>}
            {c.quizzes.map((z: any) => { const now = new Date().toISOString(); const open = z.opensAt <= now && now <= z.closesAt; const used = z.attempts?.length ?? 0; const running = z.attempts?.find((x: any) => x.status === 'IN_PROGRESS'); return (
              <Card key={z.id}><CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div><p className="font-semibold">{z.title} {!z.isPublished && <Badge variant="secondary">draft</Badge>}</p><p className="text-xs text-muted-foreground">{fmtDateTime(z.opensAt)} – {fmtDateTime(z.closesAt)} · {z.timeLimitMinutes} min · {z.maxAttempts} attempt(s)</p>
                  {z.attempts?.filter((x: any) => x.status !== 'IN_PROGRESS').map((x: any) => <Link key={x.id} href={`/lms/review/${x.id}`} className="me-3 text-xs text-primary underline">Attempt {x.attemptNo}: {x.score != null ? `${Number(x.score)} / ${Number(x.maxScore)}` : humanize(x.status.toLowerCase())}</Link>)}</div>
                {isStudent ? (running ? <Button onClick={() => router.push(`/lms/attempt/${running.id}`)}><Play /> Resume</Button> : open && used < z.maxAttempts ? <Button onClick={() => start(z.id)}><Play /> Start ({z.maxAttempts - used} left)</Button> : <Badge variant="secondary">{open ? 'No attempts left' : now < z.opensAt ? 'Not open yet' : 'Closed'}</Badge>)
                  : !isPortalUser && <Can perm="lms:update"><Button size="sm" variant="outline" onClick={async () => { await api.post(`/lms/quizzes/${z.id}/publish`, { publish: !z.isPublished }); toast.success(z.isPublished ? 'Unpublished' : 'Published'); refresh(); }}>{z.isPublished ? 'Unpublish' : 'Publish'}</Button></Can>}
              </CardContent></Card>
            ); })}
          </TabsContent>
          <TabsContent value="news" className="space-y-3">
            {!isPortalUser && <Can perm="lms:create"><Button size="sm" onClick={() => setDlg('announce')}><Plus /> Announcement</Button></Can>}
            {c.announcements.map((n: any) => <Card key={n.id}><CardContent className="p-4"><p className="font-semibold">{n.title}</p><p className="text-xs text-muted-foreground">{fmtDateTime(n.createdAt)}</p><Html html={n.body} /></CardContent></Card>)}
          </TabsContent>
          <TabsContent value="forum" className="space-y-3">
            <Button size="sm" onClick={() => setDlg('thread')}><MessageSquare /> New topic</Button>
            {c.forumThreads.map((t: any) => <button key={t.id} onClick={() => setThread(t.id)} className="block w-full rounded border p-3 text-start hover:bg-secondary"><p className="font-medium">{t.title}</p><p className="text-xs text-muted-foreground">{t._count.posts} replies · {fmtDateTime(t.createdAt)}</p></button>)}
          </TabsContent>
          <TabsContent value="progress"><QueryState q={progress}><SimpleTable<any> rows={progress.data} rowKey={(r) => r.studentId} columns={[{ key: 'name', header: 'Student' }, { key: 'a', header: 'Assignments', cell: (r) => `${r.assignmentsSubmitted} / ${r.assignmentsTotal}` }, { key: 'q', header: 'Quizzes', cell: (r) => `${r.quizzesAttempted} / ${r.quizzesTotal}` }, { key: 'avg', header: 'Avg. assignment %', cell: (r) => r.averageAssignment ?? '—' }]} /></QueryState></TabsContent>
        </Tabs>
        <FormDialog open={dlg === 'module'} onOpenChange={() => setDlg(null)} title="Add module" fields={[{ name: 'week', kind: 'number', required: true, default: (c.modules.at(-1)?.week ?? 0) + 1 }, { name: 'title', kind: 'text', required: true }]} onSubmit={async (b) => { await api.post(`/lms/courses/${id}/modules`, b); toast.success('Module added'); setDlg(null); refresh(); }} />
        <ResourceDialog open={dlg === 'resource'} moduleId={moduleId} onClose={() => setDlg(null)} onDone={refresh} />
        <FormDialog open={dlg === 'assignment'} onOpenChange={() => setDlg(null)} title="New assignment" wide
          fields={[{ name: 'title', kind: 'text', required: true, span: 2 }, { name: 'instructions', kind: 'richtext', required: true }, { name: 'dueAt', kind: 'datetime', required: true }, { name: 'maxMarks', kind: 'number', required: true, default: '10' }, { name: 'allowLate', kind: 'boolean' }, { name: 'latePenaltyPercent', label: 'Late penalty %', kind: 'number', default: '0', showIf: { field: 'allowLate', in: [true] } }, { name: 'lateCutoffAt', label: 'Late cut-off', kind: 'datetime', nullable: true, showIf: { field: 'allowLate', in: [true] } }]}
          onSubmit={async (b) => { await api.post('/lms/assignments', { ...b, courseId: id, maxMarks: String(b.maxMarks), latePenaltyPercent: String(b.latePenaltyPercent ?? '0') }); toast.success('Assignment created'); setDlg(null); refresh(); }} />
        {dlg === 'quiz' && <NewQuiz courseId={id} onClose={() => setDlg(null)} onDone={refresh} />}
        <FormDialog open={dlg === 'announce'} onOpenChange={() => setDlg(null)} title="Announcement" fields={[{ name: 'title', kind: 'text', required: true }, { name: 'body', kind: 'richtext', required: true }]} onSubmit={async (b) => { await api.post(`/lms/courses/${id}/announcements`, b); toast.success('Posted; students are notified'); setDlg(null); refresh(); }} />
        <FormDialog open={dlg === 'thread'} onOpenChange={() => setDlg(null)} title="New discussion topic" fields={[{ name: 'title', kind: 'text', required: true }, { name: 'body', kind: 'richtext', required: true }]} onSubmit={async (b) => { await api.post(`/lms/courses/${id}/threads`, b); toast.success('Topic started'); setDlg(null); refresh(); }} />
        {subs && <Submissions a={subs} onClose={() => setSubs(null)} />}
        {submit && <Submit a={submit} onClose={() => setSubmit(null)} onDone={refresh} />}
        {thread && <Thread id={thread} onClose={() => setThread(null)} />}
      </div>
    )}</QueryState>
  );
}

function ResourceDialog({ open, moduleId, onClose, onDone }: { open: boolean; moduleId: string; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  return (
    <FormDialog open={open} onOpenChange={onClose} title="Add learning resource" wide
      fields={[{ name: 'type', kind: 'select', required: true, options: ['NOTE', 'PDF', 'FILE', 'VIDEO_LINK', 'LINK'], default: 'NOTE' }, { name: 'title', kind: 'text', required: true }, { name: 'body', label: 'Notes', kind: 'richtext', showIf: { field: 'type', in: ['NOTE'] } }, { name: 'url', label: 'URL', kind: 'text', showIf: { field: 'type', in: ['VIDEO_LINK', 'LINK'] } }]}
      onSubmit={async (b) => {
        let fileId: string | undefined;
        if (['PDF', 'FILE'].includes(String(b.type))) { if (!file) throw new Error('Choose a file'); fileId = (await uploadFile(file, file.name, { folder: 'lms', visibility: 'PRIVATE' })).id; }
        await api.post(`/lms/modules/${moduleId}/resources`, { ...b, fileId }); toast.success('Resource added'); setFile(null); onClose(); onDone();
      }}>
      <Field label="File (for PDF / file resources)"><input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" /></Field>
    </FormDialog>
  );
}
