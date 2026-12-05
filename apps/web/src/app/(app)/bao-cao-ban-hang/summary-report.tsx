'use client';

import { Button, DataTable, DatePicker, downloadXlsx, Field, Input, PageHeader, Select, useData, type Column } from '@home/ui';
import { FileDown, Printer } from 'lucide-react';
import { useState } from 'react';
import { today, useSaleProject } from '@/lib/sales';

interface Report { title: string; cols: { id: string; label: string; kind: 'int' | 'money' | 'num' | 'text' }[]; rows: Record<string, string | number | null>[]; sum?: string[] }
const fmt = (v: string | number | null, kind: string) => (v === null || v === undefined || v === '' ? '' : typeof v === 'number' ? v.toLocaleString('vi-VN', { maximumFractionDigits: kind === 'num' ? 1 : 0 }) : v);

/** One summary report of «Báo cáo quản trị»: their columns, a period and a project, with Excel and print. */
export function SummaryReport({ kind }: { kind: string }) {
  const { projects } = useSaleProject();
  const [from, setFrom] = useState(`${today().slice(0, 7)}-01`);
  const [to, setTo] = useState(today());
  const [project, setProject] = useState('');
  const { data } = useData<Report>(`/api/sale/management-report/${kind}?from=${from}&to=${to}&project=${project}`);
  const cols: Column<Record<string, string | number | null>>[] = (data?.cols ?? []).map((c, i) => ({
    id: c.id, header: c.label, kind: c.kind === 'money' ? 'money' : c.kind === 'text' ? undefined : 'number',
    value: (r) => (c.kind === 'text' ? String(r[c.id] ?? '') : Number(r[c.id] ?? 0)), cell: (r) => <span className={c.kind === 'text' ? '' : 'tabular-nums'}>{fmt(r[c.id] ?? null, c.kind)}</span>,
    footer: i === 0 ? 'Tổng' : data?.sum?.includes(c.id) ? fmt(data.rows.reduce((t, r) => t + Number(r[c.id] ?? 0), 0), c.kind) : undefined,
  }));
  return (
    <>
      <PageHeader title={data?.title ?? 'Báo cáo'} actions={<>
        <Field label="Từ ngày" htmlFor="rf"><DatePicker id="rf" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="rt"><DatePicker id="rt" value={to} onChange={setTo} /></Field>
        <div className="w-56"><Select aria-label="Dự án" value={project} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} onChange={setProject} /></div>
        <Button size="sm" disabled={!data} onClick={() => data && downloadXlsx(data.title, data.cols.map((c) => c.label), data.rows.map((r) => data.cols.map((c) => r[c.id] ?? '')))}><FileDown />Xuất Excel</Button>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />In / PDF</Button>
      </>} />
      {/* short list: one row per group of the report; read only: a summary table, nothing to open or edit */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data?.rows} rowKey={(r) => String(r[data?.cols[0]?.id ?? 'group'] ?? '') + String(r[data?.cols[1]?.id ?? 'x'] ?? '')} loading={!data} wide emptyText="Chưa có số liệu trong kỳ" />
    </>
  );
}
