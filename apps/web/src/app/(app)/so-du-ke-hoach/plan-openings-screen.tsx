'use client';

import { api, Button, DataTable, Field, formatNumber, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, toast, withRowActions, type Column } from '@home/ui';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { monthLabel, monthOptions, thisMonth } from '@/lib/finance';
import { useEntities } from '@/lib/loans';

interface Opening { id: string; entityCode: string; entityName: string | null; month: string; round: number; amount: string; note: string }

/** FIN-15A «Số dư kế hoạch»: the opening balance each month's plan starts from, per legal entity and round. */
export function PlanOpeningsScreen() {
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState<{ items: Opening[]; canEdit: boolean }>();
  const [open, setOpen] = useState<Opening | 'new' | null>(null);
  const load = useCallback(() => { api<{ items: Opening[]; canEdit: boolean }>(`/api/finance/plans/openings${month ? `?month=${month}` : ''}`).then(setData, (e: Error) => toast.error(e.message)); }, [month]);
  useEffect(load, [load]);
  const columns: Column<Opening>[] = [
    { id: 'entity', header: 'Pháp nhân', value: (o) => o.entityName ?? 'Toàn Khối', footer: <b>Tổng cộng</b> },
    { id: 'month', header: 'Tháng', kind: 'code', value: (o) => monthLabel(o.month) },
    { id: 'round', header: 'Lần KH', kind: 'number', value: (o) => String(o.round) },
    { id: 'amount', header: 'Số dư kế hoạch', kind: 'number', value: (o) => formatNumber(Number(o.amount)), footer: <b>{formatNumber((data?.items ?? []).reduce((s, o) => s + Number(o.amount), 0))}</b> },
    { id: 'note', header: 'Ghi chú', value: (o) => o.note || null },
  ];
  return (
    <>
      <PageHeader title="Số dư kế hoạch theo Tập đoàn / Khối / Pháp nhân" description="Số dư kế hoạch là số dư dùng để chạy kế hoạch của tháng. Đơn vị: đồng." actions={data?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Nhập số dư kế hoạch</Button>} />
      <div className="mb-4 w-56"><Select value={month} options={[{ value: '', label: 'Tất cả tháng' }, ...monthOptions()]} onChange={setMonth} /></div>
      {!data ? <Skeleton className="h-64" /> : (
        // short list: a few legal entities per month
        <DataTable
          columns={withRowActions(columns, data.canEdit, { onEdit: setOpen, onDelete: (o) => api(`/api/finance/plans/openings/${o.id}`, { method: 'DELETE' }), deleteQuestion: (o) => `Xoá số dư kế hoạch tháng ${monthLabel(o.month)}?`, onDeleted: load })}
          rows={data.items} rowKey={(o) => o.id} onRowClick={data.canEdit ? setOpen : undefined}
          emptyText="Chưa nhập số dư kế hoạch cho kỳ này. Bấm Nhập số dư kế hoạch."
        />
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <OpeningForm month={month || thisMonth()} row={open === 'new' ? null : open} onDone={() => { setOpen(null); load(); }} />}</Sheet>
    </>
  );
}

function OpeningForm({ month, row, onDone }: { month: string; row: Opening | null; onDone: () => void }) {
  const entities = useEntities();
  const [f, setF] = useState({ entityCode: row?.entityCode ?? '', month: row?.month ?? month, round: String(row?.round ?? 1), amount: row ? Number(row.amount) : null as number | null, note: row?.note ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <RecordSheet title={row ? 'Sửa số dư kế hoạch' : 'Nhập số dư kế hoạch'} canSave={f.amount !== null}
      onSave={() => (row ? api(`/api/finance/plans/openings/${row.id}`, { method: 'PATCH', body: { entityCode: f.entityCode, amount: String(f.amount), note: f.note } }) : api('/api/finance/plans/openings', { method: 'POST', body: { entityCode: f.entityCode, month: f.month, round: Number(f.round), amount: String(f.amount), note: f.note } }))}
      onDelete={row ? () => api(`/api/finance/plans/openings/${row.id}`, { method: 'DELETE' }) : undefined} saved="Đã lưu" onDone={onDone}>
      <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode} options={[{ value: '', label: 'Toàn Khối' }, ...entities]} onChange={(v) => set('entityCode', v)} /></Field>
      {!row && <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tháng" htmlFor="month"><Select id="month" value={f.month} options={monthOptions()} onChange={(v) => set('month', v)} /></Field>
        <Field label="Lần KH" htmlFor="round"><Select id="round" value={f.round} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `Lần ${n}` }))} onChange={(v) => set('round', v)} /></Field>
      </div>}
      <Field label="Số dư kế hoạch" htmlFor="amount"><MoneyInput id="amount" allowNegative value={f.amount} onChange={(v) => set('amount', v)} /></Field>
      <Field label="Ghi chú" htmlFor="note"><Input id="note" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
