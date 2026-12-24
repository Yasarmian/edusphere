'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DatabaseBackup, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button, StatusBadge } from '@edusphere/ui';
import { SimpleTable } from '@/components/data-table';
import { Can, PageHeader, QueryState, RequirePerm, useAction } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';

/* eslint-disable @typescript-eslint/no-explicit-any */
const size = (b: string | null) => (b ? `${(Number(b) / 1024 / 1024).toFixed(2)} MB` : '—');

export default function Backups() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['backups'], queryFn: () => api.get<any[]>('/system/backups'), refetchInterval: (x) => (x.state.data?.some((b: any) => b.status === 'RUNNING') ? 3000 : false) });
  const create = useAction(() => api.post<any>('/system/backups'), { success: (r: any) => (r.status === 'SUCCEEDED' ? 'Backup created and encrypted' : `Backup ${String(r.status).toLowerCase()}`), invalidate: [['backups']] });
  return (
    <RequirePerm perm="backup:read">
      <PageHeader title="Backups" description="Encrypted PostgreSQL dumps (pg_dump custom format, AES-256-GCM). Daily backups run in the worker; restoring is done from the server command line (see BACKUP_AND_RESTORE.md) so it cannot be triggered from a browser."
        crumbs={[{ label: 'Administration' }, { label: 'Backups' }]} actions={<Can perm="backup:create"><Button loading={create.isPending} onClick={() => create.mutate()}><DatabaseBackup /> Back up now</Button></Can>} />
      <QueryState q={q}>
        <SimpleTable<any> rows={q.data} empty="No backups yet" columns={[
          { key: 'startedAt', header: 'Started', cell: (b) => fmtDateTime(b.startedAt) }, { key: 'trigger', header: 'Trigger' }, { key: 'status', header: 'Status', cell: (b) => <StatusBadge status={b.status} /> },
          { key: 'sizeBytes', header: 'Size', cell: (b) => size(b.sizeBytes) }, { key: 'fileName', header: 'File', cell: (b) => <code className="text-xs">{b.fileName}</code> },
          { key: 'checksum', header: 'SHA-256', cell: (b) => <code className="text-xs">{b.checksum?.slice(0, 12)}</code> }, { key: 'verifiedAt', header: 'Verified', cell: (b) => (b.verifiedAt ? fmtDateTime(b.verifiedAt) : '—') }, { key: 'error', header: 'Error', cell: (b) => <span className="text-xs text-destructive">{b.error}</span> },
          { key: 'v', header: '', cell: (b) => b.status === 'SUCCEEDED' && <Button size="sm" variant="outline" onClick={async () => { try { const r = await api.post<any>(`/system/backups/${b.id}/verify`); toast.success(`Verified: checksum matches, decrypts, ${r.tablesWithData} tables readable`); } catch (e) { toast.error((e as Error).message); } qc.invalidateQueries({ queryKey: ['backups'] }); }}><ShieldCheck /> Verify</Button> },
        ]} />
      </QueryState>
    </RequirePerm>
  );
}
