'use client';

import { Check, ChevronDown, Search } from 'lucide-react';
import { useState } from 'react';
import { fold } from '../global-search';
import { cn } from '../lib/cn';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

export interface Option {
  value: string;
  /** What people call it (the department's name, never only its code). */
  label: string;
  /** Small secondary text after the label, such as the code the item is also known by. */
  hint?: string;
}

/** Typing a name or a code finds the item, with or without Vietnamese marks. */
export function optionMatches(o: Option, query: string) {
  return fold(`${o.label} ${o.hint ?? ''} ${o.value}`).includes(fold(query));
}

export function OptionText({ option, className = 'min-w-0 break-words' }: { option: Option; className?: string }) {
  return <span className={className}>{option.label}{option.hint && <span className="ml-1.5 text-xs text-muted">{option.hint}</span>}</span>;
}

/** Shown with a search box once a list is this long; shorter lists are faster to scan than to type. */
const SEARCH_FROM = 8;

/** The only dropdown: a native <select> cannot be styled to match and has no search. */
export function Select({ value, options, onChange, placeholder = 'Chọn…', id, className, invalid, 'aria-label': label }: {
  value: string | undefined;
  options: Option[];
  onChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  className?: string;
  invalid?: boolean;
  /** Names a picker that has no visible label, such as one inside a table row. */
  'aria-label'?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // A saved value the list no longer offers (renamed, retired, typed before the list existed) is still shown and kept,
  // never blanked: an edit form that hid it read as lost and saving it would drop it (26/11/2026).
  const listed = options.find((o) => o.value === value);
  const selected = listed ?? (value ? { value, label: value } : undefined);
  if (!listed && selected) options = [selected, ...options];
  const shown = query.trim() ? options.filter((o) => optionMatches(o, query)) : options;

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQuery(''); }}>
      <PopoverTrigger
        id={id}
        aria-label={label}
        aria-invalid={invalid || undefined}
        className={cn(
          'flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border-strong bg-card px-3 text-left text-base',
          'focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 aria-invalid:border-danger',
          className,
        )}
      >
        <span title={selected?.label} className={cn('truncate', !selected && 'text-faint')}>{selected?.label ?? placeholder}</span>
        <ChevronDown className="size-4 shrink-0 text-muted" />
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0">
        {options.length >= SEARCH_FROM && (
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="size-4 text-muted" />
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm…" className="h-9 w-full bg-transparent text-base outline-none placeholder:text-faint" />
          </div>
        )}
        <div className="max-h-64 overflow-y-auto p-1">
          {shown.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted">Không tìm thấy</p>}
          {shown.map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => { onChange(o.value); setOpen(false); }}
              className="flex min-h-8 w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-base hover:bg-surface-2"
            >
              <Check className={cn('size-4 shrink-0 text-primary', o.value !== value && 'invisible')} />
              {/* Long labels end with the figure people pick by (e.g. «còn 35.000.000»), so they wrap instead of being cut. */}
              <OptionText option={o} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
