import { api, fmtDate, getLocale, safe } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Examination Schedule' };
type E = { id: string; name: string; startDate: string; endDate: string; schedules: Array<{ examDate: string; startTime: string; endTime: string; className: string; subjectName: string }> };
export default async function ExamSchedule() {
  const [rows, locale] = await Promise.all([safe(api<E[]>('/public/exam-schedule'), []), getLocale()]);
  return (
    <>
      <PageHero title="Examination Schedule" crumbs={[{ label: 'Home', href: '/' }, { label: 'Examination Schedule' }]} />
      <div className="container section space-y-10">
        {rows.map((e) => {
          const classes = [...new Set(e.schedules.map((s) => s.className))];
          return (
            <section key={e.id}>
              <h2 className="text-2xl font-semibold">{e.name}</h2>
              <p className="mb-4 text-sm text-muted-foreground">{fmtDate(e.startDate, locale)} – {fmtDate(e.endDate, locale)}</p>
              <div className="grid gap-6 lg:grid-cols-2">{classes.map((c) => (
                <div key={c} className="overflow-hidden rounded-xl border"><h3 className="bg-secondary px-4 py-2 font-semibold">{c}</h3>
                  <table className="w-full text-sm"><tbody>{e.schedules.filter((s) => s.className === c).map((s, i) => (
                    <tr key={i} className="border-t"><td className="px-4 py-2">{fmtDate(s.examDate, locale, { weekday: 'short', day: 'numeric', month: 'short' })}</td><td>{s.subjectName}</td><td className="px-4 text-end text-muted-foreground">{s.startTime}–{s.endTime}</td></tr>
                  ))}</tbody></table></div>
              ))}</div>
            </section>
          );
        })}
        {!rows.length && <p className="text-muted-foreground">No examinations are scheduled at the moment.</p>}
      </div>
    </>
  );
}
