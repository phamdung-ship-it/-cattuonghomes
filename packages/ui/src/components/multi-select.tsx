'use client';

import { ChevronDown, Search, X } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn';
import { CheckMark } from './checkbox';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { OptionText, optionMatches, type Option } from './select';

/** Pick several from a short list (positions, permissions): ticks in a dropdown, chips in the box. */
export function MultiSelect({ value, options, onChange, placeholder = 'Chọn…', id, disabled, invalid }: {
  value: string[];
  options: Option[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
}) {
  const [query, setQuery] = useState('');
  const shown = query.trim() ? options.filter((o) => optionMatches(o, query)) : options;
  const picked = value.map((v) => options.find((o) => o.value === v) ?? { value: v, label: v });
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);

  return (
    <Popover onOpenChange={(open) => !open && setQuery('')}>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        className={cn(
          'flex min-h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border-strong bg-card px-2 py-1 text-left text-base',
          'focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 aria-invalid:border-danger disabled:cursor-not-allowed disabled:bg-surface-2',
        )}
      >
        <span className="flex min-w-0 flex-wrap gap-1">
          {picked.length === 0 && <span className="px-1 text-faint">{placeholder}</span>}
          {picked.map((o) => (
            <span key={o.value} className="inline-flex max-w-full items-center gap-1 rounded-sm bg-primary-soft px-1.5 py-0.5 text-sm text-link">
              <span title={o.label} className="truncate">{o.label}</span>
              {!disabled && (
                <span role="button" tabIndex={-1} aria-label={`Bỏ ${o.label}`} onClick={(e) => { e.stopPropagation(); toggle(o.value); }} className="rounded-sm hover:text-navy">
                  <X className="size-3" />
                </span>
              )}
            </span>
          ))}
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted" />
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 text-muted" />
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm…" className="h-9 w-full bg-transparent text-base outline-none placeholder:text-faint" />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {shown.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted">Không tìm thấy</p>}
          {shown.map((o) => (
            <button key={o.value} type="button" onClick={() => toggle(o.value)} className="flex min-h-8 w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-base hover:bg-surface-2">
              <CheckMark checked={value.includes(o.value)} />
              <OptionText option={o} className="line-clamp-2" />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
