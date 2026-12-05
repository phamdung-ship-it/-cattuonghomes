'use client';

import { cn, DataTable, Skeleton, useData, type Column } from '@home/ui';

interface Grid {
  period: { month: string } | null;
  days: { day: string; weight: number; holiday: boolean }[];
  rows: { userId: string; name: string; code: string; worked: number; marks: string[] }[];
}
type Row = Grid['rows'][number];

const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const TONE: Record<string, string> = { '✓': 'text-success', '✓*': 'text-warning', P: 'text-info', CT: 'text-info', KL: 'text-muted', R: 'text-info', Ô: 'text-info', TX: 'text-info' };

/** The month day by day for everyone, as the Khối's «Bảng chấm công» lays it out: ✓ worked, ✓* off-site, P leave, CT trip, blank nothing recorded. */
export function MonthGrid({ month, onOpen }: { month: string; onOpen: (userId: string) => void }) {
  const { data } = useData<Grid>(`/api/payroll/${month}/grid`);
  if (!data) return <Skeleton className="h-96" />;
  const cols: Column<Row>[] = [
    { id: 'name', header: 'Nhân sự', cell: (r) => <span className="whitespace-nowrap font-medium text-navy">{r.name} <span className="text-xs font-normal text-muted">{r.code}</span></span>, value: (r) => `${r.name} ${r.code}` },
    ...data.days.map((d, i): Column<Row> => ({
      id: d.day,
      header: `${d.day.slice(8)} ${WEEKDAY[new Date(`${d.day}T00:00:00Z`).getUTCDay()]}`,
      cell: (r) => <span className={cn('block min-w-6 text-center', d.weight === 0 && 'opacity-60', TONE[r.marks[i]!])}>{r.marks[i]}</span>,
    })),
    { id: 'worked', header: 'Đi làm', kind: 'number', value: (r) => r.worked },
  ];
  // read only: a row opens the person's days with their punches and requests
  return <DataTable columns={cols} rows={data.rows} paging="local" rowKey={(r) => r.userId} onRowClick={(r) => onOpen(r.userId)} emptyText="Không có ai trong kỳ này" />;
}
