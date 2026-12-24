'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api';

export interface Me {
  id: string; email: string; fullName: string; phone: string | null; emailVerifiedAt: string | null; mustChangePassword: boolean; avatarFileId: string | null;
  institutionId: string; roles: string[]; permissions: string[]; dataScope: 'ALL' | 'CAMPUS' | 'OWN_CLASSES' | 'SELF' | 'CHILDREN';
  campusIds: 'ALL' | string[]; campuses: Array<{ id: string; name: string; code: string }>; sessions: Array<{ id: string; name: string; isCurrent: boolean }>;
  studentId: string | null; guardianId: string | null; employeeId: string | null; teacherId: string | null; childStudentIds: string[]; twoFactorEnabled: boolean; locale: string;
}

interface Ctx {
  me: Me;
  can: (...perms: string[]) => boolean;
  /** campus chosen in the top bar ('' = all the user may see) */
  campusId: string;
  setCampusId: (id: string) => void;
  sessionId: string;
  setSessionId: (id: string) => void;
  isPortalUser: boolean;
  refetch: () => void;
}

const SessionCtx = createContext<Ctx | null>(null);

/** UI preference only (which campus/session filter is selected) – never application data. */
const PREF_KEY = 'es_dash_prefs';
function readPrefs(): { campusId?: string; sessionId?: string } {
  try { return JSON.parse(sessionStorage.getItem(PREF_KEY) ?? '{}'); } catch { return {}; }
}

export function SessionProvider({ children, fallback }: { children: React.ReactNode; fallback: React.ReactNode }) {
  const q = useQuery({ queryKey: ['me'], queryFn: () => api.get<Me>('/auth/me'), staleTime: 5 * 60_000, retry: false });
  const [campusId, setCampus] = useState('');
  const [sessionId, setSession] = useState('');
  const qc = useQueryClient();
  useEffect(() => {
    if (!q.data) return;
    const p = readPrefs();
    const campuses = q.data.campuses.map((c) => c.id);
    setCampus(p.campusId && campuses.includes(p.campusId) ? p.campusId : q.data.campusIds !== 'ALL' && campuses.length === 1 ? campuses[0] : '');
    const sessions = q.data.sessions.map((s) => s.id);
    setSession(p.sessionId && sessions.includes(p.sessionId) ? p.sessionId : q.data.sessions.find((s) => s.isCurrent)?.id ?? sessions[0] ?? '');
  }, [q.data]);
  const save = (patch: { campusId?: string; sessionId?: string }) => {
    try { sessionStorage.setItem(PREF_KEY, JSON.stringify({ ...readPrefs(), ...patch })); } catch { /* storage unavailable: keep in memory */ }
  };
  const setCampusId = useCallback((id: string) => { setCampus(id); save({ campusId: id }); qc.invalidateQueries({ predicate: (x) => x.queryKey[0] !== 'me' }); }, [qc]);
  const setSessionId = useCallback((id: string) => { setSession(id); save({ sessionId: id }); qc.invalidateQueries({ predicate: (x) => x.queryKey[0] !== 'me' }); }, [qc]);
  const value = useMemo<Ctx | null>(() => {
    if (!q.data) return null;
    const perms = new Set(q.data.permissions);
    return {
      me: q.data, can: (...p) => p.every((x) => perms.has(x)), campusId, setCampusId, sessionId, setSessionId,
      isPortalUser: ['SELF', 'CHILDREN'].includes(q.data.dataScope), refetch: () => q.refetch(),
    };
  }, [q.data, campusId, sessionId, setCampusId, setSessionId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!value) return <>{fallback}</>;
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useSession outside SessionProvider');
  return c;
}

/** Common query params for list screens: the campus/session chosen in the top bar. */
export function useScopeParams() {
  const { campusId, sessionId } = useSession();
  return { campusId: campusId || undefined, sessionId: sessionId || undefined };
}
