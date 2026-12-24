import { notFound } from 'next/navigation';
import { api, getLocale, safe, tr } from '@/lib/api';
import { PageHero } from '@/components/site';
import { Lightbox } from '@/components/lightbox';

type G = { title: string; titleUr: string | null; images: Array<{ id: string; imageUrl: string | null; videoUrl: string | null; caption: string | null }> };
export default async function Album({ params }: { params: Promise<{ slug: string }> }) {
  const [g, locale] = await Promise.all([safe(api<G>(`/public/galleries/${encodeURIComponent((await params).slug)}`), null), getLocale()]);
  if (!g) notFound();
  return (
    <>
      <PageHero title={tr(g, 'title', locale)} crumbs={[{ label: 'Home', href: '/' }, { label: 'Gallery', href: '/gallery' }]} />
      <div className="container section"><Lightbox images={g.images.filter((i) => i.imageUrl).map((i) => ({ id: i.id, src: i.imageUrl!, caption: i.caption }))} /></div>
    </>
  );
}
