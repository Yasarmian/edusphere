'use client';
import { Download, FileUp } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button, Card, CardContent, Field } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { RelationSelect } from '@/components/form';
import { PageHeader, RequirePerm } from '@/components/page';
import { api, errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';

interface Report { dryRun: boolean; total: number; succeeded: number; failed: number; rows: Array<{ row: number; ok: boolean; registrationNo?: string; errors?: string[] }> }
const COLUMNS = ['firstName', 'lastName', 'fatherName', 'gender', 'dateOfBirth', 'classCode', 'sectionName', 'guardianName', 'guardianPhone', 'guardianRelation', 'guardianCnic', 'bForm', 'phone', 'email', 'address', 'admissionDate'];

export default function ImportStudents() {
  const { campusId: c0, sessionId: s0, me } = useSession();
  const [campusId, setCampusId] = useState(c0 || me.campuses[0]?.id || '');
  const [sessionId, setSessionId] = useState(s0);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (dryRun: boolean) => {
    if (!file) return toast.error('Choose a file first');
    setBusy(true);
    try {
      const fd = new FormData(); fd.append('file', file, file.name);
      const r = await api.post<Report>(`/students/import?campusId=${campusId}&sessionId=${sessionId}&dryRun=${dryRun}`, fd);
      setReport(r);
      toast[r.failed ? 'warning' : 'success'](dryRun ? `Checked ${r.total} rows: ${r.succeeded} valid, ${r.failed} with errors` : `Imported ${r.succeeded} of ${r.total} students`);
    } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
  };
  const template = () => {
    const sample = ['Ali', 'Raza', 'Muhammad Raza', 'MALE', '2015-03-14', 'G3', 'A', 'Muhammad Raza', '03001234567', 'Father', '', '', '', '', 'Model Town, Lahore', ''];
    const blob = new Blob([`${COLUMNS.join(',')}\n${sample.join(',')}\n`], { type: 'text/csv' });
    Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'student-import-template.csv' }).click();
  };
  return (
    <RequirePerm perm="students:import">
      <PageHeader title="Bulk import students" description="Upload CSV or Excel. Validate first — nothing is saved until you confirm the import. Each row is saved in its own transaction." crumbs={[{ label: 'Students', href: '/students' }, { label: 'Import' }]}
        actions={<Button variant="outline" onClick={template}><Download /> CSV template</Button>} />
      <Card><CardContent className="space-y-4 p-6">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Campus" required><RelationSelect f={{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' } }} value={campusId} onChange={setCampusId} /></Field>
          <Field label="Session" required><RelationSelect f={{ name: 'sessionId', kind: 'relation', required: true, relation: { path: 'academic-sessions', labelField: 'name' } }} value={sessionId} onChange={setSessionId} /></Field>
          <Field label="File (.csv or .xlsx, max 2000 rows)" required><input type="file" accept=".csv,.xlsx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setReport(null); }} className="text-sm" /></Field>
        </div>
        <p className="text-xs text-muted-foreground">Required columns: firstName, lastName, fatherName, gender (MALE/FEMALE), dateOfBirth (YYYY-MM-DD), classCode, sectionName, guardianName, guardianPhone. Class codes are listed under Academics → Classes.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => run(true)} loading={busy}>Validate</Button>
          <Button onClick={() => run(false)} loading={busy} disabled={!report?.dryRun || report.succeeded === 0}><FileUp /> Import {report?.dryRun ? `${report.succeeded} valid rows` : ''}</Button>
        </div>
      </CardContent></Card>
      {report && (
        <div className="mt-6 space-y-3">
          <div className="flex gap-2"><Badge variant="secondary">{report.total} rows</Badge><Badge variant="success">{report.succeeded} {report.dryRun ? 'valid' : 'imported'}</Badge>{report.failed > 0 && <Badge variant="destructive">{report.failed} with errors</Badge>}</div>
          <SimpleTable<any> rows={report.rows.filter((r) => !r.ok || !report.dryRun)} rowKey={(r) => String(r.row)} empty="All rows are valid." columns={[{ key: 'row', header: 'Row' }, { key: 'ok', header: 'Result', cell: (r) => r.ok ? <Badge variant="success">{r.registrationNo ?? 'OK'}</Badge> : <Badge variant="destructive">Error</Badge> }, { key: 'errors', header: 'Details', cell: (r) => r.errors?.join('; ') }]} />
        </div>
      )}
    </RequirePerm>
  );
}
