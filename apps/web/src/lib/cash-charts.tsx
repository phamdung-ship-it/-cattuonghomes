'use client';

import { BarsChart, Card, CardContent, CardHeader, formatMoney, TrendChart } from '@home/ui';
import type { ReactNode } from 'react';
import { monthLabel } from './finance';

interface CashRow { month: string; inflow: string; outflow: string; closing: string; floor?: string }

/** Twelve months of cash as two charts, flows and the balance they leave, above the table that holds the detail. */
export function CashCharts({ rows, plain }: { rows: CashRow[]; plain?: boolean }) {
  // Each month has its own floor (Điều 8); the shortfall card compares against the same numbers drawn here.
  const data = rows.map((r) => ({ m: monthLabel(r.month), inflow: Number(r.inflow), outflow: Number(r.outflow), closing: Number(r.closing), floor: r.floor === undefined ? null : Number(r.floor) }));
  const floors = rows.some((r) => Number(r.floor) > 0);
  // `plain` drops the cards when the charts already sit inside one, as in the printed report.
  const box = (title: string, chart: ReactNode) => (plain
    ? <div><h4 className="mb-2 text-sm font-semibold text-navy">{title}</h4>{chart}</div>
    : <Card><CardHeader title={title} /><CardContent>{chart}</CardContent></Card>);
  return (
    <div className="mb-4 grid gap-4 xl:grid-cols-2">
      {box('Thu và chi theo tháng', <BarsChart data={data} x="m" series={[{ key: 'inflow', label: 'Thu', color: 'var(--chart-3)' }, { key: 'outflow', label: 'Chi', color: 'var(--chart-2)' }]} format={formatMoney} height={240} />)}
      {box('Số dư cuối kỳ', <TrendChart data={data} x="m" area series={[{ key: 'closing', label: 'Số dư cuối kỳ' }, ...(floors ? [{ key: 'floor', label: 'Số dư tối thiểu', color: 'var(--danger)', dashed: true }] : [])]} format={formatMoney} height={240} />)}
    </div>
  );
}
