'use client';

import { forwardRef, useState, type InputHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'h-9 w-full min-w-0 rounded-md border border-border-strong bg-card px-3 text-base text-foreground placeholder:text-faint',
      'focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20',
      'disabled:cursor-not-allowed disabled:bg-surface-2 aria-invalid:border-danger',
      className,
    )}
    {...props}
  />
));
Input.displayName = 'Input';

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      'min-h-24 w-full min-w-0 rounded-md border border-border-strong bg-card px-3 py-2 text-base text-foreground placeholder:text-faint',
      'focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:bg-surface-2',
      className,
    )}
    {...props}
  />
));
Textarea.displayName = 'Textarea';

const grouped = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 0 });

/** Whole VND typed with dot grouping (1.250.000); hands back a number, or null when empty. */
export function MoneyInput({ value, onChange, className, allowNegative, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: number | null; onChange: (value: number | null) => void; allowNegative?: boolean }) {
  // A lone "-" has no number yet; keep showing it until the digits come.
  const [minus, setMinus] = useState(false);
  return (
    <div className="relative">
      <Input
        {...props}
        inputMode={allowNegative ? 'text' : 'numeric'}
        value={value === null ? (minus ? '-' : '') : grouped.format(value)}
        onChange={(e) => {
          const raw = e.target.value;
          const negative = !!allowNegative && raw.includes('-');
          const digits = raw.replace(/\D/g, '').slice(0, 15);
          setMinus(negative && !digits);
          onChange(digits ? (negative ? -Number(digits) : Number(digits)) : null);
        }}
        className={cn('pr-8 text-right tabular-nums', className)}
      />
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted">đ</span>
    </div>
  );
}

const viQty = (v: string) => (v === '' ? '' : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 3 }));

/** A quantity typed the Vietnamese way (1.200,5); hands back the API form ("1200.5"), or '' when empty. */
export function QuantityInput({ value, onChange, className, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & { value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(() => viQty(value));
  // Dots group thousands (1.200); a lone dot before one or two digits is someone's decimal point (44.5).
  const parse = (t: string) => (!t.includes(',') && /^\d+\.\d{1,2}$/.test(t) ? t : t.replace(/\./g, '').replace(',', '.'));
  // A form reset or a reloaded row changes the value from outside; show that instead of stale typing.
  if (parse(text) !== value && Number(parse(text) || NaN) !== Number(value || NaN)) setText(viQty(value));
  return (
    <Input
      {...props}
      inputMode="decimal"
      value={text}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d.,]/g, '');
        setText(t);
        onChange(parse(t));
      }}
      className={cn('text-right tabular-nums', className)}
    />
  );
}
