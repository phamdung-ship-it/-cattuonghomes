'use client';

import { api, Button, Card, CardContent, CardHeader, DataTable, downloadXlsx, Field, formatMoney, formatNumber, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { CalendarRange, Download, Landmark, Printer, TrendingUp, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { monthLabel, monthOptions, thisMonth } from '@/lib/finance';
import { useEntities } from '@/lib/loans';

interface Group { group: string; count: number; amount: string }
interface Data { month: string; opening: string | null; inflow: Group[]; outflow: Group[]; totalIn: string; totalOut: string; closing: string; outside: { count: number; amount: string } }

/** FIN-15 «Tổng hợp KH ngân sách»: the month's opening, approved plan in and out by group, and the planned closing. */
export function BudgetSummaryScreen() {
  const [month, setMonth] = useState(thisMonth());
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const [data, setData] = useState<Data>();
  useEffect(() => { api<Data>(`/api/finance/plans/summary?month=${month}${entity ? `&entity=${entity}` : ''}`).then(setData, (e: Error) => toast.error(e.message)); }, [month, entity]);
  const table = (rows: Group[], total: string, label: string, opening?: string | null) => {
    const columns: Column<Group>[] = [
      { id: 'g', header: 'Nhóm dòng tiền', value: (r) => r.group, footer: <b>{label}</b> },
      { id: 'c', header: 'Số khoản', kind: 'number', value: (r) => (r.group === 'Số dư đầu kỳ kế hoạch' ? '—' : String(r.count)) },
      { id: 'a', header: 'Giá trị (đồng)', kind: 'number', value: (r) => formatNumber(Number(r.amount)), footer: <b>{formatNumber(Number(total) + Number(opening ?? 0))}</b> },
    ];
    const all = opening !== undefined ? [{ group: 'Số dư đầu kỳ kế hoạch', count: 0, amount: opening ?? '0' }, ...rows] : rows;
    // short list: the cash-flow groups of one direction
    return <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={columns} rows={all} rowKey={(r) => r.group} emptyText="Chưa có kế hoạch" />;
  };
  return (
    <>
      <PageHeader title="Tổng hợp kế hoạch ngân sách" actions={<div className="flex gap-2">
        <Button size="sm" disabled={!data} onClick={() => data && downloadXlsx(`Tong-hop-KH-ngan-sach-${data.month}-${entity || 'Toan-Khoi'}`, ['Chiều', 'Nhóm dòng tiền', 'Số khoản', 'Giá trị'], [['Thu', 'Số dư đầu kỳ kế hoạch', null, Number(data.opening ?? 0)], ...data.inflow.map((r) => ['Thu', r.group, r.count, Number(r.amount)]), ...data.outflow.map((r) => ['Chi', r.group, r.count, Number(r.amount)])])}><Download />Xuất Excel</Button>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />Xuất PDF</Button>
      </div>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Tháng kế hoạch" htmlFor="month"><div className="w-48"><Select id="month" value={month} options={monthOptions()} onChange={setMonth} /></div></Field>
        <Field label="Phạm vi" htmlFor="scope"><div className="w-72"><Select id="scope" value={entity} options={[{ value: '', label: 'Toàn Khối' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted">Kỳ kế hoạch: Tháng {monthLabel(data.month)} · {entity ? entities.find((e) => e.value === entity)?.label ?? entity : 'Toàn Khối'} · Dữ liệu: kế hoạch tháng đã duyệt (số tiền phê duyệt){data.opening === null ? ' · Chưa nhập số dư đầu kỳ cho tháng đang tính' : ''}</p>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Số dư đầu kỳ kế hoạch" value={data.opening === null ? '—' : formatMoney(data.opening)} icon={Landmark} tone={data.opening === null ? 'warning' : 'info'} />
            <StatCard label="Thu, chi trong kỳ" value={formatMoney(data.totalIn)} hint={`Chi ${formatMoney(data.totalOut)}`} icon={TrendingUp} tone="success" />
            <StatCard label="Tồn cuối kỳ kế hoạch" value={formatMoney(data.closing)} icon={Wallet} tone={Number(data.closing) < 0 ? 'danger' : 'neutral'} />
            <StatCard label="Ngoài kế hoạch đã duyệt" value={formatMoney(data.outside.amount)} hint={`${data.outside.count} phiếu trong tháng ${monthLabel(data.month)}`} icon={CalendarRange} tone={data.outside.count ? 'warning' : 'success'} />
          </div>
          <p className="text-sm text-muted">Công thức: Tồn cuối kỳ = Số dư đầu kỳ kế hoạch + Tổng thu − Tổng chi = {formatMoney(data.closing)}</p>
          <div className="grid gap-5 xl:grid-cols-2">
            <Card><CardHeader title="Dòng tiền có" /><CardContent>{table(data.inflow, data.totalIn, 'Tổng dòng tiền có', data.opening)}</CardContent></Card>
            <Card><CardHeader title="Kế hoạch chi theo nhóm dòng tiền" /><CardContent>{table(data.outflow, data.totalOut, 'Tổng chi')}</CardContent></Card>
          </div>
        </div>
      )}
    </>
  );
}
