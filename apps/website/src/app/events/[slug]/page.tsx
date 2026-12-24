import { notFound } from 'next/navigation';
import { CalendarDays, MapPin } from 'lucide-react';
import { api, fmtDate, getLocale, safe, tr } from '@/lib/api';
import { Html, PageHero } from '@/components/site';

interface E { title: string; titleUr: string | null; description: string | null; startsAt: string; endsAt: string | null; venue: string | null; coverUrl: string | null }
export default async function EventPage({ params }: { params: Promise<{ slug: string }> }) {
  const [e, locale] = await Promise.all([safe(api<E>(`/public/events/${encodeURIComponent((await params).slug)}`), null), getLocale()]);
  if (!e) notFound();
  return (
    <>
      <PageHero title={tr(e, 'title', locale)} crumbs={[{ label: 'Home', href: '/' }, { label: 'Events', href: '/events' }]} />
      <div className="container section grid max-w-5xl gap-10 md:grid-cols-[1fr_280px]">
        <div>{e.coverUrl && <img src={e.coverUrl} alt="" className="mb-6 aspect-video w-full rounded-2xl object-cover" />}<Html html={e.description} /></div>
        <aside className="h-fit space-y-3 rounded-xl border p-5 text-sm">
          <p className="flex gap-2"><CalendarDays className="h-4 w-4 text-[color:var(--brand-accent)]" />{fmtDate(e.startsAt, locale, { dateStyle: 'full', timeStyle: 'short' })}</p>
          {e.venue && <p className="flex gap-2"><MapPin className="h-4 w-4 text-[color:var(--brand-accent)]" />{e.venue}</p>}
        </aside>
      </div>
    </>
  );
}
