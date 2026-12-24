'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button, Card, CardContent, CardHeader, CardTitle, Field, Input, NativeSelect } from '@edusphere/ui';
import { AutoForm } from '@/components/form';
import { KeyValue, PageHeader, QueryState, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Kind = 'pattern' | 'number' | 'money' | 'text' | 'days' | 'fine';
const DEFS: Array<[string, string, Array<[string, string, Kind, string?]>]> = [
  ['numbering', 'Number formats', [
    ['numbering.studentRegNo', 'School registration no.', 'pattern'], ['numbering.collegeRegNo', 'College registration no.', 'pattern'], ['numbering.employeeNo', 'Employee no.', 'pattern'],
    ['numbering.applicationNo', 'Admission application no.', 'pattern'], ['numbering.challanNo', 'Fee challan no.', 'pattern'], ['numbering.receiptNo', 'Receipt no.', 'pattern'],
    ['numbering.journalNo', 'Journal voucher no.', 'pattern'], ['numbering.certificateNo', 'Certificate no.', 'pattern'], ['numbering.ticketNo', 'Complaint ticket no.', 'pattern'],
  ]],
  ['attendance', 'Attendance', [['attendance.minimumPercent', 'Minimum attendance %', 'number'], ['attendance.weeklyOffDays', 'Weekly off days', 'days']]],
  ['fees', 'Fees', [['fees.lateFine', 'Late-payment fine', 'fine'], ['fees.challanBankNote', 'Note printed on challans', 'text']]],
  ['library', 'Library', [['library.finePerDay', 'Overdue fine per day (PKR)', 'money'], ['library.maxFine', 'Maximum fine per issue (PKR)', 'money']]],
  ['exams', 'Examinations', [['exams.maxSupplementarySubjects', 'Max. subjects for supplementary', 'number']]],
  ['security', 'Security', [['security.maxFailedLogins', 'Failed sign-ins before lock', 'number'], ['security.lockMinutes', 'Lock duration (minutes)', 'number'], ['security.sessionIdleDays', 'Sign out after idle (days)', 'number']]],
  ['retention', 'Data retention', [['retention.auditLogDays', 'Keep audit logs (days)', 'number'], ['retention.loginAttemptsDays', 'Keep sign-in attempts (days)', 'number']]],
];
const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

function SettingRow({ k, label, kind, value, canEdit }: { k: string; label: string; kind: Kind; value: any; canEdit: boolean }) {
  const qc = useQueryClient();
  const [v, setV] = useState<any>(value);
  const [busy, setBusy] = useState(false);
  useEffect(() => setV(value), [value]);
  const changed = JSON.stringify(v) !== JSON.stringify(value);
  const save = async () => {
    setBusy(true);
    try { await api.put(`/settings/${k}`, { value: kind === 'number' ? Number(v) : v }); toast.success(`${label} saved`); qc.invalidateQueries({ queryKey: ['settings'] }); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-end gap-2 border-b py-2 last:border-0">
      <Field label={label} className="min-w-64 flex-1" hint={kind === 'pattern' ? 'Tokens: {YYYY} {YY} {MM} {SEQ:n}' : undefined}>
        {kind === 'days' ? <div className="flex flex-wrap gap-2">{DAYS.map((d) => <label key={d} className="flex items-center gap-1 text-sm"><input type="checkbox" disabled={!canEdit} checked={(v ?? []).includes(d)} onChange={(e) => setV(e.target.checked ? [...(v ?? []), d] : (v ?? []).filter((x: string) => x !== d))} />{d}</label>)}</div>
          : kind === 'fine' ? <div className="flex flex-wrap gap-2"><Input className="w-28" disabled={!canEdit} type="number" min={0} aria-label="Grace days" title="Grace days" value={v?.graceDays ?? 0} onChange={(e) => setV({ ...v, graceDays: Number(e.target.value) })} /><Input className="w-32" disabled={!canEdit} aria-label="Per day" title="Per day (PKR)" value={v?.perDay ?? ''} onChange={(e) => setV({ ...v, perDay: e.target.value })} /><Input className="w-32" disabled={!canEdit} aria-label="Maximum" title="Maximum (PKR)" value={v?.maxFine ?? ''} onChange={(e) => setV({ ...v, maxFine: e.target.value })} /><span className="self-center text-xs text-muted-foreground">grace days · PKR per day · PKR maximum</span></div>
          : <Input disabled={!canEdit} type={kind === 'number' ? 'number' : 'text'} value={v ?? ''} onChange={(e) => setV(e.target.value)} />}
      </Field>
      {canEdit && changed && <Button size="sm" loading={busy} onClick={save}><Save /> Save</Button>}
    </div>
  );
}

export default function AdminSettings() {
  const qc = useQueryClient();
  const { can } = useSession();
  const inst = useQuery({ queryKey: ['institution'], queryFn: () => api.get<any>('/settings/institution') });
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<Record<string, any>>('/settings') });
  const jobs = useQuery({ queryKey: ['jobs-status'], queryFn: () => api.get<any>('/system/jobs/status') });
  const [group, setGroup] = useState('numbering');
  const canEdit = can('settings:update');
  const g = DEFS.find((d) => d[0] === group)!;
  return (
    <RequirePerm perm="settings:read">
      <PageHeader title="Institution settings" crumbs={[{ label: 'Administration' }, { label: 'Settings' }]} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card><CardHeader><CardTitle className="text-base">Institution</CardTitle></CardHeader><CardContent>
          <QueryState q={inst}>{inst.data && (!canEdit ? <KeyValue items={[['Name', inst.data.name], ['Short name', inst.data.shortName], ['Type', inst.data.type], ['Email', inst.data.email ?? '—'], ['Phone', inst.data.phone ?? '—'], ['Address', inst.data.address ?? '—']]} /> : <AutoForm initial={inst.data}
            fields={[{ name: 'name', kind: 'text', required: true }, { name: 'nameUr', label: 'Name (Urdu)', kind: 'text' }, { name: 'shortName', kind: 'text', required: true },
              { name: 'type', kind: 'select', required: true, options: [{ value: 'SCHOOL', label: 'School' }, { value: 'COLLEGE', label: 'College' }, { value: 'SCHOOL_AND_COLLEGE', label: 'School & college' }] },
              { name: 'email', kind: 'email' }, { name: 'phone', kind: 'text' }, { name: 'address', kind: 'textarea' }, { name: 'website', kind: 'text' }]}
            onSubmit={async (b) => { await api.put('/settings/institution', b); toast.success('Institution saved'); qc.invalidateQueries({ queryKey: ['institution'] }); }} />)}</QueryState>
          <p className="mt-2 text-xs text-muted-foreground">Campuses, sessions and classes are managed under Academics; website branding under Website → Branding & settings.</p>
        </CardContent></Card>
        <Card><CardHeader className="flex-row items-center justify-between space-y-0"><CardTitle className="text-base">Rules & formats</CardTitle>
          <NativeSelect className="w-48" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Settings group">{DEFS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</NativeSelect></CardHeader>
          <CardContent><QueryState q={settings}>{settings.data && g[2].map(([k, label, kind]) => <SettingRow key={k} k={k} label={label} kind={kind} value={settings.data![k]} canEdit={canEdit} />)}</QueryState></CardContent></Card>
        <Card className="lg:col-span-2"><CardHeader><CardTitle className="text-base">Background jobs</CardTitle></CardHeader><CardContent>
          <QueryState q={jobs}>{jobs.data && <>
            <p className="text-sm">{jobs.data.enabledInThisProcess ? 'Scheduled jobs run in this API process.' : 'Scheduled jobs (fee reminders, scheduled publishing, message retries, backups) run in the separate worker process; this API process does not run them.'}</p>
            {Object.keys(jobs.data.lastRuns ?? {}).length > 0 && <ul className="mt-2 space-y-1 text-sm">{Object.entries(jobs.data.lastRuns).map(([k, r]: [string, any]) => <li key={k}><code>{k}</code> · {fmtDateTime(r.at)}</li>)}</ul>}
          </>}</QueryState>
        </CardContent></Card>
      </div>
    </RequirePerm>
  );
}
