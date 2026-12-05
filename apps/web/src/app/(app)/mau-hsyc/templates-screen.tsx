'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { api, Badge, Button, DataTable, DatePicker, Field, Input, PageHeader, RecordSheet, RowActions, Select, Sheet, Tabs, Textarea, useList, type Column } from '@home/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { editable, FlowActions, opts, PACKAGE_TYPES, SELECTION_METHODS, StatusBadge, type RecordStatus } from '@/lib/procurement';
import { vnDate } from '@/lib/schedule';

type Group = 'ELIGIBILITY' | 'CAPABILITY' | 'PRICE';
const GROUP: Record<Group, string> = { ELIGIBILITY: 'Tư cách', CAPABILITY: 'Năng lực', PRICE: 'Giá' };
interface Row { id: string; code: string; name: string; packageType: string; typeLabel: string; selectionMethod: string; methodLabel: string; form: string; version: number; validFrom: string | null; validTo: string | null; status: RecordStatus; requestId: string | null; criteria: number }
interface Criterion { code: string; group: Group; content: string; method: string; threshold: string; defaultSource: string }
interface FieldRow { key: string; label: string; source: string; required: boolean }
interface Detail extends Omit<Row, 'criteria'> { body: string; criteria: Criterion[]; fields: FieldRow[] }

/** MN-56 «Mẫu HSYC» (SCR-T4-03a): templates with their criteria and merge fields, approved before any package uses them. */
export function TemplatesScreen({ canEdit }: { canEdit: boolean; canPay: boolean }) {
  const params = useSearchParams();
  const list = useList<Row>('/api/procurement/templates', { id: 'code', dir: 'asc' });
  const [edit, setEdit] = useState<Detail | 'new' | null>(null);
  const open = async (id: string) => setEdit(await api<Detail>(`/api/procurement/templates/${id}`));
  const linked = params.get('id');
  useEffect(() => { if (linked) void api<Detail>(`/api/procurement/templates/${linked}`).then(setEdit, () => undefined); }, [linked]);
  const columns: Column<Row>[] = [
    { id: 'code', header: 'Mã mẫu', kind: 'code', sortable: true, value: (r) => r.code },
    { id: 'name', header: 'Tên mẫu', sortable: true, value: (r) => r.name },
    { id: 'type', header: 'Loại gói', value: (r) => r.typeLabel },
    { id: 'method', header: 'Hình thức', value: (r) => r.methodLabel },
    { id: 'form', header: 'Dạng', value: (r) => r.form, optional: true },
    { id: 'version', header: 'Phiên bản', kind: 'number', value: (r) => r.version },
    { id: 'valid', header: 'Hiệu lực từ – đến', value: (r) => `${vnDate(r.validFrom)} – ${vnDate(r.validTo)}` },
    { id: 'criteria', header: 'Số tiêu chí', kind: 'number', value: (r) => r.criteria },
    { id: 'status', header: 'Trạng thái duyệt', kind: 'status', cell: (r) => <StatusBadge s={r.status} /> },
    {
      id: 'actions', header: '', kind: 'actions', cell: (r) => (canEdit ? (
        <span className="flex justify-end">
          <FlowActions path={`/api/procurement/templates/${r.id}`} status={r.status} requestId={r.requestId} label={`mẫu ${r.code}`} onChange={list.reload} />
          {editable(r.status) && <RowActions onEdit={() => open(r.id)} onDelete={() => api(`/api/procurement/templates/${r.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá mẫu ${r.code}?`} onDeleted={list.reload} />}
        </span>
      ) : null),
    },
  ];
  return (
    <>
      <PageHeader title="Mẫu hồ sơ yêu cầu" actions={canEdit && <Button size="sm" variant="primary" onClick={() => setEdit('new')}><Plus />Thêm mẫu</Button>} />
      <ScreenTabs />
      <DataTable columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => open(r.id)} search={{ ...list.search, placeholder: 'Tìm mã, tên mẫu…' }}
        filters={[{ id: 'packageType', label: 'Loại gói', options: opts(PACKAGE_TYPES), ...list.filter('packageType') }]} sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có mẫu hồ sơ yêu cầu" />
      <Sheet open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>{edit && <TemplateForm row={edit === 'new' ? null : edit} readOnly={!canEdit || (edit !== 'new' && !editable(edit.status))} onDone={() => { setEdit(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function TemplateForm({ row, readOnly, onDone }: { row: Detail | null; readOnly: boolean; onDone: () => void }) {
  const [tab, setTab] = useState<'noi-dung' | 'tieu-chi' | 'truong'>('noi-dung');
  const [f, setF] = useState({
    code: row?.code ?? '', name: row?.name ?? '', packageType: row?.packageType ?? 'LGT-XL', selectionMethod: row?.selectionMethod ?? 'HTLC-CGCT', form: row?.form ?? '', version: row?.version ?? 1,
    validFrom: row?.validFrom ?? '', validTo: row?.validTo ?? '', body: row?.body ?? '', criteria: row?.criteria ?? [] as Criterion[], fields: row?.fields ?? [] as FieldRow[],
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, validFrom: f.validFrom || null, validTo: f.validTo || null };
  return (
    <RecordSheet title={row ? `Mẫu ${row.code}` : 'Thêm mẫu HSYC'} size="xl" readOnly={readOnly} canSave={!!f.code.trim() && !!f.name.trim()}
      onSave={() => (row ? api(`/api/procurement/templates/${row.id}`, { method: 'PATCH', body }) : api('/api/procurement/templates', { method: 'POST', body }))} saved="Đã lưu mẫu" onDone={onDone}>
      {row && <div><StatusBadge s={row.status} /></div>}
      <Tabs value={tab} onChange={setTab} tabs={[{ value: 'noi-dung', label: 'Nội dung' }, { value: 'tieu-chi', label: 'Tiêu chí', count: f.criteria.length }, { value: 'truong', label: 'Trường trộn', count: f.fields.length }]} />
      {tab === 'noi-dung' && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Mã mẫu" htmlFor="mcode"><Input id="mcode" value={f.code} disabled={readOnly} onChange={(e) => set('code', e.target.value)} /></Field>
            <Field label="Loại gói" htmlFor="mtype"><Select id="mtype" value={f.packageType} options={opts(PACKAGE_TYPES)} onChange={(v) => set('packageType', v)} /></Field>
            <Field label="Hình thức" htmlFor="mmethod"><Select id="mmethod" value={f.selectionMethod} options={opts(SELECTION_METHODS)} onChange={(v) => set('selectionMethod', v)} /></Field>
          </div>
          <Field label="Tên mẫu" htmlFor="mname"><Input id="mname" value={f.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} /></Field>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Dạng" htmlFor="mform"><Input id="mform" value={f.form} disabled={readOnly} onChange={(e) => set('form', e.target.value)} /></Field>
            <Field label="Phiên bản" htmlFor="mver"><Input id="mver" inputMode="numeric" value={f.version} disabled={readOnly} onChange={(e) => set('version', Number(e.target.value.replace(/\D/g, '')) || 1)} /></Field>
            <Field label="Hiệu lực từ" htmlFor="mfrom"><DatePicker id="mfrom" value={f.validFrom} disabled={readOnly} onChange={(v) => set('validFrom', v)} /></Field>
            <Field label="Hiệu lực đến" htmlFor="mto"><DatePicker id="mto" value={f.validTo} disabled={readOnly} onChange={(v) => set('validTo', v)} /></Field>
          </div>
          <Field label="Nội dung mẫu" htmlFor="mbody"><Textarea id="mbody" rows={12} value={f.body} disabled={readOnly} placeholder="Gói {{ten_goi}}, giá {{gia_goi}}, hình thức {{hinh_thuc}}, bên mời thầu {{ben_moi_thau}}, hạn nộp {{han_nop}}…" onChange={(e) => set('body', e.target.value)} /></Field>
          {row && <Attachments ownerType="rfp-template" ownerId={row.id} canEdit={!readOnly} />}
        </>
      )}
      {tab === 'tieu-chi' && (
        <section className="flex flex-col gap-2">
          {!readOnly && <Button className="self-end" size="sm" onClick={() => set('criteria', [...f.criteria, { code: '', group: 'ELIGIBILITY', content: '', method: '', threshold: '', defaultSource: '' }])}><Plus />Thêm tiêu chí</Button>}
          {f.criteria.map((c, i) => {
            const patch = (p: Partial<Criterion>) => set('criteria', f.criteria.map((x, j) => (j === i ? { ...x, ...p } : x)));
            return (
              <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[6rem_9rem_1fr_12rem_9rem_auto] sm:items-center">
                <Input aria-label="Mã tiêu chí" value={c.code} placeholder="Mã" disabled={readOnly} onChange={(e) => patch({ code: e.target.value })} />
                <Select value={c.group} options={opts(GROUP)} onChange={(v) => patch({ group: v as Group })} />
                <Input aria-label="Nội dung" value={c.content} placeholder="Nội dung" disabled={readOnly} onChange={(e) => patch({ content: e.target.value })} />
                <Input aria-label="Cách đánh giá" value={c.method} placeholder="Cách đánh giá" disabled={readOnly} onChange={(e) => patch({ method: e.target.value })} />
                <Input aria-label="Ngưỡng" value={c.threshold} placeholder="Ngưỡng" disabled={readOnly} onChange={(e) => patch({ threshold: e.target.value })} />
                {!readOnly && <Button size="icon" variant="ghost" aria-label="Bỏ tiêu chí" onClick={() => set('criteria', f.criteria.filter((_, j) => j !== i))}><Trash2 /></Button>}
              </div>
            );
          })}
          <div className="flex gap-2">{(['ELIGIBILITY', 'CAPABILITY', 'PRICE'] as Group[]).map((g) => <Badge key={g} tone={f.criteria.some((c) => c.group === g) ? 'success' : 'warning'}>{GROUP[g]}</Badge>)}</div>
        </section>
      )}
      {tab === 'truong' && (
        <section className="flex flex-col gap-2">
          {!readOnly && <Button className="self-end" size="sm" onClick={() => set('fields', [...f.fields, { key: '', label: '', source: '', required: true }])}><Plus />Thêm trường</Button>}
          {f.fields.map((x, i) => {
            const patch = (p: Partial<FieldRow>) => set('fields', f.fields.map((y, j) => (j === i ? { ...y, ...p } : y)));
            return (
              <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[10rem_1fr_12rem_9rem_auto] sm:items-center">
                <Input aria-label="Trường" value={x.key} placeholder="ngay_kc" disabled={readOnly} onChange={(e) => patch({ key: e.target.value.replace(/[^a-z0-9_]/gi, '').toLowerCase() })} />
                <Input aria-label="Nhãn" value={x.label} placeholder="Nhãn" disabled={readOnly} onChange={(e) => patch({ label: e.target.value })} />
                <Input aria-label="Nguồn tự điền" value={x.source} placeholder="Nguồn tự điền" disabled={readOnly} onChange={(e) => patch({ source: e.target.value })} />
                <Select value={x.required ? 'yes' : 'no'} options={[{ value: 'yes', label: 'Bắt buộc' }, { value: 'no', label: 'Không bắt buộc' }]} onChange={(v) => patch({ required: v === 'yes' })} />
                {!readOnly && <Button size="icon" variant="ghost" aria-label="Bỏ trường" onClick={() => set('fields', f.fields.filter((_, j) => j !== i))}><Trash2 /></Button>}
              </div>
            );
          })}
        </section>
      )}
    </RecordSheet>
  );
}
