import { Mail, MapPin, Phone } from 'lucide-react';
import { getLocale, getSite } from '@/lib/api';
import { PageHero } from '@/components/site';
import { ContactForm } from '@/components/forms';
import { t } from '@/lib/i18n';

export const metadata = { title: 'Contact Us' };
export default async function Contact() {
  const [site, locale] = await Promise.all([getSite(), getLocale()]);
  const d = t(locale);
  return (
    <>
      <PageHero title={d.contactUs} crumbs={[{ label: d.home, href: '/' }, { label: d.contactUs }]} />
      <div className="container section grid gap-10 lg:grid-cols-[1fr_380px]">
        <div className="rounded-2xl border p-6 md:p-8"><ContactForm labels={{ name: d.name, email: d.email, phone: d.phone, subject: d.subject, message: d.message, submit: d.submit, sent: d.sent }} /></div>
        <aside className="space-y-4">
          {site.campuses.map((c) => (
            <div key={c.id} className="space-y-2 rounded-xl border p-5 text-sm"><p className="font-semibold">{c.name}</p>
              {c.address && <p className="flex gap-2"><MapPin className="h-4 w-4 shrink-0 text-[color:var(--brand-accent)]" />{c.address}</p>}
              {c.phone && <p className="flex gap-2"><Phone className="h-4 w-4 text-[color:var(--brand-accent)]" /><a href={`tel:${c.phone}`}>{c.phone}</a></p>}
              {c.email && <p className="flex gap-2"><Mail className="h-4 w-4 text-[color:var(--brand-accent)]" /><a href={`mailto:${c.email}`}>{c.email}</a></p>}
            </div>
          ))}
        </aside>
      </div>
      {site.settings?.mapEmbedUrl && <iframe src={site.settings.mapEmbedUrl} title="Map" className="h-96 w-full border-0" loading="lazy" referrerPolicy="no-referrer-when-downgrade" />}
    </>
  );
}
