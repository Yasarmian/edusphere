import { api, getLocale, safe, tr } from '@/lib/api';
import { Html, PageHero } from '@/components/site';

export const metadata = { title: 'Frequently Asked Questions' };
type F = { id: string; category: string; question: string; questionUr: string | null; answer: string; answerUr: string | null };
export default async function Faqs() {
  const [rows, locale] = await Promise.all([safe(api<F[]>('/public/faqs'), []), getLocale()]);
  const cats = [...new Set(rows.map((r) => r.category))];
  return (
    <>
      <PageHero title="Frequently Asked Questions" crumbs={[{ label: 'Home', href: '/' }, { label: 'FAQs' }]} />
      <div className="container section max-w-3xl space-y-10">
        {cats.map((c) => (
          <section key={c}><h2 className="mb-2 text-xl font-semibold">{c}</h2>
            {rows.filter((r) => r.category === c).map((f) => (
              <details key={f.id} className="group border-b py-4"><summary className="cursor-pointer list-none font-medium after:float-end after:content-['+'] group-open:after:content-['−']">{tr(f, 'question', locale)}</summary>
                <Html html={tr(f, 'answer', locale)} className="mt-2 text-muted-foreground" /></details>
            ))}</section>
        ))}
      </div>
    </>
  );
}
