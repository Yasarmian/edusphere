'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, CardHeader, CardTitle, Checkbox, Dialog, DialogContent, DialogHeader, DialogTitle, Field, Input, NativeSelect, Switch } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, ApiError, errorMessage } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Rule { minPercent: string; maxPercent: string; grade: string; gradePoint: string; isPass: boolean; remark: string }
const blank = { name: '', type: 'GPA', passPercentage: '33', roundingMode: 'HALF_UP', roundingDecimals: 2, isDefault: false, rules: [{ minPercent: '0', maxPercent: '100', grade: 'A', gradePoint: '4', isPass: true, remark: '' }] as Rule[] };

function Editor({ scale, onClose }: { scale: any | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [s, setS] = useState(() => scale ? { ...scale, rules: scale.rules.map((r: any) => ({ ...r, minPercent: String(Number(r.minPercent)), maxPercent: String(Number(r.maxPercent)), gradePoint: String(Number(r.gradePoint)), remark: r.remark ?? '' })) } : blank);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setRule = (i: number, patch: Partial<Rule>) => setS({ ...s, rules: s.rules.map((r: Rule, j: number) => (j === i ? { ...r, ...patch } : r)) });
  const save = async () => {
    setBusy(true); setErr(null);
    const body = { name: s.name, type: s.type, passPercentage: String(s.passPercentage), roundingMode: s.roundingMode, roundingDecimals: Number(s.roundingDecimals), isDefault: s.isDefault, rules: s.rules.map((r: Rule) => ({ ...r, remark: r.remark || null })) };
    try {
      if (scale) await api.put(`/grading-scales/${scale.id}`, body); else await api.post('/grading-scales', body);
      toast.success('Grading scale saved'); qc.invalidateQueries({ queryKey: ['grading-scales'] }); onClose();
    } catch (e) { setErr(e instanceof ApiError && Array.isArray(e.details) ? `${e.message}: ${(e.details as any[]).map((d) => (typeof d === 'string' ? d : d.message)).join('; ')}` : errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent wide>
        <DialogHeader><DialogTitle>{scale ? 'Edit grading scale' : 'New grading scale'}</DialogTitle></DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Name" required className="sm:col-span-2"><Input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></Field>
          <Field label="Type"><NativeSelect value={s.type} onChange={(e) => setS({ ...s, type: e.target.value })}><option value="PERCENTAGE">Percentage & grade</option><option value="GPA">GPA</option><option value="PASS_FAIL">Pass / fail</option></NativeSelect></Field>
          <Field label="Pass percentage"><Input value={s.passPercentage} onChange={(e) => setS({ ...s, passPercentage: e.target.value })} inputMode="decimal" /></Field>
          <Field label="Rounding"><NativeSelect value={s.roundingMode} onChange={(e) => setS({ ...s, roundingMode: e.target.value })}><option value="HALF_UP">Half up</option><option value="HALF_EVEN">Half even (banker's)</option><option value="FLOOR">Down</option><option value="CEIL">Up</option></NativeSelect></Field>
          <Field label="Decimals"><Input type="number" min={0} max={3} value={s.roundingDecimals} onChange={(e) => setS({ ...s, roundingDecimals: e.target.value })} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><Switch checked={s.isDefault} onCheckedChange={(v) => setS({ ...s, isDefault: v })} /> Default scale for new examinations</label>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-xs text-muted-foreground"><tr><th className="p-1 text-start">From %</th><th className="p-1 text-start">To %</th><th className="p-1 text-start">Grade</th><th className="p-1 text-start">Grade point</th><th className="p-1">Pass</th><th className="p-1 text-start">Remark</th><th /></tr></thead>
          <tbody>{s.rules.map((r: Rule, i: number) => (
            <tr key={i}>
              <td className="p-1"><Input className="h-8" value={r.minPercent} onChange={(e) => setRule(i, { minPercent: e.target.value })} /></td>
              <td className="p-1"><Input className="h-8" value={r.maxPercent} onChange={(e) => setRule(i, { maxPercent: e.target.value })} /></td>
              <td className="p-1"><Input className="h-8 w-20" value={r.grade} onChange={(e) => setRule(i, { grade: e.target.value })} /></td>
              <td className="p-1"><Input className="h-8 w-20" value={r.gradePoint} onChange={(e) => setRule(i, { gradePoint: e.target.value })} /></td>
              <td className="p-1 text-center"><Checkbox checked={r.isPass} onCheckedChange={(c) => setRule(i, { isPass: !!c })} aria-label="Pass grade" /></td>
              <td className="p-1"><Input className="h-8" value={r.remark} onChange={(e) => setRule(i, { remark: e.target.value })} /></td>
              <td className="p-1"><Button variant="ghost" size="icon" disabled={s.rules.length < 2} onClick={() => setS({ ...s, rules: s.rules.filter((_: Rule, j: number) => j !== i) })} aria-label="Remove band"><Trash2 className="h-4 w-4" /></Button></td>
            </tr>
          ))}</tbody>
        </table></div>
        <Button variant="outline" size="sm" className="self-start" onClick={() => setS({ ...s, rules: [...s.rules, { minPercent: '', maxPercent: '', grade: '', gradePoint: '0', isPass: false, remark: '' }] })}><Plus /> Add band</Button>
        <p className="text-xs text-muted-foreground">Bands must cover 0–100% without gaps or overlaps; the server rejects invalid scales.</p>
        {err && <p className="rounded-md bg-destructive/10 p-2 text-sm text-destructive">{err}</p>}
        <Button onClick={save} loading={busy}>Save</Button>
      </DialogContent>
    </Dialog>
  );
}

export default function Grading() {
  const q = useQuery({ queryKey: ['grading-scales'], queryFn: () => api.get<any[]>('/grading-scales') });
  const [edit, setEdit] = useState<any | null | undefined>(undefined);
  return (
    <RequirePerm perm="exams:read">
      <PageHeader title="Grading scales" description="Configurable grade bands, grade points and pass rules used to compute results." crumbs={[{ label: 'Examinations', href: '/exams' }, { label: 'Grading' }]} actions={<Can perm="exams:create"><Button onClick={() => setEdit(null)}><Plus /> New scale</Button></Can>} />
      <QueryState q={q}>
        <div className="grid gap-4 lg:grid-cols-2">{q.data?.map((s) => (
          <Card key={s.id}><CardHeader className="flex-row items-center justify-between"><CardTitle className="text-base">{s.name} {s.isDefault && <Badge variant="accent">Default</Badge>}</CardTitle><Can perm="exams:update"><Button size="sm" variant="ghost" onClick={() => setEdit(s)}><Pencil /> Edit</Button></Can></CardHeader>
            <CardContent><p className="mb-2 text-xs text-muted-foreground">{s.type} · pass {Number(s.passPercentage)}% · rounding {s.roundingMode.toLowerCase().replace('_', ' ')} to {s.roundingDecimals} dp</p>
              <SimpleTable<any> rows={s.rules} columns={[{ key: 'range', header: 'Range', cell: (r: any) => `${Number(r.minPercent)}–${Number(r.maxPercent)}%` }, { key: 'grade', header: 'Grade' }, { key: 'gradePoint', header: 'GP', cell: (r: any) => Number(r.gradePoint).toFixed(2) }, { key: 'isPass', header: 'Pass', cell: (r: any) => (r.isPass ? 'Yes' : 'No') }, { key: 'remark', header: 'Remark' }]} />
            </CardContent></Card>
        ))}</div>
      </QueryState>
      {edit !== undefined && <Editor scale={edit} onClose={() => setEdit(undefined)} />}
    </RequirePerm>
  );
}
