import { api, getLocale, getSite, safe } from '@/lib/api';
import { PageHero, Sections, type HomeData } from '@/components/site';

export const metadata = { title: 'Facilities' };
export default async function Facilities() {
  const [facilities, locale, site] = await Promise.all([safe(api<HomeData['facilities']>('/public/facilities'), []), getLocale(), getSite()]);
  return (
    <>
      <PageHero title="Facilities" crumbs={[{ label: 'Home', href: '/' }, { label: 'Facilities' }]} />
      <Sections sections={[{ id: 'f', type: 'facilities', content: {} }]} data={{ facilities }} locale={locale} site={site} />
    </>
  );
}
