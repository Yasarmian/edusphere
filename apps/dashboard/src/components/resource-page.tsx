'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, History, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge, Button, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, StatusBadge,
} from '@edusphere/ui';
import { api } from '@/lib/api';
import { fmtDateTime, humanize } from '@/lib/format';
import { useSession } from '@/lib/session';
import { DataTable, fmtCell, type Column } from './data-table';
import { FormDialog, RelationSelect, type FieldSpec } from './form';
import { ConfirmButton, Forbidden, Loading, PageHeader, useAction } from './page';

export interface ResourceMeta {
  path: string; label: string; module: string; tag: string; publishable: boolean; revisions: boolean; readOnly: boolean; softDelete: boolean;
  search: string[]; filters: string[]; sortable: string[]; parent: { field: string; path?: string; labelField?: string } | null;
  fields: FieldSpec[];
}

export function useResourceMeta(path: string) {
  const q = useQuery({ queryKey: ['meta-resources'], queryFn: () => api.get<ResourceMeta[]>('/meta/resources'), staleTime: 10 * 60_000 });
  return { ...q, meta: q.data?.find((r) => r.path === path) };
}

const HIDDEN_IN_TABLE = new Set(['body', 'bodyUr', 'description', 'descriptionUr', 'content', 'html', 'answer', 'answerUr', 'quote', 'quoteUr', 'customFields', 'eligibility', 'socialLinks', 'metadata']);

/** chooses readable columns from field metadata */
function columnsFor(meta: ResourceMeta, overrides?: Partial<Record<string, Column<Record<string, unknown>>>>): Column<Record<string, unknown>>[] {
  const fields = meta.fields.filter((f) => !f.name.endsWith('Ur') && !HIDDEN_IN_TABLE.has(f.name) && !['richtext', 'json', 'textarea'].includes(f.kind) && f.name !== 'slug');
  const cols = fields.slice(0, 6).map<Column<Record<string, unknown>>>((f) => {
    if (overrides?.[f.name]) return overrides[f.name]!;
    const header = humanize(f.name);
    if (f.kind === 'relation') {
      const rel = f.name.replace(/Id$/, '');
      return { key: f.name, header, cell: (r) => { const o = r[rel] as Record<string, unknown> | undefined; return o ? String(o[f.relation?.labelField ?? 'name'] ?? o.name ?? o.title ?? '') : <span className="text-muted-foreground">—</span>; } };
    }
    if (f.name === 'status') return { key: f.name, header, cell: (r) => <StatusBadge status={r.status as string} /> };
    if (f.kind === 'url' && /image|cover|photo|logo/i.test(f.name)) return { key: f.name, header: '', cell: (r) => r[f.name] ? <img src={String(r[f.name])} alt="" className="h-9 w-14 rounded object-cover" /> : null };
    if (f.kind === 'boolean') return { key: f.name, header, cell: (r) => r[f.name] ? <Badge variant="success">Yes</Badge> : <Badge variant="secondary">No</Badge> };
    return { key: f.name, header, sort: meta.sortable.includes(f.name) ? f.name : undefined };
  });
  return cols;
}

function FilterBar({ meta, values, onChange }: { meta: ResourceMeta; values: Record<string, string>; onChange: (v: Record<string, string>) => void }) {
  return (
    <>
      {meta.filters.filter((n) => n !== 'campusId').map((name) => {
        const f = meta.fields.find((x) => x.name === name);
        const set = (v: string) => onChange({ ...values, [name]: v });
        if (f?.kind === 'relation') return <div key={name} className="w-48"><RelationSelect f={{ ...f, required: false }} value={values[name] ?? ''} onChange={set} placeholder={`${humanize(name)}: all`} /></div>;
        const opts = f?.kind === 'select' ? f.options ?? [] : f?.kind === 'boolean' || /^is[A-Z]|enabled/.test(name) ? ['true', 'false'] : null;
        if (!opts) return null;
        return (
          <NativeSelect key={name} className="w-40" value={values[name] ?? ''} onChange={(e) => set(e.target.value)} aria-label={humanize(name)}>
            <option value="">{humanize(name)}: all</option>
            {opts.map((o) => { const v = typeof o === 'string' ? o : o.value; const l = typeof o === 'string' ? (o === 'true' ? 'Yes' : o === 'false' ? 'No' : humanize(o.toLowerCase())) : o.label; return <option key={v} value={v}>{l}</option>; })}
          </NativeSelect>
        );
      })}
    </>
  );
}

function PublishDialog({ meta, row, onDone }: { meta: ResourceMeta; row: Record<string, unknown>; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState('PUBLISHED');
  const [at, setAt] = useState('');
  const act = useAction(() => api.post(`/${meta.path}/${row.id}/publish`, { status, publishAt: status === 'SCHEDULED' ? `${at}:00+05:00` : null }), { success: 'Publishing status updated', invalidate: [[meta.path]], onSuccess: () => { setOpen(false); onDone(); } });
  const schedulable = meta.fields.some((f) => f.name === 'publishAt' || f.name === 'startsAt');
  return (
    <>
      <Button variant="ghost" size="icon" title="Publish / unpublish" onClick={() => setOpen(true)}><Send className="h-4 w-4" /></Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Publishing</DialogTitle></DialogHeader>
          <p className="text-sm">Current status: <StatusBadge status={String(row.status)} /></p>
          <Field label="New status"><NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="PUBLISHED">Publish now</option>{schedulable && <option value="SCHEDULED">Schedule</option>}<option value="DRAFT">Move to draft (unpublish)</option><option value="ARCHIVED">Archive</option>
          </NativeSelect></Field>
          {status === 'SCHEDULED' && <Field label="Go live at (Pakistan time)" required><Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field>}
          <Button onClick={() => (status === 'SCHEDULED' && !at ? toast.error('Choose a date and time') : act.mutate())} loading={act.isPending}>Apply</Button>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RevisionsDialog({ meta, row }: { meta: ResourceMeta; row: Record<string, unknown> }) {
  const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: [meta.path, row.id, 'revisions'], queryFn: () => api.get<Array<{ id: string; createdAt: string; snapshot: Record<string, unknown> }>>(`/${meta.path}/${row.id}/revisions`), enabled: open });
  const restore = useAction((rid: string) => api.post(`/${meta.path}/${row.id}/revisions/${rid}/restore`), { success: 'Revision restored', invalidate: [[meta.path]], onSuccess: () => setOpen(false) });
  return (
    <>
      <Button variant="ghost" size="icon" title="Revision history" onClick={() => setOpen(true)}><History className="h-4 w-4" /></Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent wide>
          <DialogHeader><DialogTitle>Revision history</DialogTitle></DialogHeader>
          {q.isLoading ? <Loading rows={3} /> : !q.data?.length ? <p className="text-sm text-muted-foreground">No earlier versions. A revision is saved every time this item is edited or published.</p> : (
            <ul className="divide-y rounded-md border">{q.data.map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                <div className="min-w-0"><p className="font-medium">{fmtDateTime(r.createdAt)}</p><p className="truncate text-muted-foreground">{String(r.snapshot.title ?? r.snapshot.name ?? '')} · {String(r.snapshot.status ?? '')}</p></div>
                <ConfirmButton title="Restore this version?" description="The current content is saved as a new revision first, so this can be undone." onConfirm={() => restore.mutateAsync(r.id)}>Restore</ConfirmButton>
              </li>
            ))}</ul>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Complete list / create / edit / delete / publish / revisions screen for any CRUD resource.
 * Forms and filters are generated from the server's own validation schemas (/meta/resources).
 */
export function ResourcePage({ path, title, description, columns, extraParams, fieldOverrides, rowExtras, hideFields }: {
  path: string; title?: string; description?: string; columns?: Partial<Record<string, Column<Record<string, unknown>>>>; extraParams?: Record<string, unknown>;
  fieldOverrides?: Record<string, Partial<FieldSpec>>; rowExtras?: (row: Record<string, unknown>) => React.ReactNode; hideFields?: string[];
}) {
  const { meta, isLoading } = useResourceMeta(path);
  const { can, campusId } = useSession();
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [creating, setCreating] = useState(false);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [viewing, setViewing] = useState<Record<string, unknown> | null>(null);
  const fields = useMemo(() => (meta?.fields ?? []).filter((f) => !hideFields?.includes(f.name)).map((f) => ({ ...f, ...(fieldOverrides?.[f.name] ?? {}), ...(f.name === 'campusId' && campusId && !editing ? { default: campusId } : {}) })), [meta, fieldOverrides, hideFields, campusId, editing]);
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: [path] });
  const remove = useAction((id: string) => api.del(`/${path}/${id}`), { success: 'Deleted', invalidate: [[path]] });
  if (isLoading) return <Loading />;
  if (!meta) return <Forbidden />;
  const m = meta.module;
  const usesCampus = meta.fields.some((f) => f.name === 'campusId');
  const params = { ...extraParams, ...filters, ...(usesCampus && campusId ? { campusId } : {}) };
  return (
    <div>
      <PageHeader title={title ?? meta.label} description={description} crumbs={[{ label: meta.tag }, { label: title ?? meta.label }]}
        actions={!meta.readOnly && can(`${m}:create`) && <Button onClick={() => setCreating(true)}><Plus /> Add</Button>} />
      <DataTable<Record<string, unknown> & { id?: string }>
        path={`/${path}`} queryKey={[path]} params={params} columns={columnsFor(meta, columns)} searchable={meta.search.length > 0}
        searchPlaceholder={meta.search.length ? `Search ${meta.search.map(humanize).join(', ').toLowerCase()}` : undefined}
        exportPath={can(`${m}:export`) ? `/${path}/export` : undefined}
        toolbar={<FilterBar meta={meta} values={filters} onChange={setFilters} />}
        rowActions={(row) => (
          <>
            {rowExtras?.(row)}
            {meta.readOnly && <Button variant="ghost" size="icon" title="View" onClick={() => setViewing(row)}><Eye className="h-4 w-4" /></Button>}
            {meta.publishable && can(`${m}:publish`) && <PublishDialog meta={meta} row={row} onDone={() => undefined} />}
            {meta.revisions && can(`${m}:read`) && <RevisionsDialog meta={meta} row={row} />}
            {!meta.readOnly && can(`${m}:update`) && <Button variant="ghost" size="icon" title="Edit" onClick={() => setEditing(row)}><Pencil className="h-4 w-4" /></Button>}
            {!meta.readOnly && can(`${m}:delete`) && (
              <ConfirmButton variant="ghost" size="icon" destructive title="Delete this record?" description={meta.softDelete ? 'It will be hidden but kept in history.' : 'This cannot be undone. Records that are still in use cannot be deleted.'} confirmLabel="Delete" onConfirm={() => remove.mutateAsync(String(row.id))}>
                <Trash2 className="h-4 w-4 text-destructive" />
              </ConfirmButton>
            )}
          </>
        )}
      />
      <FormDialog open={creating} onOpenChange={setCreating} title={`Add ${meta.label.replace(/s$/, '').toLowerCase()}`} fields={fields}
        onSubmit={async (b) => { await api.post(`/${path}`, b); toast.success('Saved'); setCreating(false); refresh(); }} />
      <FormDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={`Edit ${meta.label.replace(/s$/, '').toLowerCase()}`} fields={fields} initial={editing}
        onSubmit={async (b) => { await api.patch(`/${path}/${editing!.id}`, b); toast.success('Saved'); setEditing(null); refresh(); }} />
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)}>
        <DialogContent wide>
          <DialogHeader><DialogTitle>{meta.label}</DialogTitle></DialogHeader>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">{viewing && Object.entries(viewing).filter(([k]) => !['id', 'institutionId'].includes(k)).map(([k, v]) => <div key={k} className={String(v ?? '').length > 80 ? 'sm:col-span-2' : ''}><dt className="text-xs text-muted-foreground">{humanize(k)}</dt><dd className="whitespace-pre-wrap">{fmtCell(v)}</dd></div>)}</dl>
        </DialogContent>
      </Dialog>
    </div>
  );
}
