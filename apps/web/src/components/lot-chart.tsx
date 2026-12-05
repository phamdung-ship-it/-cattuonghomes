import { Diamond } from 'lucide-react';
import Link from 'next/link';
import { projectMonth, projectMonths } from '@/lib/schedule';

export interface ChartBoard {
  project: { t1On: string | null; months: number | null; monthNow: number | null };
  lots: { code: string; name: string; scope: string; startMonth: number; endMonth: number; marks: { month: number; label: string }[] }[];
}

/** The lots on the project's month axis (real months from T1), with their own milestones and today. */
export function LotChart({ board, href }: { board: ChartBoard; href: (lot: string) => string }) {
  const n = board.project.months!;
  const x = (month: number) => `${(month / n) * 100}%`;
  const ticks = Array.from({ length: Math.floor((n - 1) / 6) + 1 }, (_, i) => 1 + i * 6);
  const now = board.project.monthNow;
  const t1 = board.project.t1On;
  const month = (m: number) => (t1 ? `${projectMonth(t1, m)} (T${m})` : `T${m}`);
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[40rem]">
        <div className="grid grid-cols-[13rem_1fr] gap-3">
          <span />
          <div className="relative h-5 text-xs tabular-nums text-muted">
            {ticks.map((t) => <span key={t} className="absolute -translate-x-1/2" style={{ left: x(t - 0.5) }}>{projectMonth(t1, t)}</span>)}
          </div>
        </div>
        {board.lots.map((l) => (
          <div key={l.code} className="grid grid-cols-[13rem_1fr] items-center gap-3 border-t border-border py-1.5">
            <Link href={href(l.code)} className="truncate text-sm text-foreground hover:text-primary hover:underline" title={`${l.code} ${l.name} · ${l.scope}`}><b className="text-navy">{l.code}</b> {l.name}</Link>
            <div className="relative h-6">
              {now !== null && now >= 1 && now <= n && <span className="absolute inset-y-0 w-px bg-primary" style={{ left: x(now - 0.5) }} />}
              <span className="absolute top-1/2 h-3 -translate-y-1/2 rounded-full bg-info/70" style={{ left: x(l.startMonth - 1), width: x(l.endMonth - l.startMonth + 1) }} title={projectMonths(t1, l.startMonth, l.endMonth)} />
              {l.marks.map((m) => (
                <Diamond key={`${m.month}-${m.label}`} className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 fill-warning text-warning" style={{ left: x(m.month) }} aria-label={`${m.label} ${month(m.month)}`}>
                  <title>{`${m.label} · ${month(m.month)}`}</title>
                </Diamond>
              ))}
            </div>
          </div>
        ))}
        <p className="mt-2 flex items-center gap-4 text-xs text-muted">
          <span className="flex items-center gap-1"><Diamond className="size-3 fill-warning text-warning" />Mốc của gói</span>
          {now !== null && now >= 1 && <span className="flex items-center gap-1"><span className="h-3 w-px bg-primary" />Hôm nay, {projectMonth(t1, now)}</span>}
        </p>
      </div>
    </div>
  );
}
