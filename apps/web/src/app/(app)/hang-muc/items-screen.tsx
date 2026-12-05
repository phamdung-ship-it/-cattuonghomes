'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Button, Checkbox, DataTable, Field, Input, PageHeader, RecordSheet, Sheet, useList, type Column, withRowActions } from '@home/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useProjectOptions } from '@/lib/catalog';

interface Item {
  code: string;
  name: string;
  active: boolean;
  _count: { packages: number };
  projects: { code: string; name: string; displayName: string | null }[];
}

const COLUMNS: Column<Item>[] = [
  { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (i) => i.code },
  { id: 'name', header: 'Tên hạng mục', sortable: true, value: (i) => i.name },
  { id: 'projects', header: 'Dùng ở dự án', value: (i) => i.projects.map((p) => p.displayName ?? p.name).join(', ') || null },
  { id: 'packages', header: 'Gói thầu', kind: 'number', value: (i) => i._count.packages },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (i) => <ActiveBadge active={i.active} /> },
];

export function ItemsScreen({ canEdit }: { canEdit: boolean }) {
  const list = useList<Item>('/api/standard-items', { id: 'code', dir: 'asc' }, {}, { active: ['true'] });
  const projects = useProjectOptions();
  const [open, setOpen] = useState<Item | 'new' | null>(null);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Thư viện hạng mục chuẩn" />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/standard-items/${r.code}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá hạng mục ${r.code}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(i) => i.code}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mã, tên hạng mục…' }}
        filters={[
          { id: 'project', label: 'Dự án', options: projects, ...list.filter('project') },
          { id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') },
        ]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm hạng mục</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có hạng mục nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <ItemForm row={open === 'new' ? null : open} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

function ItemForm({ row, readOnly, onDone }: { row: Item | null; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({ code: row?.code ?? '', name: row?.name ?? '', active: row?.active ?? true });
  const { code, ...rest } = form;
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm hạng mục'}
      description={row ? `Mã ${row.code}` : undefined}
      readOnly={readOnly}
      canSave={!!form.name.trim() && !!form.code.trim()}
      onSave={() => (row ? api(`/api/standard-items/${row.code}`, { method: 'PATCH', body: rest }) : api('/api/standard-items', { method: 'POST', body: form }))}
      saved={row ? 'Đã lưu hạng mục' : 'Đã thêm hạng mục'}
      onDelete={row ? () => api(`/api/standard-items/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá hạng mục ${row.code}?` : undefined}
      onDone={onDone}
    >
      {!row && <Field label="Mã hạng mục" htmlFor="code"><Input id="code" value={code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} placeholder="VD: PC" /></Field>}
      <Field label="Tên hạng mục" htmlFor="name"><Input id="name" value={form.name} disabled={readOnly} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></Field>
      <Checkbox checked={form.active} disabled={readOnly} onChange={(v) => setForm((f) => ({ ...f, active: v }))}>Đang dùng</Checkbox>
    </RecordSheet>
  );
}
