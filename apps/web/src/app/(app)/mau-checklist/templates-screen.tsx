'use client';

import { ActiveBadge, api, Button, Checkbox, DataTable, Field, formatDate, Input, PageHeader, RecordSheet, Sheet, useList, withRowActions, type Column, type Page } from '@home/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

interface Line { group: string; item: string }
interface Template { id: string; name: string; area: string; items: Line[]; active: boolean; updatedAt: string }

/** IC-03 «Mẫu checklist»: the lists a control check starts from, grouped as the inspectors work through them. */
export function ChecklistTemplatesScreen() {
  const list = useList<Template, Page<Template> & { canWork: boolean }>('/api/control/checklist-templates', { id: 'name', dir: 'asc' });
  const [open, setOpen] = useState<Template | 'new' | null>(null);
  const canWork = !!list.data?.canWork;
  const columns: Column<Template>[] = [
    { id: 'name', header: 'Mẫu', sortable: true, cell: (t) => <span className="font-medium text-navy">{t.name}</span> },
    { id: 'area', header: 'Lĩnh vực', sortable: true, value: (t) => t.area || null },
    { id: 'items', header: 'Số mục', kind: 'number', value: (t) => t.items.length },
    { id: 'updatedAt', header: 'Cập nhật', kind: 'date', sortable: true, value: (t) => formatDate(t.updatedAt) },
    { id: 'active', header: 'Trạng thái', kind: 'status', cell: (t) => <ActiveBadge active={t.active} /> },
  ];
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Mẫu danh mục kiểm tra" actions={canWork && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm mẫu</Button>} />
      <DataTable
        columns={withRowActions(columns, canWork, { onEdit: setOpen, onDelete: (t) => api(`/api/control/checklist-templates/${t.id}`, { method: 'DELETE' }), deleteQuestion: (t) => `Xoá mẫu «${t.name}»?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(t) => t.id}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mẫu, lĩnh vực…' }}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có mẫu danh mục kiểm tra"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && close()}>
        {open && <TemplateForm template={open === 'new' ? null : open} canWork={canWork} onDone={close} />}
      </Sheet>
    </>
  );
}

function TemplateForm({ template, canWork, onDone }: { template: Template | null; canWork: boolean; onDone: () => void }) {
  const [name, setName] = useState(template?.name ?? '');
  const [area, setArea] = useState(template?.area ?? '');
  const [active, setActive] = useState(template?.active ?? true);
  const [items, setItems] = useState<Line[]>(template?.items.length ? template.items : [{ group: '', item: '' }]);
  const edit = (i: number, patch: Partial<Line>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const filled = items.filter((i) => i.item.trim());
  const body = { name, area, active, items: filled };
  return (
    <RecordSheet
      title={template ? template.name : 'Thêm mẫu danh mục kiểm tra'}
      size="lg"
      readOnly={!canWork}
      canSave={name.trim().length >= 2 && filled.length > 0}
      onSave={() => (template ? api(`/api/control/checklist-templates/${template.id}`, { method: 'PATCH', body }) : api('/api/control/checklist-templates', { method: 'POST', body }))}
      saved="Đã lưu mẫu danh mục kiểm tra"
      onDelete={template && canWork ? () => api(`/api/control/checklist-templates/${template.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={template ? `Xoá mẫu «${template.name}»?` : undefined}
      onDone={onDone}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Tên mẫu" htmlFor="tn"><Input id="tn" value={name} disabled={!canWork} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Lĩnh vực" htmlFor="ta"><Input id="ta" value={area} disabled={!canWork} onChange={(e) => setArea(e.target.value)} /></Field>
      </div>
      <Checkbox checked={active} disabled={!canWork} onChange={setActive}>Đang dùng</Checkbox>
      <div className="grid gap-2">
        <div className="text-sm font-medium text-navy">Mục kiểm tra</div>
        {items.map((line, i) => (
          <div key={i} className="grid grid-cols-[10rem_1fr_auto] gap-2">
            <Input aria-label="Nhóm" placeholder="Nhóm" value={line.group} disabled={!canWork} onChange={(e) => edit(i, { group: e.target.value })} />
            <Input aria-label="Nội dung kiểm tra" placeholder="Nội dung kiểm tra" value={line.item} disabled={!canWork} onChange={(e) => edit(i, { item: e.target.value })} />
            {canWork && <Button size="sm" aria-label="Xoá dòng" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}><Trash2 /></Button>}
          </div>
        ))}
        {canWork && <div><Button size="sm" onClick={() => setItems((xs) => [...xs, { group: xs.at(-1)?.group ?? '', item: '' }])}><Plus />Thêm mục</Button></div>}
      </div>
    </RecordSheet>
  );
}
