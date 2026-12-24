'use client';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import Link from 'next/link';
import { ChevronRight, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Button, ConfirmDialog, ErrorState, Skeleton, cn } from '@edusphere/ui';
import { errorMessage } from '@/lib/api';
import { useSession } from '@/lib/session';

export function PageHeader({ title, description, actions, crumbs }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; crumbs?: Array<{ label: string; href?: string }> }) {
  return (
    <div className="mb-6 space-y-2">
      {crumbs && (
        <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          {crumbs.map((c, i) => (
            <span key={i} className="flex items-center gap-1">{i > 0 && <ChevronRight className="h-3 w-3 rtl:rotate-180" />}{c.href ? <Link href={c.href} className="hover:text-foreground">{c.label}</Link> : <span>{c.label}</span>}</span>
          ))}
        </nav>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}

export function Loading({ rows = 6 }: { rows?: number }) {
  return <div className="space-y-2" aria-busy>{Array.from({ length: rows }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>;
}

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-4 w-4 animate-spin', className)} />;
}

export function QueryState({ q, children, empty }: { q: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown }; children: React.ReactNode; empty?: React.ReactNode }) {
  if (q.isLoading) return <Loading />;
  if (q.isError) return <ErrorState message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  return <>{empty ?? children}</>;
}

/** Shows children only if the user has every listed permission. */
export function Can({ perm, children, fallback = null }: { perm: string | string[]; children: React.ReactNode; fallback?: React.ReactNode }) {
  const { can } = useSession();
  return <>{can(...(Array.isArray(perm) ? perm : [perm])) ? children : fallback}</>;
}

export function Forbidden() {
  return <ErrorState title="You don't have access to this page" message="Ask an administrator if you need this permission." />;
}

/** Guards a whole page by permission. */
export function RequirePerm({ perm, children }: { perm: string | string[]; children: React.ReactNode }) {
  return <Can perm={perm} fallback={<Forbidden />}>{children}</Can>;
}

/**
 * Mutation helper: runs an API call, toasts success, refreshes the listed queries.
 * Errors are toasted centrally (see Providers).
 */
export function useAction<TVars = void, TRes = unknown>(fn: (v: TVars) => Promise<TRes>, opts: { success?: string | ((r: TRes) => string); invalidate?: QueryKey[]; onSuccess?: (r: TRes, v: TVars) => void } = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r, v) => {
      if (opts.success) toast.success(typeof opts.success === 'function' ? opts.success(r) : opts.success);
      for (const k of opts.invalidate ?? []) qc.invalidateQueries({ queryKey: k });
      opts.onSuccess?.(r, v);
    },
  });
}

/** A button that asks for confirmation before running an action. */
export function ConfirmButton({ children, title, description, confirmLabel, destructive, onConfirm, variant = 'outline', size = 'sm', disabled, reason }: {
  children: React.ReactNode; title: string; description?: string; confirmLabel?: string; destructive?: boolean; onConfirm: (reason?: string) => Promise<unknown> | void;
  variant?: 'default' | 'outline' | 'destructive' | 'secondary' | 'ghost' | 'accent'; size?: 'sm' | 'default' | 'icon' | 'lg'; disabled?: boolean; reason?: boolean | string;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  return (
    <>
      <Button variant={variant} size={size} disabled={disabled} onClick={() => setOpen(true)}>{children}</Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title={title} description={description} confirmLabel={confirmLabel} destructive={destructive} loading={busy}
        onConfirm={async () => {
          if (reason && text.trim().length < 3) { toast.error('Please enter a reason'); return; }
          setBusy(true);
          try { await onConfirm(reason ? text.trim() : undefined); setOpen(false); setText(''); } catch (e) { toast.error(errorMessage(e)); } finally { setBusy(false); }
        }}>
        {reason && <textarea className="min-h-20 w-full rounded-md border bg-background p-2 text-sm" placeholder={typeof reason === 'string' ? reason : 'Reason'} value={text} onChange={(e) => setText(e.target.value)} />}
      </ConfirmDialog>
    </>
  );
}

export function KeyValue({ items, cols = 2 }: { items: Array<[string, React.ReactNode]>; cols?: 2 | 3 | 4 }) {
  return (
    <dl className={cn('grid gap-x-6 gap-y-3 text-sm', cols === 2 ? 'sm:grid-cols-2' : cols === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2 lg:grid-cols-4')}>
      {items.map(([k, v]) => (
        <div key={k} className="min-w-0"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="mt-0.5 break-words font-medium">{v ?? '—'}</dd></div>
      ))}
    </dl>
  );
}
