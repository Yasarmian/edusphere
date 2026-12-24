import { PageHero } from '@/components/site';
import { AdmissionStatusForm } from '@/components/forms';

export const metadata = { title: 'Admission Status' };
export default function Status() {
  return (
    <>
      <PageHero title="Check Admission Status" crumbs={[{ label: 'Home', href: '/' }, { label: 'Admissions', href: '/admissions' }, { label: 'Status' }]} />
      <div className="container section max-w-3xl"><AdmissionStatusForm /></div>
    </>
  );
}
