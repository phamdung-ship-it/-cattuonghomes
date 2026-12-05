'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, fold, Input, PageHeader, RecordSheet, Select, Sheet, SuggestInput, Textarea, useData, withRowActions, type Column, type Tone } from '@home/ui';
import { Download, FileText, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { FileLink } from '@/components/file-link';
import { useProject, vnDate } from '@/lib/schedule';

interface Doc { id: string; issuedOn: string | null; dateText: string; number: string; title: string; issuer: string; status: string; note: string; file: { id: string; name: string } | null }

/** The API's fixed list (LEGAL_DOC_STATUS). */
const STATUS: Record<string, Tone> = { 'Chưa làm': 'neutral', 'Đang làm': 'warning', 'Đã xong': 'success', 'Đã có': 'info' };
const STATUS_OPTIONS = Object.keys(STATUS).map((s) => ({ value: s, label: s }));

// Labels and order as their «Sổ văn bản pháp lý» register.
const COLUMNS: Column<Doc>[] = [
  { id: 'number', header: 'Số hiệu', kind: 'code', value: (d) => d.number || null },
  { id: 'date', header: 'Ngày ban hành', kind: 'date', value: (d) => (d.issuedOn ? vnDate(d.issuedOn) : d.dateText || null) },
  { id: 'issuer', header: 'Loại · Bên ban hành', optional: true, value: (d) => d.issuer || null },
  { id: 'title', header: 'Trích yếu', cell: (d) => <div className="min-w-0"><div>{d.title}</div>{d.note && <div className="truncate text-xs text-muted">{d.note}</div>}</div> },
  { id: 'status', header: 'Trạng thái · hiệu lực', kind: 'status', cell: (d) => (d.status ? <Badge tone={STATUS[d.status] ?? 'neutral'}>{d.status}</Badge> : null) },
  { id: 'file', header: 'Bản lưu · đối chiếu', cell: (d) => (d.file ? <FileLink id={d.file.id} name={d.file.name} className="inline-flex items-center gap-1"><FileText className="size-3.5" />Mở</FileLink> : <span className="text-muted">Chưa có bản số</span>) },
];

/** PL-09: the project's legal papers in date order; papers filed from the inbox land here on their own. */
export function LegalDocsScreen({ canEdit, bare = false }: { canEdit: boolean; bare?: boolean }) {
  const project = useProject();
  const path = project.code ? `/api/projects/${project.code}/legal-documents` : null;
  const { data, loading, reload } = useData<Doc[]>(path);
  const [open, setOpen] = useState<Doc | 'new' | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<string[]>([]);
  const close = () => { setOpen(null); reload(); };
  // short list: a project's legal chain runs to a few dozen papers, so search and filter run on the loaded rows.
  const rows = useMemo(() => {
    const term = fold(q);
    return data?.filter((d) => (!status.length || status.includes(d.status)) && (!term || fold(`${d.number} ${d.title} ${d.issuer} ${d.note}`).includes(term)));
  }, [data, q, status]);
  return (
    <>
      {!bare && <PageHeader title="Văn bản pháp lý" description={project.current ? `${project.current.displayName ?? project.current.name}` : undefined} />}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={withRowActions(COLUMNS, canEdit, { onEdit: setOpen, onDelete: (d) => api(`${path}/${d.id}`, { method: 'DELETE' }), deleteQuestion: (d) => `Xoá văn bản ${d.number || d.title}?`, onDeleted: reload })}
        rows={rows}
        rowKey={(d) => d.id}
        loading={loading}
        onRowClick={setOpen}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm số hiệu, trích yếu…' }}
        filters={[{ id: 'status', label: 'Trạng thái văn bản', options: STATUS_OPTIONS, value: status, onChange: setStatus }]}
        actions={<span className="flex items-center gap-2">
          <Button size="sm" disabled={!rows?.length} onClick={() => downloadXlsx('so-van-ban-phap-ly', ['Số hiệu', 'Ngày ban hành', 'Bên ban hành', 'Trích yếu', 'Trạng thái', 'Bản lưu'], rows!.map((d) => [d.number, d.issuedOn ? vnDate(d.issuedOn) : d.dateText, d.issuer, d.title, d.status, d.file ? 'Có bản số' : 'Chưa có']))}><Download />Xuất Excel</Button>
          {canEdit && path && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm văn bản pháp lý</Button>}
        </span>}
        emptyText={q || status.length ? 'Không có văn bản khớp' : 'Dự án chưa có văn bản pháp lý nào'}
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && path && <DocForm path={path} row={open === 'new' ? null : open} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

function DocForm({ path, row, readOnly, onDone }: { path: string; row: Doc | null; readOnly: boolean; onDone: () => void }) {
  const [f, setF] = useState({ issuedOn: row?.issuedOn ?? '', dateText: row?.dateText ?? '', number: row?.number ?? '', title: row?.title ?? '', issuer: row?.issuer ?? '', status: row?.status || 'Đã có', note: row?.note ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  const { data: issuers } = useData<string[]>(readOnly ? null : `${path}/issuers`);
  const body = { ...f, issuedOn: f.issuedOn || null };
  return (
    <RecordSheet
      title={row ? row.number || row.title : 'Thêm văn bản'}
      readOnly={readOnly}
      canSave={!!f.title.trim()}
      onSave={() => (row ? api(`${path}/${row.id}`, { method: 'PATCH', body }) : api(path, { method: 'POST', body }))}
      saved={row ? 'Đã lưu văn bản' : 'Đã thêm văn bản'}
      onDone={onDone}
    >
      <Field label="Nội dung" htmlFor="doc-title"><Input id="doc-title" value={f.title} disabled={readOnly} onChange={(e) => set('title', e.target.value)} placeholder="VD: Phê duyệt điều chỉnh dự án" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tình trạng" htmlFor="doc-status"><Select id="doc-status" value={f.status} onChange={(v) => set('status', v)} options={STATUS_OPTIONS} /></Field>
        <Field label="Số văn bản" htmlFor="doc-no"><Input id="doc-no" value={f.number} disabled={readOnly} onChange={(e) => set('number', e.target.value)} placeholder="VD: 1606/DHP/QĐ-DA" /></Field>
        <Field label="Ngày văn bản" htmlFor="doc-on"><DatePicker id="doc-on" value={f.issuedOn} disabled={readOnly} onChange={(v) => set('issuedOn', v)} clearable /></Field>
        {!f.issuedOn && <Field label="Thời điểm dự kiến" htmlFor="doc-when"><Input id="doc-when" value={f.dateText} disabled={readOnly} onChange={(e) => set('dateText', e.target.value)} placeholder="VD: Quý 1/2027, sau giao đất" /></Field>}
      </div>
      <Field label="Cơ quan, đơn vị" htmlFor="doc-issuer"><SuggestInput id="doc-issuer" value={f.issuer} disabled={readOnly} onChange={(v) => set('issuer', v)} options={issuers} placeholder="Gõ vài chữ để chọn, VD: UBND tỉnh Bắc Ninh" /></Field>
      <Field label="Ghi chú" htmlFor="doc-note"><Textarea id="doc-note" rows={3} value={f.note} disabled={readOnly} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
