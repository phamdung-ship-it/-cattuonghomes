'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Button, Checkbox, DataTable, Field, Input, PageHeader, RecordSheet, Sheet, useList, type Column, withRowActions } from '@home/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';

interface CostGroup {
  code: string;
  name: string;
  sortOrder: number;
  active: boolean;
}

const COLUMNS: Column<CostGroup>[] = [
  { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (g) => g.code },
  { id: 'name', header: 'Tên nhóm chi phí', sortable: true, value: (g) => g.name },
  { id: 'sortOrder', header: 'Thứ tự', kind: 'number', sortable: true, value: (g) => g.sortOrder },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (g) => <ActiveBadge active={g.active} /> },
];

export function CostGroupsScreen({ canEdit }: { canEdit: boolean }) {
  const list = useList<CostGroup>('/api/cost-groups', { id: 'sortOrder', dir: 'asc' }, {}, { active: ['true'] });
  const [open, setOpen] = useState<CostGroup | 'new' | null>(null);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Nhóm chi phí" />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/cost-groups/${r.code}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá nhóm chi phí ${r.code}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(g) => g.code}
        loading={list.loading}
        onRowClick={setOpen}
        filters={[{ id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') }]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm nhóm</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging} search={{ ...list.search, placeholder: 'Tìm mã, tên nhóm…' }}
        emptyText="Chưa có nhóm chi phí nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <CostGroupForm row={open === 'new' ? null : open} next={Math.max(0, ...(list.rows ?? []).map((g) => g.sortOrder)) + 1} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

function CostGroupForm({ row, next, readOnly, onDone }: { row: CostGroup | null; next: number; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({ code: row?.code ?? '', name: row?.name ?? '', sortOrder: String(row?.sortOrder ?? next), active: row?.active ?? true });
  const body = { name: form.name, sortOrder: Number(form.sortOrder) || 0, active: form.active };
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm nhóm chi phí'}
      description={row ? `Mã ${row.code}` : undefined}
      readOnly={readOnly}
      canSave={!!form.name.trim() && !!form.code.trim()}
      onSave={() => (row ? api(`/api/cost-groups/${row.code}`, { method: 'PATCH', body }) : api('/api/cost-groups', { method: 'POST', body: { ...body, code: form.code } }))}
      saved={row ? 'Đã lưu nhóm chi phí' : 'Đã thêm nhóm chi phí'}
      onDelete={row ? () => api(`/api/cost-groups/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá nhóm chi phí ${row.code}?` : undefined}
      onDone={onDone}
    >
      {!row && <Field label="Mã nhóm" htmlFor="code"><Input id="code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} placeholder="VD: XD" /></Field>}
      <Field label="Tên nhóm chi phí" htmlFor="name"><Input id="name" value={form.name} disabled={readOnly} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
      <Field label="Thứ tự" htmlFor="sortOrder"><Input id="sortOrder" inputMode="numeric" value={form.sortOrder} disabled={readOnly} onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))} /></Field>
      <Checkbox checked={form.active} disabled={readOnly} onChange={(v) => setForm((f) => ({ ...f, active: v }))}>Đang dùng</Checkbox>
    </RecordSheet>
  );
}
