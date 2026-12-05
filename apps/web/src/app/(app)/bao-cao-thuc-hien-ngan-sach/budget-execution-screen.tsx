'use client';

import { api, Button, Card, CardContent, CardHeader, DataTable, downloadXlsx, Field, formatNumber, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { Download, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { monthOptions, thisMonth } from '@/lib/finance';
import { useEntities } from '@/lib/loans';

interface Row { group: string; plan: string; actual: string; left: string; done: number | null }
interface Total { plan: string; actual: string; left: string; done: number | null }
interface Data { month: string; inflow: Row[]; outflow: Row[]; totalIn: Total; totalOut: Total }

const n = (v: string) => formatNumber(Number(v));
const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`);

/** FIN-16 «Báo cáo thực hiện ngân sách»: approved plan against what was received and paid in the month, by cash-flow group. */
export function BudgetExecutionScreen() {
  const [month, setMonth] = useState(thisMonth());
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const [data, setData] = useState<Data>();
  useEffect(() => { api<Data>(`/api/finance/plans/execution?month=${month}${entity ? `&entity=${entity}` : ''}`).then(setData, (e: Error) => toast.error(e.message)); }, [month, entity]);
  const table = (rows: Row[], total: Total, dir: 'thu' | 'chi') => {
    const columns: Column<Row>[] = [
      { id: 'g', header: 'Nhóm dòng tiền', value: (r) => r.group, footer: <b>{dir === 'thu' ? 'Tổng thu' : 'Tổng chi'}</b> },
      { id: 'p', header: 'Kế hoạch', kind: 'number', value: (r) => n(r.plan), footer: <b>{n(total.plan)}</b> },
      { id: 'a', header: 'Thực hiện', kind: 'number', value: (r) => n(r.actual), footer: <b>{n(total.actual)}</b> },
      { id: 'l', header: dir === 'thu' ? 'Còn phải thu' : 'Còn phải chi', kind: 'number', cell: (r) => <span className={Number(r.left) < 0 ? 'text-danger' : ''}>{n(r.left)}</span>, footer: <b>{n(total.left)}</b> },
      { id: 'd', header: '% TH', kind: 'number', value: (r) => pct(r.done), footer: <b>{pct(total.done)}</b> },
    ];
    // short list: the cash-flow groups of one direction
    return <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={columns} rows={rows} rowKey={(r) => r.group} emptyText="Chưa có kế hoạch" />;
  };
  return (
    <>
      <PageHeader title="Báo cáo thực hiện ngân sách" actions={<div className="flex gap-2">
        <Button size="sm" disabled={!data} onClick={() => data && downloadXlsx(`Bao-cao-thuc-hien-ngan-sach-${data.month}`, ['Chiều', 'Nhóm dòng tiền', 'Kế hoạch', 'Thực hiện', 'Còn lại', '% TH'], [...data.inflow.map((r) => ['Thu', r.group, Number(r.plan), Number(r.actual), Number(r.left), r.done]), ...data.outflow.map((r) => ['Chi', r.group, Number(r.plan), Number(r.actual), Number(r.left), r.done])])}><Download />Xuất Excel</Button>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />Xuất PDF</Button>
      </div>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Tháng" htmlFor="month"><div className="w-48"><Select id="month" value={month} options={monthOptions()} onChange={setMonth} /></div></Field>
        <Field label="Phạm vi" htmlFor="scope"><div className="w-72"><Select id="scope" value={entity} options={[{ value: '', label: 'Toàn hệ thống' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <StatCard label="Ngân sách còn phải thu (KH thu − TH thu)" value={n(data.totalIn.left)} hint={`KH: ${n(data.totalIn.plan)} · TH: ${n(data.totalIn.actual)}`} icon={TrendingUp} tone="success" />
            <StatCard label="Ngân sách còn phải chi (KH chi − TH chi)" value={n(data.totalOut.left)} hint={`KH: ${n(data.totalOut.plan)} · TH: ${n(data.totalOut.actual)}`} icon={TrendingDown} tone="violet" />
          </div>
          <Card><CardHeader title="Thực hiện thu" /><CardContent>{table(data.inflow, data.totalIn, 'thu')}</CardContent></Card>
          <Card><CardHeader title="Thực hiện chi" /><CardContent>{table(data.outflow, data.totalOut, 'chi')}</CardContent></Card>
        </div>
      )}
    </>
  );
}
