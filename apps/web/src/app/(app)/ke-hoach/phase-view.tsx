'use client';

import { Badge, cn } from '@home/ui';
import { ChevronRight } from 'lucide-react';
import { percent, TRACK_LABEL, vnDate, type PlanRow, type Track } from '@/lib/schedule';

const time = (d: string) => Date.parse(`${d}T00:00:00Z`);
const DAY = 86_400_000;
const TRACKS: Track[] = ['MANAGEMENT', 'LEGAL', 'DESIGN', 'TENDER', 'CONSTRUCTION', 'SALES', 'HANDOVER'];

interface Phase {
  track: Track;
  start: string;
  end: string;
  planned: number;
  actual: number;
  lines: number;
  late: number;
  done: boolean;
}

/** Weighted like the S-curve: the line's weight, or its length in days until the budget gives one. */
const weight = (t: PlanRow) => (t.milestone || !t.startsOn || !t.endsOn ? 0 : t.weight ?? (time(t.endsOn) - time(t.startsOn)) / DAY + 1);

function phases(tasks: PlanRow[]): Phase[] {
  return TRACKS.flatMap((track) => {
    const lines = tasks.filter((t) => t.track === track && !t.summary && t.startsOn && t.endsOn);
    if (!lines.length) return [];
    const total = lines.reduce((s, t) => s + weight(t), 0);
    const avg = (pick: (t: PlanRow) => number) => (total ? lines.reduce((s, t) => s + weight(t) * pick(t), 0) / total : lines.reduce((s, t) => s + pick(t), 0) / lines.length);
    return [{
      track,
      start: lines.map((t) => t.startsOn!).sort()[0]!,
      end: lines.map((t) => t.endsOn!).sort().at(-1)!,
      planned: Math.round(avg((t) => t.plannedNow)),
      actual: Math.round(avg((t) => t.progress)),
      lines: lines.length,
      late: lines.filter((t) => t.state === 'late').length,
      done: lines.every((t) => t.state === 'done'),
    }];
  });
}

const months = (a: string, b: string) => Math.max(1, Math.round((time(b) - time(a)) / (30.44 * DAY)));

/** The plan the way the meeting of 10/11 reads it: phase by phase on one time line, then the lines inside. */
export function PhaseView({ tasks, today, onOpen }: { tasks: PlanRow[]; today: string; onOpen: (track: Track) => void }) {
  const list = phases(tasks);
  if (!list.length) return <p className="rounded-lg border border-border bg-card px-6 py-12 text-center text-muted shadow-card">Chưa có công việc nào có ngày.</p>;
  const from = time(list.map((p) => p.start).sort()[0]!);
  const to = time(list.map((p) => p.end).sort().at(-1)!) + DAY;
  const at = (d: string) => `${((time(d) - from) / (to - from)) * 100}%`;
  const width = (a: string, b: string) => `${Math.max(0.6, ((time(b) + DAY - time(a)) / (to - from)) * 100)}%`;
  const years: number[] = [];
  // A year that starts in the last 5% of the span would sit on the column title next to it.
  for (let y = new Date(from).getUTCFullYear() + 1; Date.UTC(y, 0, 1) < to - (to - from) * 0.05; y++) years.push(y);

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
      <div className="hidden border-b border-border bg-table-head px-4 py-2 text-xs font-semibold uppercase tracking-wider text-table-head-foreground md:grid md:grid-cols-[18rem_1fr_9rem]">
        <span>Giai đoạn</span>
        <span className="relative">
          {years.map((y) => <span key={y} className="absolute -translate-x-1/2 tabular-nums" style={{ left: at(`${y}-01-01`) }}>{y}</span>)}
          &nbsp;
        </span>
        <span className="text-right">Thực tế / kế hoạch</span>
      </div>
      {list.map((p) => {
        const behind = p.planned - p.actual > 5;
        return (
          <button
            key={p.track}
            type="button"
            onClick={() => onOpen(p.track)}
            className="group grid w-full gap-2 border-b border-border px-4 py-3 text-left last:border-b-0 hover:bg-surface md:grid-cols-[18rem_1fr_11rem] md:items-center"
          >
            <span className="min-w-0">
              <span className="flex items-center gap-1 text-base font-semibold text-navy">{TRACK_LABEL[p.track]}<ChevronRight className="size-4 text-faint opacity-0 group-hover:opacity-100" /></span>
              <span className="block text-sm text-muted">{vnDate(p.start)} → {vnDate(p.end)} · {months(p.start, p.end)} tháng · {p.lines} việc</span>
            </span>
            <span className="relative h-6">
              {years.map((y) => <span key={y} className="absolute inset-y-0 border-l border-border/60" style={{ left: at(`${y}-01-01`) }} />)}
              <span className={cn('absolute top-1/2 h-3 -translate-y-1/2 overflow-hidden rounded-sm bg-info-soft ring-1', behind ? 'ring-danger' : 'ring-info/50')} style={{ left: at(p.start), width: width(p.start, p.end) }}>
                <span className={cn('block h-full', behind ? 'bg-danger' : 'bg-info')} style={{ width: `${p.actual}%` }} />
              </span>
              {time(today) >= from && time(today) < to && <span className="absolute inset-y-0 w-0.5 bg-primary" style={{ left: at(today) }} title={`Hôm nay ${vnDate(today)}`} />}
            </span>
            <span className="flex items-center gap-2 md:justify-end">
              <span className="whitespace-nowrap text-sm tabular-nums text-text-2"><b className="text-navy">{percent(p.actual)}</b> / {percent(p.planned)}</span>
              {p.done ? <Badge tone="success">Xong</Badge> : p.late ? <Badge tone="danger" className="whitespace-nowrap">{p.late} chậm</Badge> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
