'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Field, Input, NativeSelect, Textarea, cn } from '@edusphere/ui';
import { Can, ConfirmButton, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SCOPES: Record<string, string> = { ALL: 'All campuses', CAMPUS: 'Assigned campus only', OWN_CLASSES: 'Own classes & subjects (teachers)', SELF: 'Own records (students)', CHILDREN: 'Linked children (parents)' };

export default function Roles() {
  const qc = useQueryClient();
  const { me, can } = useSession();
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api.get<any[]>('/roles') });
  const catalog = useQuery({ queryKey: ['permission-catalog'], queryFn: () => api.get<{ modules: Record<string, string>; actions: string[] }>('/roles/permissions') });
  const [selId, setSelId] = useState<string | null>(null);
  const [draft, setDraft] = useState<any | null>(null);
  const [saving, setSaving] = useState(false);
  const mine = useMemo(() => new Set(me.permissions), [me.permissions]);
  useEffect(() => {
    if (!roles.data) return;
    if (selId === 'new') return;
    const r = roles.data.find((x) => x.id === selId) ?? roles.data[0];
    if (r) { setSelId(r.id); setDraft({ ...r, permissions: new Set<string>(r.permissions) }); }
  }, [roles.data, selId]);
  const locked = !draft || (draft.isSystem && draft.code === 'SUPER_ADMIN') || !can(draft.id ? 'roles:update' : 'roles:create');
  const toggle = (code: string) => { if (locked || !mine.has(code)) return; const p = new Set<string>(draft.permissions); if (p.has(code)) p.delete(code); else p.add(code); setDraft({ ...draft, permissions: p, dirty: true }); };
  const save = async () => {
    setSaving(true);
    try {
      const body = { code: draft.code, name: draft.name, description: draft.description || null, dataScope: draft.dataScope, permissions: [...draft.permissions] };
      const r = draft.id ? await api.put<any>(`/roles/${draft.id}`, body) : await api.post<any>('/roles', body);
      toast.success('Role saved. Users with this role get the new permissions at their next request.');
      setSelId(r.id); qc.invalidateQueries({ queryKey: ['roles'] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <RequirePerm perm="roles:read">
      <PageHeader title="Roles & permissions" description="Each role is a set of permissions plus a data scope. Permissions are enforced by the server on every request." crumbs={[{ label: 'Administration' }, { label: 'Roles' }]}
        actions={<Can perm="roles:create"><Button variant="outline" onClick={() => { setSelId('new'); setDraft({ code: '', name: '', description: '', dataScope: 'CAMPUS', permissions: new Set<string>(), isSystem: false }); }}><Plus /> New role</Button></Can>} />
      <QueryState q={roles}>
        <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
          <Card className="h-fit"><CardContent className="space-y-1 p-2">{roles.data?.map((r) => (
            <button key={r.id} onClick={() => setSelId(r.id)} className={cn('flex w-full items-center justify-between rounded-md px-3 py-2 text-start text-sm hover:bg-secondary', selId === r.id && 'bg-secondary font-medium')}>
              <span>{r.name}</span><span className="text-xs text-muted-foreground">{r._count.users}</span>
            </button>
          ))}</CardContent></Card>
          {draft && <Card><CardContent className="space-y-4 p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Name" required><Input disabled={locked} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
              <Field label="Code" required hint="UPPER_SNAKE_CASE"><Input disabled={locked || draft.isSystem} value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })} /></Field>
              <Field label="Data scope"><NativeSelect disabled={locked} value={draft.dataScope} onChange={(e) => setDraft({ ...draft, dataScope: e.target.value })}>{Object.entries(SCOPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></Field>
            </div>
            <Field label="Description"><Textarea disabled={locked} value={draft.description ?? ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></Field>
            <div className="flex flex-wrap items-center gap-2">
              {draft.isSystem && <Badge variant="secondary">system role</Badge>}
              {draft.isSystem && draft.code === 'SUPER_ADMIN' && <span className="text-xs text-muted-foreground">The Super Administrator always has every permission.</span>}
              <span className="text-xs text-muted-foreground">Greyed boxes are permissions you do not hold, so you cannot grant them.</span>
              <div className="ms-auto flex gap-2">
                {draft.id && !draft.isSystem && <Can perm="roles:delete"><ConfirmButton destructive title={`Delete role ${draft.name}?`} description="Only roles with no users can be deleted." confirmLabel="Delete" onConfirm={async () => { await api.del(`/roles/${draft.id}`); toast.success('Role deleted'); setSelId(null); qc.invalidateQueries({ queryKey: ['roles'] }); }}><Trash2 /> Delete</ConfirmButton></Can>}
                {!locked && <Button loading={saving} disabled={!draft.name || !draft.code} onClick={save}><Save /> Save role</Button>}
              </div>
            </div>
            <QueryState q={catalog}>{catalog.data && (
              <div className="overflow-x-auto rounded-md border"><table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs"><tr><th className="p-2 text-start">Module</th>{catalog.data.actions.map((a) => <th key={a} className="p-2 capitalize">{a}</th>)}<th className="p-2">All</th></tr></thead>
                <tbody>{Object.entries(catalog.data.modules).map(([m, label]) => {
                  const codes = catalog.data!.actions.map((a) => `${m}:${a}`).filter((c) => mine.has(c));
                  const all = codes.length > 0 && codes.every((c) => draft.permissions.has(c));
                  return (
                    <tr key={m} className="border-t">
                      <td className="p-2">{label}</td>
                      {catalog.data!.actions.map((a) => { const code = `${m}:${a}`; return <td key={a} className="p-2 text-center"><input type="checkbox" aria-label={code} className="h-4 w-4 accent-[hsl(var(--primary))]" checked={draft.permissions.has(code)} disabled={locked || !mine.has(code)} onChange={() => toggle(code)} /></td>; })}
                      <td className="p-2 text-center"><input type="checkbox" aria-label={`All ${label}`} className="h-4 w-4" checked={all} disabled={locked || codes.length === 0} onChange={() => { const p = new Set<string>(draft.permissions); codes.forEach((c) => (all ? p.delete(c) : p.add(c))); setDraft({ ...draft, permissions: p }); }} /></td>
                    </tr>
                  );
                })}</tbody>
              </table></div>
            )}</QueryState>
          </CardContent></Card>}
        </div>
      </QueryState>
    </RequirePerm>
  );
}
