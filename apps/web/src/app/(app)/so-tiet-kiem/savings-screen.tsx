'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, formatNumber, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, StatCard, useList, withRowActions, type Column, type Page } from '@home/ui';
import { Download, PiggyBank, Plus } from 'lucide-react';
import { useState } from 'react';
import { BANK_OPTIONS } from '@/lib/banks';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

interface Book { id: string; entityCode: string; entityName: string; bookNo: string; bank: string; depositOn: string; maturesOn: string; amount: string; rate: string; settledOn: string | null; note: string }
interface List extends Page<Book> { open: string; canEdit: boolean }

/** FIN-19 «Cập nhật sổ tiết kiệm» of the Khối's app: term deposits by legal entity, open or settled. */
export function SavingsScreen() {
  const [onlyOpen, setOnlyOpen] = useState(false);
  const list = useList<Book, List>('/api/finance/savings', { id: 'maturesOn', dir: 'asc' }, { open: onlyOpen ? 'true' : undefined });
  const d = list.data;
  const [open, setOpen] = useState<Book | 'new' | null>(null);
  const columns: Column<Book>[] = [
    { id: 'entity', header: 'Pháp nhân', value: (b) => b.entityName },
    { id: 'bank', header: 'Ngân hàng', sortable: true, value: (b) => b.bank },
    { id: 'bookNo', header: 'Số sổ', kind: 'code', value: (b) => b.bookNo, footer: <b>Tổng cộng ({d?.total ?? 0} sổ)</b> },
    { id: 'depositOn', header: 'Ngày gửi', kind: 'date', sortable: true, value: (b) => vnDate(b.depositOn) },
    { id: 'maturesOn', header: 'Ngày đáo hạn', kind: 'date', sortable: true, value: (b) => vnDate(b.maturesOn) },
    { id: 'amount', header: 'Số tiền gửi', kind: 'number', sortable: true, value: (b) => formatNumber(Number(b.amount)) },
    { id: 'rate', header: 'Lãi suất (%/năm)', kind: 'number', value: (b) => Number(b.rate).toLocaleString('vi-VN') },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (b) => (b.settledOn ? <Badge tone="neutral">Tất toán {vnDate(b.settledOn)}</Badge> : <Badge tone="success">Đang gửi</Badge>) },
  ];
  return (
    <>
      <PageHeader title="Sổ tiết kiệm" actions={<div className="flex gap-2">
        <Button size="sm" disabled={!list.rows?.length} onClick={async () => downloadXlsx('So-tiet-kiem', ['Pháp nhân', 'Ngân hàng', 'Số sổ', 'Ngày gửi', 'Ngày đáo hạn', 'Số tiền gửi', 'Lãi suất', 'Ngày tất toán', 'Ghi chú'], (await list.all()).map((b) => [b.entityName, b.bank, b.bookNo, vnDate(b.depositOn), vnDate(b.maturesOn), Number(b.amount), Number(b.rate), b.settledOn && vnDate(b.settledOn), b.note]))}><Download />Xuất Excel</Button>
        {d?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm sổ tiết kiệm</Button>}
      </div>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatCard label="Đang gửi" value={formatMoney(d?.open ?? '0')} icon={PiggyBank} tone="success" active={onlyOpen} onClick={() => setOnlyOpen(!onlyOpen)} />
        <StatCard label="Số sổ" value={String(d?.total ?? '…')} icon={PiggyBank} tone="info" />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={withRowActions(columns, !!d?.canEdit, { onEdit: setOpen, onDelete: (b) => api(`/api/finance/savings/${b.id}`, { method: 'DELETE' }), deleteQuestion: (b) => `Xoá sổ tiết kiệm ${b.bookNo}?`, onDeleted: list.reload })}
        rows={list.rows} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm số sổ, ngân hàng…' }} rowKey={(b) => b.id} onRowClick={d?.canEdit ? setOpen : undefined}
        emptyText="Chưa có sổ tiết kiệm. Bấm Thêm sổ tiết kiệm."
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <BookForm row={open === 'new' ? null : open} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function BookForm({ row, onDone }: { row: Book | null; onDone: () => void }) {
  const entities = useEntities();
  const [f, setF] = useState({
    entityCode: row?.entityCode ?? '', bookNo: row?.bookNo ?? '', bank: row?.bank ?? '', depositOn: row?.depositOn ?? '', maturesOn: row?.maturesOn ?? '',
    amount: row ? Number(row.amount) : null as number | null, rate: row?.rate ?? '', settledOn: row?.settledOn ?? '', note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, amount: String(f.amount ?? 0), rate: f.rate.replace(',', '.') || '0', settledOn: f.settledOn || null };
  return (
    <RecordSheet title={row ? `Sổ tiết kiệm ${row.bookNo}` : 'Thêm sổ tiết kiệm'}
      canSave={!!f.entityCode && !!f.bookNo.trim() && !!f.bank.trim() && !!f.depositOn && !!f.maturesOn && !!f.amount}
      onSave={() => (row ? api(`/api/finance/savings/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/savings', { method: 'POST', body }))}
      onDelete={row ? () => api(`/api/finance/savings/${row.id}`, { method: 'DELETE' }) : undefined} saved="Đã lưu" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode || undefined} placeholder="Chọn pháp nhân" options={entities} onChange={(v) => set('entityCode', v)} /></Field>
        <Field label="Ngân hàng" htmlFor="bank"><Select id="bank" value={f.bank || undefined} options={BANK_OPTIONS} onChange={(v) => set('bank', v)} placeholder="Chọn ngân hàng" /></Field>
        <Field label="Số sổ" htmlFor="bookNo"><Input id="bookNo" value={f.bookNo} onChange={(e) => set('bookNo', e.target.value)} /></Field>
        <Field label="Số tiền gửi" htmlFor="amount"><MoneyInput id="amount" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        <Field label="Ngày gửi" htmlFor="depositOn"><DatePicker id="depositOn" value={f.depositOn} onChange={(v) => set('depositOn', v)} /></Field>
        <Field label="Ngày đáo hạn" htmlFor="maturesOn"><DatePicker id="maturesOn" value={f.maturesOn} onChange={(v) => set('maturesOn', v)} /></Field>
        <Field label="Lãi suất (%/năm)" htmlFor="rate"><Input id="rate" inputMode="decimal" value={f.rate} onChange={(e) => set('rate', e.target.value)} placeholder="VD: 5,5" /></Field>
        <Field label="Ngày tất toán" htmlFor="settledOn"><DatePicker id="settledOn" clearable value={f.settledOn} onChange={(v) => set('settledOn', v)} /></Field>
      </div>
      <Field label="Ghi chú" htmlFor="note"><Input id="note" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
