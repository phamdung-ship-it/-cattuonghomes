'use client';

import { Badge, cn } from '@home/ui';
import { REQUEST_KINDS, REQUEST_STATUS, type RequestKind } from '@/lib/payroll';

export interface AttendanceDay { day: string; weight: number; holiday: boolean; first: string | null; last: string | null; offSite: boolean; requests: { kind: RequestKind; status: string; half: string | null }[] }

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
export const hm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit' });
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

/** A month of attendance as a calendar: punch times, requests and the working days nobody accounted for. */
export function MonthDays({ days, onPick }: { days: AttendanceDay[]; onPick?: (day: string) => void }) {
  const pad = days.length ? (new Date(`${days[0]!.day}T00:00:00Z`).getUTCDay() + 6) % 7 : 0;
  return (
    <div className="grid grid-cols-7 gap-1 text-sm">
      {WEEKDAYS.map((d) => <div key={d} className="text-center text-xs text-muted">{d}</div>)}
      {Array.from({ length: pad }, (_, i) => <div key={`p${i}`} />)}
      {days.map((d) => {
        const req = d.requests[0];
        const label = req ? REQUEST_KINDS.find((k) => k.value === req.kind)!.label : null;
        const missing = d.weight > 0 && !d.first && !req && d.day < today();
        return (
          <button key={d.day} type="button" disabled={!onPick} onClick={() => onPick?.(d.day)} className={cn('flex min-h-16 flex-col items-start gap-0.5 rounded-md border border-border p-1.5 text-left text-xs', onPick && 'hover:bg-muted/30', d.weight === 0 && 'bg-surface-2', d.day === today() && 'border-primary')}>
            <span className="text-muted">{Number(d.day.slice(8))}{d.holiday && ' · Lễ'}</span>
            {d.first && <span className={cn('tabular-nums', d.offSite && 'text-warning')}>{hm(d.first)}{d.last ? `–${hm(d.last)}` : ''}</span>}
            {label && <Badge tone={REQUEST_STATUS[req!.status]!.tone} className="max-w-full truncate">{label}</Badge>}
            {missing && <Badge tone="danger">Thiếu{d.weight < 1 ? ` ${d.weight.toLocaleString('vi-VN')} công` : ''}</Badge>}
          </button>
        );
      })}
    </div>
  );
}
