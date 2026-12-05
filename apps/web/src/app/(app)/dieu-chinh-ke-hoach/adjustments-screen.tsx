'use client';

import { api, Badge, Button, DataTable, ExcelImportSheet, DatePicker, Field, formatMoney, MoneyInput, PageHeader, RecordSheet, RowAction, Select, Sheet, Textarea, useList, type Column, type Page } from '@home/ui';
import { FileInput, SlidersHorizontal } from 'lucide-react';
import { useState } from 'react';
import { amount, monthLabel, monthOptions, PLAN_STATUS, type PlanStatus } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

interface Line {
  id: string; month: string; direction: 'IN' | 'OUT'; entityName: string | null; category: string; counterparty: string; note: string; amount: string; approvedAmount: string | null; expectedOn: string | null; version: number;
  adjustment: { amount: string; note: string; status: PlanStatus; waitingOn: { label: string } | null } | null;
}
interface List extends Page<Line> { canEdit: boolean }

/** FIN-11 «Điều chỉnh kế hoạch»: an approved line gets a new version, which goes to control and approval; the old one counts until then. */
export function AdjustmentsScreen() {
  const [month, setMonth] = useState('');
  const [direction, setDirection] = useState('');
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const list = useList<Line, List>('/api/finance/plans/adjustments', { id: 'month', dir: 'desc' }, { month: month || undefined, direction: direction || undefined, entity: entity || undefined });
  const [open, setOpen] = useState<Line | null>(null);
  const [importing, setImporting] = useState(false);
  const current = (l: Line) => l.approvedAmount ?? l.amount;
  const blocked = (l: Line) => (l.adjustment && l.adjustment.status !== 'REJECTED' ? 'Đang có điều chỉnh chờ duyệt' : undefined);
  const columns: Column<Line>[] = [
    { id: 'dir', header: 'Loại', kind: 'status', cell: (l) => <Badge tone={l.direction === 'IN' ? 'success' : 'danger'}>{l.direction === 'IN' ? 'Thu' : 'Chi'}</Badge> },
    { id: 'what', header: 'Nội dung', cell: (l) => <span>{l.note || l.category}<span className="block text-xs text-muted">{[l.entityName ?? 'Chung của Khối', l.category, l.counterparty].filter(Boolean).join(' · ')}</span></span> },
    { id: 'month', header: 'Kỳ', kind: 'code', value: (l) => monthLabel(l.month) },
    { id: 'amount', header: 'Giá trị hiện tại', kind: 'number', value: (l) => amount(current(l)) },
    { id: 'version', header: 'PB', kind: 'number', value: (l) => `v${l.version}` },
    { id: 'adj', header: 'Điều chỉnh', cell: (l) => (l.adjustment ? <span><Badge tone={PLAN_STATUS[l.adjustment.status].tone}>{l.adjustment.waitingOn ? `Chờ ${l.adjustment.waitingOn.label}` : PLAN_STATUS[l.adjustment.status].label}</Badge> <span className="text-sm">{formatMoney(l.adjustment.amount)}</span></span> : null) },
    { id: 'act', header: '', kind: 'actions', cell: (l) => list.data?.canEdit && <RowAction label="Điều chỉnh" icon={<SlidersHorizontal />} blocked={blocked(l)} onClick={() => setOpen(l)} /> },
  ];
  return (
    <>
      <PageHeader title="Điều chỉnh kế hoạch" actions={list.data?.canEdit && <Button size="sm" onClick={() => setImporting(true)}><FileInput />Tải Excel điều chỉnh</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Tháng kế hoạch" htmlFor="month"><div className="w-48"><Select id="month" value={month} options={[{ value: '', label: 'Tất cả tháng' }, ...monthOptions()]} onChange={setMonth} /></div></Field>
        <Field label="Loại" htmlFor="dir"><div className="w-40"><Select id="dir" value={direction} options={[{ value: '', label: 'Thu và chi' }, { value: 'IN', label: 'Thu' }, { value: 'OUT', label: 'Chi' }]} onChange={setDirection} /></div></Field>
        <Field label="Pháp nhân" htmlFor="entity"><div className="w-72"><Select id="entity" value={entity} options={[{ value: '', label: 'Tất cả pháp nhân' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      <DataTable columns={columns} rows={list.rows} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm nhóm, đối tượng, nội dung…' }} rowKey={(l) => l.id}
        onRowClick={list.data?.canEdit ? (l) => !blocked(l) && setOpen(l) : undefined} emptyText="Không có kế hoạch đã duyệt." />
      <Sheet open={importing} onOpenChange={setImporting}>{importing && <ExcelImportSheet title="Điều chỉnh kế hoạch từ Excel" description="Tải mẫu: các dòng đã duyệt từ tháng này. Ghi «Giá trị mới» và «Lý do» ở dòng cần điều chỉnh; các dòng chọn được trình duyệt cùng một lần." base="/api/finance/plans/adjustments/import" onDone={() => { setImporting(false); list.reload(); }} />}</Sheet>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <AdjustForm line={open} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function AdjustForm({ line, onDone }: { line: Line; onDone: () => void }) {
  const [f, setF] = useState({ amount: Number(line.approvedAmount ?? line.amount) as number | null, expectedOn: line.expectedOn ?? '', reason: '' });
  return (
    <RecordSheet title={`Điều chỉnh kế hoạch ${line.direction === 'IN' ? 'thu' : 'chi'} tháng ${monthLabel(line.month)}`} description={`${line.category} · hiện tại ${formatMoney(line.approvedAmount ?? line.amount)}${line.expectedOn ? ` · ngày dự kiến ${vnDate(line.expectedOn)}` : ''}`}
      saveLabel="Tạo phiên bản và gửi duyệt" canSave={f.amount !== null && f.reason.trim().length >= 3}
      onSave={() => api(`/api/finance/plans/${line.id}/adjust`, { method: 'POST', body: { amount: String(f.amount), expectedOn: f.expectedOn || undefined, reason: f.reason } })}
      saved="Đã tạo phiên bản điều chỉnh, chờ kiểm soát" onDone={onDone}>
      <Field label="Giá trị mới" htmlFor="amount"><MoneyInput id="amount" value={f.amount} onChange={(v) => setF((x) => ({ ...x, amount: v }))} /></Field>
      <Field label="Ngày dự kiến mới" htmlFor="on"><DatePicker id="on" clearable value={f.expectedOn} onChange={(v) => setF((x) => ({ ...x, expectedOn: v }))} /></Field>
      <Field label="Lý do điều chỉnh" htmlFor="reason"><Textarea id="reason" rows={3} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
    </RecordSheet>
  );
}
