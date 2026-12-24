'use client';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Field, Input, NativeSelect } from '@edusphere/ui';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useDebounced } from './data-table';
import { RelationSelect } from './form';

export interface StudentLite { id: string; registrationNo: string; firstName: string; lastName: string; fatherName?: string; status?: string; enrollments?: Array<{ class: { name: string }; section: { name: string } }> }

/** Type-ahead student search (registration no., name, phone). */
export function StudentPicker({ value, onChange, label = 'Student', required }: { value: StudentLite | null; onChange: (s: StudentLite | null) => void; label?: string; required?: boolean }) {
  const { campusId } = useSession();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const term = useDebounced(q.trim(), 250);
  const ref = useRef<HTMLDivElement>(null);
  const res = useQuery({ queryKey: ['student-picker', term, campusId], queryFn: () => api.paged<StudentLite>('/students', { search: term, pageSize: 8, campusId: campusId || undefined }), enabled: term.length >= 2 });
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  return (
    <Field label={label} required={required}>
      {value ? (
        <div className="flex h-9 items-center justify-between rounded-md border bg-secondary/40 px-3 text-sm">
          <span className="truncate"><b>{value.firstName} {value.lastName}</b> · {value.registrationNo}{value.enrollments?.[0] ? ` · ${value.enrollments[0].class.name} ${value.enrollments[0].section.name}` : ''}</span>
          <button type="button" onClick={() => onChange(null)} aria-label="Clear student"><X className="h-4 w-4" /></button>
        </div>
      ) : (
        <div ref={ref} className="relative">
          <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input className="ps-8" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} placeholder="Registration no., name or phone" />
          {open && term.length >= 2 && (
            <div className="absolute z-50 mt-1 max-h-72 w-full overflow-y-auto rounded-md border bg-popover shadow-lg">
              {res.isLoading ? <p className="p-3 text-sm text-muted-foreground">Searching…</p> : res.data?.data.length ? res.data.data.map((s) => (
                <button type="button" key={s.id} className="block w-full px-3 py-2 text-start text-sm hover:bg-secondary" onClick={() => { onChange(s); setOpen(false); setQ(''); }}>
                  <p className="font-medium">{s.firstName} {s.lastName} <span className="text-muted-foreground">s/d/o {s.fatherName}</span></p>
                  <p className="text-xs text-muted-foreground">{s.registrationNo}{s.enrollments?.[0] ? ` · ${s.enrollments[0].class.name} ${s.enrollments[0].section.name}` : ''} · {s.status}</p>
                </button>
              )) : <p className="p-3 text-sm text-muted-foreground">No students found</p>}
            </div>
          )}
        </div>
      )}
    </Field>
  );
}

/** Class → section cascade used by attendance, marks, reports and filters. */
export function ClassSectionPicker({ classId, sectionId, onChange, requireSection, labels = true }: { classId: string; sectionId: string; onChange: (v: { classId: string; sectionId: string }) => void; requireSection?: boolean; labels?: boolean }) {
  return (
    <>
      <Field label={labels ? 'Class' : undefined} className="w-48">
        <RelationSelect f={{ name: 'classId', kind: 'relation', required: requireSection, relation: { path: 'classes', labelField: 'name' } }} value={classId} onChange={(v) => onChange({ classId: v, sectionId: '' })} placeholder={requireSection ? 'Select class' : 'All classes'} />
      </Field>
      <Field label={labels ? 'Section' : undefined} className="w-40">
        {classId ? (
          <RelationSelect key={classId} f={{ name: 'sectionId', kind: 'relation', required: requireSection, relation: { path: 'sections', labelField: 'name', params: { classId } } }} value={sectionId} onChange={(v) => onChange({ classId, sectionId: v })} placeholder={requireSection ? 'Select section' : 'All sections'} />
        ) : <NativeSelect disabled><option>Choose class first</option></NativeSelect>}
      </Field>
    </>
  );
}

/** Opens a short-lived signed URL for a private file (documents, photos). */
export async function openPrivateFile(fileId: string) {
  const r = await api.get<{ url: string }>(`/files/${fileId}/url`);
  window.open(r.url, '_blank', 'noopener');
}

export function usePrivateFileUrl(fileId: string | null | undefined) {
  return useQuery({ queryKey: ['file-url', fileId], queryFn: () => api.get<{ url: string }>(`/files/${fileId}/url`).then((r) => r.url), enabled: !!fileId, staleTime: 240_000 });
}
