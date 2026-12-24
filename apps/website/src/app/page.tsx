import { api, getLocale, getSite, safe } from '@/lib/api';
import { Sections, type HomeData, type Section } from '@/components/site';
import { HeroSlider } from '@/components/client-exports';

interface Home extends HomeData { sliders: Array<{ id: string; title: string; titleUr: string | null; subtitle: string | null; subtitleUr: string | null; imageUrl: string; ctaLabel: string | null; ctaUrl: string | null }>; sections: Section[] }

export default async function HomePage() {
  const [home, site, locale] = await Promise.all([safe(api<Home>('/public/home'), null), getSite(), getLocale()]);
  if (!home) return <div className="container py-24 text-center"><h1 className="text-2xl font-bold">Website is starting up</h1><p className="text-muted-foreground">The content service is not reachable right now. Please try again shortly.</p></div>;
  const slides = home.sliders.map((s) => ({ ...s, title: locale === 'ur' && s.titleUr ? s.titleUr : s.title, subtitle: locale === 'ur' && s.subtitleUr ? s.subtitleUr : s.subtitle }));
  return (
    <>
      <HeroSlider slides={slides} />
      <Sections sections={home.sections} data={home} locale={locale} site={site} />
    </>
  );
}
