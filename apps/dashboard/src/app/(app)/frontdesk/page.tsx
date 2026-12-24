'use client';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, Printer, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Badge, Button } from '@edusphere/ui';
import { DataTable } from '@/components/data-table';
import { FormDialog } from '@/components/form';
import { Can, PageHeader, RequirePerm } from '@/components/page';
import { api } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import { useSession } from '@/lib/session';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function FrontDesk() {
  const { campusId, me } = useSession();
  const qc = useQueryClient();
  const [inside, setInside] = useState(false);
  const [adding, setAdding] = useState(false);
  const refresh = () => qc.invalidateQueries({ queryKey: ['/frontdesk/visitors'] });
  return (
    <RequirePerm perm="frontdesk:read">
      <PageHeader title="Visitors" description="Gate register with printable visitor passes." crumbs={[{ label: 'Front desk' }, { label: 'Visitors' }]} actions={<Can perm="frontdesk:create"><Button onClick={() => setAdding(true)}><UserPlus /> Check in visitor</Button></Can>} />
      <DataTable<any> path="/frontdesk/visitors" params={{ inside: inside || undefined, campusId: campusId || undefined }} searchPlaceholder="Name, phone, pass no."
        toolbar={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={inside} onChange={(e) => setInside(e.target.checked)} /> Currently inside</label>}
        columns={[{ key: 'passNo', header: 'Pass' }, { key: 'fullName', header: 'Visitor' }, { key: 'phone', header: 'Phone' }, { key: 'purpose', header: 'Purpose' }, { key: 'personToMeet', header: 'To meet' }, { key: 'checkIn', header: 'In', cell: (v) => fmtDateTime(v.checkIn) }, { key: 'checkOut', header: 'Out', cell: (v) => (v.checkOut ? fmtDateTime(v.checkOut) : <Badge variant="warning">inside</Badge>) }]}
        rowActions={(v) => <>
          <Can perm="frontdesk:print"><Button variant="ghost" size="icon" title="Print pass" onClick={() => api.download(`/frontdesk/visitors/${v.id}/pass.pdf`)}><Printer className="h-4 w-4" /></Button></Can>
          {!v.checkOut && <Can perm="frontdesk:update"><Button variant="ghost" size="icon" title="Check out" onClick={async () => { await api.post(`/frontdesk/visitors/${v.id}/checkout`); toast.success('Checked out'); refresh(); }}><LogOut className="h-4 w-4" /></Button></Can>}
        </>} />
      <FormDialog open={adding} onOpenChange={setAdding} title="Visitor check-in"
        fields={[{ name: 'campusId', kind: 'relation', required: true, relation: { path: 'campuses', labelField: 'name' }, default: campusId || me.campuses[0]?.id }, { name: 'fullName', kind: 'text', required: true }, { name: 'phone', kind: 'text' }, { name: 'cnic', label: 'CNIC', kind: 'text', nullable: true, hint: 'Stored encrypted' }, { name: 'purpose', kind: 'text', required: true }, { name: 'personToMeet', kind: 'text' }]}
        onSubmit={async (b) => { const r = await api.post<any>('/frontdesk/visitors', b); toast.success(`Pass ${r.passNo} issued`); setAdding(false); refresh(); api.download(`/frontdesk/visitors/${r.id}/pass.pdf`).catch(() => undefined); }} />
    </RequirePerm>
  );
}
