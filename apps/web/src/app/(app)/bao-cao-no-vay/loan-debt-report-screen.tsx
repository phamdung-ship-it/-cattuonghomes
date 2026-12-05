'use client';

import { api, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { Download, Landmark, Printer, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { useEntities } from '@/lib/loans';
import { useEffect, useState } from 'react';
import { today } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';

interface Row { bank: string; opening: string; borrowed: string; repaid: string; closing: string }
interface Data { from: string; to: string; rows: Row[]; totals: Omit<Row, 'bank'> }

/** FIN-22 «Báo cáo tổng hợp nợ vay»: per bank, owed at the start, drawn, repaid and owed at the end. */
export function LoanDebtReportScreen() {
  const [from, setFrom] = useState(`${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today());
  const [data, setData] = useState<Data>();
  const entities = useEntities();
  const [entity, setEntity] = useState('');
  useEffect(() => { if (from <= to) api<Data>(`/api/finance/loans/debt-summary?from=${from}&to=${to}${entity ? `&entity=${entity}` : ''}`).then(setData, (e: Error) => toast.error(e.message)); }, [from, to, entity]);
  const t = data?.totals;
  const columns: Column<Row>[] = [
    { id: 'bank', header: 'Đối tượng', value: (r) => r.bank, footer: <b>Tổng cộng</b> },
    { id: 'opening', header: 'Số dư vay đầu kỳ', kind: 'number', value: (r) => formatMoney(r.opening), footer: <b>{t && formatMoney(t.opening)}</b> },
    { id: 'borrowed', header: 'Số vay trong kỳ', kind: 'number', cell: (r) => <span className="text-success">{formatMoney(r.borrowed)}</span>, footer: <b>{t && formatMoney(t.borrowed)}</b> },
    { id: 'repaid', header: 'Số trả nợ trong kỳ', kind: 'number', cell: (r) => <span className="text-danger">{formatMoney(r.repaid)}</span>, footer: <b>{t && formatMoney(t.repaid)}</b> },
    { id: 'closing', header: 'Số dư vay cuối kỳ', kind: 'number', cell: (r) => <b className="text-primary">{formatMoney(r.closing)}</b>, footer: <b>{t && formatMoney(t.closing)}</b> },
  ];
  return (
    <>
      <PageHeader title="Báo cáo tổng hợp nợ vay" description={data ? `Khoảng thời gian: ${vnDate(data.from)} đến ${vnDate(data.to)}` : undefined} actions={<><Button size="sm" disabled={!data?.rows.length} onClick={() => data && downloadXlsx('Bao-cao-tong-hop-no-vay', ['Đối tượng', 'Số dư vay đầu kỳ', 'Số vay trong kỳ', 'Số trả nợ trong kỳ', 'Số dư vay cuối kỳ'], data.rows.map((r) => [r.bank, r.opening, r.borrowed, r.repaid, r.closing]))}><Download />Xuất Excel</Button>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />Xuất PDF</Button></>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
        <Field label="Phạm vi" htmlFor="scope"><div className="w-72"><Select id="scope" value={entity} options={[{ value: '', label: 'Toàn hệ thống' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {from > to ? <p className="text-danger">Từ ngày phải trước đến ngày.</p> : !data || !t ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Số dư vay đầu kỳ" value={formatMoney(t.opening)} icon={Landmark} tone="neutral" />
            <StatCard label="Số vay trong kỳ" value={formatMoney(t.borrowed)} icon={TrendingUp} tone="success" />
            <StatCard label="Số trả nợ trong kỳ" value={formatMoney(t.repaid)} icon={TrendingDown} tone="danger" />
            <StatCard label="Số dư vay cuối kỳ" value={formatMoney(t.closing)} icon={Wallet} tone="info" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={data.rows} paging="local" rowKey={(r) => r.bank} emptyText="Không có số dư hoặc phát sinh nợ vay trong kỳ." />
        </>
      )}
    </>
  );
}
