'use client';

import { api, Badge, Button, Checkbox, DataTable, Field, Input, QuantityInput, RecordSheet, RowAction, Select, Sheet, Skeleton, Textarea, useData, type Column } from '@home/ui';
import { Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSaleProject } from '@/lib/sales';

interface Row { id: string; code: string; name: string; kind: string; kindLabel: string; ent: string; entLabel: string; bo: string | null; boLabel: string; scope: string; bedrooms: number | null; active: boolean }
interface List { canEdit: boolean; kinds: Record<string, string>; places: Record<string, string>; bundles: Record<string, string>; items: Row[] }
const opts = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));

/** Their «Mẫu biểu – thông báo»: the print templates of the Khối, with the screen, set, project and bedroom count each one serves. */
export function PrintTemplates() {
  const { data, reload } = useData<List>('/api/sale/print-templates');
  const [open, setOpen] = useState<Row | 'new' | null>(null);
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã mẫu', kind: 'code', sortable: true, value: (r) => r.code },
    { id: 'name', header: 'Tên mẫu', value: (r) => r.name, cell: (r) => <span className="font-medium text-navy">{r.name}</span> },
    { id: 'ent', header: 'Hiện ở module', value: (r) => r.entLabel },
    { id: 'bo', header: 'Thuộc bộ hồ sơ', value: (r) => r.boLabel || null },
    { id: 'kind', header: 'Loại', value: (r) => r.kindLabel },
    { id: 'scope', header: 'Áp dụng cho dự án / tòa', value: (r) => r.scope || 'Mọi dự án' },
    { id: 'bedrooms', header: 'Áp dụng cho căn số phòng ngủ', kind: 'number', value: (r) => r.bedrooms },
    { id: 'active', header: 'Đang dùng', kind: 'status', cell: (r) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Đang dùng' : 'Tạm ngưng'}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label={data?.canEdit ? 'Sửa' : 'Xem'} icon={<Pencil />} onClick={() => setOpen(r)} /></span> },
  ];
  return (
    <>
      <DataTable
        columns={cols} rows={data?.items} rowKey={(r) => r.id} loading={!data} paging="local" wide onRowClick={setOpen} emptyText="Chưa có mẫu biểu."
        actions={data?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Tạo mẫu biểu</Button>} />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && data && <PrintForm row={open === 'new' ? null : open} data={data} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function PrintForm({ row, data, onDone }: { row: Row | null; data: List; onDone: () => void }) {
  const { data: full } = useData<{ content: string }>(row ? `/api/sale/print-templates/${row.id}` : null);
  if (row && !full) return <Skeleton className="h-96" />;
  return <PrintFields row={row} data={data} content={full?.content ?? ''} onDone={onDone} />;
}

function PrintFields({ row, data, content, onDone }: { row: Row | null; data: List; content: string; onDone: () => void }) {
  const { projects } = useSaleProject();
  const [f, setF] = useState({ code: row?.code ?? '', name: row?.name ?? '', kind: row?.kind ?? 'hop_dong', ent: row?.ent ?? 'unit', content, bo: row?.bo ?? '', scope: row?.scope ?? '', bedrooms: row?.bedrooms == null ? '' : String(row.bedrooms), active: row?.active ?? true });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const readOnly = !data.canEdit;
  const picked = f.scope.split(',').map((x) => x.trim()).filter(Boolean);
  const save = () => api(row ? `/api/sale/print-templates/${row.id}` : '/api/sale/print-templates', { method: row ? 'PATCH' : 'POST', body: { ...f, bo: f.bo || null, bedrooms: f.bedrooms === '' ? null : Number(f.bedrooms) } });
  return (
    <RecordSheet
      title={row ? `${row.code} · ${row.name}` : 'Tạo mẫu biểu'} size="xl" readOnly={readOnly} canSave={!!f.code.trim() && !!f.name.trim() && !!f.content.trim()} onSave={save} saved="Đã lưu mẫu biểu"
      onDelete={row ? () => api(`/api/sale/print-templates/${row.id}`, { method: 'DELETE' }) : undefined} deleteQuestion={row ? `Xoá mẫu ${row.code}?` : undefined} onDone={onDone}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mã mẫu" htmlFor="pc"><Input id="pc" value={f.code} disabled={readOnly} onChange={(e) => set({ code: e.target.value })} /></Field>
        <Field label="Tên mẫu" htmlFor="pn"><Input id="pn" value={f.name} disabled={readOnly} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Loại" htmlFor="pk">{readOnly ? <Input id="pk" disabled value={data.kinds[f.kind] ?? f.kind} /> : <Select id="pk" value={f.kind} options={opts(data.kinds)} onChange={(v) => set({ kind: v })} />}</Field>
        <Field label="Hiện ở module" htmlFor="pe">{readOnly ? <Input id="pe" disabled value={data.places[f.ent] ?? f.ent} /> : <Select id="pe" value={f.ent} options={opts(data.places)} onChange={(v) => set({ ent: v })} />}</Field>
        <Field label="Thuộc bộ hồ sơ" htmlFor="pb">{readOnly ? <Input id="pb" disabled value={data.bundles[f.bo] ?? ''} /> : <Select id="pb" value={f.bo} placeholder="Không thuộc bộ nào" options={[{ value: '', label: 'Không thuộc bộ nào' }, ...opts(data.bundles)]} onChange={(v) => set({ bo: v })} />}</Field>
        <Field label="Áp dụng cho căn số phòng ngủ" htmlFor="pr"><QuantityInput id="pr" value={f.bedrooms} disabled={readOnly} onChange={(v) => set({ bedrooms: v })} /></Field>
      </div>
      <Field label="Áp dụng cho dự án / tòa" htmlFor="ps">
        <div className="flex flex-col gap-2">
          <Input id="ps" value={f.scope} disabled={readOnly} placeholder="Mã dự án hoặc dự án-tòa, cách nhau bằng dấu phẩy; trống = mọi dự án" onChange={(e) => set({ scope: e.target.value })} />
          {!readOnly && <div className="flex flex-wrap gap-3">{(projects ?? []).map((p) => <Checkbox key={p.value} checked={picked.includes(p.value)} onChange={(v) => set({ scope: (v ? [...picked, p.value] : picked.filter((x) => x !== p.value)).join(',') })}>{p.label}</Checkbox>)}</div>}
        </div>
      </Field>
      <Field label="Nội dung" htmlFor="pt"><Textarea id="pt" rows={22} className="font-mono text-sm" value={f.content} disabled={readOnly} onChange={(e) => set({ content: e.target.value })} /></Field>
      <Checkbox checked={f.active} disabled={readOnly} onChange={(v) => set({ active: v })}>Đang dùng</Checkbox>
    </RecordSheet>
  );
}
