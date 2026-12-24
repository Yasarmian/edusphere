import type { Metadata, Viewport } from 'next';
import './globals.css';
import { getLocale, getSite, safe, SITE_URL, DASHBOARD_URL, type SiteData } from '@/lib/api';
import { t } from '@/lib/i18n';
import { SiteFooter, Ticker, TopBar } from '@/components/site';
import { FloatingActions, SiteHeader } from '@/components/client-exports';

const FALLBACK: SiteData = { institution: { name: 'EduSphere', nameUr: null, shortName: 'ES', phone: null, email: null, address: null }, settings: null, menus: {}, ticker: [], campuses: [] };

export async function generateMetadata(): Promise<Metadata> {
  const site = await safe(getSite(), FALLBACK);
  const name = site.settings?.siteName ?? site.institution.name;
  const seo = site.settings?.defaultSeo;
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: seo?.title ?? name, template: `%s | ${name}` },
    description: seo?.description ?? site.settings?.tagline ?? `${name} – school and college`,
    icons: site.settings?.faviconUrl ? [{ url: site.settings.faviconUrl }] : undefined,
    openGraph: { siteName: name, type: 'website', images: seo?.ogImage ? [seo.ogImage] : site.settings?.logoUrl ? [site.settings.logoUrl] : undefined },
  };
}

export const viewport: Viewport = { themeColor: '#0b2545', width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [site, locale] = await Promise.all([safe(getSite(), FALLBACK), getLocale()]);
  const s = site.settings;
  const d = t(locale);
  const fonts = [s?.fontHeading ?? 'Playfair Display', s?.fontBody ?? 'Inter'].map((f) => `family=${f.replace(/ /g, '+')}:wght@400;500;600;700`).join('&');
  const style = {
    '--brand-primary': s?.primaryColor ?? '#0b2545', '--brand-accent': s?.accentColor ?? '#c9a227',
    '--font-heading': `'${s?.fontHeading ?? 'Playfair Display'}'`, '--font-body': `'${s?.fontBody ?? 'Inter'}'`,
  } as React.CSSProperties;
  const name = locale === 'ur' && s?.siteNameUr ? s.siteNameUr : s?.siteName ?? site.institution.name;
  return (
    <html lang={locale} dir={locale === 'ur' ? 'rtl' : 'ltr'} style={style}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={`https://fonts.googleapis.com/css2?${fonts}${locale === 'ur' ? '&family=Noto+Nastaliq+Urdu:wght@400;600' : ''}&display=swap`} />
      </head>
      <body className="min-h-screen font-sans">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
        <TopBar site={site} locale={locale} />
        <SiteHeader menu={site.menus.HEADER ?? []} locale={locale} siteName={name} tagline={locale === 'ur' && s?.taglineUr ? s.taglineUr : s?.tagline} logoUrl={s?.logoUrl} applyLabel={d.applyOnline}
          portals={[{ label: d.studentLogin, href: `${DASHBOARD_URL}/login?portal=student` }, { label: d.parentLogin, href: `${DASHBOARD_URL}/login?portal=parent` }, { label: d.staffLogin, href: `${DASHBOARD_URL}/login?portal=staff` }]} />
        <Ticker items={site.ticker} locale={locale} />
        <main id="main">{children}</main>
        <SiteFooter site={site} locale={locale} />
        <FloatingActions whatsapp={s?.whatsapp} backLabel={d.backToTop} />
      </body>
    </html>
  );
}
