import { toast } from '../components/toaster';

/** A CSV the spreadsheet apps open with Vietnamese intact (UTF-8 with BOM), named with today's date. */
export function downloadCsv(name: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const cell = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csv = `﻿${[header, ...rows].map((r) => r.map(cell).join(',')).join('\n')}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `${name}_${new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const stamp = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

/** The same rows as a real .xlsx (amounts as numbers, header frozen), built by the API's export route. */
export async function downloadXlsx(name: string, header: string[], rows: (string | number | null | undefined)[][]): Promise<void> {
  const res = await fetch('/api/export/xlsx', {
    method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `${name}_${stamp()}`, header, rows: rows.map((r) => r.map((c) => (c === undefined ? null : c))) }),
  });
  // The buttons call this without a catch, so a failure is told here.
  if (!res.ok) return void toast.error('Chưa xuất được Excel, thử lại sau.');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(await res.blob());
  a.download = `${name}_${stamp()}.xlsx`;
  a.click();
  URL.revokeObjectURL(a.href);
}
