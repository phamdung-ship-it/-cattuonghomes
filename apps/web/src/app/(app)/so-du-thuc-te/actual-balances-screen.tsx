'use client';

import { api, Badge, Button, buttonVariants, DataTable, DatePicker, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, Tabs, toast, useList, withRowActions, type Column, type Page } from '@home/ui';
import { FileUp, Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { monthLabel, monthOptions, thisMonth, today } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';

interface Balance { id: string; on: string; account: string; accountId: string | null; amount: string; source: string; bank: string | null; entity: { code: string; name: string } | null }
interface Account { id: string; bank: string; number: string; projectCode: string; entity: { code: string; name: string } | null }
interface Grid { year: number; months: string[]; rows: { code: string; name: string; cells: (string | null)[] }[] }

const fiscalYear = (m: string) => (Number(m.slice(5, 7)) >= 4 ? Number(m.slice(0, 4)) : Number(m.slice(0, 4)) - 1);

/** FIN-16A «Số dư đầu kỳ thực tế»: each legal entity's balance at the start of each month, and the account balances behind it. */
export function ActualBalancesScreen() {
  const [tab, setTab] = useState<'grid' | 'list'>('grid');
  const [open, setOpen] = useState<Balance | 'new' | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [version, setVersion] = useState(0);
  return (
    <>
      <PageHeader title="Số dư đầu kỳ thực tế" description="Số dư đầu kỳ thực tế theo pháp nhân và tháng: số dư cuối ngày trước ngày 01 của tháng." actions={canEdit && <div className="flex gap-2">
        <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Nhập số dư thực tế</Button>
        <Link href="/trao-doi-misa" className={buttonVariants({ size: 'sm' })}><FileUp />Tải file lên</Link>
      </div>} />
      <Tabs className="mb-4" tabs={[{ value: 'grid', label: 'Theo pháp nhân' }, { value: 'list', label: 'Theo tài khoản' }]} value={tab} onChange={(v) => setTab(v as 'grid' | 'list')} />
      {tab === 'grid' ? <GridView key={version} onCanEdit={setCanEdit} /> : <ListView key={version} onCanEdit={setCanEdit} onOpen={setOpen} />}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <BalanceForm row={open === 'new' ? null : open} onDone={() => { setOpen(null); setVersion((x) => x + 1); }} />}</Sheet>
    </>
  );
}

function GridView({ onCanEdit }: { onCanEdit: (v: boolean) => void }) {
  const [year, setYear] = useState(fiscalYear(thisMonth()));
  const [grid, setGrid] = useState<Grid>();
  useEffect(() => { api<Grid>(`/api/finance/cash/balance-grid?year=${year}`).then(setGrid, (e: Error) => toast.error(e.message)); }, [year]);
  useEffect(() => { api<{ canEdit: boolean }>('/api/finance/cash/balances?size=1').then((r) => onCanEdit(r.canEdit), () => undefined); }, [onCanEdit]);
  const years = [0, 1, 2].map((i) => fiscalYear(thisMonth()) - i).map((y) => ({ value: String(y), label: `Năm TC ${y}-${y + 1}` }));
  const total = (i: number) => grid?.rows.reduce((s, r) => s + Number(r.cells[i] ?? 0), 0) ?? 0;
  const columns: Column<Grid['rows'][number]>[] = [
    { id: 'entity', header: 'Pháp nhân', cell: (r) => <span className="font-medium text-navy">{r.name}</span>, footer: <b>Tổng cộng</b> },
    ...(grid?.months ?? []).map((m, i) => ({ id: m, header: `T${Number(m.slice(5, 7))}`, kind: 'number' as const, value: (r: Grid['rows'][number]) => (r.cells[i] === null ? '—' : formatMoney(r.cells[i]!).replace(' đ', '')), footer: <b>{formatMoney(String(total(i))).replace(' đ', '')}</b> })),
  ];
  return (
    <>
      <div className="mb-4 w-56"><Select value={String(year)} options={years} onChange={(v) => setYear(Number(v))} /></div>
      {!grid ? <Skeleton className="h-64" /> : (
        // short list: one row per legal entity of the Khối
        <DataTable columns={columns} rows={grid.rows} rowKey={(r) => r.code || '-'} emptyText="Chưa nhập số dư đầu kỳ thực tế cho kỳ này. Bấm Nhập số dư thực tế hoặc Tải file lên." />
      )}
    </>
  );
}

function ListView({ onCanEdit, onOpen }: { onCanEdit: (v: boolean) => void; onOpen: (b: Balance) => void }) {
  const [month, setMonth] = useState(thisMonth());
  const end = month && new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const list = useList<Balance, Page<Balance> & { canEdit: boolean }>('/api/finance/cash/balances', { id: 'on', dir: 'desc' }, { from: month && `${month}-01`, to: end || undefined });
  const canEdit = !!list.data?.canEdit;
  useEffect(() => onCanEdit(canEdit), [canEdit, onCanEdit]);
  const columns: Column<Balance>[] = [
    { id: 'on', header: 'Ngày số dư', kind: 'date', sortable: true, value: (b) => vnDate(b.on) },
    { id: 'entity', header: 'Pháp nhân', value: (b) => b.entity?.name ?? null },
    { id: 'account', header: 'Tài khoản', sortable: true, value: (b) => b.account },
    { id: 'amount', header: 'Số dư', kind: 'number', sortable: true, value: (b) => formatMoney(b.amount) },
    { id: 'source', header: 'Nguồn', kind: 'status', cell: (b) => <Badge tone={b.source === 'MANUAL' ? 'neutral' : 'info'}>{b.source === 'MANUAL' ? 'Nhập tay' : b.source}</Badge> },
  ];
  return (
    <>
      <div className="mb-4 w-56"><Select value={month} options={[{ value: '', label: 'Tất cả tháng' }, ...monthOptions()]} onChange={setMonth} /></div>
      <DataTable
        columns={withRowActions(columns, canEdit, { onEdit: onOpen, onDelete: (b) => api(`/api/finance/cash/balances/${b.id}`, { method: 'DELETE' }), deleteQuestion: (b) => `Xoá số dư ${b.account} ngày ${vnDate(b.on)}?`, onDeleted: list.reload })}
        rows={list.rows} loading={list.loading} sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm tài khoản…' }}
        rowKey={(b) => b.id} onRowClick={canEdit ? onOpen : undefined} emptyText={`Chưa nhập số dư đầu kỳ thực tế${month ? ` tháng ${monthLabel(month)}` : ''}. Bấm Nhập số dư thực tế hoặc Tải file lên.`}
      />
    </>
  );
}

function BalanceForm({ row, onDone }: { row: Balance | null; onDone: () => void }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  useEffect(() => { api<Account[]>('/api/finance/cash/accounts').then(setAccounts, () => undefined); }, []);
  const [f, setF] = useState({ on: row?.on ?? today(), accountId: row?.accountId ?? '', account: row && !row.accountId ? row.account : '', amount: row ? Number(row.amount) : null as number | null });
  const body = { on: f.on, amount: String(f.amount), ...(f.accountId ? { accountId: f.accountId } : { account: f.account, accountId: null }) };
  return (
    <RecordSheet title={row ? 'Sửa số dư thực tế' : 'Nhập số dư thực tế'} canSave={(!!f.accountId || !!f.account.trim()) && f.amount !== null}
      onSave={() => (row ? api(`/api/finance/cash/balances/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/cash/balances', { method: 'POST', body }))}
      onDelete={row ? () => api(`/api/finance/cash/balances/${row.id}`, { method: 'DELETE' }) : undefined} saved="Đã lưu số dư" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày số dư" htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => setF((x) => ({ ...x, on: v }))} /></Field>
        <Field label="Số dư" htmlFor="amt"><MoneyInput id="amt" allowNegative value={f.amount} onChange={(v) => setF((x) => ({ ...x, amount: v }))} /></Field>
      </div>
      <Field label="Tài khoản ngân hàng" htmlFor="acc"><Select id="acc" value={f.accountId} options={[{ value: '', label: 'Tài khoản khác (ghi tên)' }, ...accounts.map((a) => ({ value: a.id, label: `${a.bank} ${a.number}${a.entity ? ` · ${a.entity.name}` : ''}` }))]} onChange={(v) => setF((x) => ({ ...x, accountId: v }))} /></Field>
      {!f.accountId && <Field label="Tên tài khoản" htmlFor="name"><Input id="name" value={f.account} onChange={(e) => setF((x) => ({ ...x, account: e.target.value }))} placeholder="Tiền mặt tại quỹ" /></Field>}
    </RecordSheet>
  );
}
