import Link from 'next/link';
import { apiPaged, getLocale } from '@/lib/api';
import { EventCard, PageHero } from '@/components/site';
import { t } from '@/lib/i18n';

export const metadata = { title: 'Events' };
export default async function EventsPage({ searchParams }: { searchParams: Promise<{ when?: string }> }) {
  const when = (await searchParams).when === 'past' ? 'past' : 'upcoming';
  const [res, locale] = await Promise.all([apiPaged<Parameters<typeof EventCard>[0]['e']>(`/public/events?when=${when}&pageSize=30`), getLocale()]);
  return (
    <>
      <PageHero title="Events" crumbs={[{ label: 'Home', href: '/' }, { label: 'Events' }]} />
      <div className="container section">
        <div className="mb-8 flex gap-2">{(['upcoming', 'past'] as const).map((w) => <Link key={w} href={`/events?when=${w}`} className={`rounded-full px-4 py-1.5 text-sm ${w === when ? 'bg-[color:var(--brand-primary)] text-white' : 'border'}`}>{w === 'upcoming' ? 'Upcoming' : 'Past'}</Link>)}</div>
        {res.data.length ? <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">{res.data.map((e) => <EventCard key={e.slug} e={e} locale={locale} />)}</div> : <p className="text-muted-foreground">{t(locale).noItems}</p>}
      </div>
    </>
  );
}
