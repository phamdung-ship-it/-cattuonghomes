import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from '../lib/cn';

/** One business status = one tone, everywhere. See DESIGN_SYSTEM.md "Status tones". */
export const badgeVariants = cva('inline-flex max-w-full items-center truncate gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold before:size-1.5 before:shrink-0 before:rounded-full before:bg-current', {
  variants: {
    tone: {
      neutral: 'bg-surface-2 text-muted',
      info: 'bg-info-soft text-info',
      success: 'bg-success-soft text-success',
      warning: 'bg-warning-soft text-warning',
      danger: 'bg-danger-soft text-danger',
      violet: 'bg-violet-soft text-violet',
    },
  },
  defaultVariants: { tone: 'neutral' },
});

export type Tone = NonNullable<VariantProps<typeof badgeVariants>['tone']>;

export function Badge({ className, tone, ...props }: HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}
