import { PageHero } from '@/components/site';
import { ResultLookup } from '@/components/forms';

export const metadata = { title: 'Result Portal' };
export default function Results() {
  return (
    <>
      <PageHero title="Result Portal" subtitle="Enter the registration number and date of birth to view published results." crumbs={[{ label: 'Home', href: '/' }, { label: 'Results' }]} />
      <div className="container section max-w-4xl"><ResultLookup /></div>
    </>
  );
}
