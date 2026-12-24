'use client';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useMemo } from 'react';
import { Controller, useForm, type UseFormReturn } from 'react-hook-form';
import { Button, Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, Field, Input, NativeSelect, Switch, Textarea, cn } from '@edusphere/ui';
import { api, ApiError } from '@/lib/api';
import { humanize } from '@/lib/format';
import { useSession } from '@/lib/session';
import { ImageField } from './media';
import { RichText } from './rich-text';

export type FieldKind = 'text' | 'textarea' | 'richtext' | 'number' | 'money' | 'boolean' | 'date' | 'datetime' | 'time' | 'select' | 'relation' | 'url' | 'email' | 'json' | 'tags' | 'color' | 'password' | 'image';

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  label?: string;
  required?: boolean;
  nullable?: boolean;
  max?: number;
  min?: number;
  options?: Array<string | { value: string; label: string }>;
  default?: unknown;
  relation?: { path: string; labelField: string; params?: Record<string, unknown>; label?: (r: Record<string, unknown>) => string; /** filter options by other fields' values: 'classId' or 'toClassId:classId' (field:queryParam) */ dependsOn?: string[] };
  hint?: string;
  span?: 1 | 2 | 3;
  hidden?: boolean;
  placeholder?: string;
  dir?: 'rtl' | 'ltr';
  /** only show when another field has one of these values */
  showIf?: { field: string; in: unknown[] };
}

const isUr = (n: string) => n.endsWith('Ur');

/** Converts API values to what HTML inputs expect. */
function toInput(f: FieldSpec, v: unknown): unknown {
  if (v === null || v === undefined) return f.kind === 'boolean' ? Boolean(f.default ?? false) : f.default !== undefined && typeof f.default !== 'object' ? f.default : '';
  if (f.kind === 'date' && typeof v === 'string') return v.slice(0, 10);
  if (f.kind === 'datetime' && typeof v === 'string') {
    // show in Pakistan time (UTC+5, no DST)
    const d = new Date(new Date(v).getTime() + 5 * 3600_000);
    return d.toISOString().slice(0, 16);
  }
  if (f.kind === 'tags' && Array.isArray(v)) return v.join(', ');
  if (f.kind === 'json' && typeof v === 'object') return JSON.stringify(v, null, 2);
  if ((f.kind === 'money' || f.kind === 'number') && typeof v !== 'string') return String(v);
  return v;
}

/** Converts form values back to the API's shape. */
export function fromInput(f: FieldSpec, v: unknown): unknown {
  const empty = v === '' || v === undefined || v === null;
  if (f.kind === 'boolean') return Boolean(v);
  if (empty) return f.nullable ? null : undefined;
  switch (f.kind) {
    case 'number': return Number(v);
    case 'money': return String(v).replace(/,/g, '').trim();
    case 'datetime': return `${v}:00+05:00`;
    case 'tags': return String(v).split(',').map((s) => s.trim()).filter(Boolean);
    case 'json': return JSON.parse(String(v));
    default: return typeof v === 'string' ? v.trim() : v;
  }
}

export function serialize(fields: FieldSpec[], values: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const f of fields) {
    if (f.hidden && values[f.name] === undefined) continue;
    const v = fromInput(f, values[f.name]);
    if (v !== undefined) out[f.name] = v;
  }
  return out;
}

export function RelationSelect({ f, value, onChange, placeholder }: { f: FieldSpec; value: string; onChange: (v: string) => void; placeholder?: string }) {
  const { campusId } = useSession();
  const params = { pageSize: 200, ...(f.relation!.params ?? {}), ...(campusId && ['sections', 'shifts', 'classrooms', 'transport/routes', 'transport/vehicles', 'hostel/hostels'].includes(f.relation!.path) ? { campusId } : {}) };
  const q = useQuery({ queryKey: ['options', f.relation!.path, params], queryFn: () => api.paged<Record<string, unknown>>(`/${f.relation!.path}`, params), staleTime: 60_000 });
  const label = (r: Record<string, unknown>) => {
    if (f.relation!.label) return f.relation!.label(r);
    const main = String(r[f.relation!.labelField] ?? r.name ?? r.title ?? r.id);
    const extra = (r.class as { name?: string } | undefined)?.name ?? (r.campus as { name?: string } | undefined)?.name;
    return extra && f.relation!.path === 'sections' ? `${extra} – ${main}` : main;
  };
  return (
    <NativeSelect value={value ?? ''} onChange={(e) => onChange(e.target.value)} disabled={q.isLoading}>
      <option value="">{q.isLoading ? 'Loading…' : placeholder ?? (f.required ? 'Select…' : '— None —')}</option>
      {q.data?.data.map((r) => <option key={String(r.id)} value={String(r.id)}>{label(r)}</option>)}
    </NativeSelect>
  );
}

export function FieldInput({ f, form }: { f: FieldSpec; form: UseFormReturn<Record<string, unknown>> }) {
  const id = `af-${useId()}`;
  const err = form.formState.errors[f.name]?.message as string | undefined;
  const label = f.label ?? humanize(f.name.replace(/Ur$/, ' (Urdu)'));
  const dir = f.dir ?? (isUr(f.name) ? 'rtl' : undefined);
  const rules = {
    required: f.required && f.kind !== 'boolean' ? `${label} is required` : false,
    ...(f.max && ['text', 'textarea', 'url', 'email'].includes(f.kind) ? { maxLength: { value: f.max, message: `At most ${f.max} characters` } } : {}),
    ...(f.kind === 'json' ? { validate: (v: unknown) => { if (!v) return true; try { JSON.parse(String(v)); return true; } catch { return 'Invalid JSON'; } } } : {}),
    ...(f.kind === 'money' ? { pattern: { value: /^-?\d[\d,]*(\.\d{1,2})?$/, message: 'Enter an amount like 1500 or 1500.50' } } : {}),
  };
  const span = f.span === 3 ? 'sm:col-span-2 lg:col-span-3' : f.span === 2 || ['richtext', 'json', 'textarea'].includes(f.kind) ? 'sm:col-span-2' : '';
  return (
    <Field label={f.kind === 'boolean' ? undefined : label} htmlFor={id} required={f.required && f.kind !== 'boolean'} error={err} hint={f.hint} className={span}>
      <Controller name={f.name} control={form.control} rules={rules} render={({ field }) => {
        const v = field.value as string;
        switch (f.kind) {
          case 'boolean': return <label className="flex h-9 items-center gap-2 text-sm"><Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} />{label}</label>;
          case 'textarea': return <Textarea {...field} id={id} value={v ?? ''} rows={4} dir={dir} placeholder={f.placeholder} />;
          case 'json': return <Textarea {...field} id={id} value={v ?? ''} rows={6} className="font-mono text-xs" placeholder="{ }" />;
          case 'richtext': return <RichText value={v ?? ''} onChange={field.onChange} dir={dir} />;
          case 'select': return (
            <NativeSelect {...field} id={id} value={v ?? ''}>
              {!f.required && <option value="">— None —</option>}
              {f.required && !v && <option value="" disabled>Select…</option>}
              {(f.options ?? []).map((o) => typeof o === 'string' ? <option key={o} value={o}>{humanize(o.toLowerCase())}</option> : <option key={o.value} value={o.value}>{o.label}</option>)}
            </NativeSelect>
          );
          case 'relation': {
            const deps = Object.fromEntries((f.relation?.dependsOn ?? []).map((d) => { const [field, param = field] = d.split(':'); return [param, form.getValues(field)]; }).filter(([, x]) => x));
            return <RelationSelect key={JSON.stringify(deps)} f={{ ...f, relation: { ...f.relation!, params: { ...f.relation!.params, ...deps } } }} value={v} onChange={field.onChange} />;
          }
          case 'url': case 'image': return /image|cover|photo|logo|banner|favicon|og/i.test(f.name) || f.kind === 'image' ? <ImageField value={v} onChange={field.onChange} /> : <Input {...field} id={id} value={v ?? ''} placeholder={f.placeholder ?? 'https://…'} />;
          case 'color': return <div className="flex gap-2"><input type="color" value={v || '#000000'} onChange={field.onChange} className="h-9 w-12 rounded border" /><Input {...field} id={id} value={v ?? ''} className="font-mono" /></div>;
          case 'number': return <Input {...field} id={id} value={v ?? ''} type="number" inputMode="decimal" step="any" min={f.min} max={f.kind === 'number' ? f.max : undefined} />;
          case 'money': return <div className="relative"><span className="absolute start-3 top-2 text-sm text-muted-foreground">Rs.</span><Input {...field} id={id} value={v ?? ''} inputMode="decimal" className="ps-10" /></div>;
          case 'date': return <Input {...field} id={id} value={v ?? ''} type="date" />;
          case 'datetime': return <Input {...field} id={id} value={v ?? ''} type="datetime-local" />;
          case 'time': return <Input {...field} id={id} value={v ?? ''} type="time" />;
          case 'tags': return <Input {...field} id={id} value={v ?? ''} placeholder="Comma-separated values" />;
          default: return <Input {...field} id={id} value={v ?? ''} type={f.kind === 'email' ? 'email' : f.kind === 'password' ? 'password' : 'text'} dir={dir} placeholder={f.placeholder} autoComplete={f.kind === 'password' ? 'new-password' : undefined} />;
        }
      }} />
    </Field>
  );
}

/**
 * Generic form: renders FieldSpecs, validates required/format rules in the browser, then the
 * server validates again; server field errors are mapped back onto the inputs.
 */
export function AutoForm({ fields, initial, onSubmit, submitLabel = 'Save', onCancel, columns = 2, footer, children }: {
  fields: FieldSpec[]; initial?: Record<string, unknown> | null; onSubmit: (body: Record<string, unknown>) => Promise<unknown>; submitLabel?: string; onCancel?: () => void;
  columns?: 1 | 2 | 3; footer?: React.ReactNode; children?: React.ReactNode;
}) {
  const defaults = useMemo(() => Object.fromEntries(fields.map((f) => [f.name, toInput(f, initial?.[f.name])])), [fields, initial]);
  const form = useForm<Record<string, unknown>>({ defaultValues: defaults });
  useEffect(() => form.reset(defaults), [defaults]); // eslint-disable-line react-hooks/exhaustive-deps
  const values = form.watch();
  const submit = form.handleSubmit(async (vals) => {
    try {
      await onSubmit(serialize(fields, vals));
    } catch (e) {
      if (e instanceof ApiError) {
        const fe = e.fieldErrors;
        let mapped = false;
        for (const [k, m] of Object.entries(fe)) if (fields.some((f) => f.name === k.split('.')[0])) { form.setError(k.split('.')[0], { message: m }); mapped = true; }
        if (!mapped) form.setError('root', { message: e.message });
      } else form.setError('root', { message: e instanceof Error ? e.message : 'Failed' });
    }
  });
  const visible = fields.filter((f) => !f.hidden && (!f.showIf || f.showIf.in.includes(values[f.showIf.field])));
  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className={cn('grid gap-4', columns === 2 && 'sm:grid-cols-2', columns === 3 && 'sm:grid-cols-2 lg:grid-cols-3')}>
        {visible.map((f) => <FieldInput key={f.name} f={f} form={form} />)}
      </div>
      {children}
      {form.formState.errors.root && <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive" role="alert">{form.formState.errors.root.message}</p>}
      <div className="flex justify-end gap-2">
        {footer}
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" loading={form.formState.isSubmitting}>{submitLabel}</Button>
      </div>
    </form>
  );
}

export function FormDialog({ open, onOpenChange, title, wide, ...props }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; wide?: boolean } & React.ComponentProps<typeof AutoForm>) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide={wide ?? (props.fields.some((f) => f.kind === 'richtext' || f.kind === 'json') || props.fields.length > 6)}>
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        {open && <AutoForm {...props} onCancel={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

export const DialogFooterSlot = DialogFooter;
