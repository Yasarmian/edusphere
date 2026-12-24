import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { api, ApiError, getLocale, getSite, tr } from '@/lib/api';
import { PageHero, Sections, type HomeData, type Section } from '@/components/site';

interface Page { id: string; slug: string; title: string; titleUr: string | null; seoTitle: string | null; seoDescription: string | null; ogImage: string | null; sections: Section[]; isPreview: boolean }
type Props = { params: Promise<{ slug: string[] }>; searchParams: Promise<{ preview?: string }> };

async function load(slug: string[], preview?: string) {
  const path = slug.join('~');
  try {
    return await api<Page>(`/public/pages/${encodeURIComponent(path)}${preview ? `?preview=${encodeURIComponent(preview)}` : ''}`, preview ? { noStore: true } : undefined);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const p = await load((await params).slug, (await searchParams).preview);
  if (!p) return {};
  return { title: p.seoTitle ?? p.title, description: p.seoDescription ?? undefined, openGraph: p.ogImage ? { images: [p.ogImage] } : undefined, robots: p.isPreview ? { index: false } : undefined };
}

export default async function CmsPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const page = await load(slug, (await searchParams).preview);
  if (!page) notFound();
  const [locale, site] = await Promise.all([getLocale(), getSite()]);
  const needsFacilities = page.sections.some((s) => s.type === 'facilities');
  const data: Partial<HomeData> = needsFacilities ? { facilities: await api<HomeData['facilities']>('/public/facilities') } : {};
  return (
    <>
      {page.isPreview && <div className="bg-warning px-4 py-2 text-center text-sm font-semibold text-white">Preview — this page is not published yet</div>}
      <PageHero title={tr(page, 'title', locale)} crumbs={[{ label: 'Home', href: '/' }, { label: tr(page, 'title', locale) }]} />
      {page.sections.length ? <Sections sections={page.sections} data={data} locale={locale} site={site} /> : <div className="container py-20 text-center text-muted-foreground">Content for this page will be published soon.</div>}
    </>
  );
}
