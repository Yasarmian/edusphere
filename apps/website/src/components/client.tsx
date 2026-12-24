'use client';
import { AnimatePresence, motion, useInView } from 'framer-motion';
import { ArrowUp, ChevronDown, ChevronLeft, ChevronRight, Languages, Menu, MessageCircle, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Button, cn } from '@edusphere/ui';
import type { MenuItem } from '@/lib/api';

type L = 'en' | 'ur';
const label = (i: { label: string; labelUr: string | null }, l: L) => (l === 'ur' && i.labelUr ? i.labelUr : i.label);

export function SiteHeader({ menu, locale, siteName, tagline, logoUrl, applyLabel, portals }: { menu: MenuItem[]; locale: L; siteName: string; tagline?: string | null; logoUrl?: string | null; applyLabel: string; portals: Array<{ label: string; href: string }> }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const path = usePathname();
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => setOpen(false), [path]);
  const active = (url: string) => (url === '/' ? path === '/' : path.startsWith(url));
  return (
    <header className={cn('sticky top-0 z-40 w-full border-b bg-white/95 backdrop-blur transition-shadow dark:bg-slate-950/95', scrolled && 'shadow-md')}>
      <div className="container flex h-20 items-center justify-between gap-4">
        <Link href="/" className="flex min-w-0 items-center gap-3" aria-label={siteName}>
          {logoUrl ? <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 rounded-full object-contain" /> : <div className="h-12 w-12 rounded-full bg-[color:var(--brand-primary)]" />}
          <div className="min-w-0">
            <p className="truncate font-heading text-lg font-bold leading-tight text-[color:var(--brand-primary)] dark:text-white">{siteName}</p>
            {tagline && <p className="truncate text-xs text-muted-foreground">{tagline}</p>}
          </div>
        </Link>
        <nav className="hidden items-center gap-1 xl:flex" aria-label="Main">
          {menu.map((item) => (
            <div key={item.id} className="group relative">
              <Link href={item.url} target={item.openInNew ? '_blank' : undefined} className={cn('flex items-center gap-1 rounded-md px-3 py-2 text-sm font-medium transition-colors hover:text-[color:var(--brand-accent)]', active(item.url) && 'text-[color:var(--brand-accent)]')}>
                {label(item, locale)}{item.children.length > 0 && <ChevronDown className="h-3.5 w-3.5" />}
              </Link>
              {item.children.length > 0 && (
                <div className="invisible absolute start-0 top-full z-50 min-w-60 translate-y-2 rounded-lg border bg-popover p-2 opacity-0 shadow-xl transition-all group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
                  {item.children.map((c) => (
                    <Link key={c.id} href={c.url} className="block rounded-md px-3 py-2 text-sm hover:bg-secondary">{label(c, locale)}</Link>
                  ))}
                </div>
              )}
            </div>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <Button asChild variant="accent" className="hidden sm:inline-flex"><Link href="/admissions/apply">{applyLabel}</Link></Button>
          <button className="rounded-md p-2 xl:hidden" onClick={() => setOpen((o) => !o)} aria-label="Toggle menu" aria-expanded={open}>{open ? <X /> : <Menu />}</button>
        </div>
      </div>
      <AnimatePresence>
        {open && (
          <motion.nav initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t bg-background xl:hidden" aria-label="Mobile">
            <div className="container max-h-[75vh] overflow-y-auto py-3">
              {menu.map((item) => (
                <div key={item.id} className="border-b last:border-0">
                  <div className="flex items-center justify-between">
                    <Link href={item.url} className="block py-3 font-medium">{label(item, locale)}</Link>
                    {item.children.length > 0 && <button className="p-2" aria-label="Expand" onClick={() => setExpanded(expanded === item.id ? null : item.id)}><ChevronDown className={cn('h-4 w-4 transition', expanded === item.id && 'rotate-180')} /></button>}
                  </div>
                  {expanded === item.id && <div className="pb-2 ps-4">{item.children.map((c) => <Link key={c.id} href={c.url} className="block py-2 text-sm text-muted-foreground">{label(c, locale)}</Link>)}</div>}
                </div>
              ))}
              <div className="flex flex-wrap gap-2 pt-3">
                <Button asChild variant="accent" size="sm"><Link href="/admissions/apply">{applyLabel}</Link></Button>
                {portals.map((p) => <Button key={p.href} asChild variant="outline" size="sm"><a href={p.href}>{p.label}</a></Button>)}
              </div>
            </div>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}

export function LangToggle({ locale, label: text }: { locale: L; label: string }) {
  const router = useRouter();
  return (
    <button className="inline-flex items-center gap-1 hover:text-[color:var(--brand-accent)]" onClick={() => { document.cookie = `lang=${locale === 'ur' ? 'en' : 'ur'};path=/;max-age=31536000;samesite=lax`; router.refresh(); }}>
      <Languages className="h-3.5 w-3.5" /> {text}
    </button>
  );
}

export function HeroSlider({ slides }: { slides: Array<{ id: string; title: string; subtitle?: string | null; imageUrl: string; ctaLabel?: string | null; ctaUrl?: string | null }> }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || slides.length < 2) return;
    const t = setInterval(() => setI((x) => (x + 1) % slides.length), 6000);
    return () => clearInterval(t);
  }, [paused, slides.length]);
  if (!slides.length) return null;
  const s = slides[i];
  return (
    <section className="relative h-[68vh] min-h-[420px] w-full overflow-hidden bg-[color:var(--brand-primary)]" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} aria-roledescription="carousel">
      <AnimatePresence mode="wait">
        <motion.div key={s.id} initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.8 }} className="absolute inset-0">
          <img src={s.imageUrl} alt="" className="h-full w-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-r from-[color:var(--brand-primary)]/90 via-[color:var(--brand-primary)]/55 to-transparent rtl:bg-gradient-to-l" />
        </motion.div>
      </AnimatePresence>
      <div className="container relative flex h-full items-center">
        <motion.div key={`t-${s.id}`} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25, duration: 0.6 }} className="max-w-2xl text-white">
          <span className="mb-4 inline-block h-1 w-20 rounded-full bg-[color:var(--brand-accent)]" />
          <h1 className="text-4xl font-bold leading-tight md:text-6xl">{s.title}</h1>
          {s.subtitle && <p className="mt-4 text-lg text-white/85 md:text-xl">{s.subtitle}</p>}
          {s.ctaUrl && <Button asChild size="lg" variant="accent" className="mt-8"><Link href={s.ctaUrl}>{s.ctaLabel ?? 'Learn more'}</Link></Button>}
        </motion.div>
      </div>
      {slides.length > 1 && (
        <>
          <button className="absolute start-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white backdrop-blur hover:bg-white/30" onClick={() => setI((i - 1 + slides.length) % slides.length)} aria-label="Previous slide"><ChevronLeft className="rtl:rotate-180" /></button>
          <button className="absolute end-4 top-1/2 -translate-y-1/2 rounded-full bg-white/15 p-2 text-white backdrop-blur hover:bg-white/30" onClick={() => setI((i + 1) % slides.length)} aria-label="Next slide"><ChevronRight className="rtl:rotate-180" /></button>
          <div className="absolute bottom-6 left-1/2 flex -translate-x-1/2 gap-2">
            {slides.map((x, k) => <button key={x.id} onClick={() => setI(k)} aria-label={`Slide ${k + 1}`} className={cn('h-2 rounded-full transition-all', k === i ? 'w-8 bg-[color:var(--brand-accent)]' : 'w-2 bg-white/60')} />)}
          </div>
        </>
      )}
    </section>
  );
}

export function Counter({ value, label: text }: { value: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-60px' });
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const start = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / 1500);
      setN(Math.round(value * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [inView, value]);
  return (
    <div ref={ref} className="text-center">
      <p className="font-heading text-4xl font-bold text-[color:var(--brand-accent)] md:text-5xl">{n.toLocaleString()}+</p>
      <p className="mt-2 text-sm uppercase tracking-wider text-white/80">{text}</p>
    </div>
  );
}

export function Reveal({ children, delay = 0, className }: { children: React.ReactNode; delay?: number; className?: string }) {
  return <motion.div initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '-40px' }} transition={{ duration: 0.5, delay }} className={className}>{children}</motion.div>;
}

export function FloatingActions({ whatsapp, backLabel }: { whatsapp?: string | null; backLabel: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 600);
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  return (
    <div className="fixed bottom-5 end-5 z-40 flex flex-col gap-3 no-print">
      {show && <button onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })} className="rounded-full bg-[color:var(--brand-primary)] p-3 text-white shadow-lg hover:opacity-90" aria-label={backLabel}><ArrowUp className="h-5 w-5" /></button>}
      {whatsapp && <a href={`https://wa.me/${whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[#25D366] p-3 text-white shadow-lg hover:scale-105" aria-label="WhatsApp"><MessageCircle className="h-6 w-6" /></a>}
    </div>
  );
}

/** Posts JSON to the API via the same-origin proxy and reports success or validation errors. */
export function useApiForm<T extends Record<string, unknown>>(url: string) {
  const [state, setState] = useState<{ loading: boolean; error: string | null; fieldErrors: Record<string, string>; data: unknown }>({ loading: false, error: null, fieldErrors: {}, data: null });
  const submit = async (body: T) => {
    setState({ loading: true, error: null, fieldErrors: {}, data: null });
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json();
      if (!res.ok) {
        const fe: Record<string, string> = {};
        for (const d of (json.error?.details ?? []) as Array<{ path: string; message: string } | string>) if (typeof d === 'object') fe[d.path] = d.message;
        const extra = Array.isArray(json.error?.details) && typeof json.error.details[0] === 'string' ? ` ${json.error.details.join(' ')}` : '';
        setState({ loading: false, error: (json.error?.message ?? 'Request failed') + extra, fieldErrors: fe, data: null });
        return null;
      }
      setState({ loading: false, error: null, fieldErrors: {}, data: json.data });
      return json.data;
    } catch {
      setState({ loading: false, error: 'Network error. Please try again.', fieldErrors: {}, data: null });
      return null;
    }
  };
  return { ...state, submit };
}
