'use client';

import { ActiveBadge, api, Badge, Button, DataTable, Field, Input, PageHeader, QuantityInput, RecordSheet, Select, Sheet, useList, withRowActions, type Column, type Page } from '@home/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';

interface Group { id: string; code: string; name: string; direction: 'IN' | 'OUT'; active: boolean; sortOrder: number; used: boolean }
interface List extends Page<Group> { canEdit: boolean }
const DIRECTION = { IN: 'Thu', OUT: 'Chi' };

/** FIN-14 «Danh mục» · «Nhóm dòng tiền»: the groups plan lines are put in; one in use is only stopped. */
export function CashGroupsScreen() {
  const list = useList<Group, List>('/api/finance/cash-groups', { id: 'sortOrder', dir: 'asc' });
  const [open, setOpen] = useState<Group | 'new' | null>(null);
  const d = list.data;
  const columns: Column<Group>[] = [
    { id: 'code', header: 'Mã nhóm', kind: 'code', value: (g) => g.code },
    { id: 'name', header: 'Tên nhóm dòng tiền', value: (g) => g.name },
    { id: 'direction', header: 'Loại', kind: 'status', cell: (g) => <Badge tone={g.direction === 'IN' ? 'success' : 'danger'}>{DIRECTION[g.direction]}</Badge> },
    { id: 'sortOrder', header: 'Thứ tự', kind: 'number', value: (g) => String(g.sortOrder) },
    { id: 'active', header: 'Trạng thái', kind: 'status', cell: (g) => <ActiveBadge active={g.active} /> },
  ];
  return (
    <>
      <PageHeader title="Nhóm dòng tiền" actions={d?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm nhóm</Button>} />
      <DataTable
        columns={withRowActions(columns, !!d?.canEdit, { onEdit: setOpen, onDelete: (g) => api(`/api/finance/cash-groups/${g.id}`, { method: 'DELETE' }), deleteBlocked: (g) => (g.used ? 'Nhóm đang dùng: chỉ ngưng dùng được' : undefined), deleteQuestion: (g) => `Xoá nhóm «${g.name}»?`, onDeleted: list.reload })}
        rows={list.rows} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm mã, tên nhóm…' }}
        filters={[{ id: 'direction', label: 'Loại', options: [{ value: 'IN', label: 'Thu' }, { value: 'OUT', label: 'Chi' }], ...list.filter('direction') }, { id: 'active', label: 'Trạng thái', options: [{ value: 'true', label: 'Đang dùng' }, { value: 'false', label: 'Ngưng dùng' }], ...list.filter('active') }]}
        rowKey={(g) => g.id} onRowClick={d?.canEdit ? setOpen : undefined} emptyText="Chưa có nhóm dòng tiền."
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <GroupForm row={open === 'new' ? null : open} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function GroupForm({ row, onDone }: { row: Group | null; onDone: () => void }) {
  const [f, setF] = useState({ code: row?.code ?? '', name: row?.name ?? '', direction: row?.direction ?? 'OUT', sortOrder: String(row?.sortOrder ?? 0), active: row?.active ?? true });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <RecordSheet title={row ? `Nhóm ${row.code}` : 'Thêm nhóm dòng tiền'} canSave={(!!row || /^[A-Z0-9_.-]{2,20}$/.test(f.code)) && f.name.trim().length >= 2}
      onSave={() => (row ? api(`/api/finance/cash-groups/${row.id}`, { method: 'PATCH', body: { ...(f.name !== row.name && { name: f.name }), sortOrder: Math.round(Number(f.sortOrder) || 0), active: f.active } }) : api('/api/finance/cash-groups', { method: 'POST', body: { code: f.code, name: f.name, direction: f.direction, sortOrder: Math.round(Number(f.sortOrder) || 0) } }))}
      onDelete={row && !row.used ? () => api(`/api/finance/cash-groups/${row.id}`, { method: 'DELETE' }) : undefined} saved="Đã lưu" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Mã nhóm" htmlFor="code"><Input id="code" disabled={!!row} value={f.code} onChange={(e) => set('code', e.target.value.toUpperCase())} /></Field>
        <Field label="Loại" htmlFor="dir">{row ? <Input id="dir" disabled value={DIRECTION[row.direction]} onChange={() => undefined} /> : <Select id="dir" value={f.direction} options={[{ value: 'IN', label: 'Thu' }, { value: 'OUT', label: 'Chi' }]} onChange={(v) => set('direction', v as 'IN' | 'OUT')} />}</Field>
      </div>
      <Field label="Tên nhóm dòng tiền" htmlFor="name"><Input id="name" disabled={row?.used} value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Thứ tự" htmlFor="order"><QuantityInput id="order" value={f.sortOrder} onChange={(v) => set('sortOrder', v)} /></Field>
        {row && <Field label="Trạng thái" htmlFor="active"><Select id="active" value={f.active ? 'true' : 'false'} options={[{ value: 'true', label: 'Đang dùng' }, { value: 'false', label: 'Ngưng dùng' }]} onChange={(v) => set('active', v === 'true')} /></Field>}
      </div>
    </RecordSheet>
  );
}
