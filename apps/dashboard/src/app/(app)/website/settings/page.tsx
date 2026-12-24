'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, CardContent, CardHeader, CardTitle, Field, Input, NativeSelect, Switch, Textarea } from '@edusphere/ui';
import { ImageField } from '@/components/media';
import { Can, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SOCIAL = ['facebook', 'instagram', 'youtube', 'linkedin']; // the icons the website footer renders
const AUTO_STATS: Record<string, string> = { students: 'Students', teachers: 'Qualified Teachers', programs: 'Programs', campuses: 'Campuses', alumni: 'Alumni' };

export default function WebsiteSettings() {
  const qc = useQueryClient();
  const { can } = useSession();
  const q = useQuery({ queryKey: ['website-settings'], queryFn: () => api.get<any>('/website/settings') });
  const [v, setV] = useState<Record<string, any>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (q.data) setV({ ...q.data, socialLinks: q.data.socialLinks ?? {}, statsConfig: q.data.statsConfig ?? {}, admissionBanner: q.data.admissionBanner ?? { enabled: false, title: '' }, defaultSeo: q.data.defaultSeo ?? {} }); }, [q.data]);
  const set = (k: string, val: unknown) => setV((o) => ({ ...o, [k]: val }));
  const text = (k: string, label: string, opts: { rtl?: boolean; area?: boolean; hint?: string } = {}) => (
    <Field label={label} hint={opts.hint}>{opts.area ? <Textarea dir={opts.rtl ? 'rtl' : undefined} value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} /> : <Input dir={opts.rtl ? 'rtl' : undefined} value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} />}</Field>
  );
  const color = (k: string, label: string) => <Field label={label}><div className="flex gap-2"><input type="color" className="h-9 w-12 rounded border" value={v[k] ?? '#000000'} onChange={(e) => set(k, e.target.value)} aria-label={label} /><Input value={v[k] ?? ''} onChange={(e) => set(k, e.target.value)} /></div></Field>;
  const stats: Record<string, any> = v.statsConfig ?? {};
  const setStat = (key: string, patch: Record<string, unknown> | null) => { const n = { ...stats }; if (patch) n[key] = { ...(n[key] ?? { mode: 'auto' }), ...patch }; else delete n[key]; set('statsConfig', n); };
  const save = async () => {
    setSaving(true);
    try {
      const nul = (x: unknown) => (x === '' || x === undefined ? null : x);
      const social = Object.fromEntries(Object.entries(v.socialLinks ?? {}).filter(([, u]) => u));
      const body: Record<string, unknown> = {
        siteName: v.siteName, primaryColor: v.primaryColor, secondaryColor: v.secondaryColor, accentColor: v.accentColor, fontHeading: v.fontHeading, fontBody: v.fontBody,
        ...Object.fromEntries(['siteNameUr', 'tagline', 'taglineUr', 'logoUrl', 'faviconUrl', 'phone', 'email', 'address', 'addressUr', 'whatsapp', 'mapEmbedUrl', 'latitude', 'longitude', 'footerText', 'footerTextUr', 'prospectusUrl'].map((k) => [k, nul(v[k])])),
        socialLinks: Object.keys(social).length ? social : null, statsConfig: Object.keys(stats).length ? stats : null,
        admissionBanner: v.admissionBanner?.title ? v.admissionBanner : null, defaultSeo: Object.values(v.defaultSeo ?? {}).some(Boolean) ? v.defaultSeo : null,
      };
      await api.put('/website/settings', body);
      toast.success('Website settings saved'); qc.invalidateQueries({ queryKey: ['website-settings'] });
    } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <RequirePerm perm="website:read">
      <PageHeader title="Branding & settings" description="Name, logo, colours, fonts, contact details and homepage options for the public website." crumbs={[{ label: 'Website' }, { label: 'Branding & settings' }]}
        actions={<Can perm="website:update"><Button loading={saving} onClick={save}><Save /> Save</Button></Can>} />
      <QueryState q={q}>
        <fieldset disabled={!can('website:update')} className="grid gap-4 lg:grid-cols-2">
          <Card><CardHeader><CardTitle className="text-base">Identity</CardTitle></CardHeader><CardContent className="grid gap-3">
            {text('siteName', 'Site name')}{text('siteNameUr', 'Site name (Urdu)', { rtl: true })}{text('tagline', 'Tagline')}{text('taglineUr', 'Tagline (Urdu)', { rtl: true })}
            <Field label="Logo"><ImageField value={v.logoUrl} onChange={(x) => set('logoUrl', x)} /></Field>
            <Field label="Favicon"><ImageField value={v.faviconUrl} onChange={(x) => set('faviconUrl', x)} /></Field>
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Colours & fonts</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
            {color('primaryColor', 'Primary')}{color('accentColor', 'Accent')}{color('secondaryColor', 'Secondary')}
            <Field label="Heading font"><NativeSelect value={v.fontHeading ?? ''} onChange={(e) => set('fontHeading', e.target.value)}>{['Playfair Display', 'Merriweather', 'Poppins', 'Inter', 'Lora'].map((f) => <option key={f}>{f}</option>)}</NativeSelect></Field>
            <Field label="Body font"><NativeSelect value={v.fontBody ?? ''} onChange={(e) => set('fontBody', e.target.value)}>{['Inter', 'Poppins', 'Open Sans', 'Lato', 'Source Sans 3'].map((f) => <option key={f}>{f}</option>)}</NativeSelect></Field>
            <div className="col-span-full flex items-center gap-3 rounded-lg p-4 text-white" style={{ background: v.primaryColor }}><span style={{ fontFamily: v.fontHeading }} className="text-lg font-bold">{v.siteName}</span><span className="ms-auto rounded px-3 py-1 text-sm font-semibold" style={{ background: v.accentColor, color: v.primaryColor }}>Apply now</span></div>
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Contact</CardTitle></CardHeader><CardContent className="grid gap-3 sm:grid-cols-2">
            {text('phone', 'Phone')}{text('whatsapp', 'WhatsApp number', { hint: 'International format without +, e.g. 923001234567' })}{text('email', 'Email')}
            <div className="col-span-full grid gap-3">{text('address', 'Address', { area: true })}{text('addressUr', 'Address (Urdu)', { area: true, rtl: true })}{text('mapEmbedUrl', 'Google Maps embed URL', { hint: 'Google Maps → Share → Embed a map → copy the src="…" link' })}</div>
            {text('latitude', 'Latitude')}{text('longitude', 'Longitude')}
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Social links & footer</CardTitle></CardHeader><CardContent className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">{SOCIAL.map((s) => <Field key={s} label={s === 'x' ? 'X (Twitter)' : s[0].toUpperCase() + s.slice(1)}><Input placeholder="https://…" value={v.socialLinks?.[s] ?? ''} onChange={(e) => set('socialLinks', { ...v.socialLinks, [s]: e.target.value })} /></Field>)}</div>
            {text('footerText', 'Footer text', { area: true })}{text('footerTextUr', 'Footer text (Urdu)', { area: true, rtl: true })}
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Homepage statistics</CardTitle></CardHeader><CardContent className="space-y-2">
            <p className="text-xs text-muted-foreground">Automatic figures are counted from the database. Use manual for figures the system cannot count (e.g. years of excellence).</p>
            {[...new Set([...Object.keys(AUTO_STATS), ...Object.keys(stats)])].map((key) => {
              const c = stats[key] ?? { mode: 'auto' }; const auto = key in AUTO_STATS;
              return (
                <div key={key} className="flex flex-wrap items-center gap-2 rounded border p-2">
                  <span className="w-24 text-sm font-medium">{AUTO_STATS[key] ?? key}</span>
                  <NativeSelect className="w-28" value={c.mode} onChange={(e) => setStat(key, { mode: e.target.value })} aria-label="Mode">{auto && <option value="auto">automatic</option>}<option value="manual">manual</option><option value="hidden">hidden</option></NativeSelect>
                  {c.mode === 'manual' && <Input className="w-24" type="number" min={0} aria-label="Value" value={c.value ?? ''} onChange={(e) => setStat(key, { value: e.target.value === '' ? undefined : Number(e.target.value) })} />}
                  {c.mode !== 'hidden' && <Input className="w-44" placeholder="Label" aria-label="Label" value={c.label ?? ''} onChange={(e) => setStat(key, { label: e.target.value || undefined })} />}
                  {!auto && <Button size="icon" variant="ghost" onClick={() => setStat(key, null)} aria-label="Remove"><Trash2 className="h-4 w-4 text-destructive" /></Button>}
                </div>
              );
            })}
            <Button size="sm" variant="outline" onClick={() => { const key = prompt('Short key for the new figure (letters only), e.g. years'); if (key && /^[a-zA-Z]{2,20}$/.test(key)) setStat(key, { mode: 'manual', value: 0, label: key }); }}><Plus /> Add manual figure</Button>
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="text-base">Admissions & SEO</CardTitle></CardHeader><CardContent className="grid gap-3">
            <label className="flex items-center gap-2 text-sm"><Switch checked={!!v.admissionBanner?.enabled} onCheckedChange={(x) => set('admissionBanner', { ...v.admissionBanner, enabled: x })} /> Show "admissions open" banner</label>
            <Field label="Banner title"><Input value={v.admissionBanner?.title ?? ''} onChange={(e) => set('admissionBanner', { ...v.admissionBanner, title: e.target.value })} /></Field>
            <Field label="Banner title (Urdu)"><Input dir="rtl" value={v.admissionBanner?.titleUr ?? ''} onChange={(e) => set('admissionBanner', { ...v.admissionBanner, titleUr: e.target.value })} /></Field>
            <Field label="Banner subtitle"><Input value={v.admissionBanner?.subtitle ?? ''} onChange={(e) => set('admissionBanner', { ...v.admissionBanner, subtitle: e.target.value })} /></Field>
            <Field label="Button label"><Input value={v.admissionBanner?.ctaLabel ?? ''} onChange={(e) => set('admissionBanner', { ...v.admissionBanner, ctaLabel: e.target.value })} /></Field>
            <Field label="Prospectus (PDF)"><ImageField value={v.prospectusUrl} onChange={(x) => set('prospectusUrl', x)} placeholder="Choose the PDF from the library" /></Field>
            <Field label="Default SEO title"><Input maxLength={70} value={v.defaultSeo?.title ?? ''} onChange={(e) => set('defaultSeo', { ...v.defaultSeo, title: e.target.value })} /></Field>
            <Field label="Default SEO description"><Textarea maxLength={170} value={v.defaultSeo?.description ?? ''} onChange={(e) => set('defaultSeo', { ...v.defaultSeo, description: e.target.value })} /></Field>
          </CardContent></Card>
        </fieldset>
      </QueryState>
    </RequirePerm>
  );
}
