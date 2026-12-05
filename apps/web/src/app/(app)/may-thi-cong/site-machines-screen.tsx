'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Button, Checkbox, DataTable, Field, Input, PageHeader, RecordSheet, Sheet, useList, type Column, withRowActions } from '@home/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { UnitField } from '@/components/site-fields';

export interface SiteMachine {
  code: string;
  name: string;
  unit: string;
  sortOrder: number;
  active: boolean;
}

const COLUMNS: Column<SiteMachine>[] = [
  { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (m) => m.code },
  { id: 'name', header: 'Tên máy, thiết bị', sortable: true, value: (m) => m.name },
  { id: 'unit', header: 'Đơn vị', value: (m) => m.unit },
  { id: 'sortOrder', header: 'Thứ tự', kind: 'number', sortable: true, value: (m) => m.sortOrder },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (m) => <ActiveBadge active={m.active} /> },
];

/** The machines the site log picks from. */
export function SiteMachinesScreen({ canEdit }: { canEdit: boolean }) {
  const list = useList<SiteMachine>('/api/site-machines', { id: 'sortOrder', dir: 'asc' }, {}, { active: ['true'] });
  const [open, setOpen] = useState<SiteMachine | 'new' | null>(null);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Máy thi công" />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/site-machines/${r.code}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá máy ${r.name}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(m) => m.code}
        loading={list.loading}
        onRowClick={setOpen}
        filters={[{ id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') }]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm máy</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging} search={{ ...list.search, placeholder: 'Tìm mã, tên máy…' }}
        emptyText="Chưa có máy thi công nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <SiteMachineForm row={open === 'new' ? null : open} next={Math.max(0, ...(list.rows ?? []).map((m) => m.sortOrder)) + 1} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

function SiteMachineForm({ row, next, readOnly, onDone }: { row: SiteMachine | null; next: number; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({ code: row?.code ?? '', name: row?.name ?? '', unit: row?.unit ?? 'chiếc', sortOrder: String(row?.sortOrder ?? next), active: row?.active ?? true });
  const body = { name: form.name, unit: form.unit, sortOrder: Number(form.sortOrder) || 0, active: form.active };
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm máy thi công'}
      description={row ? `Mã ${row.code}` : undefined}
      readOnly={readOnly}
      canSave={!!form.name.trim() && !!form.code.trim() && !!form.unit.trim()}
      onSave={() => (row ? api(`/api/site-machines/${row.code}`, { method: 'PATCH', body }) : api('/api/site-machines', { method: 'POST', body: { ...body, code: form.code } }))}
      saved={row ? 'Đã lưu máy thi công' : 'Đã thêm máy thi công'}
      onDelete={row ? () => api(`/api/site-machines/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá máy ${row.name}?` : undefined}
      onDone={onDone}
    >
      {!row && <Field label="Mã máy" htmlFor="code"><Input id="code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} placeholder="VD: MX" /></Field>}
      <Field label="Tên máy, thiết bị" htmlFor="name"><Input id="name" value={form.name} disabled={readOnly} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
      <Field label="Đơn vị" htmlFor="unit"><UnitField id="unit" value={form.unit} disabled={readOnly} onChange={(v) => setForm((f) => ({ ...f, unit: v }))} /></Field>
      <Field label="Thứ tự" htmlFor="sortOrder"><Input id="sortOrder" inputMode="numeric" value={form.sortOrder} disabled={readOnly} onChange={(e) => setForm((f) => ({ ...f, sortOrder: e.target.value }))} /></Field>
      <Checkbox checked={form.active} disabled={readOnly} onChange={(v) => setForm((f) => ({ ...f, active: v }))}>Đang dùng</Checkbox>
    </RecordSheet>
  );
}
