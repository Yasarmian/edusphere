import Link from 'next/link';
import { Images } from 'lucide-react';
import { apiPaged, fmtDate, getLocale, tr } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Photo Gallery' };
type G = { id: string; slug: string; title: string; titleUr: string | null; coverUrl: string | null; eventDate: string | null; _count: { images: number } };
export default async function GalleryPage() {
  const [res, locale] = await Promise.all([apiPaged<G>('/public/galleries?type=PHOTO&pageSize=48'), getLocale()]);
  return (
    <>
      <PageHero title="Photo Gallery" crumbs={[{ label: 'Home', href: '/' }, { label: 'Gallery' }]} />
      <div className="container section grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {res.data.map((g) => (
          <Link key={g.id} href={`/gallery/${g.slug}`} className="group relative block overflow-hidden rounded-2xl">
            {g.coverUrl ? <img src={g.coverUrl} alt="" className="aspect-[4/3] w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" /> : <div className="aspect-[4/3] bg-muted" />}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 p-4 text-white">
              <p className="font-semibold">{tr(g, 'title', locale)}</p>
              <p className="flex items-center gap-2 text-xs text-white/80"><Images className="h-3.5 w-3.5" />{g._count.images} photos{g.eventDate && ` · ${fmtDate(g.eventDate, locale)}`}</p>
            </div>
          </Link>
        ))}
        {!res.data.length && <p className="text-muted-foreground">No albums published yet.</p>}
      </div>
    </>
  );
}
