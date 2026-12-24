'use client';
import { cn } from '@edusphere/ui';

export const DAYS = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;
export interface GridSlot { id?: string; day: string; periodNo: number; label: string; sub?: string; warn?: boolean }
export interface Period { periodNo: number; startTime: string; endTime: string; isBreak: boolean; day: string | null }

/**
 * Weekly grid. When onCellClick/onMove are provided the grid is editable: click a cell to edit,
 * drag a lesson onto another cell to move or swap (the server re-checks every clash).
 */
export function TimetableGrid({ slots, periods, onCellClick, onMove }: { slots: GridSlot[]; periods?: Period[]; onCellClick?: (day: string, period: number, slot?: GridSlot) => void; onMove?: (from: { day: string; period: number }, to: { day: string; period: number }) => void }) {
  const general = (periods ?? []).filter((p) => !p.day);
  const periodNos = [...new Set([...general.map((p) => p.periodNo), ...slots.map((s) => s.periodNo)])].sort((a, b) => a - b);
  const days = DAYS.filter((d) => d !== 'SAT' || slots.some((s) => s.day === 'SAT') || (periods ?? []).some((p) => p.day === 'SAT'));
  const at = (d: string, p: number) => slots.find((s) => s.day === d && s.periodNo === p);
  const time = (p: number) => general.find((x) => x.periodNo === p);
  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <table className="w-full min-w-[720px] table-fixed text-xs">
        <thead className="bg-muted/50"><tr><th className="w-20 p-2 text-start">Period</th>{days.map((d) => <th key={d} className="p-2 text-center">{d}</th>)}</tr></thead>
        <tbody>{periodNos.map((p) => {
          const t = time(p);
          if (t?.isBreak) return <tr key={p} className="border-t bg-muted/30"><td className="p-2 font-medium">{t.startTime}</td><td colSpan={days.length} className="p-2 text-center text-muted-foreground">Break</td></tr>;
          return (
            <tr key={p} className="border-t">
              <td className="p-2"><p className="font-semibold">{p}</p>{t && <p className="text-muted-foreground">{t.startTime}–{t.endTime}</p>}</td>
              {days.map((d) => {
                const s = at(d, p);
                return (
                  <td key={d} className="h-16 border-s p-1"
                    onDragOver={onMove ? (e) => e.preventDefault() : undefined}
                    onDrop={onMove ? (e) => { e.preventDefault(); const from = JSON.parse(e.dataTransfer.getData('text/plain')); if (from.day !== d || from.period !== p) onMove(from, { day: d, period: p }); } : undefined}>
                    <button type="button" disabled={!onCellClick} onClick={() => onCellClick?.(d, p, s)}
                      draggable={!!onMove && !!s} onDragStart={(e) => e.dataTransfer.setData('text/plain', JSON.stringify({ day: d, period: p }))}
                      className={cn('h-full w-full rounded-md p-1.5 text-start', s ? 'bg-primary/10 hover:bg-primary/15' : onCellClick ? 'border border-dashed text-muted-foreground hover:bg-secondary' : '', s?.warn && 'ring-2 ring-warning')}>
                      {s ? <><p className="truncate font-semibold">{s.label}</p>{s.sub && <p className="truncate text-muted-foreground">{s.sub}</p>}</> : onCellClick ? '+' : ''}
                    </button>
                  </td>
                );
              })}
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
