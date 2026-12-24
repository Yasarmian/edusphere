'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronDown, LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, User, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Avatar, Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Input, NativeSelect, cn,
} from '@edusphere/ui';
import { api } from '@/lib/api';
import { fmtDateTime, humanize } from '@/lib/format';
import { visibleNav } from '@/lib/nav';
import { useSession } from '@/lib/session';
import { useDebounced } from './data-table';

function Sidebar({ collapsed, onNavigate }: { collapsed: boolean; onNavigate?: () => void }) {
  const { me, can, isPortalUser } = useSession();
  const path = usePathname();
  const groups = useMemo(() => visibleNav((p) => can(p), isPortalUser, me.dataScope), [can, isPortalUser, me.dataScope]);
  const matches = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`));
  // only the most specific matching link is highlighted (e.g. /portal/fees, not also /portal)
  const best = groups.flatMap((g) => g.items.map((i) => i.href.split('?')[0])).filter(matches).sort((a, b) => b.length - a.length)[0];
  const active = (href: string) => href.split('?')[0] === best;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const g = groups.find((x) => x.items.some((i) => active(i.href)));
    if (g) setOpen((o) => ({ ...o, [g.label]: true }));
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <nav className="flex-1 space-y-1 overflow-y-auto p-2 text-sm" aria-label="Main">
      {groups.map((g) => {
        const isOpen = open[g.label] ?? g.label === 'Overview';
        const single = g.items.length === 1;
        if (collapsed) {
          return <Link key={g.label} href={g.items[0].href} onClick={onNavigate} title={g.label} className={cn('flex justify-center rounded-md p-2.5 hover:bg-white/10', g.items.some((i) => active(i.href)) && 'bg-white/15 text-[hsl(var(--accent))]')}><g.icon className="h-5 w-5" /></Link>;
        }
        return (
          <div key={g.label}>
            {single ? (
              <Link href={g.items[0].href} onClick={onNavigate} className={cn('flex items-center gap-3 rounded-md px-3 py-2 hover:bg-white/10', active(g.items[0].href) && 'bg-white/15 font-medium text-[hsl(var(--accent))]')}><g.icon className="h-4 w-4" />{g.items[0].label === 'All reports' ? 'Reports' : g.label}</Link>
            ) : (
              <>
                <button className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-start hover:bg-white/10" onClick={() => setOpen((o) => ({ ...o, [g.label]: !isOpen }))} aria-expanded={isOpen}>
                  <g.icon className="h-4 w-4" /><span className="flex-1">{g.label}</span><ChevronDown className={cn('h-4 w-4 opacity-60 transition', isOpen && 'rotate-180')} />
                </button>
                {isOpen && (
                  <div className="mb-1 ms-5 space-y-0.5 border-s border-white/15 ps-2">
                    {g.items.map((i) => (
                      <Link key={i.href} href={i.href} onClick={onNavigate} className={cn('block rounded-md px-3 py-1.5 text-white/75 hover:bg-white/10 hover:text-white', active(i.href) && 'bg-white/15 font-medium text-[hsl(var(--accent))]')}>{i.label}</Link>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        );
      })}
    </nav>
  );
}

function GlobalSearch() {
  const { can } = useSession();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const term = useDebounced(q.trim(), 300);
  const ref = useRef<HTMLDivElement>(null);
  const enabled = term.length >= 2;
  const students = useQuery({ queryKey: ['search', 'students', term], queryFn: () => api.paged<{ id: string; firstName: string; lastName: string; registrationNo: string }>('/students', { search: term, pageSize: 6 }), enabled: enabled && can('students:read') });
  const staff = useQuery({ queryKey: ['search', 'employees', term], queryFn: () => api.paged<{ id: string; firstName: string; lastName: string; employeeNo: string }>('/employees', { search: term, pageSize: 4 }), enabled: enabled && can('employees:read') });
  const invoices = useQuery({ queryKey: ['search', 'invoices', term], queryFn: () => api.paged<{ id: string; invoiceNo: string; status: string; student: { firstName: string; lastName: string } }>('/finance/invoices', { search: term, pageSize: 4 }), enabled: enabled && can('fees:read') && /\d/.test(term) });
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const go = (href: string) => { setOpen(false); setQ(''); router.push(href); };
  if (!can('students:read') && !can('employees:read')) return null;
  const hits = [
    ...(students.data?.data ?? []).map((s) => ({ key: s.id, label: `${s.firstName} ${s.lastName}`, sub: `Student · ${s.registrationNo}`, href: `/students/${s.id}` })),
    ...(staff.data?.data ?? []).map((s) => ({ key: s.id, label: `${s.firstName} ${s.lastName}`, sub: `Staff · ${s.employeeNo}`, href: `/hr/employees/${s.id}` })),
    ...(invoices.data?.data ?? []).map((s) => ({ key: s.id, label: s.invoiceNo, sub: `Challan · ${s.student.firstName} ${s.student.lastName} · ${s.status}`, href: `/finance/invoices?invoice=${s.id}` })),
  ];
  return (
    <div ref={ref} className="relative hidden w-full max-w-sm md:block">
      <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
      <Input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} placeholder="Search students, staff, challans…" className="ps-8" aria-label="Global search" />
      {open && enabled && (
        <div className="absolute z-50 mt-1 w-full overflow-hidden rounded-md border bg-popover shadow-lg">
          {hits.length === 0 ? <p className="p-3 text-sm text-muted-foreground">{students.isFetching || staff.isFetching ? 'Searching…' : 'No matches'}</p> : hits.map((h) => (
            <button key={h.key} className="block w-full px-3 py-2 text-start text-sm hover:bg-secondary" onClick={() => go(h.href)}><p className="font-medium">{h.label}</p><p className="text-xs text-muted-foreground">{h.sub}</p></button>
          ))}
        </div>
      )}
    </div>
  );
}

function Notifications() {
  const qc = useQueryClient();
  const router = useRouter();
  const q = useQuery({ queryKey: ['notifications'], queryFn: () => api.get<{ items: Array<{ id: string; title: string; body: string; link: string | null; readAt: string | null; createdAt: string }>; unread: number }>('/notifications'), refetchInterval: 60_000 });
  const read = async (ids: string[] | 'all') => { await api.post('/notifications/read', { ids }); qc.invalidateQueries({ queryKey: ['notifications'] }); };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications (${q.data?.unread ?? 0} unread)`}>
          <Bell className="h-5 w-5" />{(q.data?.unread ?? 0) > 0 && <span className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-white">{Math.min(q.data!.unread, 99)}</span>}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <div className="flex items-center justify-between px-2 py-1.5"><DropdownMenuLabel className="p-0">Notifications</DropdownMenuLabel>{(q.data?.unread ?? 0) > 0 && <button className="text-xs text-primary hover:underline" onClick={() => read('all')}>Mark all read</button>}</div>
        <DropdownMenuSeparator />
        <div className="max-h-96 overflow-y-auto">
          {q.data?.items.length ? q.data.items.slice(0, 12).map((n) => (
            <DropdownMenuItem key={n.id} className="flex-col items-start gap-0.5" onClick={() => { if (!n.readAt) read([n.id]); if (n.link) router.push(n.link); }}>
              <span className={cn('text-sm', !n.readAt && 'font-semibold')}>{n.title}</span>
              <span className="line-clamp-2 text-xs text-muted-foreground">{n.body}</span>
              <span className="text-[10px] text-muted-foreground">{fmtDateTime(n.createdAt)}</span>
            </DropdownMenuItem>
          )) : <p className="p-4 text-center text-sm text-muted-foreground">You're all caught up.</p>}
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => router.push('/notifications')}>View all</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { me, campusId, setCampusId, sessionId, setSessionId, isPortalUser } = useSession();
  const { resolvedTheme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const router = useRouter();
  const qc = useQueryClient();
  const logout = async () => {
    try { await api.post('/auth/logout'); } finally { qc.clear(); router.replace('/login'); }
  };
  useEffect(() => { if (me.mustChangePassword) router.replace('/profile?mustChange=1'); }, [me.mustChangePassword, router]);
  const brand = (
    <div className="flex h-16 items-center gap-2 border-b border-white/10 px-4">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[hsl(var(--accent))] font-bold text-[hsl(var(--primary))]">E</div>
      {!collapsed && <div className="min-w-0"><p className="truncate font-semibold leading-tight">EduSphere</p><p className="truncate text-[11px] text-white/60">{me.campuses.length === 1 ? me.campuses[0].name : 'Management System'}</p></div>}
    </div>
  );
  return (
    <div className="flex min-h-screen bg-muted/30">
      <aside className={cn('sticky top-0 hidden h-screen shrink-0 flex-col bg-[hsl(var(--primary))] text-white transition-all lg:flex print:hidden', collapsed ? 'w-16' : 'w-64')}>
        {brand}
        <Sidebar collapsed={collapsed} />
        <button onClick={() => setCollapsed((c) => !c)} className="flex items-center gap-2 border-t border-white/10 p-3 text-xs text-white/70 hover:text-white" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          {collapsed ? <PanelLeftOpen className="mx-auto h-4 w-4" /> : <><PanelLeftClose className="h-4 w-4" /> Collapse</>}
        </button>
      </aside>
      {mobile && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal>
          <div className="absolute inset-0 bg-black/50" onClick={() => setMobile(false)} />
          <aside className="absolute inset-y-0 start-0 flex w-72 flex-col bg-[hsl(var(--primary))] text-white">
            <button className="absolute end-3 top-5" onClick={() => setMobile(false)} aria-label="Close menu"><X className="h-5 w-5" /></button>
            {brand}<Sidebar collapsed={false} onNavigate={() => setMobile(false)} />
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur print:hidden">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu"><Menu /></Button>
          <GlobalSearch />
          <div className="ms-auto flex items-center gap-2">
            {!isPortalUser && me.campuses.length > 1 && (
              <NativeSelect value={campusId} onChange={(e) => setCampusId(e.target.value)} className="hidden h-9 w-44 sm:block" aria-label="Campus">
                {me.campusIds === 'ALL' && <option value="">All campuses</option>}
                {me.campuses.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </NativeSelect>
            )}
            {!isPortalUser && (
              <NativeSelect value={sessionId} onChange={(e) => setSessionId(e.target.value)} className="hidden h-9 w-36 sm:block" aria-label="Academic session">
                {me.sessions.map((s) => <option key={s.id} value={s.id}>{s.name}{s.isCurrent ? ' •' : ''}</option>)}
              </NativeSelect>
            )}
            <Button variant="ghost" size="icon" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')} aria-label="Toggle dark mode">{resolvedTheme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</Button>
            <Notifications />
            <DropdownMenu>
              <DropdownMenuTrigger asChild><button className="flex items-center gap-2 rounded-full p-0.5 hover:bg-secondary" aria-label="Account menu"><Avatar name={me.fullName} /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel><p className="truncate">{me.fullName}</p><p className="truncate text-xs font-normal text-muted-foreground">{me.roles.map((r) => humanize(r.toLowerCase())).join(', ')}</p></DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.push('/profile')}><User className="h-4 w-4" /> Profile & security</DropdownMenuItem>
                <DropdownMenuItem onClick={logout} className="text-destructive"><LogOut className="h-4 w-4" /> Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1600px] flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}
