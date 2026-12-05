'use client';

import { useMemo, useState } from 'react';
import { fold } from '../global-search';
import { Input } from './input';

/**
 * Free text that offers the values already used, most used first, so «UBND tỉnh Bắc Ninh» is picked once typed a few
 * letters instead of being spelled a fifth way. For a field with a fixed set of values use Select instead.
 */
export function SuggestInput({ value, onChange, options, id, placeholder, disabled }: {
  value: string; onChange: (value: string) => void; options: readonly string[] | undefined; id?: string; placeholder?: string; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const shown = useMemo(() => {
    const q = fold(value.trim());
    return (options ?? []).filter((o) => o !== value && (!q || fold(o).includes(q))).slice(0, 8);
  }, [options, value]);
  return (
    <div className="relative">
      <Input id={id} value={value} disabled={disabled} placeholder={placeholder} autoComplete="off" role="combobox" aria-expanded={open && shown.length > 0} aria-autocomplete="list"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
      {open && shown.length > 0 && !disabled && (
        <ul role="listbox" className="absolute inset-x-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-md border border-border bg-card p-1 shadow-lg">
          {shown.map((o) => (
            <li key={o} role="option" aria-selected={false}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { onChange(o); setOpen(false); }}
                className="flex min-h-8 w-full items-center rounded-sm px-2 text-left text-base hover:bg-surface-2">{o}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
