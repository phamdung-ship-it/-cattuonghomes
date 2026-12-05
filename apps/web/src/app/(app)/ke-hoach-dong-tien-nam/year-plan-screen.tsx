'use client';

import Link from 'next/link';
import { api, BarsChart, Button, Card, CardContent, CardHeader, DataTable, downloadXlsx, Field, formatMoney, formatNumber, PageHeader, Select, Skeleton, toast, type Column } from '@home/ui';
import { Download, FileInput } from 'lucide-react';
import { useEffect, useState } from 'react';
import { thisMonth } from '@/lib/finance';
import { useEntities } from '@/lib/loans';

interface Row { group: string; cells: string[]; total: string }
interface Data { year: number; months: string[]; inflow: Row[]; outflow: Row[]; net: { net: string; cumulative: string }[] }

const fiscalYear = (m: string) => (Number(m.slice(5, 7)) >= 4 ? Number(m.slice(0, 4)) : Number(m.slice(0, 4)) - 1);
const n = (v: string) => (Number(v) ? formatNumber(Number(v)) : '—');

/** FIN-12 «Kế hoạch dòng tiền năm»: the cash sheets of the approved annual plans of a fiscal year by group, with the net and its running total. */
export function YearPlanScreen() {
  const [year, setYear] = useState(fiscalYear(thisMonth()));
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const [data, setData] = useState<Data>();
  useEffect(() => { api<Data>(`/api/finance/plans/year?year=${year}${entity ? `&entity=${entity}` : ''}`).then(setData, (e: Error) => toast.error(e.message)); }, [year, entity]);
  const years = [0, 1, 2].map((i) => fiscalYear(thisMonth()) + 1 - i).map((y) => ({ value: String(y), label: `Năm TC ${y}-${y + 1}` }));
  const table = (rows: Row[], title: string) => {
    const columns: Column<Row>[] = [
      { id: 'g', header: 'Nhóm dòng tiền', value: (r) => r.group },
      ...(data?.months ?? []).map((m, i) => ({ id: m, header: `T${Number(m.slice(5, 7))}`, kind: 'number' as const, value: (r: Row) => n(r.cells[i]!) })),
      { id: 't', header: 'Cả năm', kind: 'number', value: (r) => n(r.total) },
    ];
    // short list: the cash-flow groups of one direction
    return <Card><CardHeader title={title} /><CardContent><DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={columns} rows={rows} rowKey={(r) => r.group} emptyText="Không có kế hoạch tài chính năm đã phê duyệt" /></CardContent></Card>;
  };
  return (
    <>
      <PageHeader title="Kế hoạch dòng tiền năm" actions={<><Button size="sm" asChild><Link href="/ke-hoach-nam"><FileInput />Nhập, tải Excel kế hoạch năm</Link></Button><Button size="sm" disabled={!data} onClick={() => data && downloadXlsx(`Ke-hoach-dong-tien-nam-${data.year}`, ['Chiều', 'Nhóm dòng tiền', ...data.months.map((m) => `T${Number(m.slice(5, 7))}`), 'Cả năm'], [...data.inflow.map((r) => ['Thu', r.group, ...r.cells.map(Number), Number(r.total)]), ...data.outflow.map((r) => ['Chi', r.group, ...r.cells.map(Number), Number(r.total)])])}><Download />Xuất Excel</Button></>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Năm" htmlFor="year"><div className="w-48"><Select id="year" value={String(year)} options={years} onChange={(v) => setYear(Number(v))} /></div></Field>
        <Field label="Phạm vi" htmlFor="scope"><div className="w-72"><Select id="scope" value={entity} options={[{ value: '', label: 'Toàn hệ thống' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          {table(data.inflow, 'Dòng thu theo kế hoạch tài chính năm')}
          {table(data.outflow, 'Dòng chi theo kế hoạch tài chính năm')}
          <Card>
            <CardHeader title="Dòng tiền kế hoạch năm tích luỹ theo tháng" />
            <CardContent><BarsChart data={data.months.map((m, i) => ({ m: `T${Number(m.slice(5, 7))}`, net: Number(data.net[i]!.net), cum: Number(data.net[i]!.cumulative) }))} x="m" format={formatMoney} series={[{ key: 'net', label: 'Dòng tiền ròng' }, { key: 'cum', label: 'Tích luỹ', color: 'var(--chart-2)' }]} /></CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
