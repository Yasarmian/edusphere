import { Award } from 'lucide-react';
import { api, pkr, safe } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Scholarships' };
type S = { name: string; description: string | null; type: 'PERCENTAGE' | 'FIXED'; value: string; criteria: string | null };
export default async function Scholarships() {
  const rows = await safe(api<S[]>('/public/scholarships'), []);
  return (
    <>
      <PageHero title="Scholarships & Concessions" crumbs={[{ label: 'Home', href: '/' }, { label: 'Admissions', href: '/admissions' }, { label: 'Scholarships' }]} />
      <div className="container section grid gap-6 md:grid-cols-2 lg:grid-cols-3">
        {rows.map((s) => (
          <div key={s.name} className="rounded-xl border p-6">
            <Award className="h-8 w-8 text-[color:var(--brand-accent)]" />
            <h2 className="mt-3 text-lg font-semibold">{s.name}</h2>
            <p className="text-2xl font-bold text-[color:var(--brand-primary)] dark:text-white">{s.type === 'PERCENTAGE' ? `${Number(s.value)}% off` : `${pkr(s.value)} off`}</p>
            {s.description && <p className="mt-2 text-sm text-muted-foreground">{s.description}</p>}
            {s.criteria && <p className="mt-3 rounded-md bg-secondary p-3 text-sm"><b>Eligibility:</b> {s.criteria}</p>}
          </div>
        ))}
        {!rows.length && <p className="text-muted-foreground">No scholarships are listed at the moment.</p>}
      </div>
    </>
  );
}
