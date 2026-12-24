import { Megaphone } from 'lucide-react';
import { apiPaged, fmtDate, getLocale, tr } from '@/lib/api';
import { Html, PageHero } from '@/components/site';

export const metadata = { title: 'Announcements' };
export default async function Announcements() {
  const [res, locale] = await Promise.all([apiPaged<{ id: string; title: string; titleUr: string | null; body: string | null; link: string | null; isEmergency: boolean; createdAt: string }>('/public/announcements?pageSize=50'), getLocale()]);
  return (
    <>
      <PageHero title="Announcements" crumbs={[{ label: 'Home', href: '/' }, { label: 'Announcements' }]} />
      <div className="container section max-w-3xl space-y-4">
        {res.data.map((a) => (
          <div key={a.id} className={`rounded-xl border p-5 ${a.isEmergency ? 'border-destructive bg-destructive/5' : ''}`}>
            <div className="flex items-start gap-3"><Megaphone className="mt-1 h-5 w-5 shrink-0 text-[color:var(--brand-accent)]" /><div>
              <h2 className="font-semibold">{tr(a, 'title', locale)}</h2><p className="text-xs text-muted-foreground">{fmtDate(a.createdAt, locale)}</p>
              <Html html={a.body} className="text-sm" />{a.link && <a href={a.link} className="text-sm font-medium text-[color:var(--brand-primary)] underline">Details</a>}
            </div></div>
          </div>
        ))}
        {!res.data.length && <p className="text-center text-muted-foreground">No current announcements.</p>}
      </div>
    </>
  );
}
