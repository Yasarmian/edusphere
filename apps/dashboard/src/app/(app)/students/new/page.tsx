'use client';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@edusphere/ui';
import { AutoForm, type FieldSpec } from '@/components/form';
import { studentFields } from '@/components/student-fields';
import { PageHeader, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { putCredentials, type IssuedCredential } from '@/lib/one-time';

const guardianFields: FieldSpec[] = [
  { name: 'g_fullName', label: 'Guardian name', kind: 'text', required: true },
  { name: 'g_relation', label: 'Relation', kind: 'select', required: true, options: ['Father', 'Mother', 'Brother', 'Sister', 'Uncle', 'Aunt', 'Grandparent', 'Other'].map((v) => ({ value: v, label: v })), default: 'Father' },
  { name: 'g_phone', label: 'Guardian mobile', kind: 'text', required: true, placeholder: '03XXXXXXXXX' },
  { name: 'g_cnic', label: 'Guardian CNIC', kind: 'text', nullable: true },
  { name: 'g_email', label: 'Guardian email', kind: 'email', nullable: true },
  { name: 'g_occupation', label: 'Occupation', kind: 'text', nullable: true },
  { name: 'g_createPortalAccount', label: 'Create parent portal login', kind: 'boolean', default: true },
];

export default function NewStudent() {
  const router = useRouter();
  const { campusId, sessionId, me } = useSession();
  const fields = [...studentFields(campusId || me.campuses[0]?.id || '', sessionId), ...guardianFields];
  return (
    <RequirePerm perm="students:create">
      <PageHeader title="Add student" description="Registration number, roll number and portal logins are generated automatically." crumbs={[{ label: 'Students', href: '/students' }, { label: 'Add' }]} />
      <Card><CardHeader><CardTitle className="text-base">Student & primary guardian</CardTitle></CardHeader><CardContent>
        <AutoForm fields={fields} columns={3} submitLabel="Register student" onCancel={() => router.back()}
          onSubmit={async (b) => {
            const g = Object.fromEntries(Object.entries(b).filter(([k]) => k.startsWith('g_')).map(([k, v]) => [k.slice(2), v]));
            const body = Object.fromEntries(Object.entries(b).filter(([k]) => !k.startsWith('g_')));
            const r = await api.post<{ student: { id: string; registrationNo: string }; credentials: IssuedCredential[] }>('/students', { ...body, guardians: [{ ...g, isPrimary: true }] });
            toast.success(`Registered ${r.student.registrationNo}`);
            putCredentials(r.student.id, r.credentials);
            router.push(`/students/${r.student.id}`);
          }} />
      </CardContent></Card>
    </RequirePerm>
  );
}
