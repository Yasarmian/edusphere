import { Users } from 'lucide-react';
import { api, safe } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Student Societies' };
export default async function Societies() {
  const rows = await safe(api<Array<{ id: string; name: string; description: string | null; imageUrl: string | null }>>('/public/societies'), []);
  return (
    <>
      <PageHero title="Student Societies" crumbs={[{ label: 'Home', href: '/' }, { label: 'Societies' }]} />
      <div className="container section grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((s) => <div key={s.id} className="card-hover overflow-hidden rounded-xl border bg-card">{s.imageUrl && <img src={s.imageUrl} alt="" className="aspect-video w-full object-cover" loading="lazy" />}<div className="p-5"><Users className="h-5 w-5 text-[color:var(--brand-accent)]" /><h2 className="mt-2 font-semibold">{s.name}</h2><p className="text-sm text-muted-foreground">{s.description}</p></div></div>)}
      </div>
    </>
  );
}
