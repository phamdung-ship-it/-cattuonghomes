'use client';

import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, X } from 'lucide-react';
import { useState } from 'react';
import { cn } from '../lib/cn';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { Select } from './select';

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const todayIso = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const show = (day: string) => day.slice(0, 10).split('-').reverse().join('/');
const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: pad(h), label: pad(h) }));

/** Six weeks starting on Monday, so the grid never changes height between months. */
export function monthGrid(year: number, month: number): { day: string; inMonth: boolean }[] {
  const first = new Date(Date.UTC(year, month, 1));
  const back = (first.getUTCDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(Date.UTC(year, month, 1 - back + i));
    return { day: iso(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()), inMonth: d.getUTCMonth() === month };
  });
}

function Calendar({ value, onPick }: { value: string; onPick: (day: string) => void }) {
  const start = (value || todayIso()).split('-').map(Number);
  const [view, setView] = useState({ y: start[0]!, m: start[1]! - 1 });
  const move = (months: number) => setView(({ y, m }) => ({ y: y + Math.floor((m + months) / 12), m: (((m + months) % 12) + 12) % 12 }));
  const today = todayIso();
  const nav = 'grid size-7 place-items-center rounded-md text-muted hover:bg-surface-2 hover:text-navy [&_svg]:size-4';
  return (
    <div className="w-64">
      <div className="mb-2 flex items-center gap-0.5">
        <button type="button" aria-label="Năm trước" className={nav} onClick={() => move(-12)}><ChevronsLeft /></button>
        <button type="button" aria-label="Tháng trước" className={nav} onClick={() => move(-1)}><ChevronLeft /></button>
        <span className="flex-1 text-center text-base font-semibold text-navy">Tháng {view.m + 1}, {view.y}</span>
        <button type="button" aria-label="Tháng sau" className={nav} onClick={() => move(1)}><ChevronRight /></button>
        <button type="button" aria-label="Năm sau" className={nav} onClick={() => move(12)}><ChevronsRight /></button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 text-center">
        {WEEKDAYS.map((w) => <span key={w} className="py-1 text-xs font-semibold text-muted">{w}</span>)}
        {monthGrid(view.y, view.m).map(({ day, inMonth }) => (
          <button
            key={day}
            type="button"
            onClick={() => onPick(day)}
            aria-pressed={day === value}
            className={cn(
              'h-8 rounded-md text-sm tabular-nums hover:bg-primary-soft',
              !inMonth && 'text-faint',
              day === today && 'ring-1 ring-inset ring-primary',
              day === value && 'bg-primary font-semibold text-primary-foreground hover:bg-primary',
            )}
          >
            {Number(day.slice(8))}
          </button>
        ))}
      </div>
    </div>
  );
}

interface PickerProps {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
  /** Shows a clear button, for an optional date such as an end date. */
  clearable?: boolean;
}

function Trigger({ id, disabled, text, placeholder, onClear }: { id?: string; disabled?: boolean; text: string; placeholder: string; onClear?: () => void }) {
  return (
    <div className="relative">
      <PopoverTrigger
        id={id}
        disabled={disabled}
        className="flex h-9 w-full min-w-0 items-center gap-2 rounded-md border border-border-strong bg-card px-3 text-left text-base tabular-nums focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:bg-surface-2"
      >
        <CalendarDays className="size-4 shrink-0 text-muted" />
        <span className={cn('flex-1 truncate', !text && 'text-faint')}>{text || placeholder}</span>
      </PopoverTrigger>
      {onClear && text && !disabled && (
        <button type="button" aria-label="Xoá ngày" onClick={onClear} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted hover:text-navy">
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** The only date box: «yyyy-mm-dd» in and out, shown as dd/mm/yyyy, Monday-first like Vietnamese calendars. */
export function DatePicker({ value, onChange, id, disabled, placeholder = 'Chọn ngày', clearable }: PickerProps) {
  const [open, setOpen] = useState(false);
  const pick = (day: string) => { onChange(day); setOpen(false); };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Trigger id={id} disabled={disabled} text={value ? show(value) : ''} placeholder={placeholder} onClear={clearable ? () => onChange('') : undefined} />
      <PopoverContent align="start" className="w-auto p-3">
        <Calendar value={value} onPick={pick} />
        <div className="mt-2 flex justify-between border-t border-border pt-2 text-sm">
          <button type="button" className="font-semibold text-link hover:underline" onClick={() => pick(todayIso())}>Hôm nay</button>
          {clearable && value && <button type="button" className="text-muted hover:text-navy" onClick={() => pick('')}>Xoá</button>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Date and time: «yyyy-mm-ddThh:mm» in and out, minutes in steps of 5 so it is two clicks, not typing. */
export function DateTimePicker({ value, onChange, id, disabled, placeholder = 'Chọn ngày giờ', clearable }: PickerProps) {
  const [open, setOpen] = useState(false);
  const [day = '', time = ''] = value.split('T');
  // ''.split(':') is [''], which a destructuring default would not replace.
  const [hour, minute] = /^\d\d:\d\d$/.test(time) ? (time.split(':') as [string, string]) : ['08', '00'];
  const minutes = Array.from({ length: 12 }, (_, i) => pad(i * 5));
  if (!minutes.includes(minute)) minutes.push(minute);
  const set = (d: string, h: string, m: string) => onChange(d ? `${d}T${h}:${m}` : '');
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Trigger id={id} disabled={disabled} text={value ? `${show(day)} ${hour}:${minute}` : ''} placeholder={placeholder} onClear={clearable ? () => onChange('') : undefined} />
      <PopoverContent align="start" className="w-auto p-3">
        <Calendar value={day} onPick={(d) => set(d, hour, minute)} />
        <div className="mt-2 flex items-center gap-2 border-t border-border pt-2 text-sm">
          <span className="text-muted">Giờ</span>
          <Select className="h-8 w-20" value={hour} options={HOURS} onChange={(h) => set(day || todayIso(), h, minute)} />
          <span className="text-muted">:</span>
          <Select className="h-8 w-20" value={minute} options={minutes.sort().map((m) => ({ value: m, label: m }))} onChange={(m) => set(day || todayIso(), hour, m)} />
          <button type="button" className="ml-auto font-semibold text-link hover:underline" onClick={() => setOpen(false)}>Xong</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
