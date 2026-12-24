import { api, safe } from '@/lib/api';
import { PageHero, PersonCard } from '@/components/site';

export const metadata = { title: 'Management' };
export default async function Management() {
  const rows = await safe(api<Array<Parameters<typeof PersonCard>[0]['p'] & { id: string }>>('/public/management'), []);
  return (
    <>
      <PageHero title="Management" crumbs={[{ label: 'Home', href: '/' }, { label: 'About', href: '/about' }, { label: 'Management' }]} />
      <div className="container section grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{rows.map((p) => <PersonCard key={p.id} p={p} />)}{!rows.length && <p className="text-muted-foreground">Management profiles will be published soon.</p>}</div>
    </>
  );
}
