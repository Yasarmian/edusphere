import { notFound } from 'next/navigation';
import { api, getLocale, safe, tr } from '@/lib/api';
import { Html, PageHero } from '@/components/site';

type F = { name: string; nameUr: string | null; description: string | null; descriptionUr: string | null; imageUrl: string | null };
export default async function Facility({ params }: { params: Promise<{ slug: string }> }) {
  const [f, locale] = await Promise.all([safe(api<F>(`/public/facilities/${encodeURIComponent((await params).slug)}`), null), getLocale()]);
  if (!f) notFound();
  return (
    <>
      <PageHero title={tr(f, 'name', locale)} crumbs={[{ label: 'Home', href: '/' }, { label: 'Facilities', href: '/facilities' }]} />
      <div className="container section grid max-w-6xl items-start gap-10 md:grid-cols-2">
        {f.imageUrl && <img src={f.imageUrl} alt="" className="w-full rounded-2xl shadow-lg" />}
        <Html html={locale === 'ur' && f.descriptionUr ? f.descriptionUr : f.description} />
      </div>
    </>
  );
}
