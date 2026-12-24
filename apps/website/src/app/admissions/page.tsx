import Link from 'next/link';
import { CalendarClock } from 'lucide-react';
import { api, fmtDate, getLocale, getSite, pkr, safe, tr } from '@/lib/api';
import { PageHero, Sections, type Section } from '@/components/site';
import { Button } from '@edusphere/ui';

export const metadata = { title: 'Admissions' };
type Cycle = { id: string; title: string; className: string | null; campusName: string | null; deadline: string; applicationFee: string; requiresTest: boolean; requiresInterview: boolean };
type Page = { title: string; titleUr: string | null; sections: Section[] };

/** Admission information: editable CMS content (page "admission-information") plus the currently open admission cycles. */
export default async function Admissions() {
  const [page, cycles, locale, site] = await Promise.all([
    safe(api<Page>('/public/pages/admission-information'), null), safe(api<Cycle[]>('/admissions/public/cycles'), []), getLocale(), getSite(),
  ]);
  return (
    <>
      <PageHero title={page ? tr(page, 'title', locale) : 'Admissions'} crumbs={[{ label: 'Home', href: '/' }, { label: 'Admissions' }]} />
      <section className="section"><div className="container">
        <h2 className="section-title">Open admissions</h2><div className="gold-rule mb-6" />
        {cycles.length ? (
          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">{cycles.map((c) => (
            <div key={c.id} className="flex flex-col rounded-xl border p-5">
              <h3 className="font-semibold">{c.title}</h3>
              <p className="text-sm text-muted-foreground">{[c.className, c.campusName].filter(Boolean).join(' · ')}</p>
              <p className="mt-3 flex items-center gap-2 text-sm"><CalendarClock className="h-4 w-4 text-[color:var(--brand-accent)]" />Last date: {fmtDate(c.deadline, locale)}</p>
              <p className="text-sm">Application fee: {pkr(c.applicationFee)}{c.requiresTest ? ' · Entry test' : ''}{c.requiresInterview ? ' · Interview' : ''}</p>
              <Button asChild variant="accent" className="mt-4 self-start"><Link href="/admissions/apply">Apply now</Link></Button>
            </div>
          ))}</div>
        ) : <p className="text-muted-foreground">Admissions are closed at the moment. Upcoming admission dates are posted under Announcements.</p>}
        <div className="mt-6 flex flex-wrap gap-3"><Button asChild variant="outline"><Link href="/admissions/status">Check application status</Link></Button><Button asChild variant="outline"><Link href="/fee-structure">Fee structure</Link></Button><Button asChild variant="outline"><Link href="/scholarships">Scholarships</Link></Button></div>
      </div></section>
      {page && <Sections sections={page.sections} locale={locale} site={site} />}
    </>
  );
}
