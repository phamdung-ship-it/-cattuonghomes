'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Button, Checkbox, DataTable, Field, Input, PageHeader, RecordSheet, Sheet, useList, type Column, withRowActions } from '@home/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

interface Department {
  code: string;
  name: string;
  active: boolean;
  inBlock: boolean;
  positions: number;
}

const COLUMNS: Column<Department>[] = [
  { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (d) => d.code },
  { id: 'name', header: 'Tên phòng ban', sortable: true, value: (d) => d.name },
  { id: 'positions', header: 'Số vị trí', kind: 'number', value: (d) => d.positions, cell: (d) => (d.positions ? <Link href={`/vi-tri?department=${d.code}`} onClick={(e) => e.stopPropagation()} className="text-link">{d.positions}</Link> : 0) },
  { id: 'inBlock', header: 'Phạm vi', value: (d) => (d.inBlock ? 'Trong Khối' : 'Ngoài Khối, dùng chung hệ thống') },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (d) => <ActiveBadge active={d.active} /> },
];

export function DepartmentsScreen({ canEdit }: { canEdit: boolean }) {
  const list = useList<Department>('/api/departments', { id: 'sortOrder', dir: 'asc' }, {}, { active: ['true'] });
  const [open, setOpen] = useState<Department | 'new' | null>(null);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Phòng ban" />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/departments/${r.code}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá phòng ban ${r.code}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(d) => d.code}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mã, tên phòng ban…' }}
        filters={[{ id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') }]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm phòng ban</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có phòng ban nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <DepartmentForm row={open === 'new' ? null : open} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

function DepartmentForm({ row, readOnly, onDone }: { row: Department | null; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({ code: row?.code ?? '', name: row?.name ?? '', active: row?.active ?? true, inBlock: row?.inBlock ?? true });
  const { code, ...rest } = form;
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm phòng ban'}
      readOnly={readOnly}
      description={row ? `Mã ${row.code}` : undefined}
      canSave={!!form.name.trim() && !!code.trim()}
      onSave={() => (row ? api(`/api/departments/${row.code}`, { method: 'PATCH', body: rest }) : api('/api/departments', { method: 'POST', body: form }))}
      saved={row ? 'Đã lưu phòng ban' : 'Đã thêm phòng ban'}
      onDelete={row ? () => api(`/api/departments/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá phòng ban ${row.name}?` : undefined}
      onDone={onDone}
    >
      {!row && <Field label="Mã phòng ban" htmlFor="code"><Input id="code" autoFocus value={code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="VD: QC" /></Field>}
      <Field label="Tên phòng ban" htmlFor="name"><Input id="name" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
      <Checkbox checked={form.active} onChange={(v) => setForm((f) => ({ ...f, active: v }))}>Đang dùng</Checkbox>
      <Checkbox checked={form.inBlock} onChange={(v) => setForm((f) => ({ ...f, inBlock: v }))}>Đơn vị thuộc Khối (bỏ chọn nếu là đơn vị ngoài Khối dùng chung hệ thống)</Checkbox>
    </RecordSheet>
  );
}
