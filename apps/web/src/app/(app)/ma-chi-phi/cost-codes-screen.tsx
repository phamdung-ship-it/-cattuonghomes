'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Badge, Button, Checkbox, DataTable, Field, Input, PageHeader, RecordSheet, Sheet, Textarea, useList, withRowActions, type Column } from '@home/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';

interface CostCode { code: string; name: string; shortName: string; level: number; parentCode: string | null; inTmdt: boolean; sortOrder: number; active: boolean; note: string }

const COLUMNS: Column<CostCode>[] = [
  { id: 'code', header: 'Mã', kind: 'code', sortable: true, cell: (c) => <span className={c.level === 1 ? 'font-semibold text-navy' : 'pl-4'}>{c.code}</span> },
  { id: 'name', header: 'Tên chi phí', sortable: true, cell: (c) => <span className={c.level === 1 ? 'font-semibold text-navy' : ''}>{c.name}</span> },
  { id: 'inTmdt', header: 'Trong TMĐT', kind: 'status', cell: (c) => (c.inTmdt ? <Badge tone="info">Có</Badge> : <Badge tone="neutral">Ngoài</Badge>) },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (c) => <ActiveBadge active={c.active} /> },
];

/** MD-09 «Mã chi phí»: CP1…CP7 and their lines, the codes contracts and the investment total book against. */
export function CostCodesScreen({ canEdit }: { canEdit: boolean }) {
  const list = useList<CostCode>('/api/cost-codes', { id: 'sortOrder', dir: 'asc' }, {}, { active: ['true'] });
  const [open, setOpen] = useState<CostCode | 'new' | null>(null);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Mã chi phí" />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/cost-codes/${r.code}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá mã chi phí ${r.code}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(c) => c.code}
        loading={list.loading}
        onRowClick={setOpen}
        filters={[{ id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') }, { id: 'level', label: 'Cấp', options: [{ value: '1', label: 'Nhóm (CP1…CP7)' }, { value: '2', label: 'Khoản mục' }], ...list.filter('level') }]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm mã</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        search={{ ...list.search, placeholder: 'Tìm mã, tên chi phí…' }}
        emptyText="Chưa có mã chi phí nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <CostCodeForm row={open === 'new' ? null : open} next={Math.max(0, ...(list.rows ?? []).map((c) => c.sortOrder)) + 1} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

function CostCodeForm({ row, next, readOnly, onDone }: { row: CostCode | null; next: number; readOnly: boolean; onDone: () => void }) {
  const [f, setF] = useState({ code: row?.code ?? '', name: row?.name ?? '', shortName: row?.shortName ?? '', inTmdt: row?.inTmdt ?? true, sortOrder: String(row?.sortOrder ?? next), active: row?.active ?? true, note: row?.note ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { name: f.name, shortName: f.shortName, inTmdt: f.inTmdt, sortOrder: Number(f.sortOrder) || 0, active: f.active, note: f.note };
  return (
    <RecordSheet
      title={row ? `${row.code} · ${row.name}` : 'Thêm mã chi phí'}
      readOnly={readOnly}
      canSave={!!f.name.trim() && !!f.code.trim()}
      onSave={() => (row ? api(`/api/cost-codes/${row.code}`, { method: 'PATCH', body }) : api('/api/cost-codes', { method: 'POST', body: { ...body, code: f.code } }))}
      saved={row ? 'Đã lưu mã chi phí' : 'Đã thêm mã chi phí'}
      onDelete={row ? () => api(`/api/cost-codes/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá mã chi phí ${row.code}?` : undefined}
      onDone={onDone}
    >
      {!row && <Field label="Mã" htmlFor="code"><Input id="code" value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} placeholder="VD: CP5.19" /></Field>}
      <Field label="Tên chi phí" htmlFor="name"><Input id="name" value={f.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} /></Field>
      <Field label="Tên ngắn" htmlFor="short"><Input id="short" value={f.shortName} disabled={readOnly} onChange={(e) => set('shortName', e.target.value)} /></Field>
      <Field label="Thứ tự" htmlFor="sortOrder"><Input id="sortOrder" inputMode="numeric" value={f.sortOrder} disabled={readOnly} onChange={(e) => set('sortOrder', e.target.value)} /></Field>
      <Checkbox checked={f.inTmdt} disabled={readOnly} onChange={(v) => set('inTmdt', v)}>Tính trong tổng mức đầu tư</Checkbox>
      <Checkbox checked={f.active} disabled={readOnly} onChange={(v) => set('active', v)}>Đang dùng</Checkbox>
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} disabled={readOnly} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
