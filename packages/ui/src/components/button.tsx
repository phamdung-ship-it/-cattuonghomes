'use client';

import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { forwardRef, useState, type ButtonHTMLAttributes, type MouseEvent } from 'react';
import { cn } from '../lib/cn';

export const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        // Solid, not the pale rose gradient that read as locked (03/12/2026); disabled turns grey, not just fainter.
        primary: 'bg-primary text-primary-foreground hover:bg-primary-hover disabled:bg-surface-2 disabled:text-muted',
        secondary: 'border border-border-strong bg-card text-navy hover:bg-surface-2',
        danger: 'bg-danger text-on-danger hover:bg-danger/90',
        ghost: 'text-primary hover:bg-surface-2',
      },
      size: {
        sm: 'h-8 px-3 text-sm',
        md: 'h-9 px-4 text-base',
        lg: 'h-10 px-5 text-base',
        icon: 'size-9',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Spinner in place of the icon; blocks double submits. */
  loading?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, Omit<ButtonProps, 'onClick'> & { onClick?: (e: MouseEvent<HTMLButtonElement>) => unknown }>(({ className, variant, size, asChild, loading, disabled, onClick, children, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  // A click that returns a promise keeps the button spinning and locked until it settles, so every save shows it is working.
  const [busy, setBusy] = useState(false);
  const click = onClick && ((e: MouseEvent<HTMLButtonElement>) => {
    const r = onClick(e);
    if (r instanceof Promise) {
      setBusy(true);
      void r.catch(() => undefined).finally(() => setBusy(false));
    }
  });
  const spinning = loading || busy;
  return (
    <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} disabled={disabled || spinning} aria-busy={spinning || undefined} onClick={click} {...props}>
      {asChild ? children : <>{spinning && <Loader2 className="animate-spin" />}{children}</>}
    </Comp>
  );
});
Button.displayName = 'Button';
