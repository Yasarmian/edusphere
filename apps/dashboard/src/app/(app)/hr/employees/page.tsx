'use client';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { Avatar, Button, NativeSelect, StatusBadge } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { employeeFields } from '@/components/employee-fields';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDate, humanize } from '@/lib/format';
import { putCredentials, type IssuedCredential } from '@/lib/one-time';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Employees() {
  const router = useRouter();
  const { campusId, me } = useSession();
  const [type, setType] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [adding, setAdding] = useState(false);
  return (
    <RequirePerm perm="employees:read">
      <PageHeader title="Employees" crumbs={[{ label: 'HR' }, { label: 'Employees' }]} actions={<Can perm="employees:create"><Button onClick={() => setAdding(true)}><Plus /> Add employee</Button></Can>} />
      <DataTable<any> path="/employees" params={{ type: type || undefined, status: status || undefined, campusId: campusId || undefined }} searchPlaceholder="Name, employee no., phone" onRowClick={(r) => router.push(`/hr/employees/${r.id}`)}
        toolbar={<>
          <NativeSelect className="w-40" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">All staff</option><option value="TEACHING">Teaching</option><option value="NON_TEACHING">Non-teaching</option></NativeSelect>
          <NativeSelect className="w-36" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">Any status</option>{['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'RETIRED', 'TERMINATED'].map((s) => <option key={s} value={s}>{humanize(s.toLowerCase())}</option>)}</NativeSelect>
        </>}
        columns={[
          { key: 'name', header: 'Employee', cell: (r) => <div className="flex items-center gap-2"><Avatar name={`${r.firstName} ${r.lastName}`} className="h-8 w-8" /><div><p className="font-medium">{r.firstName} {r.lastName}</p><p className="text-xs text-muted-foreground">{r.employeeNo}</p></div></div> },
          { key: 'designation', header: 'Designation', cell: (r) => r.designation?.name ?? '—' }, { key: 'department', header: 'Department', cell: (r) => r.department?.name ?? '—' },
          { key: 'type', header: 'Type', cell: (r) => humanize(r.type.toLowerCase()) + (r.teacher?.specialization ? ` · ${r.teacher.specialization}` : '') },
          { key: 'campus', header: 'Campus', cell: (r) => r.campus.name }, { key: 'joiningDate', header: 'Joined', cell: (r) => fmtDate(r.joiningDate) }, { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
        ]} />
      <FormDialog open={adding} onOpenChange={setAdding} title="Add employee" fields={employeeFields(campusId || me.campuses[0]?.id || '')} columns={3}
        onSubmit={async (b) => { const r = await api.post<{ employee: { id: string; employeeNo: string }; credential: IssuedCredential | null }>('/employees', b); if (r.credential) putCredentials(r.employee.id, [r.credential]); toast.success(`Employee ${r.employee.employeeNo} created`); router.push(`/hr/employees/${r.employee.id}`); }} />
    </RequirePerm>
  );
}
