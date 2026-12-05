'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, PageHeader, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { AlarmClock, Download, ListChecks, Scale } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { SPEND_KIND, today, type SpendKind } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';

interface Row { id: string; code: string; kind: SpendKind; projectCode: string | null; payee: string; purpose: string; dueOn: string; left: string }
interface Data { asOf: string; rows: Row[] }

/** BC3 «Cam kết Chi»: approved spend requests not yet paid in full, by the day they are due. */
export function CommitmentsScreen() {
  const router = useRouter();
  const [from, setFrom] = useState(`${Number(today().slice(0, 4)) - 1}-12-31`);
  const [to, setTo] = useState(today());
  const [data, setData] = useState<Data>();
  useEffect(() => { api<Data>('/api/finance/debts/aging').then(setData, (e: Error) => toast.error(e.message)); }, []);
  const rows = (data?.rows ?? []).filter((r) => r.dueOn >= from && r.dueOn <= to);
  const late = (r: Row) => !!data && r.dueOn < data.asOf;
  const total = rows.reduce((s, r) => s + Number(r.left), 0);
  const columns: Column<Row>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code, footer: <b>Tổng cộng ({rows.length} khoản)</b> },
    { id: 'payee', header: 'Đối tượng', cell: (r) => <span>{r.payee}<span className="block text-xs text-muted">{SPEND_KIND[r.kind]} · {r.purpose}{r.projectCode ? ` · ${r.projectCode}` : ''}</span></span> },
    { id: 'due', header: 'Ngày dự kiến', kind: 'date', value: (r) => vnDate(r.dueOn) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => (late(r) ? <Badge tone="danger">Quá hạn</Badge> : <Badge tone="info">Chưa đến hạn</Badge>) },
    { id: 'left', header: 'Còn lại', kind: 'number', value: (r) => formatMoney(r.left), footer: <b>{formatMoney(total)}</b> },
  ];
  return (
    <>
      <PageHeader title="Cam kết Chi" actions={<Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Cam-ket-chi', ['Mã', 'Đối tượng', 'Nội dung', 'Dự án', 'Ngày dự kiến', 'Trạng thái', 'Còn lại'], rows.map((r) => [r.code, r.payee, r.purpose, r.projectCode ?? 'Chung', vnDate(r.dueOn), late(r) ? 'Quá hạn' : 'Chưa đến hạn', r.left]))}><Download />Excel</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
      </div>
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <StatCard label="Tổng còn lại" value={formatMoney(total)} icon={Scale} tone="info" />
            <StatCard label="Quá hạn" value={formatMoney(rows.filter(late).reduce((s, r) => s + Number(r.left), 0))} icon={AlarmClock} tone={rows.some(late) ? 'danger' : 'success'} />
            <StatCard label="Số khoản" value={String(rows.length)} icon={ListChecks} tone="neutral" />
          </div>
          {/* read only: a report; paying a request needs its own form and rights, on its page */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/de-nghi-chi/${r.id}`)} emptyText="Không có dữ liệu trong phạm vi đã chọn." />
        </>
      )}
    </>
  );
}
