import { api, fmtDate, getLocale, safe, tr } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Academic Calendar' };
type Cal = { session: { name: string } | null; events: Array<{ id: string; title: string; titleUr: string | null; category: string; startDate: string; endDate: string }>; holidays: Array<{ id: string; name: string; startDate: string; endDate: string }> };
export default async function Calendar() {
  const [cal, locale] = await Promise.all([safe(api<Cal>('/public/calendar'), { session: null, events: [], holidays: [] }), getLocale()]);
  const rows = [
    ...cal.events.map((e) => ({ id: e.id, title: tr(e, 'title', locale), kind: e.category, start: e.startDate, end: e.endDate })),
    ...cal.holidays.map((h) => ({ id: h.id, title: h.name, kind: 'HOLIDAY', start: h.startDate, end: h.endDate })),
  ].sort((a, b) => a.start.localeCompare(b.start));
  const byMonth = new Map<string, typeof rows>();
  for (const r of rows) { const k = fmtDate(r.start, locale, { month: 'long', year: 'numeric' }); byMonth.set(k, [...(byMonth.get(k) ?? []), r]); }
  const range = (a: string, b: string) => (a === b ? fmtDate(a, locale) : `${fmtDate(a, locale)} – ${fmtDate(b, locale)}`);
  return (
    <>
      <PageHero title="Academic Calendar" subtitle={cal.session ? `Session ${cal.session.name}` : null} crumbs={[{ label: 'Home', href: '/' }, { label: 'Academic Calendar' }]} />
      <div className="container section max-w-4xl space-y-10">
        {[...byMonth].map(([m, items]) => (
          <section key={m}><h2 className="mb-3 text-xl font-semibold text-[color:var(--brand-primary)] dark:text-white">{m}</h2>
            <ul className="divide-y rounded-xl border">{items.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                <span className="font-medium">{i.title}</span>
                <span className="flex items-center gap-3 text-sm text-muted-foreground"><span className={`rounded-full px-2 py-0.5 text-xs ${i.kind === 'HOLIDAY' ? 'bg-destructive/10 text-destructive' : i.kind === 'EXAM' ? 'bg-warning/15 text-warning' : 'bg-secondary'}`}>{i.kind.toLowerCase()}</span>{range(i.start, i.end)}</span>
              </li>
            ))}</ul></section>
        ))}
        {!rows.length && <p className="text-muted-foreground">The calendar for this session will be published soon.</p>}
      </div>
    </>
  );
}
