import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/** The tick box alone, for rows that are themselves the button (filter lists). */
/** `implied`: held because of another right, not ticked itself; drawn as a soft tick. */
export function CheckMark({ checked, implied }: { checked: boolean; implied?: boolean }) {
  return (
    <span className={cn('grid size-4 shrink-0 place-items-center rounded-sm border', checked ? 'border-primary bg-primary text-primary-foreground' : implied ? 'border-primary/40 bg-primary-soft text-primary' : 'border-border-strong bg-card')}>
      {(checked || implied) && <Check className="size-3" />}
    </span>
  );
}

export function Checkbox({ checked, onChange, disabled, children }: { checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 rounded-sm text-base text-foreground disabled:cursor-not-allowed disabled:opacity-60"
    >
      <CheckMark checked={checked} />
      {children}
    </button>
  );
}
