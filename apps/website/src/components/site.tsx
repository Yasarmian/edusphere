import Link from 'next/link';
import * as Icons from 'lucide-react';
import { CalendarDays, Clock, Facebook, Instagram, Linkedin, Mail, MapPin, Megaphone, Phone, Quote, Youtube } from 'lucide-react';
import { Button, Card, CardContent } from '@edusphere/ui';
import { fmtDate, type Locale, type SiteData, tr, DASHBOARD_URL } from '@/lib/api';
import { t } from '@/lib/i18n';
import { ContactForm, Counter, LangToggle, NewsletterForm, Reveal } from './client-exports';

export function Html({ html, className }: { html?: string | null; className?: string }) {
  // HTML is sanitised server-side by the API before it is stored.
  return html ? <div className={`prose-content ${className ?? ''}`} dangerouslySetInnerHTML={{ __html: html }} /> : null;
}

export function PageHero({ title, subtitle, crumbs }: { title: string; subtitle?: string | null; crumbs?: Array<{ label: string; href?: string }> }) {
  return (
    <section className="page-hero relative overflow-hidden text-white">
      <div className="absolute -end-24 -top-24 h-72 w-72 rounded-full bg-[color:var(--brand-accent)]/20 blur-3xl" />
      <div className="container relative py-14 md:py-20">
        {crumbs && <nav aria-label="Breadcrumb" className="mb-3 text-sm text-white/70">{crumbs.map((c, i) => <span key={i}>{i > 0 && ' / '}{c.href ? <Link href={c.href} className="hover:text-white">{c.label}</Link> : c.label}</span>)}</nav>}
        <h1 className="text-3xl font-bold md:text-5xl">{title}</h1>
        {subtitle && <p className="mt-3 max-w-2xl text-white/80">{subtitle}</p>}
        <span className="mt-5 block h-1 w-20 rounded-full bg-[color:var(--brand-accent)]" />
      </div>
    </section>
  );
}

export function SectionHeading({ kicker, title, center = true }: { kicker?: string; title: string; center?: boolean }) {
  return (
    <div className={center ? 'mb-10 text-center' : 'mb-8'}>
      {kicker && <span className="section-kicker">{kicker}</span>}
      <h2 className="section-title">{title}</h2>
      <div className={`gold-rule ${center ? 'mx-auto' : ''}`} />
    </div>
  );
}

export function Icon({ name, className }: { name?: string | null; className?: string }) {
  const C = (name && (Icons as unknown as Record<string, React.ComponentType<{ className?: string }>>)[name]) || Icons.Sparkles;
  return <C className={className} />;
}

export function TopBar({ site, locale }: { site: SiteData; locale: Locale }) {
  const s = site.settings;
  const d = t(locale);
  return (
    <div className="hidden bg-[color:var(--brand-primary)] text-xs text-white/85 md:block no-print">
      <div className="container flex h-9 items-center justify-between gap-4">
        <div className="flex items-center gap-5">
          {s?.phone && <a href={`tel:${s.phone}`} className="flex items-center gap-1.5 hover:text-white"><Phone className="h-3.5 w-3.5" />{s.phone}</a>}
          {s?.email && <a href={`mailto:${s.email}`} className="flex items-center gap-1.5 hover:text-white"><Mail className="h-3.5 w-3.5" />{s.email}</a>}
          {s?.address && <span className="hidden items-center gap-1.5 lg:flex"><MapPin className="h-3.5 w-3.5" />{locale === 'ur' && s.addressUr ? s.addressUr : s.address}</span>}
        </div>
        <div className="flex items-center gap-4">
          {(site.menus.TOPBAR ?? []).map((m) => <a key={m.id} href={m.url.startsWith('/login') ? `${DASHBOARD_URL}/login?portal=${m.url.split('/').pop()}` : m.url} className="hover:text-white">{locale === 'ur' && m.labelUr ? m.labelUr : m.label}</a>)}
          <LangToggle locale={locale} label={d.language} />
        </div>
      </div>
    </div>
  );
}

export function Ticker({ items, locale }: { items: SiteData['ticker']; locale: Locale }) {
  if (!items.length) return null;
  const row = items.map((i) => (
    <span key={i.id} className="mx-8 inline-flex items-center gap-2">
      <span className={`h-1.5 w-1.5 rounded-full ${i.isEmergency ? 'bg-red-400' : 'bg-[color:var(--brand-accent)]'}`} />
      {i.link ? <Link href={i.link} className="hover:underline">{tr(i, 'title', locale)}</Link> : tr(i, 'title', locale)}
    </span>
  ));
  return (
    <div className="flex items-center overflow-hidden border-b bg-secondary text-sm no-print" role="region" aria-label="Announcements">
      <span className="z-10 flex shrink-0 items-center gap-2 bg-[color:var(--brand-accent)] px-4 py-2 font-semibold text-[color:var(--brand-primary)]"><Megaphone className="h-4 w-4" /> News</span>
      <div className="relative flex-1 overflow-hidden whitespace-nowrap py-2" dir="ltr">
        <div className="inline-block animate-marquee hover:[animation-play-state:paused]">{row}{row}</div>
      </div>
    </div>
  );
}

const SOCIAL: Record<string, typeof Facebook> = { facebook: Facebook, instagram: Instagram, youtube: Youtube, linkedin: Linkedin };

export function SiteFooter({ site, locale }: { site: SiteData; locale: Locale }) {
  const s = site.settings;
  const d = t(locale);
  const header = site.menus.HEADER ?? [];
  return (
    <footer className="bg-[color:var(--brand-primary)] text-white/80">
      <div className="container grid gap-10 py-14 md:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            {s?.logoUrl && <img src={s.logoUrl} alt="" className="h-12 w-12 rounded-full bg-white/10 object-contain" />}
            <p className="font-heading text-lg font-bold text-white">{locale === 'ur' && s?.siteNameUr ? s.siteNameUr : s?.siteName ?? site.institution.name}</p>
          </div>
          <p className="text-sm">{locale === 'ur' && s?.footerTextUr ? s.footerTextUr : s?.footerText}</p>
          <div className="flex gap-3">{Object.entries(s?.socialLinks ?? {}).map(([k, url]) => { const C = SOCIAL[k] ?? Icons.Globe; return <a key={k} href={url} target="_blank" rel="noopener noreferrer" aria-label={k} className="rounded-full bg-white/10 p-2 hover:bg-[color:var(--brand-accent)] hover:text-[color:var(--brand-primary)]"><C className="h-4 w-4" /></a>; })}</div>
        </div>
        <div>
          <h3 className="mb-4 font-semibold text-white">{d.quickLinks}</h3>
          <ul className="space-y-2 text-sm">{[...header.slice(1, 6), ...(site.menus.FOOTER ?? [])].slice(0, 10).map((m) => <li key={m.id}><Link href={m.url} className="hover:text-[color:var(--brand-accent)]">{locale === 'ur' && m.labelUr ? m.labelUr : m.label}</Link></li>)}</ul>
        </div>
        <div>
          <h3 className="mb-4 font-semibold text-white">{d.contactUs}</h3>
          <ul className="space-y-3 text-sm">
            {site.campuses.map((c) => <li key={c.id} className="flex gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--brand-accent)]" /><span><b className="text-white">{c.name}</b><br />{c.address}{c.phone && <><br />{c.phone}</>}</span></li>)}
            {s?.email && <li className="flex gap-2"><Mail className="h-4 w-4 text-[color:var(--brand-accent)]" />{s.email}</li>}
          </ul>
        </div>
        <div>
          <h3 className="mb-4 font-semibold text-white">{d.newsletter}</h3>
          <p className="mb-3 text-sm">{d.newsletterText}</p>
          <NewsletterForm placeholder={d.email} button={d.subscribe} done={d.sent} />
          <div className="mt-5 flex flex-wrap gap-2 text-xs">
            {[['student', d.studentLogin], ['parent', d.parentLogin], ['staff', d.staffLogin]].map(([k, l]) => <a key={k} href={`${DASHBOARD_URL}/login?portal=${k}`} className="rounded-full border border-white/20 px-3 py-1 hover:border-[color:var(--brand-accent)]">{l}</a>)}
          </div>
        </div>
      </div>
      <div className="border-t border-white/10 py-5 text-center text-xs">© {new Date().getFullYear()} {s?.siteName ?? site.institution.name}. {d.allRights}</div>
    </footer>
  );
}

// ---------------------------------------------------------------- Cards
export function NewsCard({ n, locale }: { n: { slug: string; title: string; titleUr?: string | null; excerpt?: string | null; coverUrl?: string | null; publishAt?: string | null }; locale: Locale }) {
  return (
    <Link href={`/news/${n.slug}`} className="group block h-full">
      <Card className="card-hover h-full overflow-hidden">
        {n.coverUrl && <div className="aspect-[16/10] overflow-hidden"><img src={n.coverUrl} alt="" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" loading="lazy" /></div>}
        <CardContent className="space-y-2 p-5">
          {n.publishAt && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarDays className="h-3.5 w-3.5" />{fmtDate(n.publishAt, locale)}</p>}
          <h3 className="line-clamp-2 text-lg font-semibold group-hover:text-[color:var(--brand-accent)]">{tr(n, 'title', locale)}</h3>
          {n.excerpt && <p className="line-clamp-3 text-sm text-muted-foreground">{n.excerpt}</p>}
        </CardContent>
      </Card>
    </Link>
  );
}

export function EventCard({ e, locale }: { e: { slug: string; title: string; titleUr?: string | null; startsAt: string; venue?: string | null; coverUrl?: string | null }; locale: Locale }) {
  const dt = new Date(e.startsAt);
  return (
    <Link href={`/events/${e.slug}`} className="group flex gap-4 rounded-xl border bg-card p-4 transition hover:shadow-lg">
      <div className="flex h-20 w-20 shrink-0 flex-col items-center justify-center rounded-lg bg-[color:var(--brand-primary)] text-white">
        <span className="text-2xl font-bold">{fmtDate(dt, 'en', { day: '2-digit' })}</span><span className="text-xs uppercase">{fmtDate(dt, 'en', { month: 'short', year: 'numeric' })}</span>
      </div>
      <div className="min-w-0 space-y-1">
        <h3 className="font-semibold group-hover:text-[color:var(--brand-accent)]">{tr(e, 'title', locale)}</h3>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5" />{fmtDate(dt, locale, { timeStyle: 'short' })}</p>
        {e.venue && <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="h-3.5 w-3.5" />{e.venue}</p>}
      </div>
    </Link>
  );
}

export function PersonCard({ p }: { p: { firstName: string; lastName: string; photoUrl?: string | null; designation?: { name: string } | null; department?: { name: string } | null; websiteBio?: string | null } }) {
  const name = `${p.firstName} ${p.lastName}`;
  return (
    <Card className="card-hover overflow-hidden text-center">
      <div className="flex aspect-square items-center justify-center bg-gradient-to-br from-[color:var(--brand-primary)] to-slate-700">
        {p.photoUrl ? <img src={p.photoUrl} alt={name} className="h-full w-full object-cover" loading="lazy" /> : <span className="font-heading text-5xl font-bold text-white/90">{p.firstName[0]}{p.lastName[0]}</span>}
      </div>
      <CardContent className="space-y-1 p-4">
        <h3 className="font-semibold">{name}</h3>
        <p className="text-sm text-[color:var(--brand-accent)]">{p.designation?.name}</p>
        {p.department && <p className="text-xs text-muted-foreground">{p.department.name}</p>}
        {p.websiteBio && <p className="line-clamp-3 pt-1 text-xs text-muted-foreground">{p.websiteBio}</p>}
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- Section renderer (CMS page builder output)
export interface HomeData {
  stats: Array<{ key: string; value: number; label: string }>;
  programs: Array<{ id: string; code: string; name: string; nameUr: string | null; level: string; durationYears: string; description: string | null }>;
  faculty: Array<Parameters<typeof PersonCard>[0]['p'] & { id: string }>;
  news: Array<Parameters<typeof NewsCard>[0]['n']>;
  events: Array<Parameters<typeof EventCard>[0]['e']>;
  achievements: Array<{ id: string; title: string; titleUr: string | null; description: string | null; imageUrl: string | null; achievedOn: string | null }>;
  testimonials: Array<{ id: string; name: string; role: string | null; quote: string; quoteUr: string | null; photoUrl: string | null }>;
  gallery: Array<{ id: string; imageUrl: string; caption: string | null }>;
  facilities: Array<{ id: string; slug: string; name: string; nameUr: string | null; icon: string | null; imageUrl: string | null; description: string | null; category: string }>;
  prospectusUrl: string | null;
}

export interface Section { id: string; type: string; content: Record<string, unknown>; contentUr?: Record<string, unknown> | null }

export function Sections({ sections, data, locale, site }: { sections: Section[]; data?: Partial<HomeData>; locale: Locale; site: SiteData }) {
  const d = t(locale);
  return (
    <>
      {sections.map((s, idx) => {
        const c = (locale === 'ur' && s.contentUr && Object.keys(s.contentUr).length ? s.contentUr : s.content) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
        const alt = idx % 2 === 1 ? 'bg-secondary/50' : '';
        switch (s.type) {
          case 'richText':
            return <section key={s.id} className="section"><div className="container max-w-4xl"><Reveal><Html html={c.html} /></Reveal></div></section>;
          case 'message':
            return (
              <section key={s.id} className={`section ${alt}`}><div className="container grid items-center gap-10 md:grid-cols-[280px_1fr]">
                <Reveal><div className="mx-auto flex h-64 w-64 items-center justify-center rounded-full border-8 border-[color:var(--brand-accent)]/40 bg-[color:var(--brand-primary)] text-white"><Quote className="h-20 w-20 opacity-80" /></div></Reveal>
                <Reveal delay={0.1}><span className="section-kicker">{c.name}</span><h2 className="section-title">{c.heading}</h2><div className="gold-rule" /><Html html={c.html} className="mt-4 text-muted-foreground" />{c.link && <Button asChild variant="outline" className="mt-4"><Link href={c.link}>{d.readMore}</Link></Button>}</Reveal>
              </div></section>
            );
          case 'imageText':
            return (
              <section key={s.id} className={`section ${alt}`}><div className="container grid items-center gap-10 md:grid-cols-2">
                <Reveal><img src={c.image} alt="" className="aspect-[4/3] w-full rounded-2xl object-cover shadow-xl" loading="lazy" /></Reveal>
                <Reveal delay={0.1}><h2 className="section-title">{c.heading}</h2><div className="gold-rule" /><Html html={c.html} className="mt-4 text-muted-foreground" />{c.link && <Button asChild className="mt-5"><Link href={c.link}>{c.linkLabel ?? d.readMore}</Link></Button>}</Reveal>
              </div></section>
            );
          case 'stats':
            return (data?.stats?.length ?? 0) > 0 ? (
              <section key={s.id} className="page-hero py-16 text-white"><div className="container">
                {c.heading && <h2 className="mb-10 text-center text-2xl font-bold md:text-3xl">{c.heading}</h2>}
                <div className="grid grid-cols-2 gap-8 md:grid-cols-3 lg:grid-cols-6">{data!.stats!.map((st) => <Counter key={st.key} value={st.value} label={st.label} />)}</div>
              </div></section>
            ) : null;
          case 'programs':
            return (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                <SectionHeading kicker={d.programs} title={c.heading ?? d.programs} />
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{(data?.programs ?? []).slice(0, 8).map((p, i) => (
                  <Reveal key={p.id} delay={i * 0.04}><Link href="/programs" className="block h-full"><Card className="card-hover h-full border-t-4 border-t-[color:var(--brand-accent)]"><CardContent className="space-y-2 p-5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{p.level.replace('_', ' ')}</p><h3 className="text-lg font-semibold">{tr(p, 'name', locale)}</h3>
                    <p className="text-sm text-muted-foreground">{d.duration}: {Number(p.durationYears)} {d.years}</p>
                  </CardContent></Card></Link></Reveal>
                ))}</div>
              </div></section>
            );
          case 'cards':
            return (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                <SectionHeading title={c.heading} />
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">{(c.items ?? []).map((it: { icon?: string; title: string; text: string }, i: number) => (
                  <Reveal key={i} delay={i * 0.05}><div className="flex h-full gap-4 rounded-xl border bg-card p-6 transition hover:border-[color:var(--brand-accent)] hover:shadow-lg">
                    <div className="h-fit rounded-lg bg-[color:var(--brand-primary)] p-3 text-[color:var(--brand-accent)]"><Icon name={it.icon} className="h-6 w-6" /></div>
                    <div><h3 className="font-semibold">{it.title}</h3><p className="mt-1 text-sm text-muted-foreground">{it.text}</p></div>
                  </div></Reveal>
                ))}</div>
              </div></section>
            );
          case 'faculty':
            return (data?.faculty?.length ?? 0) > 0 ? (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                <SectionHeading kicker={d.faculty} title={c.heading ?? d.faculty} />
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{data!.faculty!.slice(0, 8).map((f) => <PersonCard key={f.id} p={f} />)}</div>
                <div className="mt-8 text-center"><Button asChild variant="outline"><Link href="/faculty">{d.viewAll}</Link></Button></div>
              </div></section>
            ) : null;
          case 'news':
            return (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                <SectionHeading title={c.heading ?? d.latestNews} />
                <div className="grid gap-6 md:grid-cols-3">{(data?.news ?? []).map((n) => <NewsCard key={n.slug} n={n} locale={locale} />)}</div>
                <div className="mt-8 text-center"><Button asChild variant="outline"><Link href="/news">{d.viewAll}</Link></Button></div>
              </div></section>
            );
          case 'events':
            return (data?.events?.length ?? 0) > 0 ? (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                <SectionHeading title={c.heading ?? d.upcomingEvents} />
                <div className="grid gap-4 md:grid-cols-3">{data!.events!.map((e) => <EventCard key={e.slug} e={e} locale={locale} />)}</div>
              </div></section>
            ) : null;
          case 'achievements':
            return (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                <SectionHeading title={c.heading} />
                <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{(data?.achievements ?? []).map((a) => (
                  <Card key={a.id} className="card-hover overflow-hidden">{a.imageUrl && <img src={a.imageUrl} alt="" className="aspect-video w-full object-cover" loading="lazy" />}
                    <CardContent className="space-y-1 p-4"><Icons.Trophy className="h-5 w-5 text-[color:var(--brand-accent)]" /><h3 className="font-semibold">{tr(a, 'title', locale)}</h3><p className="text-sm text-muted-foreground">{a.description}</p></CardContent></Card>
                ))}</div>
              </div></section>
            );
          case 'testimonials':
            return (data?.testimonials?.length ?? 0) > 0 ? (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                <SectionHeading title={c.heading} />
                <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">{data!.testimonials!.map((tm) => (
                  <Card key={tm.id} className="relative p-6"><Quote className="absolute end-4 top-4 h-8 w-8 text-[color:var(--brand-accent)]/40" />
                    <p className="text-sm italic text-muted-foreground">“{tr(tm, 'quote', locale)}”</p><p className="mt-4 font-semibold">{tm.name}</p><p className="text-xs text-muted-foreground">{tm.role}</p></Card>
                ))}</div>
              </div></section>
            ) : null;
          case 'gallery':
            return (data?.gallery?.length ?? 0) > 0 ? (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                <SectionHeading title={c.heading} />
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{data!.gallery!.map((g, i) => <img key={g.id} src={g.imageUrl} alt={g.caption ?? ''} className={`h-full w-full rounded-lg object-cover ${i === 0 ? 'md:col-span-2 md:row-span-2' : 'aspect-square'}`} loading="lazy" />)}</div>
                <div className="mt-8 text-center"><Button asChild variant="outline"><Link href="/gallery">{d.viewAll}</Link></Button></div>
              </div></section>
            ) : null;
          case 'facilities':
            return (
              <section key={s.id} className={`section ${alt}`}><div className="container">
                {c.heading && <SectionHeading title={c.heading} />}
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{(data?.facilities ?? []).filter((f) => !c.category || f.category === c.category).map((f) => (
                  <Link key={f.id} href={`/facilities/${f.slug}`}><Card className="card-hover h-full overflow-hidden">{f.imageUrl && <img src={f.imageUrl} alt="" className="aspect-video w-full object-cover" loading="lazy" />}
                    <CardContent className="flex items-center gap-3 p-4"><Icon name={f.icon} className="h-5 w-5 text-[color:var(--brand-accent)]" /><span className="font-semibold">{tr(f, 'name', locale)}</span></CardContent></Card></Link>
                ))}</div>
              </div></section>
            );
          case 'cta':
            return (
              <section key={s.id} className="section"><div className="container"><div className="flex flex-col items-center justify-between gap-6 rounded-2xl bg-[color:var(--brand-accent)] p-10 text-[color:var(--brand-primary)] md:flex-row">
                <div><h2 className="text-2xl font-bold md:text-3xl">{c.heading}</h2><p className="mt-2 opacity-80">{c.text}</p></div>
                <Button asChild size="lg" className="bg-[color:var(--brand-primary)] text-white hover:opacity-90"><a href={c.kind === 'prospectus' ? data?.prospectusUrl ?? site.settings?.prospectusUrl ?? '/downloads' : c.url ?? '/admissions/apply'} target={c.kind === 'prospectus' ? '_blank' : undefined}>{c.buttonLabel ?? d.downloadProspectus}</a></Button>
              </div></div></section>
            );
          case 'map':
            return site.settings?.mapEmbedUrl ? (
              <section key={s.id} className="section pt-0"><div className="container">
                <SectionHeading title={c.heading ?? d.contactUs} />
                <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
                  <iframe src={site.settings.mapEmbedUrl} title="Campus location" className="h-96 w-full rounded-2xl border" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
                  <div className="space-y-3">{site.campuses.map((cp) => <Card key={cp.id} className="p-5"><p className="font-semibold">{cp.name}</p><p className="text-sm text-muted-foreground">{cp.address}</p>{cp.phone && <p className="mt-1 text-sm">{cp.phone}</p>}</Card>)}</div>
                </div>
              </div></section>
            ) : null;
          case 'faq':
            return <section key={s.id} className="section"><div className="container max-w-3xl">{(c.items ?? []).map((q: { q: string; a: string }, i: number) => <details key={i} className="border-b py-4"><summary className="cursor-pointer font-medium">{q.q}</summary><Html html={q.a} className="mt-2 text-muted-foreground" /></details>)}</div></section>;
          case 'hero':
            return (
              <section key={s.id} className="page-hero relative overflow-hidden py-20 text-white">
                {c.image && <img src={c.image} alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />}
                <div className="container relative max-w-3xl text-center"><h2 className="text-3xl font-bold md:text-4xl">{c.heading}</h2>{c.text && <p className="mt-3 text-lg opacity-90">{c.text}</p>}
                  {c.url && <Button asChild size="lg" className="mt-6 bg-[color:var(--brand-accent)] text-[color:var(--brand-primary)] hover:opacity-90"><Link href={c.url}>{c.buttonLabel ?? d.readMore}</Link></Button>}</div>
              </section>
            );
          case 'contact':
            return (
              <section key={s.id} className={`section ${alt}`}><div className="container max-w-3xl">
                {c.heading && <SectionHeading title={c.heading} />}
                <div className="rounded-2xl border bg-card p-6 md:p-8"><ContactForm labels={{ name: d.name, email: d.email, phone: d.phone, subject: d.subject, message: d.message, submit: d.submit, sent: d.sent }} /></div>
              </div></section>
            );
          case 'downloads':
            return (c.items ?? []).length ? (
              <section key={s.id} className={`section ${alt}`}><div className="container max-w-3xl">
                {c.heading && <SectionHeading title={c.heading} />}
                <ul className="divide-y rounded-xl border bg-card">{(c.items as Array<{ label: string; url: string }>).map((it, i) => <li key={i}><a href={it.url} target="_blank" rel="noopener" className="flex items-center justify-between p-4 hover:bg-secondary"><span>{it.label}</span><Icons.Download className="h-4 w-4" /></a></li>)}</ul>
              </div></section>
            ) : null;
          case 'video':
            return c.url ? <section key={s.id} className="section"><div className="container max-w-4xl"><iframe src={c.url} title={c.title ?? 'Video'} className="aspect-video w-full rounded-2xl" allowFullScreen loading="lazy" /></div></section> : null;
          default:
            return null;
        }
      })}
    </>
  );
}

export { CalendarDays };
