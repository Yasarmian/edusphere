'use client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { Field, Input, NativeSelect } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { PageHeader, QueryState, RequirePerm } from '@/components/page';
import { ClassSectionPicker } from '@/components/pickers';
import { api } from '@/lib/api';
import { monthStartPk, todayPk } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { ReportInfo } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUS: Record<string, string[]> = {
  'student-enrollment': ['ACTIVE', 'PROMOTED', 'DEMOTED', 'RETAINED', 'TRANSFERRED', 'WITHDRAWN', 'GRADUATED'],
  'employee-details': ['ACTIVE', 'ON_LEAVE', 'RESIGNED', 'RETIRED', 'TERMINATED'],
  admissions: ['SUBMITTED', 'UNDER_REVIEW', 'TEST_SCHEDULED', 'INTERVIEW_SCHEDULED', 'SHORTLISTED', 'WAITING_LIST', 'APPROVED', 'REJECTED', 'ENROLLED'],
};

export default function Report() {
  const { key } = useParams<{ key: string }>();
  const { me, campusId, sessionId } = useSession();
  const list = useQuery({ queryKey: ['reports'], queryFn: () => api.get<ReportInfo[]>('/reports') });
  const def = list.data?.find((r) => r.key === key);
  const [f, setF] = useState<Record<string, string>>({ from: monthStartPk(), to: todayPk() });
  const [cls, setCls] = useState({ classId: '', sectionId: '' });
  const has = (k: string) => def?.filters.includes(k);
  const params = def ? {
    campusId: has('campusId') ? campusId || undefined : undefined, sessionId: has('sessionId') ? sessionId || undefined : undefined,
    classId: has('classId') ? cls.classId || undefined : undefined, sectionId: has('sectionId') ? cls.sectionId || undefined : undefined,
    from: has('from') ? f.from || undefined : undefined, to: has('to') ? f.to || undefined : undefined, status: has('status') ? f.status || undefined : undefined,
  } : {};
  return (
    <RequirePerm perm="reports:read">
      <QueryState q={list}>
        {!def ? <p className="text-sm text-muted-foreground">This report does not exist or you do not have permission to run it.</p> : <>
          <PageHeader title={def.title} description={[has('campusId') && `Campus: ${me.campuses.find((c) => c.id === campusId)?.name ?? 'all permitted campuses'}`, has('sessionId') && `Session: ${me.sessions.find((s) => s.id === sessionId)?.name ?? 'current'}`].filter(Boolean).join(' · ') || undefined} crumbs={[{ label: 'Reports', href: '/reports' }, { label: def.title }]} />
          <DataTable<any> key={key} path={`/reports/${key}`} exportPath={`/reports/${key}`} params={params} pageSize={50}
            toolbar={<div className="flex flex-wrap items-end gap-2">
              {has('classId') && <ClassSectionPicker classId={cls.classId} sectionId={cls.sectionId} onChange={setCls} labels={false} />}
              {has('from') && <><Field className="w-40"><Input type="date" aria-label="From" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field><Field className="w-40"><Input type="date" aria-label="To" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field></>}
              {has('status') && STATUS[key] && <NativeSelect className="w-44" aria-label="Status" value={f.status ?? ''} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">Any status</option>{STATUS[key].map((s) => <option key={s} value={s}>{s.replace(/_/g, ' ').toLowerCase()}</option>)}</NativeSelect>}
            </div>}
            columns={def.columns.map((c) => ({ key: c.key, header: c.header, sort: c.key, className: c.align === 'right' ? 'text-right tabular-nums' : undefined }))} />
        </>}
      </QueryState>
    </RequirePerm>
  );
}
