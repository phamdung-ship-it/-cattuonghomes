'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, DateTimePicker, EMPTY, Field, formatDateTime, formatMoney, Input, MoneyInput, PageHeader, QuantityInput, RecordSheet, RowAction, SearchSelect, Select, Sheet, Skeleton, Textarea, toast, useData, useList, type Column, type Option, type Tone } from '@home/ui';
import { Check, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { loadPeople } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

type FieldType = 'text' | 'long' | 'int' | 'num' | 'money' | 'date' | 'month' | 'time' | 'datetime' | 'bool' | 'sel' | 'user' | 'dept' | 'legal' | 'ref' | 'lines' | 'sum' | 'seat' | 'grade';
interface FieldDef { k: string; l: string; t: FieldType; req?: boolean; o?: [string, string][]; ref?: string; grid?: FieldDef[]; list?: boolean; filter?: boolean; def?: string | number | boolean; of?: string; count?: boolean }
interface Meta {
  key: string; slug: string; title: string; one: string; code: { field: string } | { prefix: string }; rule?: string; fields: FieldDef[];
  steps?: { key: string; label: string; to: string }[]; canWrite: boolean; canCreate: boolean;
}
type Data = Record<string, unknown>;
interface Row {
  id: string; code: string; status: string; data: Data; owner: string; createdAt: string; waiting: { label: string; canDecide: boolean } | null;
  canEdit: boolean; canSubmit: boolean; steps: { key: string; label: string }[];
}
type ListResult = { items: Row[]; total: number; labels: Record<string, string> };

const STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' }, ISSUED: { label: 'Đã cấp phát', tone: 'info' }, CLOSED: { label: 'Đã đóng', tone: 'info' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};
const TIMES: Option[] = Array.from({ length: 72 }, (_, i) => { const m = 300 + i * 15; const v = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; return { value: v, label: v }; });
const fail = (e: Error) => toast.error(e.message);
const nextMonth = () => { const d = new Date(Date.now() + 7 * 3_600_000); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };
const MONTHS: Option[] = Array.from({ length: 18 }, (_, i) => { const d = new Date(Date.now() + 7 * 3_600_000); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 3 - i); const m = d.toISOString().slice(0, 7); return { value: m, label: `Tháng ${m.slice(5)}/${m.slice(0, 4)}` }; });

/** A total of a quantity column («Tổng số lượng») is a count, not money: it must not read «12 đ» (bug log 03/12/2026). */
function countSums(fields: FieldDef[]): FieldDef[] {
  return fields.map((f) => {
    if (f.t !== 'sum' || !f.of) return f;
    const [lines, col] = f.of.split('.');
    const t = fields.find((x) => x.k === lines)?.grid?.find((c) => c.k === col)?.t;
    return t === 'num' || t === 'int' ? { ...f, count: true } : f;
  });
}

/** Options of the department, legal entity and register pickers a kind uses; small lists, loaded once. */
function usePickLists(fields: FieldDef[] | undefined) {
  const [lists, setLists] = useState<Record<string, Option[]>>({});
  const all = (fields ?? []).flatMap((f) => (f.t === 'lines' ? f.grid ?? [] : [f]));
  const want = [...new Set(all.flatMap((f) => (f.t === 'dept' || f.t === 'legal' || f.t === 'seat' || f.t === 'grade' ? [f.t] : f.t === 'ref' ? [`ref:${f.ref}`] : [])))].join(',');
  useEffect(() => {
    if (!want) return;
    for (const w of want.split(',')) {
      const load = w === 'dept' ? api<{ code: string; name: string }[]>('/api/departments/options').then((r) => r.map((d) => ({ value: d.code, label: d.name })))
        : w === 'legal' ? api<{ items: { code: string; name: string }[] }>('/api/legal-entities?size=100&active=true').then((r) => r.items.map((e) => ({ value: e.code, label: e.name })))
        : w === 'seat' ? api<{ code: string; title: string }[]>('/api/positions/options').then((r) => r.map((p) => ({ value: p.code, label: p.title })))
        : w === 'grade' ? api<{ grade: string; step: number; amount: number }[]>('/api/payroll/scale/all').then((r) => r.map((g) => ({ value: `${g.grade}|${g.step}`, label: `${g.grade} – bậc ${g.step} · ${formatMoney(g.amount)}` })))
        : api<Option[]>(`/api/ops-records/${slugOf(w.slice(4))}/options`);
      load.then((o) => setLists((l) => ({ ...l, [w]: o })), () => undefined);
    }
  }, [want]);
  return (f: FieldDef) => lists[f.t === 'ref' ? `ref:${f.ref}` : f.t] ?? [];
}

const SLUG: Record<string, string> = { stationery_item: 'van-phong-pham', stationery_unit: 'bo-phan-dat-vpp', job_title: 'chuc-danh', allowance: 'phu-cap', event: 'su-kien' };
const slugOf = (key: string) => SLUG[key] ?? key;

function show(f: FieldDef, v: unknown, labels: Record<string, string>): string | null {
  if (v === undefined || v === null || v === '') return f.t === 'bool' ? EMPTY : null;
  switch (f.t) {
    case 'date': return vnDate(String(v));
    case 'month': return `${String(v).slice(5)}/${String(v).slice(0, 4)}`;
    case 'datetime': return formatDateTime(String(v));
    case 'money': return formatMoney(Number(v));
    case 'sum': return f.count ? new Intl.NumberFormat('vi-VN').format(Number(v)) : formatMoney(Number(v));
    case 'int': case 'num': return new Intl.NumberFormat('vi-VN').format(Number(v));
    case 'bool': return v ? 'Có' : EMPTY;
    case 'sel': return f.o?.find(([x]) => x === v)?.[1] ?? String(v);
    case 'user': case 'dept': case 'legal': case 'ref': case 'seat': return labels[String(v)] ?? String(v);
    case 'grade': return String(v).replace('|', ' – bậc ');
    case 'lines': return `${(v as unknown[]).length} dòng`;
    default: return String(v);
  }
}

/** Every HCNS register the Khối's app keeps as a plain form (kinds.ts in the API): list, search, filters, form, approval, steps. */
export function RecordsScreen({ slug }: { slug: string }) {
  const { data: meta } = useData<Meta>(`/api/ops-records/kinds/${slug}`);
  if (!meta) return <Skeleton className="h-64" />;
  return <Register meta={{ ...meta, fields: countSums(meta.fields) }} />;
}

function Register({ meta }: { meta: Meta }) {
  const list = useList<Row, ListResult>(`/api/ops-records/${meta.slug}`, meta.rule || 'prefix' in meta.code ? { id: 'createdAt', dir: 'desc' } : { id: 'code', dir: 'asc' });
  const [open, setOpen] = useState<Row | 'new' | null>(null);
  const picks = usePickLists(meta.fields);
  const labels = list.data?.labels ?? {};
  const codeField = 'field' in meta.code ? meta.code.field : null;
  const act = (r: Row, path: string, ok: string) => api(`/api/ops-records/${meta.slug}/${r.id}/${path}`, { method: 'POST' }).then(() => { toast.success(ok); list.reload(); }, fail);
  const cols: Column<Row>[] = [
    ...(codeField ? [] : [{ id: 'code', header: 'Số phiếu', kind: 'code' as const, sortable: true, value: (r: Row) => r.code }]),
    ...meta.fields.filter((f) => f.list).map((f): Column<Row> => ({
      id: f.k, header: f.l, kind: f.t === 'money' || (f.t === 'sum' && !f.count) ? 'money' : f.t === 'int' || f.t === 'num' || f.t === 'sum' ? 'number' : f.t === 'date' ? 'date' : f.k === codeField ? 'code' : 'text',
      sortable: f.k === codeField, value: (r) => show(f, r.data[f.k], labels),
    })),
    ...(meta.rule ? [
      { id: 'owner', header: 'Người lập', value: (r: Row) => r.owner },
      { id: 'status', header: 'Trạng thái', kind: 'status' as const, sortable: true, cell: (r: Row) => <span className="flex flex-col gap-0.5"><Badge tone={STATUS[r.status]?.tone ?? 'neutral'}>{STATUS[r.status]?.label ?? r.status}</Badge>{r.waiting && <span className="text-xs text-muted">{r.waiting.label}</span>}</span> },
    ] : []),
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <>
          {r.canSubmit && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => act(r, 'submit', 'Đã trình duyệt')} />}
          {r.steps.map((s) => <RowAction key={s.key} label={s.label} icon={s.key === 'cancel' ? <X /> : <Check />} danger={s.key === 'cancel'} onClick={async () => { if (await confirm(`${s.label} ${r.code}?`)) await act(r, `step/${s.key}`, `Đã ${s.label.toLowerCase()}`); }} />)}
          {r.canEdit && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setOpen(r)} />}
          {r.canEdit && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm(`Xoá ${r.code}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/ops-records/${meta.slug}/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); list.reload(); }, fail); }} />}
        </>
      ),
    },
  ];
  const filters = [
    ...(meta.rule ? [{ id: 'status', label: 'Trạng thái', options: ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', ...(meta.steps ?? []).map((x) => x.to)].map((value) => ({ value, label: STATUS[value]!.label })), ...list.filter('status') }] : []),
    ...meta.fields.filter((f) => f.filter && f.o).map((f) => ({ id: f.k, label: f.l, options: f.o!.map(([value, label]) => ({ value, label })), ...list.filter(f.k) })),
  ];
  return (
    <>
      <PageHeader title={meta.title} description={list.data && `${list.data.total} ${meta.one}`} actions={meta.canCreate && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Tạo mới</Button>} />
      <DataTable columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => setOpen(r)}
        search={{ ...list.search, placeholder: 'Tìm mã, tên…' }} filters={filters} sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText={`Chưa có ${meta.one}`} />
      <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open && <RecordForm meta={meta} row={open === 'new' ? null : open} labels={labels} picks={picks} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function initial(fields: FieldDef[]): Data {
  return Object.fromEntries(fields.flatMap((f): [string, unknown][] => (f.def !== undefined ? [[f.k, f.def]] : f.t === 'month' ? [[f.k, nextMonth()]] : f.t === 'lines' ? [[f.k, []]] : [])));
}

function RecordForm({ meta, row, labels, picks, onDone }: { meta: Meta; row: Row | null; labels: Record<string, string>; picks: (f: FieldDef) => Option[]; onDone: () => void }) {
  const [data, setData] = useState<Data>(() => row ? { ...row.data } : initial(meta.fields));
  const readOnly = !!row && !row.canEdit;
  const missing = meta.fields.some((f) => f.req && f.t !== 'bool' && (data[f.k] === undefined || data[f.k] === '' || (Array.isArray(data[f.k]) && !(data[f.k] as unknown[]).length)));
  return (
    <RecordSheet title={row ? `${meta.title}: ${row.code}` : `Thêm ${meta.one}`} size={meta.fields.some((f) => f.t === 'lines') ? 'xl' : 'md'} readOnly={readOnly} canSave={!missing}
      onSave={readOnly ? undefined : () => api(row ? `/api/ops-records/${meta.slug}/${row.id}` : `/api/ops-records/${meta.slug}`, { method: row ? 'PATCH' : 'POST', body: { data } })} saved="Đã lưu"
      onDelete={row?.canEdit ? () => api(`/api/ops-records/${meta.slug}/${row.id}`, { method: 'DELETE' }) : undefined} deleteQuestion={row ? `Xoá ${row.code}?` : undefined} onDone={onDone}>
      <div className="grid gap-3 sm:grid-cols-2">
        {meta.fields.filter((f) => f.t !== 'lines' && f.t !== 'long').map((f) => (
          <Field key={f.k} label={`${f.l}${f.req ? ' *' : ''}`} htmlFor={f.k}>
            <Input1 f={f} value={data[f.k]} label={labels[String(data[f.k])]} options={picks(f)} disabled={readOnly || f.t === 'sum'} onChange={(v) => setData((d) => ({ ...d, [f.k]: v }))} />
          </Field>
        ))}
      </div>
      {meta.fields.filter((f) => f.t === 'long').map((f) => (
        <Field key={f.k} label={`${f.l}${f.req ? ' *' : ''}`} htmlFor={f.k}><Textarea id={f.k} rows={f.k === 'body' ? 10 : 3} disabled={readOnly} value={String(data[f.k] ?? '')} onChange={(e) => setData((d) => ({ ...d, [f.k]: e.target.value }))} /></Field>
      ))}
      {meta.fields.filter((f) => f.t === 'lines').map((f) => (
        <Lines key={f.k} f={f} rows={(data[f.k] as Data[]) ?? []} labels={labels} picks={picks} disabled={readOnly} onChange={(rows) => setData((d) => ({ ...d, [f.k]: rows }))} />
      ))}
    </RecordSheet>
  );
}

function Input1({ f, value, label, options, disabled, onChange }: { f: FieldDef; value: unknown; label?: string; options: Option[]; disabled?: boolean; onChange: (v: unknown) => void }) {
  const s = value === undefined || value === null ? '' : String(value);
  switch (f.t) {
    case 'sum': if (f.count) return <QuantityInput id={f.k} disabled value={s} onChange={() => undefined} />;
    // falls through: a money total
    case 'money': return <MoneyInput id={f.k} disabled={disabled} value={value === undefined || value === null || value === '' ? null : Number(value)} onChange={(v) => onChange(v ?? undefined)} />;
    case 'int': case 'num': return <QuantityInput id={f.k} disabled={disabled} value={s} onChange={(v) => onChange(v === '' ? undefined : Number(v))} />;
    case 'date': return <DatePicker id={f.k} disabled={disabled} value={s} clearable={!f.req} onChange={(v) => onChange(v || undefined)} />;
    case 'datetime': return <DateTimePicker id={f.k} disabled={disabled} value={s} onChange={(v) => onChange(v || undefined)} />;
    case 'month': return disabled ? <Input id={f.k} disabled value={s} /> : <Select id={f.k} value={s || undefined} options={MONTHS} onChange={onChange} />;
    case 'time': return disabled ? <Input id={f.k} disabled value={s} /> : <Select id={f.k} value={s || undefined} options={TIMES} onChange={onChange} />;
    case 'bool': return <Checkbox checked={!!value} disabled={disabled} onChange={onChange}>{f.l}</Checkbox>;
    case 'sel': return disabled ? <Input id={f.k} disabled value={f.o?.find(([x]) => x === s)?.[1] ?? s} /> : <Select id={f.k} value={s || undefined} options={(f.o ?? []).map(([v, l]) => ({ value: v, label: l }))} onChange={onChange} />;
    case 'dept': case 'legal': case 'ref': case 'seat': case 'grade': return disabled ? <Input id={f.k} disabled value={label ?? s} /> : <Select id={f.k} value={s || undefined} options={options} onChange={onChange} />;
    case 'user': return <SearchSelect id={f.k} disabled={disabled} value={s || null} label={label} load={loadPeople} clearable={!f.req} onChange={(v) => onChange(v ?? undefined)} />;
    default: return <Input id={f.k} disabled={disabled} value={s} onChange={(e) => onChange(e.target.value)} />;
  }
}

/** A grid of rows (lines of an order, tasks of an event); plain HTML tables are refused by the design check, so a CSS grid. */
function Lines({ f, rows, labels, picks, disabled, onChange }: { f: FieldDef; rows: Data[]; labels: Record<string, string>; picks: (f: FieldDef) => Option[]; disabled?: boolean; onChange: (rows: Data[]) => void }) {
  const grid = f.grid ?? [];
  // Text columns share what is left (minmax 0) so the grid fits the dialog instead of scrolling sideways (bug log 03/12/2026).
  const template = { gridTemplateColumns: `${grid.map((c) => (c.t === 'num' || c.t === 'bool' || c.t === 'int' ? '6rem' : c.t === 'date' || c.t === 'money' ? '9rem' : 'minmax(0, 1fr)')).join(' ')} 2.25rem` };
  const set = (i: number, k: string, v: unknown) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="mt-2 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium">{f.l}{f.req ? ' *' : ''}</span>
        {!disabled && <Button size="sm" variant="secondary" onClick={() => onChange([...rows, {}])}><Plus />Thêm dòng</Button>}
      </div>
      <div>
        <div className="grid gap-2 text-xs text-muted" style={template}>{grid.map((c) => <span key={c.k}>{c.l}</span>)}<span /></div>
        {rows.map((r, i) => (
          <div key={i} className="mt-1 grid items-center gap-2 [&>*]:min-w-0" style={template}>
            {grid.map((c) => <Input1 key={c.k} f={{ ...c, k: `${f.k}-${i}-${c.k}` }} value={r[c.k]} label={labels[String(r[c.k])]} options={picks(c)} disabled={disabled} onChange={(v) => set(i, c.k, v)} />)}
            {!disabled ? <Button size="sm" variant="ghost" aria-label="Xoá dòng" title="Xoá dòng" className="text-danger" onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 /></Button> : <span />}
          </div>
        ))}
        {!rows.length && <p className="py-3 text-sm text-muted">Chưa có dòng nào</p>}
      </div>
    </div>
  );
}
