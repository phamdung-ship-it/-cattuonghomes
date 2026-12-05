'use client';

import { ACTIVE_OPTIONS, ActiveBadge, api, Badge, Button, Checkbox, confirm, DataTable, Dialog, DialogContent, Field, formatAgo, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, Textarea, toast, useData, useList, withRowActions, type Column } from '@home/ui';
import { GitBranch, History, ListChecks, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useProjectOptions } from '@/lib/catalog';
import { daysLabel, type Procedure } from '@/lib/legal';

type Paper = { name: string; kind?: 'DRAFT' | 'INPUT' | 'RESULT'; required?: boolean; basis?: string; docKind?: string | null };
type Row = Procedure & { active: boolean; papers: Paper[]; _count: { steps: number; planSteps: number } };
const KIND: Record<string, string> = { DRAFT: 'Văn bản cần soạn', INPUT: 'Hồ sơ đầu vào', RESULT: 'Kết quả' };

const COLUMNS: Column<Row>[] = [
  { id: 'name', header: 'Thủ tục', sortable: true, value: (p) => p.name, cell: (p) => <b className="text-navy">{p.name}</b> },
  { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (p) => p.code },
  { id: 'authority', header: 'Cơ quan giải quyết', value: (p) => p.authority },
  { id: 'statutoryDays', header: 'Thời hạn luật định', sortable: true, value: (p) => daysLabel(p) },
  { id: 'documents', header: 'Hồ sơ', kind: 'number', value: (p) => p.documents.length },
  { id: 'steps', header: 'Số công việc đang dùng', kind: 'number', value: (p) => p._count.steps + p._count.planSteps },
  { id: 'active', header: 'Trạng thái', kind: 'status', cell: (p) => <ActiveBadge active={p.active} /> },
];

/** PM-02's procedure library: who decides, in how long, on which papers. Each project's legal roadmap reads it. */
export function ProceduresScreen({ canEdit }: { canEdit: boolean }) {
  const list = useList<Row>('/api/legal-procedures', { id: 'sortOrder', dir: 'asc' }, {}, { active: ['true'] });
  const [open, setOpen] = useState<Row | 'new' | null>(null);
  const [own, setOwn] = useState<Row | null>(null);
  const [history, setHistory] = useState<Row | null>(null);
  const [papers, setPapers] = useState<Row | null>(null);
  const close = () => { setOpen(null); list.reload(); };
  return (
    <>
      <PageHeader title="Thư viện checklist mẫu" />
      <DataTable
        columns={[...withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (p) => api(`/api/legal-procedures/${p.code}`, { method: 'DELETE' }), deleteQuestion: (p) => `Xoá thủ tục «${p.name}»?`, onDeleted: list.reload }), {
          id: 'more', header: '', kind: 'actions', cell: (p: Row) => (
            <div className="flex gap-1">
              <RowAction label="Danh mục hồ sơ" icon={<ListChecks />} onClick={() => setPapers(p)} />
              <RowAction label="Ghi đè theo dự án" icon={<GitBranch />} onClick={() => setOwn(p)} />
              <RowAction label="Lịch sử thay đổi" icon={<History />} onClick={() => setHistory(p)} />
            </div>
          ),
        } satisfies Column<Row>]}
        rows={list.rows}
        rowKey={(p) => p.code}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mã, thủ tục, cơ quan…' }}
        filters={[{ id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') }]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm thủ tục</Button>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có thủ tục nào"
      />
      <Dialog open={!!own} onOpenChange={(v) => !v && setOwn(null)}>{own && <Overrides row={own} canEdit={canEdit} />}</Dialog>
      <Dialog open={!!history} onOpenChange={(v) => !v && setHistory(null)}>{history && <Versions row={history} />}</Dialog>
      <Dialog open={!!papers} onOpenChange={(v) => !v && setPapers(null)}>{papers && <Papers row={papers} />}</Dialog>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <ProcedureForm row={open === 'new' ? null : open} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

const UNITS = [{ value: 'work', label: 'Ngày làm việc' }, { value: 'calendar', label: 'Ngày lịch' }];

interface Impact { project: string; notFiled: number; filed: number; own: boolean }
interface Override { id: string; projectCode: string; statutoryDays: number | null; calendarDays: boolean | null; reason: string; status: 'PENDING' | 'APPROVED'; by: string; at: string }
interface Version { id: string; at: string; by: string; before: Record<string, unknown>; after: Record<string, unknown> }
const FIELD_LABEL: Record<string, string> = { name: 'Tên', authority: 'Cơ quan', statutoryDays: 'Thời hạn', calendarDays: 'Tính ngày lịch', basis: 'Căn cứ', documents: 'Hồ sơ', active: 'Đang dùng' };
const show = (v: unknown) => (Array.isArray(v) ? `${v.length} loại hồ sơ` : v === null || v === undefined || v === '' ? '—' : typeof v === 'boolean' ? (v ? 'Có' : 'Không') : String(v));

/** DA-04: a project's own time limit for this procedure, approved by the head of PMO, used for that project's filings from then on. */
function Overrides({ row, canEdit }: { row: Row; canEdit: boolean }) {
  const { data, reload } = useData<Override[]>(`/api/legal-procedures/${row.code}/overrides`);
  const projects = useProjectOptions();
  const [f, setF] = useState({ projectCode: '', days: '', reason: '' });
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await api(`/api/legal-procedures/${row.code}/overrides`, { method: 'POST', body: { projectCode: f.projectCode, statutoryDays: Number(f.days), reason: f.reason } });
      toast.success('Đã gửi Trưởng phòng QLDA duyệt');
      setF({ projectCode: '', days: '', reason: '' });
      reload();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  async function drop(o: Override) {
    if (!(await confirm(o.status === 'PENDING' ? 'Rút đề nghị ghi đè?' : `Bỏ ghi đè của dự án ${o.projectCode}? Các lần nộp sau dùng lại thời hạn chung.`))) return;
    try { await api(`/api/legal-overrides/${o.id}`, { method: 'DELETE' }); toast.success('Đã bỏ'); reload(); } catch (e) { toast.error((e as Error).message); }
  }
  return (
    <DialogContent title={`Ghi đè theo dự án · ${row.name}`} description={`Thời hạn chung: ${daysLabel(row)}`} size="lg">
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border text-sm">
          {!data?.length && <li className="px-3 py-2 text-muted">Chưa dự án nào ghi đè.</li>}
          {data?.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span><b>{o.projectCode}</b>: {o.statutoryDays} {o.calendarDays ?? row.calendarDays ? 'ngày lịch' : 'ngày làm việc'} <span className="text-muted">· {o.reason} · {o.by}</span></span>
              <span className="flex items-center gap-2">
                <Badge tone={o.status === 'APPROVED' ? 'success' : 'warning'}>{o.status === 'APPROVED' ? 'Đang áp dụng' : 'Chờ duyệt'}</Badge>
                {canEdit && <Button size="sm" onClick={() => drop(o)}><X />{o.status === 'PENDING' ? 'Rút' : 'Bỏ'}</Button>}
              </span>
            </li>
          ))}
        </ul>
        {canEdit && (
          <div className="grid items-end gap-2 sm:grid-cols-[12rem_8rem_1fr_auto]">
            <Field label="Dự án" htmlFor="op"><Select id="op" value={f.projectCode || undefined} options={projects} onChange={(v) => setF((x) => ({ ...x, projectCode: v }))} placeholder="Chọn dự án" /></Field>
            <Field label="Thời hạn riêng" htmlFor="od"><Input id="od" inputMode="numeric" value={f.days} onChange={(e) => setF((x) => ({ ...x, days: e.target.value.replace(/\D/g, '').slice(0, 3) }))} /></Field>
            <Field label="Lý do" htmlFor="or"><Input id="or" value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
            <Button variant="primary" disabled={busy || !f.projectCode || !f.days || f.reason.trim().length < 5} onClick={send}>Gửi duyệt</Button>
          </div>
        )}
      </div>
    </DialogContent>
  );
}

/** SCR-T5-27: the papers a step made from this template starts with, by kind, with their basis. */
function Papers({ row }: { row: Row }) {
  const detail = new Map(row.papers.map((p) => [p.name, p]));
  const rows = row.documents.map((name) => detail.get(name) ?? { name });
  return (
    <DialogContent title={`Danh mục hồ sơ · ${row.name}`} description={`${row.authority} · ${daysLabel(row)}`} size="lg">
      {/* short list: the papers of one procedure; read only: edited in the procedure's form */}
      <DataTable rows={rows} rowKey={(p) => p.name} emptyText="Thủ tục chưa có danh mục hồ sơ" columns={[
        { id: 'name', header: 'Hồ sơ', value: (p) => p.name },
        { id: 'kind', header: 'Loại', value: (p) => KIND[p.kind ?? 'INPUT'] },
        { id: 'required', header: 'Bắt buộc', cell: (p) => (p.required === false ? <Badge tone="neutral">Nếu có</Badge> : <Badge tone="info">Bắt buộc</Badge>) },
        { id: 'basis', header: 'Căn cứ', optional: true, value: (p) => p.basis || null },
      ]} />
    </DialogContent>
  );
}

function Versions({ row }: { row: Row }) {
  const { data } = useData<Version[]>(`/api/legal-procedures/${row.code}/versions`);
  return (
    <DialogContent title={`Lịch sử thay đổi · ${row.name}`} size="lg">
      {!data?.length ? <p className="text-sm text-muted">Chưa có thay đổi nào.</p> : (
        <ul className="flex flex-col gap-3 text-sm">
          {data.map((v) => (
            <li key={v.id} className="rounded-md border border-border px-3 py-2">
              <p className="mb-1 text-muted">{v.by} · {formatAgo(v.at)}</p>
              {Object.keys(v.after).filter((k) => JSON.stringify(v.before[k]) !== JSON.stringify(v.after[k])).map((k) => (
                <p key={k}><span className="text-muted">{FIELD_LABEL[k] ?? k}:</span> {show(v.before[k])} → <b>{show(v.after[k])}</b></p>
              ))}
            </li>
          ))}
        </ul>
      )}
    </DialogContent>
  );
}

function ImpactNote({ code }: { code: string }) {
  const { data } = useData<Impact[]>(`/api/legal-procedures/${code}/impact`);
  if (!data?.length) return null;
  return (
    <div className="rounded-md border border-border px-3 py-2 text-sm">
      <p className="mb-1 font-medium text-navy">Đổi thời hạn sẽ áp cho</p>
      <ul>{data.map((d) => <li key={d.project}>Dự án {d.project}: {d.own ? 'đang dùng thời hạn riêng, không đổi' : `${d.notFiled} bước chưa nộp dùng thời hạn mới; ${d.filed} bước đã nộp giữ hạn cũ`}</li>)}</ul>
    </div>
  );
}

function ProcedureForm({ row, readOnly, onDone }: { row: Row | null; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({
    code: row?.code ?? '', name: row?.name ?? '', authority: row?.authority ?? '', basis: row?.basis ?? '',
    days: row?.statutoryDays ? String(row.statutoryDays) : '', unit: row?.calendarDays ? 'calendar' : 'work',
    documents: (row?.documents ?? []).join('\n'), active: row?.active ?? true,
  });
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const body = {
    name: form.name, authority: form.authority, basis: form.basis, statutoryDays: form.days ? Number(form.days) : null, calendarDays: form.unit === 'calendar',
    documents: form.documents.split('\n').map((d) => d.trim()).filter(Boolean),
  };
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm thủ tục'}
      size="lg"
      readOnly={readOnly}
      canSave={!!form.name.trim() && !!form.authority.trim() && (!!row || /^[A-Z0-9_]{2,20}$/.test(form.code))}
      onSave={() => (row ? api(`/api/legal-procedures/${row.code}`, { method: 'PATCH', body: { ...body, active: form.active } }) : api('/api/legal-procedures', { method: 'POST', body: { ...body, code: form.code } }))}
      saved={row ? 'Đã lưu thủ tục' : 'Đã thêm thủ tục'}
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
        <Field label="Mã" htmlFor="code"><Input id="code" value={form.code} disabled={!!row || readOnly} autoFocus={!row} onChange={(e) => set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''))} placeholder="VD: PCCC" /></Field>
        <Field label="Tên thủ tục" htmlFor="name"><Input id="name" value={form.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} /></Field>
      </div>
      <Field label="Cơ quan giải quyết" htmlFor="authority"><Input id="authority" value={form.authority} disabled={readOnly} onChange={(e) => set('authority', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Thời hạn luật định" htmlFor="days"><Input id="days" inputMode="numeric" value={form.days} disabled={readOnly} onChange={(e) => set('days', e.target.value.replace(/\D/g, '').slice(0, 3))} placeholder="Không quy định" /></Field>
        <Field label="Tính theo" htmlFor="unit"><Select id="unit" value={form.unit} options={UNITS} onChange={(v) => set('unit', v)} /></Field>
      </div>
      {row && !readOnly && (form.days !== (row.statutoryDays ? String(row.statutoryDays) : '') || (form.unit === 'calendar') !== row.calendarDays) && <ImpactNote code={row.code} />}
      <Field label="Căn cứ" htmlFor="basis"><Input id="basis" value={form.basis} disabled={readOnly} onChange={(e) => set('basis', e.target.value)} /></Field>
      <Field label="Hồ sơ cần nộp (mỗi dòng một loại)" htmlFor="documents"><Textarea id="documents" rows={8} value={form.documents} disabled={readOnly} onChange={(e) => set('documents', e.target.value)} /></Field>
      {row && !readOnly && <Checkbox checked={form.active} onChange={(v) => set('active', v)}>Đang dùng</Checkbox>}
    </RecordSheet>
  );
}
