'use client';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent } from '@edusphere/ui';
import { FormDialog } from '@/components/form';
import { Can, PageHeader, QueryState } from '@/components/page';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Courses() {
  const router = useRouter();
  const { sessionId } = useSession();
  const q = useQuery({ queryKey: ['lms-courses'], queryFn: () => api.get<any[]>('/lms/courses') });
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Online learning" description="Weekly materials, assignments, timed quizzes and discussions for each class subject." crumbs={[{ label: 'LMS' }]} actions={<Can perm="lms:create"><Button onClick={() => setAdding(true)}><Plus /> New course</Button></Can>} />
      <QueryState q={q}>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{q.data?.map((c) => (
          <Link key={c.id} href={`/lms/${c.id}`}><Card className="h-full transition hover:shadow-md"><CardContent className="space-y-2 p-5">
            <div className="flex items-start justify-between gap-2"><BookOpen className="h-6 w-6 text-primary" />{!c.isPublished && <Badge variant="secondary">Draft</Badge>}</div>
            <p className="font-semibold">{c.title}</p><p className="text-sm text-muted-foreground">{c.section?.class?.name ?? ''} {c.section?.name ?? ''}</p>
            <p className="text-xs text-muted-foreground">{c._count?.modules ?? 0} modules · {c._count?.assignments ?? 0} assignments · {c._count?.quizzes ?? 0} quizzes</p>
          </CardContent></Card></Link>
        ))}{q.data?.length === 0 && <p className="text-sm text-muted-foreground">No courses yet.</p>}</div>
      </QueryState>
      <FormDialog open={adding} onOpenChange={setAdding} title="New course"
        fields={[{ name: 'classId', kind: 'relation', required: true, relation: { path: 'classes', labelField: 'name' } }, { name: 'sectionId', kind: 'relation', required: true, relation: { path: 'sections', labelField: 'name', dependsOn: ['classId'] } }, { name: 'subjectId', kind: 'relation', required: true, hint: 'Choose the section first: only subjects taught in it are listed.', relation: { path: 'subjects', labelField: 'name', dependsOn: ['sectionId'] } }, { name: 'title', kind: 'text', required: true }, { name: 'description', kind: 'textarea' }]}
        onSubmit={async (b) => { const { classId: _c, ...rest } = b; const r = await api.post<any>('/lms/courses', { ...rest, sessionId }); toast.success('Course created'); router.push(`/lms/${r.id}`); }} />
    </>
  );
}
