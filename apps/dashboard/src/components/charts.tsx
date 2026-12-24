'use client';
import { Table2, BarChart3 } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle, EmptyState } from '@edusphere/ui';
import { SimpleTable } from './data-table';

export const SERIES = ['var(--series-1)', 'var(--series-2)', 'var(--series-3)', 'var(--series-4)', 'var(--series-5)', 'var(--series-6)'];
export interface Series { key: string; label: string; format?: (v: number) => string }

const axis = { tickLine: false, axisLine: false, stroke: 'hsl(var(--muted-foreground))' } as const;
const compact = (v: number) => Intl.NumberFormat('en-PK', { notation: 'compact', maximumFractionDigits: 1 }).format(v);
const tooltipStyle = { contentStyle: { fontSize: 12, borderRadius: 8 }, cursor: { fill: 'hsl(var(--muted))', opacity: 0.5 } };

/** Card with a chart/table toggle so values are never available by colour alone. */
export function ChartCard({ title, description, data, xKey, series, kind = 'bar', height = 260, horizontal }: {
  title: string; description?: string; data: Array<Record<string, unknown>> | undefined; xKey: string; series: Series[]; kind?: 'bar' | 'line'; height?: number; horizontal?: boolean;
}) {
  const [table, setTable] = useState(false);
  const rows = data ?? [];
  const fmt = (s: Series, v: unknown) => (s.format ? s.format(Number(v)) : Number(v).toLocaleString('en-PK'));
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between space-y-0 pb-2">
        <div><CardTitle className="text-base">{title}</CardTitle>{description && <p className="text-xs text-muted-foreground">{description}</p>}</div>
        <button className="rounded p-1 text-muted-foreground hover:bg-secondary" onClick={() => setTable((t) => !t)} aria-label={table ? 'Show chart' : 'Show data table'} title={table ? 'Show chart' : 'Show data table'}>
          {table ? <BarChart3 className="h-4 w-4" /> : <Table2 className="h-4 w-4" />}
        </button>
      </CardHeader>
      <CardContent>
        {!rows.length ? <EmptyState title="No data for these filters" /> : table ? (
          <div className="max-h-72 overflow-y-auto"><SimpleTable<any> rows={rows} rowKey={(_, i) => String(i)} columns={[{ key: xKey, header: '' }, ...series.map((s) => ({ key: s.key, header: s.label, cell: (r: Record<string, unknown>) => fmt(s, r[s.key]) }))]} /></div>
        ) : (
          <div style={{ height }} role="img" aria-label={`${title} chart`}>
            <ResponsiveContainer width="100%" height="100%">
              {kind === 'line' ? (
                <LineChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey={xKey} {...axis} minTickGap={16} />
                  <YAxis {...axis} width={48} tickFormatter={compact} />
                  <Tooltip {...tooltipStyle} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '3 3' }} formatter={(v, n) => { const s = series.find((x) => x.label === n); return s ? fmt(s, v) : String(v); }} />
                  {series.length > 1 && <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />}
                  {series.map((s, i) => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={SERIES[i]} strokeWidth={2} dot={rows.length < 16 ? { r: 3 } : false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'hsl(var(--card))' }} />)}
                </LineChart>
              ) : (
                <BarChart data={rows} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 12, left: horizontal ? 8 : 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
                  <CartesianGrid vertical={horizontal} horizontal={!horizontal} stroke="var(--chart-grid)" />
                  {/* Recharts only recognises axes that are direct children (no fragments) */}
                  {horizontal ? <XAxis type="number" {...axis} tickFormatter={compact} /> : <XAxis dataKey={xKey} {...axis} interval="preserveStartEnd" minTickGap={8} />}
                  {horizontal ? <YAxis type="category" dataKey={xKey} {...axis} width={150} interval={0} tick={{ fontSize: 11 }} /> : <YAxis {...axis} width={48} tickFormatter={compact} />}
                  <Tooltip {...tooltipStyle} formatter={(v, n) => { const s = series.find((x) => x.label === n); return s ? fmt(s, v) : String(v); }} />
                  {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
                  {series.map((s, i) => <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES[i]} radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]} maxBarSize={36} />)}
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export const money = (v: number) => `Rs. ${v.toLocaleString('en-PK', { maximumFractionDigits: 0 })}`;
export const pct = (v: number) => `${v.toFixed(1)}%`;
