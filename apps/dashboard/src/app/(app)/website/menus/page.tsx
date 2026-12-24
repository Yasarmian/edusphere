'use client';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, CornerDownRight, GripVertical, Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, Input, Switch, Tabs, TabsList, TabsTrigger } from '@edusphere/ui';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';

interface Item { key: string; label: string; labelUr: string; url: string; openInNew: boolean; enabled: boolean; children: Item[] }
let n = 0;
const k = () => `m${++n}`;
/* eslint-disable @typescript-eslint/no-explicit-any */
const fromApi = (i: any): Item => ({ key: k(), label: i.label, labelUr: i.labelUr ?? '', url: i.url, openInNew: i.openInNew, enabled: i.enabled, children: (i.children ?? []).map(fromApi) });
const blank = (): Item => ({ key: k(), label: 'New link', labelUr: '', url: '/', openInNew: false, enabled: true, children: [] });

function Row({ item, onChange, onRemove, onUp, onDown, child, extra }: { item: Item; onChange: (i: Item) => void; onRemove: () => void; onUp?: () => void; onDown?: () => void; child?: boolean; extra?: React.ReactNode }) {
  const bad = !/^(\/|https?:\/\/)/.test(item.url);
  return (
    <div className={`flex flex-wrap items-center gap-2 ${child ? 'ms-8' : ''}`}>
      {child && <CornerDownRight className="h-4 w-4 text-muted-foreground" />}
      <Input className="w-40" aria-label="Label" value={item.label} onChange={(e) => onChange({ ...item, label: e.target.value })} />
      <Input className="w-36" dir="rtl" aria-label="Urdu label" placeholder="اردو" value={item.labelUr} onChange={(e) => onChange({ ...item, labelUr: e.target.value })} />
      <Input className={`w-56 ${bad ? 'border-destructive' : ''}`} aria-label="URL" value={item.url} onChange={(e) => onChange({ ...item, url: e.target.value })} title={bad ? 'Start with / or https://' : undefined} />
      <label className="flex items-center gap-1 text-xs"><Switch checked={item.openInNew} onCheckedChange={(v) => onChange({ ...item, openInNew: v })} /> new tab</label>
      <label className="flex items-center gap-1 text-xs"><Switch checked={item.enabled} onCheckedChange={(v) => onChange({ ...item, enabled: v })} /> shown</label>
      {onUp && <Button size="icon" variant="ghost" onClick={onUp} aria-label="Move up"><ChevronUp className="h-4 w-4" /></Button>}
      {onDown && <Button size="icon" variant="ghost" onClick={onDown} aria-label="Move down"><ChevronDown className="h-4 w-4" /></Button>}
      {extra}
      <Button size="icon" variant="ghost" onClick={onRemove} aria-label="Remove"><Trash2 className="h-4 w-4 text-destructive" /></Button>
    </div>
  );
}

function TopItem({ item, onChange, onRemove }: { item: Item; onChange: (i: Item) => void; onRemove: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition } = useSortable({ id: item.key });
  const setChildren = (children: Item[]) => onChange({ ...item, children });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}>
      <Card className="space-y-2 p-3">
        <div className="flex items-start gap-2">
          <button className="mt-2 cursor-grab touch-none text-muted-foreground" aria-label="Drag to reorder" {...attributes} {...listeners}><GripVertical className="h-5 w-5" /></button>
          <div className="flex-1 space-y-2">
            <Row item={item} onChange={onChange} onRemove={onRemove} extra={<Button size="sm" variant="outline" onClick={() => setChildren([...item.children, blank()])}><Plus /> Sub-link</Button>} />
            {item.children.map((c, i) => <Row key={c.key} child item={c} onChange={(v) => setChildren(item.children.map((x, j) => (j === i ? v : x)))} onRemove={() => setChildren(item.children.filter((_, j) => j !== i))}
              onUp={i > 0 ? () => setChildren(arrayMove(item.children, i, i - 1)) : undefined} onDown={i < item.children.length - 1 ? () => setChildren(arrayMove(item.children, i, i + 1)) : undefined} />)}
          </div>
        </div>
      </Card>
    </div>
  );
}

export default function Menus() {
  const qc = useQueryClient();
  const [loc, setLoc] = useState<'HEADER' | 'FOOTER' | 'TOPBAR'>('HEADER');
  const q = useQuery({ queryKey: ['cms-menu', loc], queryFn: () => api.get<{ items: any[] }>(`/website/menus/${loc}`) });
  const [items, setItems] = useState<Item[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (q.data) { setItems(q.data.items.map(fromApi)); setDirty(false); } }, [q.data]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const edit = (fn: (i: Item[]) => Item[]) => { setItems(fn); setDirty(true); };
  const onDragEnd = (e: DragEndEvent) => { if (e.over && e.active.id !== e.over.id) edit((s) => arrayMove(s, s.findIndex((x) => x.key === e.active.id), s.findIndex((x) => x.key === e.over!.id))); };
  const strip = (i: Item): any => ({ label: i.label, labelUr: i.labelUr || null, url: i.url, openInNew: i.openInNew, enabled: i.enabled, ...(i.children ? { children: i.children.map(strip) } : {}) });
  const save = async () => {
    setSaving(true);
    try { await api.put(`/website/menus/${loc}`, { items: items.map(strip) }); toast.success('Menu saved; the website updates within a minute'); setDirty(false); qc.invalidateQueries({ queryKey: ['cms-menu', loc] }); }
    catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <RequirePerm perm="website:read">
      <PageHeader title="Menus" description="Drag links to reorder. Sub-links appear as dropdowns in the header." crumbs={[{ label: 'Website' }, { label: 'Menus' }]}
        actions={<Can perm="website:update"><Button loading={saving} disabled={!dirty} onClick={save}><Save /> Save menu</Button></Can>} />
      <Tabs value={loc} onValueChange={(v) => { if (dirty && !confirm('Discard unsaved changes?')) return; setLoc(v as typeof loc); }}><TabsList><TabsTrigger value="HEADER">Header</TabsTrigger><TabsTrigger value="FOOTER">Footer</TabsTrigger><TabsTrigger value="TOPBAR">Top bar</TabsTrigger></TabsList></Tabs>
      {dirty && <Badge variant="warning" className="mt-2">unsaved changes</Badge>}
      <QueryState q={q}>
        <div className="mt-3 space-y-2">
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={items.map((i) => i.key)} strategy={verticalListSortingStrategy}>
              {items.map((it, i) => <TopItem key={it.key} item={it} onChange={(v) => edit((all) => all.map((x, j) => (j === i ? v : x)))} onRemove={() => edit((all) => all.filter((_, j) => j !== i))} />)}
            </SortableContext>
          </DndContext>
          {items.length === 0 && <p className="text-sm text-muted-foreground">This menu is empty.</p>}
          <Button variant="outline" onClick={() => edit((s) => [...s, blank()])}><Plus /> Add link</Button>
        </div>
      </QueryState>
    </RequirePerm>
  );
}
