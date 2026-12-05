'use client';

import { api, Badge, Button, DataTable, Field, Input, MultiSelect, PageHeader, RecordSheet, Select, Sheet, Skeleton, toast, withRowActions, type Column, type Option } from '@home/ui';
import { Plus } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useProject } from '@/lib/schedule';
import type { MapBlock } from '../ban-do/map-screen';
import { ScreenTabs } from '@/components/screen-tabs';

interface Contact { id: string; grp: string; organization: string; name: string; title: string; phone: string | null; email: string | null; topic: string; blocks: string[]; open: number }

const GROUPS = ['Cơ quan cấp tỉnh', 'Địa phương', 'Tư vấn', 'Nhân sự dự án', 'Khác'];
const hidden = '••• ••• •••';

const columnsFor = (blocks: Option[]): Column<Contact>[] => [
  { id: 'grp', header: 'Nhóm', filter: true, value: (c) => c.grp },
  { id: 'organization', header: 'Cơ quan, đơn vị', value: (c) => c.organization },
  { id: 'name', header: 'Đầu mối', value: (c) => c.name },
  { id: 'title', header: 'Chức vụ', value: (c) => c.title || '—' },
  { id: 'phone', header: 'Điện thoại', kind: 'code', value: (c) => (c.phone === null ? hidden : c.phone || '—'), cell: (c) => (c.phone ? <a href={`tel:${c.phone.replace(/\s/g, '')}`} onClick={(e) => e.stopPropagation()} className="text-link hover:underline">{c.phone}</a> : c.phone === null ? hidden : '—') },
  { id: 'email', header: 'Email', optional: true, value: (c) => c.email, cell: (c) => (c.email ? <a href={`mailto:${c.email}`} onClick={(e) => e.stopPropagation()} className="text-link hover:underline">{c.email}</a> : null) },
  { id: 'topic', header: 'Công việc liên quan', value: (c) => c.topic || '—' },
  { id: 'blocks', header: 'Thủ tục liên quan', value: (c) => c.blocks.map((b) => blocks.find((o) => o.value === b)?.label.split(' · ').slice(1).join(' · ') || b).join(', ') || '—' },
  { id: 'open', header: 'Thủ tục đang mở', kind: 'status', cell: (c) => <Badge tone={c.open ? 'warning' : 'neutral'}>{c.open}</Badge> },
];

/** BD-05 / MD-18: the people to call per authority and block; numbers stay hidden from seats that do not work those blocks. */
export function ContactsScreen() {
  const project = useProject();
  const [data, setData] = useState<{ canEdit: boolean; items: Contact[] }>();
  const [blocks, setBlocks] = useState<Option[]>([]);
  const [open, setOpen] = useState<Contact | 'new' | null>(null);
  const load = useCallback(() => {
    if (!project.code) return;
    api<{ canEdit: boolean; items: Contact[] }>(`/api/contacts?project=${project.code}`).then(setData, (e: Error) => toast.error(e.message));
    api<{ blocks: MapBlock[] }>(`/api/concept/${project.code}/map`).then((m) => setBlocks(m.blocks.map((b) => ({ value: b.code, label: b.name, hint: b.code }))), () => setBlocks([]));
  }, [project.code]);
  useEffect(load, [load]);
  const close = () => { setOpen(null); load(); };

  return (
    <>
      <PageHeader title="Danh bạ liên hệ" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} />
      <ScreenTabs />
      {/* short list: the contact people of one project, a few dozen */}
      {!data ? <Skeleton className="h-64" /> : (
        <DataTable
          columns={withRowActions(columnsFor(blocks), data.canEdit, { onEdit: setOpen, onDelete: (c) => api(`/api/contacts/${c.id}`, { method: 'DELETE' }), deleteQuestion: (c) => `Xoá đầu mối ${c.name}?`, onDeleted: load })}
          rows={data.items}
          rowKey={(c) => c.id}
          onRowClick={data.canEdit ? setOpen : undefined}
          actions={data.canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm đầu mối</Button>}
          emptyText="Chưa có đầu mối nào"
        />
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && project.code && <ContactForm project={project.code} row={open === 'new' ? null : open} blocks={blocks} onDone={close} />}
      </Sheet>
    </>
  );
}

function ContactForm({ project, row, blocks, onDone }: { project: string; row: Contact | null; blocks: Option[]; onDone: () => void }) {
  const [f, setF] = useState({ grp: row?.grp ?? GROUPS[0]!, organization: row?.organization ?? '', name: row?.name ?? '', title: row?.title ?? '', phone: row?.phone ?? '', email: row?.email ?? '', topic: row?.topic ?? '', blocks: row?.blocks ?? [] });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm đầu mối'}
      canSave={!!f.organization.trim() && !!f.name.trim()}
      onSave={() => (row ? api(`/api/contacts/${row.id}`, { method: 'PATCH', body: f }) : api('/api/contacts', { method: 'POST', body: { ...f, projectCode: project } }))}
      saved={row ? 'Đã lưu đầu mối' : 'Đã thêm đầu mối'}
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nhóm" htmlFor="grp"><Select id="grp" value={f.grp} options={GROUPS.map((g) => ({ value: g, label: g }))} onChange={(v) => set('grp', v)} /></Field>
        <Field label="Cơ quan, đơn vị" htmlFor="org"><Input id="org" value={f.organization} onChange={(e) => set('organization', e.target.value)} autoFocus={!row} /></Field>
        <Field label="Người đầu mối" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Chức vụ" htmlFor="title"><Input id="title" value={f.title} onChange={(e) => set('title', e.target.value)} /></Field>
        <Field label="Điện thoại" htmlFor="phone"><Input id="phone" inputMode="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></Field>
        <Field label="Email" htmlFor="email"><Input id="email" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></Field>
      </div>
      <Field label="Công việc liên quan" htmlFor="topic"><Input id="topic" value={f.topic} onChange={(e) => set('topic', e.target.value)} /></Field>
      <Field label="Khối thủ tục" htmlFor="blocks"><MultiSelect id="blocks" value={f.blocks} options={blocks} onChange={(v) => set('blocks', v)} /></Field>
    </RecordSheet>
  );
}
