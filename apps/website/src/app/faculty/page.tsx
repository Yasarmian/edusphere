import { api, getLocale, safe } from '@/lib/api';
import { PageHero, PersonCard } from '@/components/site';
import { t } from '@/lib/i18n';

export const metadata = { title: 'Faculty' };
type P = Parameters<typeof PersonCard>[0]['p'] & { id: string; department: { id: string; name: string } | null };
export default async function Faculty() {
  const [rows, locale] = await Promise.all([safe(api<P[]>('/public/faculty'), []), getLocale()]);
  const groups = new Map<string, P[]>();
  for (const r of rows) { const k = r.department?.name ?? 'General'; groups.set(k, [...(groups.get(k) ?? []), r]); }
  return (
    <>
      <PageHero title={t(locale).faculty} crumbs={[{ label: 'Home', href: '/' }, { label: 'Faculty' }]} />
      <div className="container section space-y-14">
        {[...groups].map(([dept, people]) => (
          <section key={dept}><h2 className="mb-6 border-s-4 border-[color:var(--brand-accent)] ps-3 text-2xl font-semibold">{dept}</h2>
            <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{people.map((p) => <PersonCard key={p.id} p={p} />)}</div></section>
        ))}
        {!rows.length && <p className="text-muted-foreground">{t(locale).noItems}</p>}
      </div>
    </>
  );
}
