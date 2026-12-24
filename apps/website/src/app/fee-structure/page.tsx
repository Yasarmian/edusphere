import { api, pkr, safe } from '@/lib/api';
import { PageHero } from '@/components/site';

export const metadata = { title: 'Fee Structure' };
type F = { id: string; name: string; items: Array<{ id: string; amount: string; frequency: string; feeType: { name: string } }> };
const FREQ: Record<string, string> = { ONE_TIME: 'One time', MONTHLY: 'Monthly', QUARTERLY: 'Quarterly', BIANNUAL: 'Twice a year', ANNUAL: 'Annual', PER_EXAM: 'Per exam' };
export default async function Fees() {
  const rows = await safe(api<F[]>('/public/fee-structure'), []);
  return (
    <>
      <PageHero title="Fee Structure" subtitle="Current session fee schedule. All amounts in Pakistani Rupees." crumbs={[{ label: 'Home', href: '/' }, { label: 'Admissions', href: '/admissions' }, { label: 'Fee Structure' }]} />
      <div className="container section grid gap-6 lg:grid-cols-2">
        {rows.map((f) => (
          <div key={f.id} className="overflow-hidden rounded-xl border">
            <h2 className="bg-[color:var(--brand-primary)] px-5 py-3 font-semibold text-white">{f.name}</h2>
            <table className="w-full text-sm"><tbody>{f.items.map((i) => <tr key={i.id} className="border-b last:border-0"><td className="px-5 py-2.5">{i.feeType.name}</td><td className="text-muted-foreground">{FREQ[i.frequency] ?? i.frequency}</td><td className="px-5 text-end font-semibold">{pkr(i.amount)}</td></tr>)}</tbody></table>
          </div>
        ))}
        {!rows.length && <p className="text-muted-foreground">The fee schedule for this session has not been published yet.</p>}
      </div>
      <p className="container pb-12 text-sm text-muted-foreground">Concessions for siblings, merit and need are available — see <a href="/scholarships" className="underline">Scholarships</a>. Late payment fines apply after the due date printed on the fee challan.</p>
    </>
  );
}
