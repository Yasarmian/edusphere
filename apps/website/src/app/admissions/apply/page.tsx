import { api, safe } from '@/lib/api';
import { PageHero } from '@/components/site';
import { AdmissionForm } from '@/components/forms';

export const metadata = { title: 'Apply Online' };
export const dynamic = 'force-dynamic';
export default async function Apply() {
  const cycles = await safe(api<Parameters<typeof AdmissionForm>[0]['cycles']>('/admissions/public/cycles', { noStore: true }), []);
  return (
    <>
      <PageHero title="Online Admission Form" subtitle="Fill in the form carefully. You will receive an application number and PIN to track your application." crumbs={[{ label: 'Home', href: '/' }, { label: 'Admissions', href: '/admissions' }, { label: 'Apply' }]} />
      <div className="container section max-w-5xl"><AdmissionForm cycles={cycles} /></div>
    </>
  );
}
