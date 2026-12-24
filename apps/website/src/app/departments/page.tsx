import { Building2 } from 'lucide-react';
import { api, getLocale, safe, tr } from '@/lib/api';
import { PageHero } from '@/components/site';
import { Badge, Card, CardContent } from '@edusphere/ui';

export const metadata = { title: 'Departments' };
type D = { id: string; code: string; name: string; nameUr: string | null; description: string | null; programs: Array<{ code: string; name: string }> };
export default async function Departments() {
  const [rows, locale] = await Promise.all([safe(api<D[]>('/public/departments'), []), getLocale()]);
  return (
    <>
      <PageHero title="Departments" crumbs={[{ label: 'Home', href: '/' }, { label: 'Departments' }]} />
      <div className="container section grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {rows.map((d) => (
          <Card key={d.id} className="card-hover"><CardContent className="space-y-3 p-6">
            <Building2 className="h-8 w-8 text-[color:var(--brand-accent)]" /><h2 className="text-xl font-semibold">{tr(d, 'name', locale)}</h2>
            {d.description && <p className="text-sm text-muted-foreground">{d.description}</p>}
            <div className="flex flex-wrap gap-1.5">{d.programs.map((p) => <Badge key={p.code} variant="secondary">{p.name}</Badge>)}</div>
          </CardContent></Card>
        ))}
      </div>
    </>
  );
}
