import 'server-only';
import { cookies } from 'next/headers';
import { cache } from 'react';

const API = process.env.INTERNAL_API_URL || 'http://localhost:4000/api/v1';
/** Content changes in the CMS appear within this many seconds without a redeploy. */
export const REVALIDATE = Number(process.env.WEBSITE_REVALIDATE_SECONDS ?? 15);

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T>(path: string, init?: { revalidate?: number | false; noStore?: boolean }): Promise<T> {
  const res = await fetch(`${API}${path}`, init?.noStore ? { cache: 'no-store' } : { next: { revalidate: init?.revalidate ?? REVALIDATE } });
  if (!res.ok) throw new ApiError(res.status, `API ${res.status} for ${path}`);
  const json = (await res.json()) as { data: T };
  return json.data;
}

export async function apiPaged<T>(path: string) {
  const res = await fetch(`${API}${path}`, { next: { revalidate: REVALIDATE } });
  if (!res.ok) throw new ApiError(res.status, `API ${res.status} for ${path}`);
  return (await res.json()) as { data: T[]; meta: { page: number; totalPages: number; total: number } };
}

export async function safe<T>(p: Promise<T>, fallback: T): Promise<T> {
  try {
    return await p;
  } catch {
    return fallback;
  }
}

export type Locale = 'en' | 'ur';
export async function getLocale(): Promise<Locale> {
  const c = (await cookies()).get('lang')?.value;
  return c === 'ur' ? 'ur' : 'en';
}

/** Picks the Urdu variant of a field when the visitor selected Urdu and it exists. */
export function tr(o: object | null | undefined, field: string, locale: Locale): string {
  const obj = o as Record<string, unknown> | null | undefined;
  if (!obj) return '';
  const ur = obj[`${field}Ur`];
  return (locale === 'ur' && typeof ur === 'string' && ur) ? ur : String(obj[field] ?? '');
}

export interface MenuItem { id: string; label: string; labelUr: string | null; url: string; openInNew: boolean; children: MenuItem[] }
export interface SiteData {
  institution: { name: string; nameUr: string | null; shortName: string; phone: string | null; email: string | null; address: string | null };
  settings: {
    siteName: string; siteNameUr: string | null; tagline: string | null; taglineUr: string | null; logoUrl: string | null; faviconUrl: string | null;
    primaryColor: string; secondaryColor: string; accentColor: string; fontHeading: string; fontBody: string; phone: string | null; email: string | null;
    address: string | null; addressUr: string | null; whatsapp: string | null; mapEmbedUrl: string | null; socialLinks: Record<string, string> | null;
    footerText: string | null; footerTextUr: string | null; prospectusUrl: string | null; defaultSeo: { title?: string; description?: string; ogImage?: string } | null;
  } | null;
  menus: { HEADER?: MenuItem[]; FOOTER?: MenuItem[]; TOPBAR?: MenuItem[] };
  ticker: Array<{ id: string; title: string; titleUr: string | null; link: string | null; isEmergency: boolean }>;
  campuses: Array<{ id: string; name: string; address: string | null; city: string | null; phone: string | null; email: string | null }>;
}

export const getSite = cache(() => api<SiteData>('/public/site'));

export const DASHBOARD_URL = process.env.NEXT_PUBLIC_DASHBOARD_URL || 'http://localhost:3001';
export const SITE_URL = process.env.NEXT_PUBLIC_WEBSITE_URL || 'http://localhost:3000';

export function fmtDate(d: string | Date, locale: Locale = 'en', opts: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) {
  return new Intl.DateTimeFormat(locale === 'ur' ? 'ur-PK' : 'en-PK', { timeZone: 'Asia/Karachi', ...opts }).format(new Date(d));
}

export function pkr(v: string | number) {
  return `Rs. ${Number(v).toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
}
