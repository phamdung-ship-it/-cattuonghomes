import type { LucideIcon } from 'lucide-react';
import { cn } from '../lib/cn';
import { EMPTY } from '../lib/format';
import type { Tone } from './badge';
import { Delta, Sparkline } from './charts';

export const TONE_TILE: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-muted',
  info: 'bg-info-soft text-info',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  violet: 'bg-violet-soft text-violet',
};

/**
 * With onClick the card becomes a filter toggle, as on the old app's status cards. `change` says whether
 * the figure went up or down against the period before; `trend` draws its recent history.
 */
export function StatCard({ label, value, hint, icon: Icon, tone = 'info', onClick, active, change, trend }: {
  label: string; value?: string; hint?: string; icon?: LucideIcon; tone?: Tone; onClick?: () => void; active?: boolean;
  change?: { now: number; before: number; upIsGood?: boolean; vs?: string; points?: boolean; unit?: string }; trend?: number[];
}) {
  const Root = onClick ? 'button' : 'div';
  return (
    <Root
      {...(onClick && { type: 'button' as const, onClick, 'aria-pressed': !!active })}
      className={cn(
        'flex items-start gap-3 rounded-lg border border-border bg-kpi p-4 text-left shadow-card',
        onClick && 'cursor-pointer transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
        active && 'border-primary ring-1 ring-primary',
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm font-medium text-muted">{label}</p>
        {/* The sparkline drops below a narrow card's figure rather than squeezing it to one character per line. */}
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
          <p className={cn('max-w-full break-words text-xl font-bold tabular-nums', value ? 'text-navy' : 'text-faint')}>{value ?? EMPTY}</p>
          {trend && <Sparkline values={trend} />}
        </div>
        {change && <Delta {...change} className="mt-1 max-w-full" />}
        {hint && <p className="mt-0.5 line-clamp-2 text-xs text-muted">{hint}</p>}
      </div>
      {Icon && (
        <div className={cn('hidden size-10 shrink-0 place-items-center rounded-lg sm:grid', TONE_TILE[tone])}>
          <Icon className="size-4.5" />
        </div>
      )}
    </Root>
  );
}
