'use client';

import { api, Button, Card, CardContent, CardHeader, DataTable, DatePicker, downloadXlsx, Field, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { ArrowDownLeft, ArrowUpRight, Download, Landmark, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { amount, today } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

interface Figures { opening: string; receipts: string; transferIn: string; totalIn: string; payments: string; transferOut: string; totalOut: string; closing: string }
interface Row extends Figures { code: string; name: string }
interface Day { on: string; receipts: string; transferIn: string; payments: string; transferOut: string; net: string; closing: string }
interface Data { from: string; to: string; openingOn: string; rows: Row[]; totals: Figures; daily: Day[] }

/** FIN-16B «Báo cáo số dư ngân sách»: per legal entity, the cash before the first day, receipts and transfers in and out, the closing. */
export function BudgetBalanceScreen() {
  const [from, setFrom] = useState(`${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today());
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const [data, setData] = useState<Data>();
  useEffect(() => { setData(undefined); api<Data>(`/api/finance/management/budget-balance?from=${from}&to=${to}${entity ? `&entity=${entity}` : ''}`).then(setData, (e: Error) => toast.error(e.message)); }, [from, to, entity]);
  const t = data?.totals;
  const columns: Column<Row>[] = [
    { id: 'name', header: 'Pháp nhân', value: (r) => r.name, footer: <b>Tổng cộng</b> },
    { id: 'opening', header: 'Số dư đầu kỳ', kind: 'number', value: (r) => amount(r.opening), footer: <b>{amount(t?.opening)}</b> },
    { id: 'receipts', header: 'Thu', kind: 'number', value: (r) => amount(r.receipts), footer: <b>{amount(t?.receipts)}</b> },
    { id: 'tin', header: 'Nhận nội bộ', kind: 'number', value: (r) => amount(r.transferIn), footer: <b>{amount(t?.transferIn)}</b> },
    { id: 'payments', header: 'Chi', kind: 'number', value: (r) => amount(r.payments), footer: <b>{amount(t?.payments)}</b> },
    { id: 'tout', header: 'Chuyển nội bộ', kind: 'number', value: (r) => amount(r.transferOut), footer: <b>{amount(t?.transferOut)}</b> },
    { id: 'closing', header: 'Số dư cuối kỳ', kind: 'number', value: (r) => amount(r.closing), footer: <b>{amount(t?.closing)}</b> },
  ];
  const dayCols: Column<Day>[] = [
    { id: 'on', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.on) },
    { id: 'in', header: 'Thu', kind: 'number', value: (r) => amount(r.receipts) },
    { id: 'tin', header: 'Nhận nội bộ', kind: 'number', value: (r) => amount(r.transferIn) },
    { id: 'out', header: 'Chi', kind: 'number', value: (r) => amount(r.payments) },
    { id: 'tout', header: 'Chuyển nội bộ', kind: 'number', value: (r) => amount(r.transferOut) },
    { id: 'net', header: 'Thu - Chi', kind: 'number', value: (r) => amount(r.net) },
    { id: 'closing', header: 'Số dư cuối ngày', kind: 'number', value: (r) => amount(r.closing) },
  ];
  return (
    <>
      <PageHeader title="Báo cáo số dư ngân sách" actions={<Button size="sm" disabled={!data?.rows.length} onClick={() => data && downloadXlsx(`Bao-cao-so-du-ngan-sach-${data.from}-${data.to}`, ['Pháp nhân', 'Số dư đầu kỳ', 'Thu', 'Nhận nội bộ', 'Chi', 'Chuyển nội bộ', 'Số dư cuối kỳ'], data.rows.map((r) => [r.name, Number(r.opening), Number(r.receipts), Number(r.transferIn), Number(r.payments), Number(r.transferOut), Number(r.closing)]))}><Download />Xuất Excel</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
        <Field label="Phạm vi" htmlFor="entity"><div className="w-72"><Select id="entity" value={entity} options={[{ value: '', label: 'Toàn Khối' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted">Số dư đầu kỳ lấy đến hết ngày {vnDate(data.openingOn)}.</p>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Số dư đầu kỳ" value={amount(t?.opening)} icon={Landmark} tone="info" />
            <StatCard label="Tổng thu" value={amount(t?.totalIn)} icon={ArrowDownLeft} tone="success" />
            <StatCard label="Tổng chi" value={amount(t?.totalOut)} icon={ArrowUpRight} tone="danger" />
            <StatCard label="Số dư cuối kỳ" value={amount(t?.closing)} icon={Wallet} tone="violet" />
          </div>
          {/* read only: a report */}
          <Card><CardHeader title="Theo pháp nhân" /><CardContent><DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={data.rows} paging="local" rowKey={(r) => r.code || 'none'} emptyText="Không có số dư hay phát sinh trong khoảng đã chọn." /></CardContent></Card>
          <Card><CardHeader title="Diễn biến theo ngày" /><CardContent><DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={dayCols} rows={data.daily} paging="local" rowKey={(r) => r.on} emptyText="Không có phát sinh trong khoảng đã chọn." /></CardContent></Card>
        </div>
      )}
    </>
  );
}
