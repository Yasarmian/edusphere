'use client';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Eye, GripVertical, History, Plus, Save, Trash2 } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge, Button, Card, CardContent, CardHeader, CardTitle, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, StatusBadge, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Textarea,
} from '@edusphere/ui';
import { FormDialog } from '@/components/form';
import { ImageField } from '@/components/media';
import { Can, ConfirmButton, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { RichText } from '@/components/rich-text';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Kind = 'text' | 'textarea' | 'html' | 'image' | 'url' | 'select';
interface F { k: string; label: string; kind: Kind; options?: string[] }
interface TypeDef { label: string; help?: string; fields: F[]; list?: { k: string; label: string; fields: F[] } }
const heading: F = { k: 'heading', label: 'Heading', kind: 'text' };
/** Section types and the content fields the public website renders for each (apps/website/src/components/site.tsx). */
const TYPES: Record<string, TypeDef> = {
  hero: { label: 'Banner', fields: [heading, { k: 'text', label: 'Text', kind: 'textarea' }, { k: 'image', label: 'Background image', kind: 'image' }, { k: 'url', label: 'Button link', kind: 'url' }, { k: 'buttonLabel', label: 'Button label', kind: 'text' }] },
  richText: { label: 'Rich text', fields: [{ k: 'html', label: 'Content', kind: 'html' }] },
  imageText: { label: 'Image with text', fields: [{ k: 'image', label: 'Image', kind: 'image' }, heading, { k: 'html', label: 'Text', kind: 'html' }, { k: 'link', label: 'Button link', kind: 'url' }, { k: 'linkLabel', label: 'Button label', kind: 'text' }] },
  message: { label: 'Message (principal / chairman)', fields: [{ k: 'name', label: 'Name & title', kind: 'text' }, heading, { k: 'html', label: 'Message', kind: 'html' }, { k: 'link', label: 'Read-more link', kind: 'url' }] },
  cards: { label: 'Feature cards', fields: [heading], list: { k: 'items', label: 'Cards', fields: [{ k: 'icon', label: 'Icon (Lucide name, e.g. GraduationCap)', kind: 'text' }, { k: 'title', label: 'Title', kind: 'text' }, { k: 'text', label: 'Text', kind: 'textarea' }] } },
  cta: { label: 'Call to action', fields: [heading, { k: 'text', label: 'Text', kind: 'textarea' }, { k: 'kind', label: 'Button opens', kind: 'select', options: ['link', 'prospectus'] }, { k: 'url', label: 'Button link (for "link")', kind: 'url' }, { k: 'buttonLabel', label: 'Button label', kind: 'text' }] },
  faq: { label: 'FAQ', fields: [], list: { k: 'items', label: 'Questions', fields: [{ k: 'q', label: 'Question', kind: 'text' }, { k: 'a', label: 'Answer', kind: 'textarea' }] } },
  downloads: { label: 'Download links', fields: [heading], list: { k: 'items', label: 'Files', fields: [{ k: 'label', label: 'Label', kind: 'text' }, { k: 'url', label: 'File URL', kind: 'url' }] } },
  video: { label: 'Video', fields: [{ k: 'url', label: 'Embed URL (https://www.youtube.com/embed/…)', kind: 'url' }, { k: 'title', label: 'Title', kind: 'text' }] },
  contact: { label: 'Contact form', help: 'Messages arrive in Website → Contact messages.', fields: [heading] },
  stats: { label: 'Statistics (live counts)', help: 'Numbers come from the database.', fields: [heading] },
  programs: { label: 'Programs', help: 'Lists active programs.', fields: [heading] },
  faculty: { label: 'Faculty', help: 'Shows staff marked for the website.', fields: [heading] },
  news: { label: 'Latest news', help: 'Shows the latest published news.', fields: [heading] },
  events: { label: 'Upcoming events', fields: [heading] },
  gallery: { label: 'Gallery highlights', fields: [heading] },
  testimonials: { label: 'Testimonials', fields: [heading] },
  achievements: { label: 'Achievements', fields: [heading] },
  facilities: { label: 'Facilities', fields: [heading, { k: 'category', label: 'Only category (optional)', kind: 'text' }] },
  map: { label: 'Map & campuses', help: 'Uses the map embed URL from Branding & settings.', fields: [heading] },
};

interface Sec { key: string; type: string; enabled: boolean; content: Record<string, any>; contentUr: Record<string, any> | null }
let seq = 0;
const nextKey = () => `s${++seq}`;

function Fields({ fields, value, onChange, dir }: { fields: F[]; value: Record<string, any>; onChange: (v: Record<string, any>) => void; dir?: 'rtl' }) {
  const set = (k: string, v: unknown) => onChange({ ...value, [k]: v });
  return <div className="grid gap-3">{fields.map((f) => (
    <Field key={f.k} label={f.label}>
      {f.kind === 'html' ? <RichText value={value[f.k] ?? ''} onChange={(v) => set(f.k, v)} dir={dir} minHeight={140} />
        : f.kind === 'image' ? <ImageField value={value[f.k] ?? null} onChange={(v) => set(f.k, v)} />
        : f.kind === 'textarea' ? <Textarea dir={dir} value={value[f.k] ?? ''} onChange={(e) => set(f.k, e.target.value)} />
        : f.kind === 'select' ? <NativeSelect value={value[f.k] ?? f.options![0]} onChange={(e) => set(f.k, e.target.value)}>{f.options!.map((o) => <option key={o}>{o}</option>)}</NativeSelect>
        : <Input dir={f.kind === 'url' ? 'ltr' : dir} type={f.kind === 'url' ? 'text' : 'text'} placeholder={f.kind === 'url' ? '/admissions or https://…' : undefined} value={value[f.k] ?? ''} onChange={(e) => set(f.k, e.target.value)} />}
    </Field>
  ))}</div>;
}

function ContentEditor({ def, value, onChange, dir }: { def: TypeDef; value: Record<string, any>; onChange: (v: Record<string, any>) => void; dir?: 'rtl' }) {
  const items: Array<Record<string, any>> = def.list ? (value[def.list.k] ?? []) : [];
  const setItems = (it: Array<Record<string, any>>) => onChange({ ...value, [def.list!.k]: it });
  return (
    <div className="space-y-3">
      {def.help && <p className="text-xs text-muted-foreground">{def.help}</p>}
      <Fields fields={def.fields} value={value} onChange={onChange} dir={dir} />
      {def.list && <div className="space-y-2"><p className="text-sm font-medium">{def.list.label}</p>
        {items.map((it, i) => (
          <div key={i} className="rounded-md border p-3"><div className="mb-2 flex justify-end gap-1">
            <Button size="icon" variant="ghost" disabled={i === 0} onClick={() => setItems(arrayMove(items, i, i - 1))} aria-label="Move up"><ChevronUp className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" disabled={i === items.length - 1} onClick={() => setItems(arrayMove(items, i, i + 1))} aria-label="Move down"><ChevronDown className="h-4 w-4" /></Button>
            <Button size="icon" variant="ghost" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 className="h-4 w-4 text-destructive" /></Button></div>
            <Fields fields={def.list!.fields} value={it} onChange={(v) => setItems(items.map((x, j) => (j === i ? v : x)))} dir={dir} /></div>
        ))}
        <Button size="sm" variant="outline" onClick={() => setItems([...items, {}])}><Plus /> Add</Button></div>}
    </div>
  );
}

function SectionCard({ s, onChange, onRemove }: { s: Sec; onChange: (s: Sec) => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: s.key });
  const [open, setOpen] = useState(false);
  const def = TYPES[s.type] ?? { label: s.type, fields: [] };
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={isDragging ? 'relative z-10 opacity-80' : ''}>
      <Card>
        <div className="flex items-center gap-2 p-3">
          <button className="cursor-grab touch-none text-muted-foreground" aria-label="Drag to reorder" {...attributes} {...listeners}><GripVertical className="h-5 w-5" /></button>
          <button className="flex-1 text-start" onClick={() => setOpen(!open)}><span className="font-medium">{def.label}</span>{s.content.heading && <span className="ms-2 text-sm text-muted-foreground">— {s.content.heading}</span>}</button>
          {!s.enabled && <Badge variant="secondary">hidden</Badge>}
          <Switch checked={s.enabled} onCheckedChange={(v) => onChange({ ...s, enabled: v })} aria-label="Show section" />
          <Button size="icon" variant="ghost" onClick={onRemove} aria-label="Remove section"><Trash2 className="h-4 w-4 text-destructive" /></Button>
          <Button size="icon" variant="ghost" onClick={() => setOpen(!open)} aria-label="Edit">{open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</Button>
        </div>
        {open && <CardContent className="border-t pt-4">
          <Tabs defaultValue="en"><TabsList><TabsTrigger value="en">English</TabsTrigger><TabsTrigger value="ur">اردو</TabsTrigger></TabsList>
            <TabsContent value="en"><ContentEditor def={def} value={s.content} onChange={(content) => onChange({ ...s, content })} /></TabsContent>
            <TabsContent value="ur"><p className="mb-2 text-xs text-muted-foreground">Leave empty to show the English content to Urdu visitors.</p><ContentEditor def={def} value={s.contentUr ?? {}} onChange={(contentUr) => onChange({ ...s, contentUr })} dir="rtl" /></TabsContent>
          </Tabs>
        </CardContent>}
      </Card>
    </div>
  );
}

export default function PageBuilder() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['cms-page', id], queryFn: () => api.get<any>(`/website/pages/${id}`) });
  const revs = useQuery({ queryKey: ['cms-revisions', id], queryFn: () => api.get<any[]>(`/website/pages/${id}/revisions`) });
  const [meta, setMeta] = useState<Record<string, any>>({});
  const [sections, setSections] = useState<Sec[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [history, setHistory] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  useEffect(() => {
    if (!q.data) return;
    const p = q.data;
    setMeta({ title: p.title, titleUr: p.titleUr ?? '', slug: p.slug, seoTitle: p.seoTitle ?? '', seoDescription: p.seoDescription ?? '', ogImage: p.ogImage ?? null });
    setSections(p.sections.map((s: any) => ({ key: nextKey(), type: s.type, enabled: s.enabled, content: s.content ?? {}, contentUr: s.contentUr ?? null })));
    setDirty(false);
  }, [q.data]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const edit = (fn: (s: Sec[]) => Sec[]) => { setSections(fn); setDirty(true); };
  const onDragEnd = (e: DragEndEvent) => { if (e.over && e.active.id !== e.over.id) edit((s) => arrayMove(s, s.findIndex((x) => x.key === e.active.id), s.findIndex((x) => x.key === e.over!.id))); };
  const clean = (o: Record<string, any> | null) => (o && Object.values(o).some((v) => (Array.isArray(v) ? v.length : v)) ? o : null);
  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/website/pages/${id}`, { ...meta, titleUr: meta.titleUr || null, seoTitle: meta.seoTitle || null, seoDescription: meta.seoDescription || null, sections: sections.map((s) => ({ type: s.type, enabled: s.enabled, content: s.content, contentUr: clean(s.contentUr) })) });
      toast.success('Saved. The previous version was kept in history.');
      setDirty(false); qc.invalidateQueries({ queryKey: ['cms-page', id] }); qc.invalidateQueries({ queryKey: ['cms-revisions', id] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  const preview = async () => {
    if (dirty) { toast.info('Save first: the preview shows the saved version.'); return; }
    try { const r = await api.post<{ url: string }>(`/website/pages/${id}/preview`); window.open(r.url, '_blank', 'noopener'); } catch (e) { toast.error(errorMessage(e)); }
  };
  const p = q.data;
  return (
    <RequirePerm perm="website:read">
      <QueryState q={q}>{p && <>
        <PageHeader title={meta.title || p.title} description={<span className="flex items-center gap-2"><code>/{p.slug === 'home' ? '' : p.slug}</code><StatusBadge status={p.status} />{p.status === 'SCHEDULED' && `goes live ${fmtDateTime(p.publishAt)}`}<span>v{p.version}</span>{dirty && <Badge variant="warning">unsaved changes</Badge>}</span>}
          crumbs={[{ label: 'Website' }, { label: 'Pages', href: '/website/pages' }, { label: p.title }]}
          actions={<>
            <Button variant="outline" onClick={preview}><Eye /> Preview</Button>
            <Button variant="outline" onClick={() => setHistory(true)}><History /> History ({revs.data?.length ?? 0})</Button>
            <Can perm="website:publish"><Button variant="outline" disabled={dirty} onClick={() => setPublishing(true)}>Publish…</Button></Can>
            <Can perm="website:update"><Button loading={saving} disabled={!dirty} onClick={save}><Save /> Save</Button></Can>
          </>} />
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="space-y-3">
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={sections.map((s) => s.key)} strategy={verticalListSortingStrategy}>
                {sections.map((s, i) => <SectionCard key={s.key} s={s} onChange={(n) => edit((all) => all.map((x, j) => (j === i ? n : x)))} onRemove={() => edit((all) => all.filter((_, j) => j !== i))} />)}
              </SortableContext>
            </DndContext>
            {sections.length === 0 && <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">This page has no sections yet.</p>}
            <Can perm="website:update"><Button variant="outline" onClick={() => setAdding(true)}><Plus /> Add section</Button></Can>
          </div>
          <Card className="h-fit"><CardHeader><CardTitle className="text-base">Page settings</CardTitle></CardHeader><CardContent className="space-y-3">
            <Field label="Title" required><Input value={meta.title ?? ''} onChange={(e) => { setMeta({ ...meta, title: e.target.value }); setDirty(true); }} /></Field>
            <Field label="Title (Urdu)"><Input dir="rtl" value={meta.titleUr ?? ''} onChange={(e) => { setMeta({ ...meta, titleUr: e.target.value }); setDirty(true); }} /></Field>
            <Field label="URL path" hint={p.isSystem ? 'System page: the URL is fixed.' : 'lowercase-with-dashes'}><Input disabled={p.isSystem} value={meta.slug ?? ''} onChange={(e) => { setMeta({ ...meta, slug: e.target.value }); setDirty(true); }} /></Field>
            <Field label="SEO title" hint={`${(meta.seoTitle ?? '').length}/70`}><Input maxLength={70} value={meta.seoTitle ?? ''} onChange={(e) => { setMeta({ ...meta, seoTitle: e.target.value }); setDirty(true); }} /></Field>
            <Field label="SEO description" hint={`${(meta.seoDescription ?? '').length}/170`}><Textarea maxLength={170} value={meta.seoDescription ?? ''} onChange={(e) => { setMeta({ ...meta, seoDescription: e.target.value }); setDirty(true); }} /></Field>
            <Field label="Social sharing image"><ImageField value={meta.ogImage} onChange={(v) => { setMeta({ ...meta, ogImage: v }); setDirty(true); }} /></Field>
            {!p.isSystem && <Can perm="website:delete"><ConfirmButton destructive title="Delete this page?" description="The page and its history are removed. Menu links pointing to it will show 'not found'." confirmLabel="Delete" onConfirm={async () => { await api.del(`/website/pages/${id}`); toast.success('Page deleted'); router.push('/website/pages'); }}><Trash2 /> Delete page</ConfirmButton></Can>}
          </CardContent></Card>
        </div>

        <Dialog open={adding} onOpenChange={setAdding}><DialogContent wide><DialogHeader><DialogTitle>Add section</DialogTitle></DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">{Object.entries(TYPES).map(([t, d]) => (
            <button key={t} className="rounded-lg border p-3 text-start hover:border-primary hover:bg-secondary" onClick={() => { edit((s) => [...s, { key: nextKey(), type: t, enabled: true, content: t === 'cta' ? { kind: 'link' } : {}, contentUr: null }]); setAdding(false); }}>
              <p className="font-medium">{d.label}</p>{d.help && <p className="text-xs text-muted-foreground">{d.help}</p>}
            </button>
          ))}</div>
        </DialogContent></Dialog>

        <FormDialog open={publishing} onOpenChange={setPublishing} title="Publishing" submitLabel="Apply" initial={{ status: p.status === 'PUBLISHED' ? 'DRAFT' : 'PUBLISHED' }}
          fields={[{ name: 'status', kind: 'select', required: true, options: [{ value: 'PUBLISHED', label: 'Publish now' }, { value: 'SCHEDULED', label: 'Schedule' }, { value: 'DRAFT', label: 'Unpublish (draft)' }, { value: 'ARCHIVED', label: 'Archive' }] },
            { name: 'publishAt', label: 'Go live at', kind: 'datetime', showIf: { field: 'status', in: ['SCHEDULED'] }, required: true }]}
          onSubmit={async (b) => { await api.post(`/website/pages/${id}/publish`, b); toast.success('Publishing updated'); setPublishing(false); qc.invalidateQueries({ queryKey: ['cms-page', id] }); }} />

        <Dialog open={history} onOpenChange={setHistory}><DialogContent><DialogHeader><DialogTitle>Version history</DialogTitle></DialogHeader>
          <div className="max-h-[60vh] space-y-2 overflow-y-auto">{revs.data?.length === 0 && <p className="text-sm text-muted-foreground">No earlier versions yet. Each save keeps the previous version here.</p>}
            {revs.data?.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded-md border p-3 text-sm"><div><p className="font-medium">Version {r.version}</p><p className="text-xs text-muted-foreground">{fmtDateTime(r.createdAt)}{r.note ? ` · ${r.note}` : ''}</p></div>
                <Can perm="website:update"><ConfirmButton title={`Restore version ${r.version}?`} description="The current content is saved as a new history entry first, so this can be undone." confirmLabel="Restore" onConfirm={async () => { await api.post(`/website/pages/${id}/revisions/${r.id}/restore`); toast.success('Version restored'); setHistory(false); qc.invalidateQueries({ queryKey: ['cms-page', id] }); qc.invalidateQueries({ queryKey: ['cms-revisions', id] }); }}>Restore</ConfirmButton></Can></div>
            ))}</div>
        </DialogContent></Dialog>
      </>}</QueryState>
    </RequirePerm>
  );
}
