'use client';

import { Button, downloadCsv, fold, type Column } from '@home/ui';
import { Download } from 'lucide-react';
import { useState } from 'react';

/**
 * The toolbar every list of the Khối's legal app carries: a row number, «Tìm nhanh…» and «Tải CSV». Kept here so the
 * legal screens look alike without changing the shared table for the other subsystems.
 */
export function numbered<T>(rows: T[], columns: Column<T>[]): Column<T>[] {
  return [{ id: 'n', header: '#', kind: 'number', value: (r) => rows.indexOf(r) + 1 }, ...columns];
}

export function useQuickFind<T extends object>(rows: T[] | undefined) {
  const [q, setQ] = useState('');
  const term = fold(q.trim());
  const shown = !rows ? undefined : term ? rows.filter((r) => fold(Object.values(r).filter((v) => typeof v === 'string' || typeof v === 'number').join(' ')).includes(term)) : rows;
  return { rows: shown, search: { value: q, onChange: setQ, placeholder: 'Tìm nhanh…' } };
}

export function CsvButton<T>({ name, columns, rows }: { name: string; columns: Column<T>[]; rows: T[] | undefined }) {
  const cols = columns.filter((c) => c.header && c.kind !== 'actions' && c.value);
  return (
    <Button size="sm" disabled={!rows?.length} onClick={() => downloadCsv(name, cols.map((c) => c.header), (rows ?? []).map((r) => cols.map((c) => { const v = c.value!(r); return v instanceof Date ? v.toISOString().slice(0, 10) : v; })))}>
      <Download />Tải CSV
    </Button>
  );
}
