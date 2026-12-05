'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, downloadXlsx, Field, Input, MoneyInput, PageHeader, RecordSheet, RowAction, Select, Sheet, StatCard, toast, useData, useList, withRowActions, type Column, type Page, type Tone } from '@home/ui';
import { CircleCheck, Clock, Download, Plus, Repeat, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { amount, monthLabel, monthOptions, thisMonth } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

type Status = 'PLANNED' | 'IN_PROGRESS' | 'DONE';
type Scope = 'BLOCK' | 'GROUP' | 'ACCOUNT';
const SCOPE: Record<Scope, string> = { BLOCK: 'Trong khối', GROUP: 'Ngoài khối, trong Tập đoàn', ACCOUNT: 'Giữa tài khoản cùng pháp nhân' };
interface Transfer {
  id: string; code: string; fromEntityCode: string; toEntityCode: string; fromName: string; toName: string; fromAccountId: string | null; toAccountId: string | null; fromAccount: string | null; toAccount: string | null;
  month: string; amount: string; content: string; status: Status; scope: Scope; actualOn: string | null; actualAmount: string | null; remaining: string;
  moves: Move[];
}
interface Move { id: string; on: string; amount: string; note: string }
interface List extends Page<Transfer> { counts: Record<Status, number>; totals: { amount: string; actualAmount: string }; canEdit: boolean }
interface Account { id: string; bank: string; number: string; entity: { code: string } | null }

export const TRANSFER_STATUS: Record<Status, { label: string; tone: Tone; icon: typeof Clock }> = {
  PLANNED: { label: 'Kế hoạch', tone: 'neutral', icon: Clock }, IN_PROGRESS: { label: 'Đang thực hiện', tone: 'warning', icon: Repeat }, DONE: { label: 'Đã hoàn thành', tone: 'success', icon: CircleCheck },
};

/** FIN-10 «Giao dịch nội bộ»: money planned to move between two legal entities of the Khối in a month, and what moved. */
export function IntercompanyScreen() {
  const [month, setMonth] = useState('');
  const [status, setStatus] = useState<Status | ''>('');
  const list = useList<Transfer, List>('/api/finance/intercompany', { id: 'month', dir: 'desc' }, { month: month || undefined, status: status || undefined });
  const d = list.data;
  const [open, setOpen] = useState<Transfer | 'new' | null>(null);
  const columns: Column<Transfer>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (t) => t.code, footer: <b>Tổng cộng</b> },
    { id: 'month', header: 'Tháng KH', kind: 'code', value: (t) => monthLabel(t.month) },
    { id: 'scope', header: 'Loại giao dịch', value: (t) => SCOPE[t.scope] },
    { id: 'from', header: 'Pháp nhân chuyển', cell: (t) => <span>{t.fromName}{t.fromAccount && <span className="block text-xs text-muted">{t.fromAccount}</span>}</span> },
    { id: 'to', header: 'Pháp nhân nhận', cell: (t) => <span>{t.toName}{t.toAccount && <span className="block text-xs text-muted">{t.toAccount}</span>}</span> },
    { id: 'content', header: 'Nội dung', value: (t) => t.content || null },
    { id: 'amount', header: 'Số tiền kế hoạch', kind: 'number', value: (t) => amount(t.amount), footer: <b>{amount(d?.totals.amount)}</b> },
    { id: 'actualOn', header: 'Lần thực hiện gần nhất', kind: 'date', value: (t) => (t.actualOn ? `${vnDate(t.actualOn)}${t.moves.length > 1 ? ` · ${t.moves.length} lần` : ''}` : null) },
    { id: 'actual', header: 'Đã thực hiện', kind: 'number', value: (t) => amount(t.actualAmount), footer: <b>{amount(d?.totals.actualAmount)}</b> },
    { id: 'left', header: 'Còn lại', kind: 'number', value: (t) => amount(t.remaining) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (t) => <Badge tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Giao dịch nội bộ" actions={<div className="flex gap-2">
        {d?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm giao dịch</Button>}
        <Button size="sm" disabled={!list.rows?.length} onClick={async () => downloadXlsx('Giao-dich-noi-bo', ['Mã', 'Tháng KH', 'Pháp nhân chuyển', 'Pháp nhân nhận', 'Nội dung', 'Số tiền kế hoạch', 'Lần thực hiện gần nhất', 'Đã thực hiện', 'Còn lại', 'Trạng thái'], (await list.all()).map((t) => [t.code, monthLabel(t.month), t.fromName, t.toName, t.content, Number(t.amount), t.actualOn && vnDate(t.actualOn), t.actualAmount === null ? null : Number(t.actualAmount), Number(t.remaining), TRANSFER_STATUS[t.status].label]))}><Download />Excel</Button>
      </div>} />
      <div className="mb-4 w-56"><Field label="Tháng kế hoạch" htmlFor="month"><Select id="month" value={month} options={[{ value: '', label: 'Tất cả tháng' }, ...monthOptions()]} onChange={setMonth} /></Field></div>
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {(Object.keys(TRANSFER_STATUS) as Status[]).map((s) => <StatCard key={s} label={TRANSFER_STATUS[s].label} value={String(d?.counts[s] ?? '…')} icon={TRANSFER_STATUS[s].icon} tone={TRANSFER_STATUS[s].tone} active={status === s} onClick={() => setStatus(status === s ? '' : s)} />)}
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={withRowActions(columns, !!d?.canEdit, { onEdit: setOpen, onDelete: (t) => api(`/api/finance/intercompany/${t.id}`, { method: 'DELETE' }), deleteQuestion: (t) => `Xoá giao dịch ${t.code}?`, onDeleted: list.reload })}
        rows={list.rows} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm pháp nhân, nội dung…' }} rowKey={(t) => t.id}
        onRowClick={d?.canEdit ? setOpen : undefined} emptyText="Chưa có giao dịch nội bộ. Bấm Thêm giao dịch."
      />
      <Sheet open={!!open} onOpenChange={(v) => { if (!v) { setOpen(null); list.reload(); } }}>{open && <TransferForm row={open === 'new' ? null : open} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function TransferForm({ row, onDone }: { row: Transfer | null; onDone: () => void }) {
  const entities = useEntities();
  const accounts = useData<Account[]>('/api/finance/cash/accounts');
  const [f, setF] = useState({
    scope: row?.scope ?? 'BLOCK' as Scope, fromEntityCode: row?.fromEntityCode ?? '', toEntityCode: row?.toEntityCode ?? '', fromAccountId: row?.fromAccountId ?? '', toAccountId: row?.toAccountId ?? '', month: row?.month ?? thisMonth(),
    amount: row ? Number(row.amount) : null as number | null, content: row?.content ?? '', status: row?.status ?? 'PLANNED' as Status,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const accountsOf = (entity: string) => [{ value: '', label: 'Không chọn' }, ...(accounts.data ?? []).filter((a) => a.entity?.code === entity).map((a) => ({ value: a.id, label: `${a.bank} ${a.number}` }))];
  const same = f.scope === 'ACCOUNT';
  // A company of the Group outside the Khối has no account here, so only that side may be left empty.
  const needs = (entity: string) => f.scope !== 'GROUP' || (accounts.data ?? []).some((a) => a.entity?.code === entity);
  // The status follows the moves; only «Đã hoàn thành» is set by hand, to close a transfer that moved less than planned.
  const body = { ...f, status: row && f.status !== row.status ? f.status : undefined, toEntityCode: same ? f.fromEntityCode : f.toEntityCode, fromAccountId: f.fromAccountId || null, toAccountId: f.toAccountId || null, amount: String(f.amount ?? 0) };
  return (
    <RecordSheet title={row ? `Giao dịch ${row.code}` : 'Thêm giao dịch nội bộ'}
      canSave={!!f.fromEntityCode && (same || !!f.toEntityCode) && !!f.amount && (!!f.fromAccountId || !needs(f.fromEntityCode)) && (!!f.toAccountId || !needs(same ? f.fromEntityCode : f.toEntityCode))}
      onSave={() => (row ? api(`/api/finance/intercompany/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/intercompany', { method: 'POST', body }))}
      onDelete={row ? () => api(`/api/finance/intercompany/${row.id}`, { method: 'DELETE' }) : undefined} saved="Đã lưu" onDone={onDone}>
      <Field label="Loại giao dịch" htmlFor="scope"><Select id="scope" value={f.scope} options={(Object.keys(SCOPE) as Scope[]).map((s) => ({ value: s, label: SCOPE[s] }))} onChange={(v) => setF((x) => ({ ...x, scope: v as Scope, toEntityCode: '', toAccountId: '' }))} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pháp nhân chuyển" htmlFor="from"><Select id="from" value={f.fromEntityCode || undefined} placeholder="Chọn pháp nhân" options={entities} onChange={(v) => setF((x) => ({ ...x, fromEntityCode: v, fromAccountId: '' }))} /></Field>
        {same ? <div /> : <Field label="Pháp nhân nhận" htmlFor="to"><Select id="to" value={f.toEntityCode || undefined} placeholder="Chọn pháp nhân" options={entities.filter((e) => e.value !== f.fromEntityCode)} onChange={(v) => setF((x) => ({ ...x, toEntityCode: v, toAccountId: '' }))} /></Field>}
        <Field label="Tài khoản chuyển" htmlFor="fromAcc"><Select id="fromAcc" value={f.fromAccountId} options={accountsOf(f.fromEntityCode)} onChange={(v) => set('fromAccountId', v)} /></Field>
        <Field label="Tài khoản nhận" htmlFor="toAcc"><Select id="toAcc" value={f.toAccountId} options={accountsOf(same ? f.fromEntityCode : f.toEntityCode).filter((a) => !same || !a.value || a.value !== f.fromAccountId)} onChange={(v) => set('toAccountId', v)} /></Field>
        <Field label="Tháng kế hoạch" htmlFor="month"><Select id="month" value={f.month} options={monthOptions()} onChange={(v) => set('month', v)} /></Field>
        <Field label="Số tiền kế hoạch" htmlFor="amount"><MoneyInput id="amount" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
      </div>
      <Field label="Nội dung" htmlFor="content"><Input id="content" value={f.content} onChange={(e) => set('content', e.target.value)} /></Field>
      {row && row.moves.length > 0 && row.status !== 'DONE' && (
        <Field label="Trạng thái" htmlFor="status"><Select id="status" value={f.status} options={[{ value: row.status, label: TRANSFER_STATUS[row.status].label }, { value: 'DONE', label: 'Đã hoàn thành (đóng dù chưa đủ)' }]} onChange={(v) => set('status', v as Status)} /></Field>
      )}
      {row && <Moves transfer={row} />}
    </RecordSheet>
  );
}

/** «Lần thực hiện»: every actual move of the transfer, added and removed at once; the list reloads when the sheet closes. */
function Moves({ transfer }: { transfer: Transfer }) {
  const [t, setT] = useState(transfer);
  const [m, setM] = useState({ on: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }), amount: Number(transfer.remaining) || null as number | null, note: '' });
  const columns: Column<Move>[] = [
    { id: 'on', header: 'Ngày thực hiện', kind: 'date', value: (x) => vnDate(x.on), footer: <b>Còn lại {amount(t.remaining)}</b> },
    { id: 'amount', header: 'Số tiền', kind: 'number', value: (x) => amount(x.amount), footer: <b>{amount(t.actualAmount ?? '0')}</b> },
    { id: 'note', header: 'Ghi chú', value: (x) => x.note || null },
    {
      id: 'act', header: '', kind: 'actions',
      cell: (x) => <RowAction label="Xoá" danger icon={<Trash2 />} onClick={async () => {
        if (!(await confirm(`Xoá lần thực hiện ngày ${vnDate(x.on)} · ${amount(x.amount)}?`, { danger: true, confirmLabel: 'Xoá' }))) return;
        await api<Transfer>(`/api/finance/intercompany/${t.id}/moves/${x.id}`, { method: 'DELETE' }).then((r) => { setT(r); toast.success('Đã xoá'); }, (e: Error) => toast.error(e.message));
      }} />,
    },
  ];
  const add = () => api<Transfer>(`/api/finance/intercompany/${t.id}/moves`, { method: 'POST', body: { on: m.on, amount: String(m.amount), note: m.note } })
    .then((r) => { setT(r); setM((x) => ({ ...x, amount: Number(r.remaining) || null, note: '' })); toast.success('Đã thêm lần thực hiện'); }, (e: Error) => toast.error(e.message));
  return (
    <div className="space-y-3 rounded-md border border-border p-3">
      <div className="flex items-center justify-between"><b>Lần thực hiện</b><Badge tone={TRANSFER_STATUS[t.status].tone}>{TRANSFER_STATUS[t.status].label}</Badge></div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={t.moves} rowKey={(x) => x.id} emptyText="Chưa thực hiện lần nào." />
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
        <Field label="Ngày thực hiện" htmlFor="moveOn"><DatePicker id="moveOn" value={m.on} onChange={(v) => setM((x) => ({ ...x, on: v }))} /></Field>
        <Field label="Số tiền" htmlFor="moveAmount"><MoneyInput id="moveAmount" value={m.amount} onChange={(v) => setM((x) => ({ ...x, amount: v }))} /></Field>
        <Field label="Ghi chú" htmlFor="moveNote"><Input id="moveNote" value={m.note} onChange={(e) => setM((x) => ({ ...x, note: e.target.value }))} /></Field>
        <Button size="sm" disabled={!m.on || !m.amount} onClick={add}><Plus />Thêm</Button>
      </div>
    </div>
  );
}
