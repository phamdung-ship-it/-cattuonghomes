'use client';

import { api, formatAgo, type Option } from '@home/ui';
import { useEffect, useState } from 'react';

export const personLabel = (p: { fullName: string; employeeCode: string | null }) => (p.employeeCode ? `${p.fullName} · ${p.employeeCode}` : p.fullName);

/**
 * For a SearchSelect of people who hold a seat today, labelled with their seats. Any signed-in user may search it:
 * the account list is for the admin and refused the legal, sales and approval screens that pick people.
 */
export const loadPeople = (q: string) => api<Option[]>(`/api/meetings/people?q=${encodeURIComponent(q)}`);

/** A moment that already happened, the quick way: «25 phút trước», «hôm qua 14:05», then the date. */
export const formatDateTime = (v: string | null) => (v ? formatAgo(v) : '—');

/** An ISO time as a DateTimePicker value («yyyy-mm-ddThh:mm»), in the browser's own zone. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** «Nguyễn Văn An» → «an.nv»: the house username pattern, so the admin rarely types one. */
export function suggestUsername(fullName: string): string {
  const words = fullName.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length) return '';
  const last = words.pop()!;
  return words.length ? `${last}.${words.map((w) => w[0]).join('')}` : last;
}

export interface Seat {
  code: string;
  title: string;
}

/** Active seats for pickers, in org-chart order. */
export const loadSeats = () => api<Seat[]>('/api/positions/options');
export const seatOptions = (seats: Seat[]): Option[] => seats.map((s) => ({ value: s.code, label: s.title }));

/** Seat codes → the titles people know them by; a code nobody holds any more shows as is. */
export function useSeatTitles() {
  const [titles, setTitles] = useState<Map<string, string>>(new Map());
  useEffect(() => { loadSeats().then((s) => setTitles(new Map(s.map((x) => [x.code, x.title]))), () => undefined); }, []);
  return (codes: (string | null)[]) => codes.filter(Boolean).map((c) => titles.get(c!) ?? c).join(', ');
}
