'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Button, Checkbox, DataTable, Field, Input, PageHeader, RecordSheet, Select, Sheet, useList, type Column, withRowActions, DatePicker } from '@home/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { dateInput, labelOf, WORK_KINDS } from '@/lib/catalog';
import { useProject, type PlanProject } from '@/lib/schedule';

interface Work {
  code: string;
  projectCode: string;
  project: { code: string; name: string; displayName: string | null };
  name: string;
  kind: string | null;
  startsOn: string | null;
  endsOn: string | null;
  active: boolean;
}

const COLUMNS: Column<Work>[] = [
  { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (w) => w.code },
  { id: 'name', header: 'Tên công trình', sortable: true, value: (w) => w.name },
  { id: 'kind', header: 'Loại', value: (w) => labelOf(WORK_KINDS, w.kind) },
  { id: 'startsOn', header: 'Bắt đầu', optional: true, kind: 'date', sortable: true, value: (w) => w.startsOn },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (w) => <ActiveBadge active={w.active} /> },
];

/** MD-03: the buildings and networks of the project picked at the top; each one joins the project's plan when added. */
export function WorksScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const list = useList<Work>('/api/works', { id: 'code', dir: 'asc' }, { project: project.code ?? '-' }, { active: ['true'] });
  const [open, setOpen] = useState<Work | 'new' | null>(null);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Cấu trúc công trình" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} />
      <DataTable
        columns={withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (r) => api(`/api/works/${r.code}`, { method: 'DELETE' }), deleteQuestion: (r) => `Xoá công trình ${r.code}?`, onDeleted: list.reload })}
        rows={list.rows}
        rowKey={(w) => w.code}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mã, tên công trình…' }}
        filters={[
          { id: 'kind', label: 'Loại', options: WORK_KINDS, ...list.filter('kind') },
          { id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') },
        ]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm công trình</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có công trình nào"
        emptyAction={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm công trình</Button>}
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <WorkForm row={open === 'new' ? null : open} project={project.current} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

function WorkForm({ row, project, readOnly, onDone }: { row: Work | null; project: PlanProject | null; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({
    projectCode: row?.projectCode ?? project?.code ?? null,
    part: '',
    name: row?.name ?? '',
    kind: row?.kind ?? undefined as string | undefined,
    startsOn: dateInput(row?.startsOn),
    endsOn: dateInput(row?.endsOn),
    active: row?.active ?? true,
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const common = { name: form.name, kind: form.kind ?? null, startsOn: form.startsOn || null, endsOn: form.endsOn || null, active: form.active };
  return (
    <RecordSheet
      size="lg"
      title={row ? row.name : 'Thêm công trình'}
      description={row ? `Mã ${row.code}` : form.projectCode && form.part ? `Mã sẽ là ${form.projectCode}.${form.part.toUpperCase()}` : undefined}
      readOnly={readOnly}
      canSave={!!form.name.trim() && (!!row || (!!form.projectCode && !!form.part.trim()))}
      onSave={() => (row ? api(`/api/works/${row.code}`, { method: 'PATCH', body: common }) : api('/api/works', { method: 'POST', body: { ...common, projectCode: form.projectCode, part: form.part } }))}
      saved={row ? 'Đã lưu công trình' : 'Đã thêm công trình'}
      onDelete={row ? () => api(`/api/works/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá công trình ${row.code}?` : undefined}
      onDone={onDone}
    >
      {!row && <Field label="Mã công trình (phần sau mã dự án)" htmlFor="part"><Input id="part" value={form.part} onChange={(e) => set('part', e.target.value)} placeholder="VD: 03, hoặc TV cho chi phí tư vấn" /></Field>}
      <Field label="Tên công trình" htmlFor="name"><Input id="name" value={form.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} placeholder="VD: Nhà OXH-01" /></Field>
      <Field label="Loại công trình" htmlFor="kind"><Select id="kind" value={form.kind} options={WORK_KINDS} onChange={(v) => set('kind', v)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày bắt đầu" htmlFor="startsOn"><DatePicker id="startsOn" value={form.startsOn} disabled={readOnly} onChange={(v) => set('startsOn', v)} /></Field>
        <Field label="Ngày kết thúc" htmlFor="endsOn"><DatePicker id="endsOn" value={form.endsOn} clearable disabled={readOnly} onChange={(v) => set('endsOn', v)} /></Field>
      </div>
      <Checkbox checked={form.active} disabled={readOnly} onChange={(v) => set('active', v)}>Đang dùng</Checkbox>
      {row && <><h3 className="mt-2 text-lg font-semibold text-navy">Tài liệu đính kèm</h3><Attachments ownerType="work" ownerId={row.code} canEdit={!readOnly} /></>}
    </RecordSheet>
  );
}
