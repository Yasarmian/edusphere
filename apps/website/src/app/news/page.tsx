import Link from 'next/link';
import { apiPaged, getLocale } from '@/lib/api';
import { NewsCard, PageHero } from '@/components/site';
import { t } from '@/lib/i18n';

export const metadata = { title: 'News' };
export default async function NewsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const page = Number((await searchParams).page ?? 1) || 1;
  const [res, locale] = await Promise.all([apiPaged<Parameters<typeof NewsCard>[0]['n']>(`/public/news?page=${page}&pageSize=9`), getLocale()]);
  return (
    <>
      <PageHero title={t(locale).latestNews} crumbs={[{ label: 'Home', href: '/' }, { label: 'News' }]} />
      <div className="container section">
        {res.data.length ? <div className="grid gap-6 md:grid-cols-3">{res.data.map((n) => <NewsCard key={n.slug} n={n} locale={locale} />)}</div> : <p className="text-center text-muted-foreground">{t(locale).noItems}</p>}
        <div className="mt-10 flex justify-center gap-3">
          {page > 1 && <Link className="rounded-md border px-4 py-2" href={`/news?page=${page - 1}`}>← Newer</Link>}
          {page < res.meta.totalPages && <Link className="rounded-md border px-4 py-2" href={`/news?page=${page + 1}`}>Older →</Link>}
        </div>
      </div>
    </>
  );
}
