import { FileDown } from 'lucide-react';
import { api, getLocale, safe, tr } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Downloads' };
type D = { id: string; title: string; titleUr: string | null; category: string; fileUrl: string };
export default async function Downloads() {
  const [rows, locale] = await Promise.all([safe(api<D[]>('/public/downloads'), []), getLocale()]);
  const cats = [...new Set(rows.map((r) => r.category))];
  return (
    <>
      <PageHero title="Downloads" crumbs={[{ label: 'Home', href: '/' }, { label: 'Downloads' }]} />
      <div className="container section max-w-4xl space-y-8">
        {cats.map((c) => (
          <section key={c}><h2 className="mb-3 text-lg font-semibold">{c}</h2>
            <ul className="divide-y rounded-xl border">{rows.filter((r) => r.category === c).map((r) => (
              <li key={r.id}><a href={r.fileUrl} target="_blank" rel="noopener" className="flex items-center justify-between px-5 py-3 hover:bg-secondary"><span>{tr(r, 'title', locale)}</span><FileDown className="h-5 w-5 text-[color:var(--brand-accent)]" /></a></li>
            ))}</ul></section>
        ))}
        {!rows.length && <p className="text-muted-foreground">No downloads available.</p>}
      </div>
    </>
  );
}
