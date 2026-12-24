import { api, getLocale, safe, tr } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Classes' };
type C = { id: string; name: string; nameUr: string | null; program: { name: string; level: string } | null };
export default async function Classes() {
  const [rows, locale] = await Promise.all([safe(api<C[]>('/public/classes'), []), getLocale()]);
  const groups = new Map<string, C[]>();
  for (const c of rows) { const k = c.program?.name ?? 'Other'; groups.set(k, [...(groups.get(k) ?? []), c]); }
  return (
    <>
      <PageHero title="Classes" crumbs={[{ label: 'Home', href: '/' }, { label: 'Classes' }]} />
      <div className="container section grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {[...groups].map(([prog, cls]) => (
          <div key={prog} className="rounded-xl border p-6"><h2 className="mb-3 text-lg font-semibold">{prog}</h2>
            <ul className="grid grid-cols-2 gap-2">{cls.map((c) => <li key={c.id} className="rounded-md bg-secondary px-3 py-2 text-sm">{tr(c, 'name', locale)}</li>)}</ul></div>
        ))}
      </div>
    </>
  );
}
