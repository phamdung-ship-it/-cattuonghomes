import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import type { Tone } from './badge';

export interface PlanUnit { id: string; label: string; sub?: string; corner?: ReactNode; foot?: ReactNode; meta?: string; tone: Tone; dim?: boolean; title?: string }
export interface PlanFloor { key: string; label: string; units: PlanUnit[]; extras?: ReactNode; note?: string; under?: boolean }

const TILE: Record<Tone, string> = {
  success: 'border-success/40 bg-success-soft text-success',
  info: 'border-info/40 bg-info-soft text-info',
  neutral: 'border-border-strong bg-surface-2 text-muted',
  warning: 'border-warning/40 bg-warning-soft text-warning',
  danger: 'border-danger/40 bg-danger-soft text-danger',
  violet: 'border-violet/40 bg-violet-soft text-violet',
};
const DOT: Record<Tone, string> = { success: 'bg-success', info: 'bg-info', neutral: 'bg-muted', warning: 'bg-warning', danger: 'bg-danger', violet: 'bg-violet' };

/**
 * A building drawn as a stacking plan: one row per floor from the top down, each unit a tile in the colour of its state,
 * basements below a «Mặt đất» line. Used wherever units are shown by floor (sales board, building register), so every
 * block reads its buildings the same way.
 */
export function StackingPlan({ title, description, legend, floors, onOpen, empty }: {
  title: string; description?: string; legend: { label: string; tone: Tone; count?: number }[]; floors: PlanFloor[]; onOpen: (id: string) => void; empty?: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-navy">{title}</h2>
          {description && <p className="text-sm text-muted">{description}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm text-text-2">
          {legend.map((l) => (
            <span key={l.label} className="inline-flex items-center gap-1.5">
              <span className={cn('size-2.5 rounded-full', DOT[l.tone])} />{l.label}{l.count !== undefined && <span className="font-semibold tabular-nums text-navy">{l.count}</span>}
            </span>
          ))}
        </div>
      </div>
      {!floors.length && <div className="px-4 py-12 text-center text-base text-muted">{empty ?? 'Chưa có căn nào'}</div>}
      {floors.map((f, i) => (
        <div key={f.key}>
          {f.under && !floors[i - 1]?.under && i > 0 && (
            <div className="flex items-center gap-3 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-faint"><span className="h-px flex-1 bg-border-strong" />Mặt đất<span className="h-px flex-1 bg-border-strong" /></div>
          )}
          <div className={cn('grid grid-cols-[5rem_minmax(0,1fr)] border-b border-border last:border-b-0', f.under && 'bg-surface')}>
            <div className="flex flex-col items-center justify-center gap-0.5 border-r border-border px-2 py-3">
              {f.label ? <>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-faint">Tầng</span>
                <span className="text-2xl font-bold tabular-nums text-navy">{f.label}</span>
              </> : <span className="text-center text-xs font-semibold text-muted">Chưa xếp tầng</span>}
              {f.note && <span className="text-xs tabular-nums text-muted">{f.note}</span>}
            </div>
            <div className="flex flex-wrap items-stretch gap-2 p-3">
              {f.units.map((u) => (
                <button key={u.id} type="button" onClick={() => onOpen(u.id)} title={u.title} aria-label={u.title}
                  className={cn('flex w-28 cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary', TILE[u.tone], u.dim && 'opacity-25 hover:opacity-100')}>
                  <span className="flex w-full items-center justify-between gap-2">
                    <span className="truncate text-base font-bold tabular-nums leading-tight">{u.label}</span>
                    {u.corner}
                  </span>
                  {u.sub && <span className="w-full truncate text-xs tabular-nums text-text-2">{u.sub}</span>}
                  {u.foot && <span className="w-full truncate text-sm font-semibold text-text">{u.foot}</span>}
                  {u.meta && <span className="w-full truncate text-xs text-muted">{u.meta}</span>}
                </button>
              ))}
              {f.extras}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
