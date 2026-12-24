'use client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, Printer, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Button, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, EmptyState, ErrorState, Input, Pagination, Skeleton, Table, TBody, TD, TH, THead, TR, cn,
} from '@edusphere/ui';
import { api, errorMessage, type Paged } from '@/lib/api';

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  cell?: (row: T) => React.ReactNode;
  /** server sort field; omit for unsortable columns */
  sort?: string;
  className?: string;
}

export function useDebounced<T>(v: T, ms = 350) {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}

function get(row: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), row);
}

/**
 * Server-driven table: pagination, search, sorting and filters are all evaluated by the API.
 * `params` (filters) are part of the query key so changing them refetches.
 */
export function DataTable<T extends { id?: string }>({
  path, params, columns, searchable = true, searchPlaceholder = 'Search…', toolbar, rowActions, onRowClick, exportPath, pageSize = 20, emptyText, queryKey, defaultSort,
}: {
  path: string; params?: Record<string, unknown>; columns: Column<T>[]; searchable?: boolean; searchPlaceholder?: string; toolbar?: React.ReactNode;
  rowActions?: (row: T) => React.ReactNode; onRowClick?: (row: T) => void; exportPath?: string; pageSize?: number; emptyText?: string; queryKey?: unknown[];
  defaultSort?: { sort: string; order: 'asc' | 'desc' };
}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ sort: string; order: 'asc' | 'desc' } | null>(defaultSort ?? null);
  const q = useDebounced(search);
  const allParams = { ...params, page, pageSize, search: q || undefined, ...(sort ?? {}) };
  useEffect(() => setPage(1), [q, JSON.stringify(params)]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = useQuery({ queryKey: [...(queryKey ?? [path]), allParams], queryFn: () => api.paged<T>(path, allParams), placeholderData: keepPreviousData });

  const toggleSort = (field: string) => setSort((s) => (s?.sort === field ? (s.order === 'asc' ? { sort: field, order: 'desc' } : null) : { sort: field, order: 'asc' }));
  const doExport = (format: 'csv' | 'xlsx' | 'pdf') => api.download(exportPath!, { ...params, search: q || undefined, format }, { open: format === 'pdf' });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {searchable && (
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute start-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={searchPlaceholder} className="ps-8" aria-label="Search" />
          </div>
        )}
        {toolbar}
        {exportPath && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="ms-auto"><Download /> Export</Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => doExport('csv')}>CSV</DropdownMenuItem>
              <DropdownMenuItem onClick={() => doExport('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
              <DropdownMenuItem onClick={() => doExport('pdf')}><Printer className="h-4 w-4" /> PDF / Print</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {query.isError ? <ErrorState message={errorMessage(query.error)} onRetry={() => query.refetch()} /> : (
        <div className={cn('overflow-x-auto rounded-lg border bg-card', query.isFetching && !query.isLoading && 'opacity-70')}>
          <Table>
            <THead>
              <TR>
                {columns.map((c) => (
                  <TH key={c.key} className={c.className}>
                    {c.sort ? (
                      <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => toggleSort(c.sort!)}>
                        {c.header}{sort?.sort === c.sort ? (sort.order === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-40" />}
                      </button>
                    ) : c.header}
                  </TH>
                ))}
                {rowActions && <TH className="w-px text-end">Actions</TH>}
              </TR>
            </THead>
            <TBody>
              {query.isLoading && Array.from({ length: 6 }).map((_, i) => <TR key={i}><TD colSpan={columns.length + (rowActions ? 1 : 0)}><Skeleton className="h-5 w-full" /></TD></TR>)}
              {query.data?.data.map((row, i) => (
                <TR key={row.id ?? i} className={cn(onRowClick && 'cursor-pointer focus-visible:bg-secondary focus-visible:outline-none')} onClick={onRowClick ? () => onRowClick(row) : undefined}
                  {...(onRowClick ? { tabIndex: 0, onKeyDown: (e: React.KeyboardEvent) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); onRowClick(row); } } } : {})}>
                  {columns.map((c) => <TD key={c.key} className={c.className}>{c.cell ? c.cell(row) : fmtCell(get(row, c.key))}</TD>)}
                  {rowActions && <TD className="whitespace-nowrap text-end" onClick={(e) => e.stopPropagation()}><div className="flex justify-end gap-1">{rowActions(row)}</div></TD>}
                </TR>
              ))}
            </TBody>
          </Table>
          {query.data && query.data.data.length === 0 && <div className="p-4"><EmptyState title={emptyText ?? (q ? 'No matching records' : 'No records yet')} /></div>}
        </div>
      )}
      {query.data && query.data.meta.totalPages > 1 && <Pagination page={page} totalPages={query.data.meta.totalPages} total={query.data.meta.total} onPage={setPage} />}
      {query.data && query.data.meta.totalPages <= 1 && query.data.meta.total > 0 && <p className="px-1 text-xs text-muted-foreground">{query.data.meta.total} record{query.data.meta.total === 1 ? '' : 's'}</p>}
    </div>
  );
}

export function fmtCell(v: unknown): React.ReactNode {
  if (v === null || v === undefined || v === '') return <span className="text-muted-foreground">—</span>;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) {
    const d = new Date(v);
    return /T00:00:00(\.000)?Z$/.test(v) ? d.toLocaleDateString('en-PK', { timeZone: 'UTC', dateStyle: 'medium' }) : d.toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' });
  }
  if (typeof v === 'object') return <span className="text-muted-foreground">{Array.isArray(v) ? `${v.length} item(s)` : ((v as { name?: string; title?: string }).name ?? (v as { title?: string }).title ?? '…')}</span>;
  return String(v);
}

/** Simple client-side table for small arrays returned by non-paged endpoints. */
export function SimpleTable<T>({ rows, columns, empty = 'No records', rowKey }: { rows: T[] | undefined; columns: Column<NoInfer<T>>[]; empty?: string; rowKey?: (r: NoInfer<T>, i: number) => string }) {
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <Table>
        <THead><TR>{columns.map((c) => <TH key={c.key} className={c.className}>{c.header}</TH>)}</TR></THead>
        <TBody>{(rows ?? []).map((r, i) => <TR key={rowKey ? rowKey(r, i) : (r as { id?: string }).id ?? i}>{columns.map((c) => <TD key={c.key} className={c.className}>{c.cell ? c.cell(r) : fmtCell(get(r, c.key))}</TD>)}</TR>)}</TBody>
      </Table>
      {rows && rows.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">{empty}</p>}
    </div>
  );
}
