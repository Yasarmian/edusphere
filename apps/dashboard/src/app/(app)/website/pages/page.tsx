'use client';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Input, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Pages() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ['cms-pages', search], queryFn: () => api.get<any[]>('/website/pages', { search: search || undefined }) });
  return (
    <RequirePerm perm="website:read">
      <PageHeader title="Website pages" description="Build pages from sections, preview drafts, schedule publishing and restore earlier versions." crumbs={[{ label: 'Website' }, { label: 'Pages' }]}
        actions={<Can perm="website:create"><Button onClick={() => setCreating(true)}><Plus /> New page</Button></Can>} />
      <Input className="mb-3 max-w-xs" placeholder="Search pages…" value={search} onChange={(e) => setSearch(e.target.value)} />
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="No pages" columns={[
          { key: 'title', header: 'Title', cell: (p) => <Link href={`/website/pages/${p.id}`} className="font-medium text-primary hover:underline">{p.title}</Link> },
          { key: 'slug', header: 'URL', cell: (p) => <code className="text-xs">/{p.slug === 'home' ? '' : p.slug}</code> },
          { key: 'sections', header: 'Sections', cell: (p) => p._count.sections },
          { key: 'status', header: 'Status', cell: (p) => <span className="flex items-center gap-1"><StatusBadge status={p.status} />{p.status === 'SCHEDULED' && <span className="text-xs text-muted-foreground">{fmtDateTime(p.publishAt)}</span>}</span> },
          { key: 'isSystem', header: '', cell: (p) => p.isSystem && <Badge variant="secondary">system</Badge> },
          { key: 'version', header: 'Version', cell: (p) => `v${p.version}` }, { key: 'updatedAt', header: 'Updated', cell: (p) => fmtDateTime(p.updatedAt) },
        ]} />
      </QueryState>
      <FormDialog open={creating} onOpenChange={setCreating} title="New page" submitLabel="Create & edit"
        fields={[{ name: 'title', kind: 'text', required: true }, { name: 'slug', label: 'URL path', kind: 'text', required: true, hint: 'lowercase-with-dashes, e.g. about/history' }, { name: 'titleUr', label: 'Title (Urdu)', kind: 'text' }]}
        onSubmit={async (b) => { const p = await api.post<any>('/website/pages', { ...b, sections: [{ type: 'richText', enabled: true, content: { html: '' } }] }); toast.success('Page created as a draft'); router.push(`/website/pages/${p.id}`); }} />
    </RequirePerm>
  );
}
