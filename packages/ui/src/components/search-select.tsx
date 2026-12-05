'use client';

import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { OptionText, type Option } from './select';

/**
 * A dropdown that asks the server as the person types, for lists too long to send whole (partners,
 * projects). `label` is what to show for the current value, since its option may not be loaded.
 */
export function SearchSelect({ value, label, load, onChange, placeholder = 'Chọn…', id, disabled, clearable }: {
  value: string | null | undefined;
  label?: string | null;
  load: (query: string) => Promise<Option[]>;
  onChange: (value: string | null, option: Option | null) => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<Option[]>([]);
  const [busy, setBusy] = useState(false);
  const loader = useRef(load);
  loader.current = load;

  useEffect(() => {
    if (!open) return;
    let live = true;
    setBusy(true);
    const t = setTimeout(() => {
      loader.current(query.trim())
        .then((o) => live && setOptions(o))
        .catch(() => live && setOptions([]))
        .finally(() => live && setBusy(false));
    }, 250);
    return () => { live = false; clearTimeout(t); };
  }, [open, query]);

  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQuery(''); }}>
      <div className="relative">
        <PopoverTrigger
          id={id}
          disabled={disabled}
          className="flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-border-strong bg-card px-3 text-left text-base focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:bg-surface-2"
        >
          <span title={value ? label ?? value : undefined} className={cn('truncate', !value && 'text-faint')}>{value ? label ?? value : placeholder}</span>
          <ChevronDown className="size-4 shrink-0 text-muted" />
        </PopoverTrigger>
        {clearable && value && !disabled && (
          <button type="button" aria-label="Bỏ chọn" onClick={() => onChange(null, null)} className="absolute right-8 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted hover:text-navy">
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0">
        <div className="flex items-center gap-2 border-b border-border px-3">
          {busy ? <Loader2 className="size-4 animate-spin text-muted" /> : <Search className="size-4 text-muted" />}
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Gõ để tìm…" className="h-9 w-full bg-transparent text-base outline-none placeholder:text-faint" />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {!busy && options.length === 0 && <p className="px-2 py-6 text-center text-sm text-muted">Không tìm thấy</p>}
          {options.map((o) => (
            <button key={o.value} type="button" onClick={() => { onChange(o.value, o); setOpen(false); }} className="flex min-h-8 w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-base hover:bg-surface-2">
              <Check className={cn('size-4 shrink-0 text-primary', o.value !== value && 'invisible')} />
              <OptionText option={o} />
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
