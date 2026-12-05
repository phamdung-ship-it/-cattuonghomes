'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, formatNumber, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { Download, ListChecks, Scale, TrendingDown, TrendingUp } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SPEND_KIND, today, type SpendKind } from '@/lib/finance';
import { RECEIPT_KIND } from '@/lib/sales';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

interface Row { id: string; on: string; kind: 'IN' | 'OUT'; voucher: string; text: string; party: string; group: string; entity: { code: string; name: string } | null; projectCode: string | null; account: string; inflow: string; outflow: string }
interface Data { from: string; to: string; rows: Row[]; totals: { inflow: string; outflow: string; net: string; count: number } }

// Table amounts without the currency sign, as the Khối's app prints them, so Thu - Chi fits at 1440 px.
const num = (v: string | number) => formatNumber(Number(v));
const groupOf = (r: Row) => (r.kind === 'IN' ? RECEIPT_KIND[r.group] ?? r.group : SPEND_KIND[r.group as SpendKind] ?? r.group);
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 86_400_000).toISOString().slice(0, 10);

/** FIN-23 «Nhật ký thu chi»: receipts from buyers and payments on spend requests, day by day. */
export function CashJournalScreen() {
  const [from, setFrom] = useState(addDays(today(), -30));
  const [to, setTo] = useState(today());
  const [data, setData] = useState<Data>();
  const entities = useEntities();
  const [entity, setEntity] = useState('');
  useEffect(() => { if (from <= to) api<Data>(`/api/finance/cash/journal?from=${from}&to=${to}`).then(setData, (e: Error) => toast.error(e.message)); }, [from, to]);
  const rows = (data?.rows ?? []).filter((r) => !entity || r.entity?.code === entity);
  const tin = rows.reduce((s, r) => s + Number(r.inflow), 0), tout = rows.reduce((s, r) => s + Number(r.outflow), 0);
  const t = data && { inflow: String(tin), outflow: String(tout), net: String(tin - tout), count: rows.length };
  const columns: Column<Row>[] = [
    { id: 'on', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.on), footer: <b>Tổng cộng</b> },
    { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity?.name ?? 'Chung của Khối' },
    { id: 'kind', header: 'Nghiệp vụ', kind: 'status', cell: (r) => <Badge tone={r.kind === 'IN' ? 'success' : 'violet'}>{r.kind === 'IN' ? 'Thu' : 'Chi'}</Badge> },
    { id: 'voucher', header: 'Chứng từ', kind: 'code', value: (r) => r.voucher },
    { id: 'text', header: 'Diễn giải', value: (r) => r.text },
    { id: 'party', header: 'Đối tượng/Đối ứng', value: (r) => r.party || null },
    { id: 'group', header: 'Nhóm dòng tiền', value: (r) => groupOf(r) },
    { id: 'in', header: 'Thu', kind: 'number', value: (r) => (Number(r.inflow) ? num(r.inflow) : null), footer: <b>{t && num(t.inflow)}</b> },
    { id: 'out', header: 'Chi', kind: 'number', value: (r) => (Number(r.outflow) ? num(r.outflow) : null), footer: <b>{t && num(t.outflow)}</b> },
    { id: 'net', header: 'Thu - Chi', kind: 'number', value: (r) => num(String(Number(r.inflow) - Number(r.outflow))), footer: <b>{t && num(t.net)}</b> },
  ];
  return (
    <>
      <PageHeader title="Nhật ký thu chi" actions={<Button size="sm" disabled={!rows.length} onClick={() => data && downloadXlsx(`Nhat-ky-thu-chi-${data.from}-${data.to}`, ['Ngày', 'Pháp nhân', 'Dự án', 'Nghiệp vụ', 'Chứng từ', 'Diễn giải', 'Đối tượng/Đối ứng', 'Nhóm dòng tiền', 'Tài khoản', 'Thu', 'Chi'], rows.map((r) => [vnDate(r.on), r.entity?.name ?? '', r.projectCode, r.kind === 'IN' ? 'Thu' : 'Chi', r.voucher, r.text, r.party, groupOf(r), r.account, r.inflow, r.outflow]))}><Download />Excel</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
        <Field label="Phạm vi" htmlFor="scope"><div className="w-72"><Select id="scope" value={entity} options={[{ value: '', label: 'Toàn hệ thống' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {from > to ? <p className="text-danger">Từ ngày phải trước đến ngày.</p> : !data || !t ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Tổng thu" value={formatMoney(t.inflow)} icon={TrendingUp} tone="success" />
            <StatCard label="Tổng chi" value={formatMoney(t.outflow)} icon={TrendingDown} tone="violet" />
            <StatCard label="Thu - Chi" value={formatMoney(t.net)} icon={Scale} tone={Number(t.net) < 0 ? 'danger' : 'info'} />
            <StatCard label="Số dòng giao dịch" value={String(t.count)} icon={ListChecks} tone="neutral" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={rows} paging="local" rowKey={(r) => `${r.kind}-${r.id}`} emptyText="Không có giao dịch trong phạm vi đã chọn." />
        </>
      )}
    </>
  );
}
