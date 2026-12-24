import { Trophy } from 'lucide-react';
import { api, fmtDate, getLocale, safe, tr } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Achievements' };
type A = { id: string; title: string; titleUr: string | null; description: string | null; imageUrl: string | null; achievedOn: string | null };
export default async function Achievements() {
  const [rows, locale] = await Promise.all([safe(api<A[]>('/public/achievements'), []), getLocale()]);
  return (
    <>
      <PageHero title="Achievements" crumbs={[{ label: 'Home', href: '/' }, { label: 'Achievements' }]} />
      <div className="container section grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((a) => (
          <article key={a.id} className="card-hover overflow-hidden rounded-xl border bg-card">
            {a.imageUrl && <img src={a.imageUrl} alt="" className="aspect-video w-full object-cover" loading="lazy" />}
            <div className="space-y-2 p-5"><Trophy className="h-5 w-5 text-[color:var(--brand-accent)]" /><h2 className="font-semibold">{tr(a, 'title', locale)}</h2>
              {a.achievedOn && <p className="text-xs text-muted-foreground">{fmtDate(a.achievedOn, locale)}</p>}<p className="text-sm text-muted-foreground">{a.description}</p></div>
          </article>
        ))}
      </div>
    </>
  );
}
