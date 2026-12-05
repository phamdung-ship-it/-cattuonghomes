'use client';

import { Button, DataTable, PageHeader, StatCard, useData, type Column } from '@home/ui';
import { CalendarClock, CalendarX2, FileDown, KeyRound, Printer } from 'lucide-react';
import { exportTable, useLedgerSource, useSalePlace } from '@/lib/sales';
import Link from 'next/link';

interface Row { project: string; block: string; month: string; planned: number; handed: number }

/** «Kế hoạch bàn giao» of the Khối's app: per building and month, units booked for handover against those handed over. */
export function PlanScreen() {
  const place = useSalePlace();
  const ledger = useLedgerSource();
  const { data } = useData<{ rows: Row[]; unplanned: number; contracts: number }>(`/api/sale/handover-plan?${place.query}&source=${ledger.source}`);
  const rows = data?.rows ?? [];
  const planned = rows.reduce((t, r) => t + r.planned, 0), handed = rows.reduce((t, r) => t + r.handed, 0);
  const cols: Column<Row>[] = [
    { id: 'month', header: 'Tháng', value: (r) => `${r.month.slice(5)}/${r.month.slice(0, 4)}`, footer: 'Tổng' },
    { id: 'project', header: 'Dự án', value: (r) => place.name(r.project) },
    { id: 'block', header: 'Tòa', value: (r) => r.block || 'Chưa xếp tòa' },
    { id: 'planned', header: 'Kế hoạch (căn)', kind: 'number', value: (r) => r.planned, footer: String(planned) },
    { id: 'handed', header: 'Đã bàn giao', kind: 'number', value: (r) => r.handed, footer: String(handed) },
    { id: 'left', header: 'Còn lại', kind: 'number', value: (r) => r.planned - r.handed, footer: String(planned - handed) },
    { id: 'rate', header: 'Tỷ lệ', kind: 'number', value: (r) => `${r.planned ? Math.round((r.handed / r.planned) * 100) : 0}%` },
  ];
  return (
    <>
      <PageHeader title="Kế hoạch bàn giao" description={data ? `${data.contracts} căn đã ký hợp đồng` : undefined} actions={<div className="flex flex-wrap gap-2"><Button size="sm" asChild><Link href="/ban-giao-so">Theo dõi bàn giao</Link></Button><Button size="sm" disabled={!data?.rows?.length} onClick={() => exportTable('Ke-hoach-ban-giao', cols, data?.rows ?? [])}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></div>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Căn có kế hoạch" value={String(planned)} icon={CalendarClock} tone="info" />
        <StatCard label="Đã bàn giao" value={String(handed)} hint={`${planned ? Math.round((handed / planned) * 100) : 0}% kế hoạch`} icon={KeyRound} tone="success" />
        <StatCard label="Chưa có lịch" value={String(data?.unplanned ?? 0)} icon={CalendarX2} tone="warning" />
      </div>
      {/* short list: one row per building and month */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={rows} rowKey={(r) => `${r.project}|${r.block}|${r.month}`} loading={!data}
        actions={<div className="flex flex-wrap items-center gap-2">{place.bar}{ledger.picker(undefined)}</div>} emptyText="Chưa có căn nào được hẹn bàn giao" />
    </>
  );
}
