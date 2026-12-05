'use client';

import { api, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { Download, Landmark, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { today } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

interface Row { account: string; bank: string | null; entity: { code: string; name: string } | null; block: string | null; opening: string; inflow: string; outflow: string; closing: string; balanceOn: string | null }
interface Data { from: string; to: string; rows: Row[]; totals: { opening: string; inflow: string; outflow: string; closing: string } }

/** FIN-24 «Báo cáo số dư ngân hàng»: each account from its last balance, plus receipts in and payments out. */
export function BankBalanceReportScreen() {
  const [from, setFrom] = useState(`${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today());
  const [data, setData] = useState<Data>();
  const entities = useEntities();
  const [entity, setEntity] = useState('');
  useEffect(() => { if (from <= to) api<Data>(`/api/finance/cash/bank-balances?from=${from}&to=${to}`).then(setData, (e: Error) => toast.error(e.message)); }, [from, to]);
  const rows = (data?.rows ?? []).filter((r) => !entity || r.entity?.code === entity);
  const sum = (k: 'opening' | 'inflow' | 'outflow' | 'closing') => String(rows.reduce((s, r) => s + Number(r[k]), 0));
  const t = data && { opening: sum('opening'), inflow: sum('inflow'), outflow: sum('outflow'), closing: sum('closing') };
  const columns: Column<Row>[] = [
    { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity?.name ?? 'Chưa gắn', footer: <b>Tổng cộng</b> },
    { id: 'block', header: 'Khối', value: (r) => r.block },
    { id: 'bank', header: 'Ngân hàng', value: (r) => r.bank },
    { id: 'account', header: 'Số tài khoản', cell: (r) => <span>{r.account}{r.balanceOn && <span className="block text-xs text-muted">Số dư nhập ngày {vnDate(r.balanceOn)}</span>}</span> },
    { id: 'opening', header: 'Số dư đầu', kind: 'number', value: (r) => formatMoney(r.opening), footer: <b>{t && formatMoney(t.opening)}</b> },
    { id: 'inflow', header: 'Thu', kind: 'number', cell: (r) => <span className="text-success">{formatMoney(r.inflow)}</span>, footer: <b>{t && formatMoney(t.inflow)}</b> },
    { id: 'outflow', header: 'Chi', kind: 'number', cell: (r) => <span className="text-danger">{formatMoney(r.outflow)}</span>, footer: <b>{t && formatMoney(t.outflow)}</b> },
    { id: 'closing', header: 'Số dư cuối', kind: 'number', cell: (r) => <b>{formatMoney(r.closing)}</b>, footer: <b>{t && formatMoney(t.closing)}</b> },
  ];
  return (
    <>
      <PageHeader title="Báo cáo số dư ngân hàng" description={data ? `Khoảng báo cáo: ${vnDate(data.from)} đến ${vnDate(data.to)}` : undefined} actions={<Button size="sm" disabled={!rows.length} onClick={() => data && downloadXlsx('Bao-cao-so-du-ngan-hang', ['Pháp nhân', 'Khối', 'Ngân hàng', 'Số tài khoản', 'Số dư đầu', 'Thu', 'Chi', 'Số dư cuối'], rows.map((r) => [r.entity?.name ?? '', r.block, r.bank, r.account, r.opening, r.inflow, r.outflow, r.closing]))}><Download />Xuất Excel</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
        <Field label="Phạm vi" htmlFor="scope"><div className="w-72"><Select id="scope" value={entity} options={[{ value: '', label: 'Toàn hệ thống' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {from > to ? <p className="text-danger">Từ ngày phải trước đến ngày.</p> : !data || !t ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Số dư đầu" value={formatMoney(t.opening)} icon={Landmark} tone="neutral" />
            <StatCard label="Thu trong kỳ" value={formatMoney(t.inflow)} icon={TrendingUp} tone="success" />
            <StatCard label="Chi trong kỳ" value={formatMoney(t.outflow)} icon={TrendingDown} tone="danger" />
            <StatCard label="Số dư cuối" value={formatMoney(t.closing)} icon={Wallet} tone="info" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={rows} paging="local" rowKey={(r) => r.account} emptyText="Chưa có tài khoản ngân hàng nào có số dư hoặc phát sinh." />
        </>
      )}
    </>
  );
}
