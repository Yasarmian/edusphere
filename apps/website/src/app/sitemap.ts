import type { MetadataRoute } from 'next';
import { api, safe, SITE_URL } from '@/lib/api';

const STATIC = ['/', '/news', '/events', '/announcements', '/gallery', '/videos', '/faculty', '/management', '/departments', '/programs', '/classes', '/admissions/apply', '/admissions/status',
  '/fee-structure', '/scholarships', '/academic-calendar', '/examination-schedule', '/results', '/achievements', '/facilities', '/societies', '/careers', '/downloads', '/faqs', '/contact'];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const dynamicPaths = await safe(api<Array<{ path: string; lastModified: string }>>('/public/sitemap', { revalidate: 3600 }), []);
  const seen = new Set<string>();
  return [...dynamicPaths.map((p) => ({ url: `${SITE_URL}${p.path}`, lastModified: new Date(p.lastModified) })), ...STATIC.map((p) => ({ url: `${SITE_URL}${p}` }))]
    .filter((e) => (seen.has(e.url) ? false : (seen.add(e.url), true)));
}
