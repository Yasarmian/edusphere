import { Briefcase } from 'lucide-react';
import { api, fmtDate, safe } from '@/lib/api';
import { Html, PageHero } from '@/components/site';

export const metadata = { title: 'Careers' };
type C = { id: string; title: string; department: string | null; description: string; closingDate: string | null };
export default async function Careers() {
  const rows = await safe(api<C[]>('/public/careers'), []);
  return (
    <>
      <PageHero title="Careers" subtitle="Join our team of educators and professionals" crumbs={[{ label: 'Home', href: '/' }, { label: 'Careers' }]} />
      <div className="container section max-w-4xl space-y-4">
        {rows.map((c) => (
          <details key={c.id} className="rounded-xl border p-5 open:shadow-md">
            <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2"><span className="flex items-center gap-3 font-semibold"><Briefcase className="h-5 w-5 text-[color:var(--brand-accent)]" />{c.title}</span>
              <span className="text-sm text-muted-foreground">{c.department}{c.closingDate && ` · Apply by ${fmtDate(c.closingDate)}`}</span></summary>
            <Html html={c.description} className="mt-4" />
          </details>
        ))}
        {!rows.length && <p className="text-center text-muted-foreground">There are no open positions right now. Please check back later.</p>}
      </div>
    </>
  );
}
