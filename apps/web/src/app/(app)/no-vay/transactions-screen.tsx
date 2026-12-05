'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, downloadXlsx, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, StatCard, Textarea, toast, type Column } from '@home/ui';
import { ArrowDownToLine, ArrowUpFromLine, Download, Landmark, Plus, Scale, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { today } from '@/lib/finance';
import { rateLabel } from '@/lib/loans';
import { useProject, vnDate } from '@/lib/schedule';

interface Tx {
  id: string; limitId: string; kind: 'DRAW' | 'REPAY'; on: string; receiptNo: string; amount: string; interest: string; dueOn: string | null; rate: string | null;
  projectCode: string | null; note: string; bank: string; limit: string; entityCode: string | null;
}
interface Data {
  from: string; to: string; items: Tx[]; totals: { opening: string; drawn: string; repaid: string; closing: string };
  limits: { id: string; label: string }[]; receipts: { limitId: string; receiptNo: string; left: string }[]; canEdit: boolean;
}

/** FIN-20 «Theo dõi nợ vay» with FIN-22's balances: each drawdown on its receipt, each repayment against one. */
export function LoanTxScreen() {
  const [from, setFrom] = useState(`${today().slice(0, 8)}01`);
  const [to, setTo] = useState(today());
  const [data, setData] = useState<Data>();
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => { if (from <= to) api<Data>(`/api/finance/loans/transactions?from=${from}&to=${to}`).then(setData, (e: Error) => toast.error(e.message)); }, [from, to]);
  useEffect(load, [load]);
  const columns: Column<Tx>[] = [
    { id: 'on', header: 'Ngày', kind: 'date', value: (t) => vnDate(t.on) },
    { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (t) => t.entityCode },
    { id: 'bank', header: 'Ngân hàng', value: (t) => t.bank },
    { id: 'limit', header: 'HĐ hạn mức', kind: 'code', value: (t) => t.limit },
    { id: 'receipt', header: 'Khế ước', cell: (t) => <span><b className="text-navy">{t.receiptNo}</b>{t.dueOn && <span className="block text-xs text-muted">Đáo hạn {vnDate(t.dueOn)}{t.rate ? ` · ${rateLabel(t.rate)}` : ''}</span>}</span> },
    { id: 'kind', header: 'Loại', kind: 'status', cell: (t) => (t.kind === 'DRAW' ? <Badge tone="success">Giải ngân</Badge> : <Badge tone="danger">Trả nợ</Badge>) },
    { id: 'amount', header: 'Số tiền', kind: 'number', value: (t) => formatMoney(t.amount) },
    { id: 'interest', header: 'Lãi đã trả', kind: 'number', value: (t) => (Number(t.interest) ? formatMoney(t.interest) : null) },
    { id: 'note', header: 'Ghi chú', value: (t) => t.note || null },
  ];
  const rows = data?.items ?? [];
  async function remove(t: Tx) {
    if (!(await confirm(`Xoá giao dịch ${t.kind === 'DRAW' ? 'giải ngân' : 'trả nợ'} khế ước ${t.receiptNo}?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/finance/loans/transactions/${t.id}`, { method: 'DELETE' }); toast.success('Đã xoá giao dịch'); load(); } catch (e) { toast.error((e as Error).message); }
  }
  return (
    <>
      <PageHeader title="Theo dõi nợ vay" actions={<div className="flex gap-2">
        <Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Theo-doi-no-vay', ['Ngày', 'Pháp nhân', 'Ngân hàng', 'HĐ hạn mức', 'Khế ước', 'Loại', 'Số tiền', 'Lãi đã trả', 'Ghi chú'], rows.map((t) => [vnDate(t.on), t.entityCode, t.bank, t.limit, t.receiptNo, t.kind === 'DRAW' ? 'Giải ngân' : 'Trả nợ', t.amount, t.interest, t.note]))}><Download />Xuất Excel</Button>
        {data?.canEdit && <Button size="sm" variant="primary" disabled={!data.limits.length} title={data.limits.length ? undefined : 'Khai báo hạn mức tín dụng trước'} onClick={() => setAdding(true)}><Plus />Nhập giao dịch</Button>}
      </div>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} /></Field>
      </div>
      {from > to ? <p className="text-danger">Từ ngày phải trước đến ngày.</p> : !data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Dư nợ đầu kỳ" value={formatMoney(data.totals.opening)} icon={Scale} tone="neutral" />
            <StatCard label="Số vay trong khoảng lọc" value={formatMoney(data.totals.drawn)} icon={ArrowDownToLine} tone="success" />
            <StatCard label="Số trả nợ trong khoảng lọc" value={formatMoney(data.totals.repaid)} icon={ArrowUpFromLine} tone="danger" />
            <StatCard label="Dư nợ hạn mức cuối kỳ" value={formatMoney(data.totals.closing)} icon={Landmark} tone="info" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={data.canEdit ? [...columns, { id: 'act', header: '', kind: 'actions', cell: (t) => <Button size="sm" variant="ghost" aria-label="Xoá giao dịch" onClick={() => remove(t)}><Trash2 /></Button> }] : columns}
            rows={rows}
            paging="local"
            rowKey={(t) => t.id}
            emptyText="Không có giao dịch vay trong khoảng này"
          />
        </>
      )}
      <Sheet open={adding} onOpenChange={setAdding}>{adding && data && <TxForm data={data} onDone={() => { setAdding(false); load(); }} />}</Sheet>
    </>
  );
}

function TxForm({ data, onDone }: { data: Data; onDone: () => void }) {
  const project = useProject();
  const [f, setF] = useState({ limitId: data.limits[0]?.id ?? '', kind: 'DRAW' as Tx['kind'], on: today(), receiptNo: '', amount: null as number | null, interest: null as number | null, dueOn: '', rate: '', projectCode: '', note: '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const open = data.receipts.filter((r) => r.limitId === f.limitId);
  const draw = f.kind === 'DRAW';
  return (
    <RecordSheet
      title="Nhập giao dịch vay vốn"
      canSave={!!f.limitId && !!f.receiptNo.trim() && !!f.amount && (!draw || !!f.dueOn)}
      onSave={() => api('/api/finance/loans/transactions', { method: 'POST', body: { ...f, amount: String(f.amount), interest: f.interest === null ? undefined : String(f.interest), dueOn: draw ? f.dueOn : null, rate: draw ? f.rate || null : null, projectCode: f.projectCode || null } })}
      saved="Đã ghi giao dịch"
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày giao dịch" htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => set('on', v)} /></Field>
        <Field label="Loại giao dịch" htmlFor="kind"><Select id="kind" value={f.kind} options={[{ value: 'DRAW', label: 'Giải ngân' }, { value: 'REPAY', label: 'Trả nợ' }]} onChange={(v) => setF((x) => ({ ...x, kind: v as Tx['kind'], receiptNo: '' }))} /></Field>
      </div>
      <Field label="Ngân hàng / hợp đồng hạn mức" htmlFor="limit"><Select id="limit" value={f.limitId || undefined} options={data.limits.map((l) => ({ value: l.id, label: l.label }))} onChange={(v) => setF((x) => ({ ...x, limitId: v, receiptNo: '' }))} /></Field>
      {draw
        ? <Field label="Số khế ước" htmlFor="receipt"><Input id="receipt" value={f.receiptNo} onChange={(e) => set('receiptNo', e.target.value)} /></Field>
        : <Field label="Khế ước trả nợ" htmlFor="receipt"><Select id="receipt" value={f.receiptNo || undefined} options={open.map((r) => ({ value: r.receiptNo, label: `${r.receiptNo} · còn ${formatMoney(r.left)}` }))} onChange={(v) => set('receiptNo', v)} placeholder={open.length ? 'Chọn khế ước' : 'Hạn mức này không còn khế ước nợ'} /></Field>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={draw ? 'Số tiền giải ngân' : 'Gốc trả'} htmlFor="amount"><MoneyInput id="amount" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        {draw ? <Field label="Ngày đáo hạn" htmlFor="due"><DatePicker id="due" value={f.dueOn} onChange={(v) => set('dueOn', v)} /></Field>
          : <Field label="Lãi trả" htmlFor="interest"><MoneyInput id="interest" value={f.interest} onChange={(v) => set('interest', v)} /></Field>}
        {draw && <Field label="Lãi suất (%/năm)" htmlFor="rate"><Input id="rate" inputMode="decimal" value={f.rate} onChange={(e) => set('rate', e.target.value.replace(',', '.'))} /></Field>}
        {draw && <Field label="Dự án dùng vốn" htmlFor="project"><Select id="project" value={f.projectCode} options={[{ value: '', label: 'Chung của Khối' }, ...project.options]} onChange={(v) => set('projectCode', v)} /></Field>}
      </div>
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
