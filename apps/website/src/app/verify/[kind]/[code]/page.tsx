import { Fragment } from 'react';
import { notFound } from 'next/navigation';
import { BadgeCheck, ShieldX } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { PageHero } from '@/components/site';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Verification', robots: { index: false } };
const PATHS: Record<string, (c: string) => string> = {
  result: (c) => `/public/results/verify/${encodeURIComponent(c)}`,
  certificate: (c) => `/public/certificates/verify/${encodeURIComponent(c)}`,
  student: (c) => `/students/verify/${encodeURIComponent(c)}`,
};
const LABELS: Record<string, string> = { exam: 'Examination', student: 'Name', name: 'Name', registrationNo: 'Registration No.', percentage: 'Percentage', grade: 'Grade', status: 'Status', certificateNo: 'Certificate No.', type: 'Certificate', issuedOn: 'Issued on', institution: 'Institution', campus: 'Campus', revokedOn: 'Revoked on' };

export default async function Verify({ params }: { params: Promise<{ kind: string; code: string }> }) {
  const { kind, code } = await params;
  const path = PATHS[kind];
  if (!path || code.length > 64) notFound();
  let data: Record<string, unknown> | null = null;
  try { data = await api<Record<string, unknown>>(path(code), { noStore: true }); } catch (e) { if (!(e instanceof ApiError)) throw e; }
  const valid = Boolean(data?.valid);
  return (
    <>
      <PageHero title={`${kind[0].toUpperCase()}${kind.slice(1)} verification`} />
      <div className="container section max-w-xl">
        <div className={`rounded-2xl border-2 p-8 text-center ${valid ? 'border-success' : 'border-destructive'}`}>
          {valid ? <BadgeCheck className="mx-auto h-14 w-14 text-success" /> : <ShieldX className="mx-auto h-14 w-14 text-destructive" />}
          <h2 className="mt-3 text-2xl font-bold">{valid ? 'Verified' : data ? 'Not valid' : 'Record not found'}</h2>
          <p className="text-sm text-muted-foreground">{valid ? 'This record was issued by the institution and is currently valid.' : 'This code does not match a valid record. Contact the institution office if you believe this is an error.'}</p>
          {data && <dl className="mt-6 grid grid-cols-2 gap-2 text-start text-sm">{Object.entries(data).filter(([k, v]) => k !== 'valid' && v != null && LABELS[k]).map(([k, v]) => <Fragment key={k}><dt className="text-muted-foreground">{LABELS[k]}</dt><dd className="font-medium">{String(v)}</dd></Fragment>)}</dl>}
        </div>
      </div>
    </>
  );
}
