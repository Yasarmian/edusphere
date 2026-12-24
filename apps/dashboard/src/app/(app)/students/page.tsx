'use client';
import { FileUp, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Avatar, Button, NativeSelect, StatusBadge } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { ClassSectionPicker, type StudentLite } from '@/components/pickers';
import { fmtDate } from '@/lib/format';
import { useScopeParams } from '@/lib/session';

type Row = StudentLite & { gender: string; dateOfBirth: string; phone: string | null; admissionDate: string; campus: { name: string }; enrollments: Array<{ rollNo: string | null; class: { name: string }; section: { name: string }; program: { code: string } | null; session: { name: string } }> };

export default function Students() {
  const router = useRouter();
  const scope = useScopeParams();
  const [cs, setCs] = useState({ classId: '', sectionId: '' });
  const [status, setStatus] = useState('ACTIVE');
  const [gender, setGender] = useState('');
  const params = { campusId: scope.campusId, classId: cs.classId || undefined, sectionId: cs.sectionId || undefined, status: status || undefined, gender: gender || undefined };
  return (
    <RequirePerm perm="students:read">
      <PageHeader title="Students" description="Search, filter and open student records." crumbs={[{ label: 'Students' }]}
        actions={<><Can perm="students:import"><Button variant="outline" asChild><Link href="/students/import"><FileUp /> Import</Link></Button></Can><Can perm="students:create"><Button asChild><Link href="/students/new"><Plus /> Add student</Link></Button></Can></>} />
      <DataTable<Row> path="/students" params={params} exportPath="/students/export" searchPlaceholder="Name, registration no., phone, father"
        toolbar={<div className="flex flex-wrap items-center gap-2">
          <ClassSectionPicker classId={cs.classId} sectionId={cs.sectionId} onChange={setCs} labels={false} />
          <NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{['ACTIVE', 'SUSPENDED', 'WITHDRAWN', 'GRADUATED', 'ALUMNI'].map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}</NativeSelect>
          <NativeSelect className="w-32" value={gender} onChange={(e) => setGender(e.target.value)} aria-label="Gender"><option value="">Any gender</option><option value="MALE">Male</option><option value="FEMALE">Female</option></NativeSelect>
        </div>}
        onRowClick={(r) => router.push(`/students/${r.id}`)}
        columns={[
          { key: 'name', header: 'Student', sort: 'firstName', cell: (r) => <div className="flex items-center gap-2"><Avatar name={`${r.firstName} ${r.lastName}`} className="h-8 w-8" /><div><p className="font-medium">{r.firstName} {r.lastName}</p><p className="text-xs text-muted-foreground">s/d/o {r.fatherName}</p></div></div> },
          { key: 'registrationNo', header: 'Reg. no.', sort: 'registrationNo' },
          { key: 'class', header: 'Class', cell: (r) => r.enrollments[0] ? `${r.enrollments[0].class.name} – ${r.enrollments[0].section.name}` : '—' },
          { key: 'roll', header: 'Roll', cell: (r) => r.enrollments[0]?.rollNo ?? '—' },
          { key: 'campus', header: 'Campus', cell: (r) => r.campus.name },
          { key: 'admissionDate', header: 'Admitted', sort: 'admissionDate', cell: (r) => fmtDate(r.admissionDate) },
          { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        ]} />
    </RequirePerm>
  );
}
