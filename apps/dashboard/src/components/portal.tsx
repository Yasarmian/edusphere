'use client';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState } from 'react';
import { NativeSelect } from '@edusphere/ui';
import { QueryState } from '@/components/page';
import { api } from '@/lib/api';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Child {
  id: string; firstName: string; lastName: string; registrationNo: string; status: string;
  enrollment: { sectionId: string; rollNo: string | null; class: { name: string }; section: { name: string }; session: { id: string; name: string } } | null;
  attendance30d: string | null; outstanding: string; nextDue: string | null; latestResult: { id: string; percentage: string; grade: string; examination: { name: string } } | null; announcements: number;
}
const KEY = 'es_portal_child';
const Ctx = createContext<{ child: Child; children: Child[] } | null>(null);
export const usePortalChild = () => useContext(Ctx)!;

/** Loads the signed-in student or the parent's linked children and remembers which child is selected (UI preference only). */
export function PortalScope({ children }: { children: React.ReactNode }) {
  const q = useQuery({ queryKey: ['portal-children'], queryFn: () => api.get<Child[]>('/portal/children') });
  const [id, setId] = useState('');
  useEffect(() => {
    if (!q.data?.length) return;
    let saved = ''; try { saved = sessionStorage.getItem(KEY) ?? ''; } catch { /* no storage */ }
    setId(q.data.some((c) => c.id === saved) ? saved : q.data[0].id);
  }, [q.data]);
  const child = q.data?.find((c) => c.id === id);
  return (
    <QueryState q={q}>
      {q.data?.length === 0 ? <p className="text-sm text-muted-foreground">No student is linked to your account yet. Please contact the school office.</p> : child && (
        <Ctx.Provider value={{ child, children: q.data! }}>
          {q.data!.length > 1 && (
            <div className="mb-4 flex items-center gap-2"><span className="text-sm text-muted-foreground">Child:</span>
              <NativeSelect className="w-72" value={id} onChange={(e) => { setId(e.target.value); try { sessionStorage.setItem(KEY, e.target.value); } catch { /* ignore */ } }} aria-label="Select child">
                {q.data!.map((c) => <option key={c.id} value={c.id}>{c.firstName} {c.lastName}{c.enrollment ? ` · ${c.enrollment.class.name} ${c.enrollment.section.name}` : ''}</option>)}
              </NativeSelect></div>
          )}
          {children}
        </Ctx.Provider>
      )}
    </QueryState>
  );
}
