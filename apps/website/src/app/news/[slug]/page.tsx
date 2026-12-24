import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { api, fmtDate, getLocale, safe, tr } from '@/lib/api';
import { Html, PageHero } from '@/components/site';

interface N { slug: string; title: string; titleUr: string | null; excerpt: string | null; body: string; bodyUr: string | null; coverUrl: string | null; publishAt: string | null }
const load = (slug: string) => safe(api<N>(`/public/news/${encodeURIComponent(slug)}`), null);

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const n = await load((await params).slug);
  return n ? { title: n.title, description: n.excerpt ?? undefined, openGraph: { type: 'article', images: n.coverUrl ? [n.coverUrl] : undefined, publishedTime: n.publishAt ?? undefined } } : {};
}

export default async function Article({ params }: { params: Promise<{ slug: string }> }) {
  const [n, locale] = await Promise.all([load((await params).slug), getLocale()]);
  if (!n) notFound();
  return (
    <>
      <PageHero title={tr(n, 'title', locale)} subtitle={n.publishAt ? fmtDate(n.publishAt, locale, { dateStyle: 'full' }) : null} crumbs={[{ label: 'Home', href: '/' }, { label: 'News', href: '/news' }]} />
      <article className="container section max-w-3xl">
        {n.coverUrl && <img src={n.coverUrl} alt="" className="mb-8 aspect-video w-full rounded-2xl object-cover" />}
        <Html html={locale === 'ur' && n.bodyUr ? n.bodyUr : n.body} />
      </article>
    </>
  );
}
