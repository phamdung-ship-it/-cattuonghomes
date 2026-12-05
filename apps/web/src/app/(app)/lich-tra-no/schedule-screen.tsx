'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, downloadXlsx, Field, formatMoney, Input, PageHeader, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { AlarmClock, CalendarClock, Download, ListChecks, Percent } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { addMonth, today } from '@/lib/finance';
import { DUE_STATE, rateLabel, type DueState } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

interface Row {
  type: 'SHORT' | 'TERM'; key: string; entityCode: string | null; bank: string; contract: string; receipt: string; note: string;
  drawnOn: string | null; dueOn: string; principal: string; rate: string | null; interest: string; state: DueState; days: number;
}
interface Data { from: string; to: string; today: string; rows: Row[]; totals: { principal: string; interest: string; count: number; overdue: string }; banks: string[] }
const GROUPS: { type: Row['type']; title: string }[] = [{ type: 'SHORT', title: 'Hợp đồng ngắn hạn' }, { type: 'TERM', title: 'Hợp đồng trung dài hạn' }];
const lastDay = (m: string) => { const t = new Date(`${addMonth(m, 1)}-01T00:00:00Z`); t.setUTCDate(0); return t.toISOString().slice(0, 10); };

/** FIN-28 «Báo cáo lịch trả nợ»: what falls due in the window and everything already overdue, short and term loans apart. */
export function ScheduleScreen() {
  const [from, setFrom] = useState(`${today().slice(0, 8)}01`);
  const [to, setTo] = useState(lastDay(today().slice(0, 7)));
  const [bank, setBank] = useState('');
  const [state, setState] = useState('');
  const [q, setQ] = useState('');
  const [data, setData] = useState<Data>();
  useEffect(() => { if (from <= to) api<Data>(`/api/finance/loans/schedule?from=${from}&to=${to}`).then(setData, (e: Error) => toast.error(e.message)); }, [from, to]);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => (!bank || r.bank === bank) && (!state || r.state === state) && (!q.trim() || `${r.contract} ${r.receipt} ${r.bank} ${r.note}`.toLowerCase().includes(q.trim().toLowerCase()))), [data, bank, state, q]);
  const sum = (xs: Row[], k: 'principal' | 'interest') => xs.reduce((s, r) => s + Number(r[k]), 0);
  const columns = (xs: Row[]): Column<Row>[] => [
    { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (r) => r.entityCode },
    { id: 'contract', header: 'Hợp đồng / khế ước', cell: (r) => <span><b className="text-navy">{r.contract}</b><span className="block text-xs text-muted">{r.receipt}</span></span>, footer: <b>Cộng ({xs.length})</b> },
    { id: 'bank', header: 'Ngân hàng', value: (r) => r.bank },
    { id: 'note', header: 'Nội dung', value: (r) => r.note || null },
    { id: 'drawn', header: 'Ngày giải ngân', kind: 'date', value: (r) => (r.drawnOn ? vnDate(r.drawnOn) : null) },
    { id: 'due', header: 'Ngày đáo hạn', kind: 'date', cell: (r) => <span>{vnDate(r.dueOn)}{r.state !== 'settled' && <span className={r.days < 0 ? 'block text-xs text-danger' : 'block text-xs text-muted'}>{r.days < 0 ? `Quá ${-r.days} ngày` : `${r.days} ngày`}</span>}</span> },
    { id: 'principal', header: 'Gốc đến hạn', kind: 'number', value: (r) => formatMoney(r.principal), footer: <b>{formatMoney(sum(xs, 'principal'))}</b> },
    { id: 'rate', header: 'Lãi suất', kind: 'number', value: (r) => rateLabel(r.rate) },
    { id: 'interest', header: 'Lãi phát sinh', kind: 'number', value: (r) => (Number(r.interest) ? formatMoney(r.interest) : null), footer: <b>{formatMoney(sum(xs, 'interest'))}</b> },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={DUE_STATE[r.state].tone}>{DUE_STATE[r.state].label}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Báo cáo lịch trả nợ" actions={<Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Lich-tra-no', ['Loại', 'Pháp nhân', 'Hợp đồng', 'Khế ước / kỳ', 'Ngân hàng', 'Ngày vay', 'Ngày đáo hạn', 'Gốc', 'Lãi suất', 'Lãi', 'Trạng thái'], rows.map((r) => [r.type === 'SHORT' ? 'Ngắn hạn' : 'Trung dài hạn', r.entityCode, r.contract, r.receipt, r.bank, r.drawnOn && vnDate(r.drawnOn), vnDate(r.dueOn), r.principal, r.rate, r.interest, DUE_STATE[r.state].label]))}><Download />Xuất Excel</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
        <Field label="Ngân hàng" htmlFor="bank"><div className="w-48"><Select id="bank" value={bank} options={[{ value: '', label: 'Tất cả ngân hàng' }, ...(data?.banks ?? []).map((b) => ({ value: b, label: b }))]} onChange={setBank} /></div></Field>
        <Field label="Trạng thái" htmlFor="state"><div className="w-48"><Select id="state" value={state} options={[{ value: '', label: 'Tất cả' }, ...(['overdue', 'd7', 'd30', 'later', 'settled'] as DueState[]).map((s) => ({ value: s, label: DUE_STATE[s].label }))]} onChange={setState} /></div></Field>
        <div className="w-72"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm khế ước, ngân hàng, hợp đồng, nội dung…" /></div>
      </div>
      {from > to ? <p className="text-danger">Từ ngày phải trước đến ngày.</p> : !data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Gốc đến hạn trong kỳ" value={formatMoney(data.totals.principal)} icon={CalendarClock} tone="info" />
            <StatCard label="Lãi phát sinh dự kiến" value={formatMoney(data.totals.interest)} icon={Percent} tone="warning" />
            <StatCard label="Số món đến hạn" value={String(data.totals.count)} icon={ListChecks} tone="success" />
            <StatCard label="Gốc đã quá hạn" value={formatMoney(data.totals.overdue)} icon={AlarmClock} tone={Number(data.totals.overdue) ? 'danger' : 'success'} />
          </div>
          {GROUPS.map((g) => {
            const xs = rows.filter((r) => r.type === g.type);
            return (
              <Card key={g.type}>
                <CardHeader title={`${g.title} (${xs.length})`} />
                <CardContent>
                  {/* short list: the repayments of one window, a few dozen at most */}
                  <DataTable
                    // no export: the screen has its own Excel button
                    noExport
                    columns={columns(xs)} rows={xs} rowKey={(r) => r.key} emptyText="Không có khoản đến hạn" />
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
