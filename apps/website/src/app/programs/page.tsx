import Link from 'next/link';
import { api, getLocale, safe, tr } from '@/lib/api';
import { PageHero } from '@/components/site';
import { Badge, Button, Card, CardContent } from '@edusphere/ui';

export const metadata = { title: 'Programs' };
type P = { id: string; code: string; name: string; nameUr: string | null; level: string; examSystem: string; durationYears: string; description: string | null; department: { name: string } | null;
  classes: Array<{ name: string; curriculum: Array<{ subject: { name: string }; isElective: boolean }> }> };
export default async function Programs() {
  const [rows, locale] = await Promise.all([safe(api<P[]>('/public/programs'), []), getLocale()]);
  return (
    <>
      <PageHero title="Programs" subtitle="Academic programs offered this session" crumbs={[{ label: 'Home', href: '/' }, { label: 'Programs' }]} />
      <div className="container section space-y-6">
        {rows.map((p) => {
          const subjects = [...new Set(p.classes.flatMap((c) => c.curriculum.map((x) => x.subject.name)))];
          return (
            <Card key={p.id} id={p.code.toLowerCase()}><CardContent className="grid gap-6 p-6 md:grid-cols-[1fr_auto]">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2"><h2 className="text-2xl font-semibold">{tr(p, 'name', locale)}</h2><Badge>{p.level.replace('_', ' ')}</Badge><Badge variant="outline">{p.examSystem}</Badge></div>
                {p.department && <p className="text-sm text-muted-foreground">{p.department.name} · {Number(p.durationYears)} years · {p.classes.map((c) => c.name).join(', ')}</p>}
                {p.description && <p>{p.description}</p>}
                {subjects.length > 0 && <div className="flex flex-wrap gap-1.5">{subjects.map((s) => <Badge key={s} variant="secondary">{s}</Badge>)}</div>}
              </div>
              <div className="flex flex-col gap-2"><Button asChild variant="accent"><Link href="/admissions/apply">Apply</Link></Button><Button asChild variant="outline"><Link href="/fee-structure">Fees</Link></Button></div>
            </CardContent></Card>
          );
        })}
      </div>
    </>
  );
}
