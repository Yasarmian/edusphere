'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Field } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog, RelationSelect, type FieldSpec } from '@/components/form';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const bookFields: FieldSpec[] = [
  { name: 'title', kind: 'text', required: true, span: 2 }, { name: 'subtitle', kind: 'text', nullable: true }, { name: 'isbn', label: 'ISBN', kind: 'text', nullable: true },
  { name: 'edition', kind: 'text', nullable: true }, { name: 'publishYear', kind: 'number', nullable: true }, { name: 'language', kind: 'select', options: ['English', 'Urdu', 'Arabic', 'Punjabi', 'Other'].map((v) => ({ value: v, label: v })), default: 'English' },
  { name: 'categoryId', kind: 'relation', nullable: true, relation: { path: 'library/categories', labelField: 'name' } }, { name: 'publisherId', kind: 'relation', nullable: true, relation: { path: 'library/publishers', labelField: 'name' } },
  { name: 'digitalUrl', label: 'E-book / digital copy URL', kind: 'url', nullable: true },
];

function AuthorPicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const q = useQuery({ queryKey: ['options', 'library/authors'], queryFn: () => api.paged<any>('/library/authors', { pageSize: 200 }) });
  return (
    <Field label="Authors"><div className="max-h-32 overflow-y-auto rounded-md border p-2 text-sm">
      {q.data?.data.map((a) => <label key={a.id} className="flex items-center gap-2"><input type="checkbox" checked={value.includes(a.id)} onChange={(e) => onChange(e.target.checked ? [...value, a.id] : value.filter((x) => x !== a.id))} />{a.name}</label>)}
      {q.data?.data.length === 0 && <p className="text-muted-foreground">Add authors under Library → Authors first.</p>}
    </div></Field>
  );
}

export default function Books() {
  const qc = useQueryClient();
  const { campusId, me } = useSession();
  const [edit, setEdit] = useState<any | null | undefined>(undefined);
  const [authors, setAuthors] = useState<string[]>([]);
  const [copies, setCopies] = useState<any | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['/library/books'] });
  return (
    <RequirePerm perm="library:read">
      <PageHeader title="Catalogue" description="Each physical copy gets its own accession number and barcode." crumbs={[{ label: 'Library', href: '/library' }, { label: 'Catalogue' }]} actions={<Can perm="library:create"><Button onClick={() => { setAuthors([]); setEdit(null); }}><Plus /> Add title</Button></Can>} />
      <DataTable<any> path="/library/books" params={{ categoryId: categoryId || undefined }} searchPlaceholder="Title, ISBN, author"
        toolbar={<div className="w-52"><RelationSelect f={{ name: 'categoryId', kind: 'relation', relation: { path: 'library/categories', labelField: 'name' } }} value={categoryId} onChange={setCategoryId} placeholder="All categories" /></div>}
        columns={[
          { key: 'title', header: 'Title', cell: (b) => <div><p className="font-medium">{b.title}</p><p className="text-xs text-muted-foreground">{b.authors?.map((a: any) => a.author?.name ?? a.name).join(', ')}</p></div> },
          { key: 'isbn', header: 'ISBN' }, { key: 'category', header: 'Category', cell: (b) => b.category?.name }, { key: 'language', header: 'Language' },
          { key: 'avail', header: 'Available', cell: (b) => <Badge variant={b.available ? 'success' : 'secondary'}>{b.available} / {b.totalCopies}</Badge> },
          { key: 'shelf', header: 'Shelf', cell: (b) => [...new Set(b.copies?.map((c: any) => c.shelf).filter(Boolean))].join(', ') },
        ]}
        rowActions={(b) => <>
          <Can perm="library:create"><Button variant="ghost" size="icon" title="Add copies" onClick={() => setCopies(b)}><Copy className="h-4 w-4" /></Button></Can>
          <Can perm="library:update"><Button variant="ghost" size="icon" title="Edit" onClick={() => { setAuthors((b.authors ?? []).map((a: any) => a.authorId ?? a.author?.id)); setEdit(b); }}><Pencil className="h-4 w-4" /></Button></Can>
        </>} />
      <FormDialog open={edit !== undefined} onOpenChange={() => setEdit(undefined)} title={edit ? 'Edit title' : 'Add title'} fields={bookFields} initial={edit ?? null}
        onSubmit={async (b) => { if (edit) await api.put(`/library/books/${edit.id}`, { ...b, authorIds: authors }); else await api.post('/library/books', { ...b, authorIds: authors }); toast.success('Saved'); setEdit(undefined); refresh(); }}>
        <AuthorPicker value={authors} onChange={setAuthors} />
      </FormDialog>
      <FormDialog open={!!copies} onOpenChange={() => setCopies(null)} title={`Add copies – ${copies?.title ?? ''}`}
        fields={[{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId || me.campuses[0]?.id }, { name: 'count', label: 'Number of copies', kind: 'number', required: true, default: 1, min: 1, max: 200 }, { name: 'shelf', kind: 'text' }, { name: 'price', label: 'Price per copy', kind: 'money' }, { name: 'acquiredOn', kind: 'date', default: todayPk() }]}
        onSubmit={async (b) => { const r = await api.post<any>(`/library/books/${copies.id}/copies`, b); toast.success(`${Array.isArray(r) ? r.length : r.created ?? b.count} copies added with barcodes`); setCopies(null); refresh(); }} />
    </RequirePerm>
  );
}
