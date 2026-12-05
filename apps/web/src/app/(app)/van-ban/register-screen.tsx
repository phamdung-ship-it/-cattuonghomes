'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, downloadXlsx, Field, formatMoneyShort, Input, MoneyInput, PageHeader, RecordSheet, RowAction, Select, Sheet, StatCard, SuggestInput, Tabs, Textarea, toast, useList, type Column, type Option, type Page } from '@home/ui';
import { Check, CircleCheck, ExternalLink, FileDown, FileText, FolderOpen, Plus, Send, Sparkles, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { PHASES } from '@/lib/legal-plan';
import { APPROVAL, COPY_KINDS, DOC_STATUSES, labelOf, RELIABILITY, type DocRow } from '@/lib/register';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Register extends Page<DocRow> {
  cards: { total: number; approved: number; withFile: number; unsignedWithFile: number; expiredBasis: number; noCopy: number };
  options: { docTypes: Option[]; issuers: string[] };
  canEdit: boolean; canApprove: boolean;
}

const enc = (v: string) => encodeURIComponent(v);
// Their legal register's «Cờ» and «Chỉ mục Trợ lý» (the assistant's knowledge index of the document).
const FLAGS: Option[] = [{ value: 'EXPIRED_BASIS', label: 'Căn cứ hết hiệu lực' }, { value: 'UNSIGNED', label: 'Bản chưa ký/không dấu' }, { value: 'NO_COPY', label: 'Chưa có bản lưu' }, { value: 'LOW_RELIABILITY', label: 'Độ tin cậy thấp' }, { value: 'ISSUER_TEMP', label: 'Bên ban hành tên tạm' }];
const INDEX: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' }> = { LOADED: { label: 'Đã nạp', tone: 'success' }, EXPIRED: { label: 'Hết hiệu lực', tone: 'neutral' }, INELIGIBLE: { label: 'Không đủ điều kiện', tone: 'warning' }, PENDING: { label: 'Chờ nạp', tone: 'warning' }, DEFERRED: { label: 'Hoãn', tone: 'warning' }, ERROR: { label: 'Lỗi', tone: 'warning' }, REMOVED: { label: 'Đã gỡ', tone: 'neutral' } };
const flagsOf = (r: DocRow) => [r.expiredBasis && 'Căn cứ hết hiệu lực', r.unsigned && 'Bản chưa ký/không dấu', r.copyKind === 'CHUA_CO' && 'Chưa có bản lưu', RELIABILITY[r.reliability]?.warn && 'Độ tin cậy thấp', r.issuerTemp && 'Tên tạm'].filter((x): x is string => !!x);
const validity = (r: DocRow) => (r.validFrom || r.validTo ? `${r.validFrom ? vnDate(r.validFrom) : '…'} – ${r.validTo ? vnDate(r.validTo) : 'không thời hạn'}` : null);
const YES_NO = (yes: string, no: string): Option[] => [{ value: 'true', label: yes }, { value: 'false', label: no }];

/** SCR-CM-11 «Sổ văn bản dự án»; with `legal`, their «Sổ văn bản pháp lý» (MN-17): the same book narrowed to the legal register. */
export function RegisterScreen({ legal = false, tabs }: { legal?: boolean; tabs?: React.ReactNode }) {
  const project = useProject();
  const router = useRouter();
  const path = `/api/projects/${project.code ?? '_'}/register`;
  const [addedFrom, setAddedFrom] = useState('');
  const list = useList<DocRow, Register>(path, { id: 'issuedOn', dir: 'asc' }, { addedFrom: addedFrom || undefined, ...(legal && { legalRegister: 'true' }) });
  const [adding, setAdding] = useState(false);
  const d = list.data;
  const c = d?.cards;
  const act = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); list.reload(); } catch (e) { toast.error((e as Error).message); } };
  const columns: Column<DocRow>[] = [
    { id: 'number', header: 'Số hiệu', sortable: true, cell: (r) => <div className="min-w-0"><b className="text-navy">{r.number || 'Không số'}</b><div className="text-xs text-muted">{r.code}</div></div> },
    { id: 'issuedOn', header: 'Ngày ban hành', kind: 'date', sortable: true, value: (r) => (r.issuedOn ? vnDate(r.issuedOn) : null) },
    { id: 'createdAt', header: 'Ngày thêm vào sổ', kind: 'date', sortable: true, value: (r) => vnDate(r.createdAt.slice(0, 10)) },
    { id: 'type', header: 'Loại', value: (r) => r.docTypeName },
    { id: 'issuer', header: 'Bên ban hành', cell: (r) => <div className="min-w-0"><div className="truncate">{r.issuer || '—'}</div>{r.issuerTemp && <Badge tone="warning">Tên tạm</Badge>}</div> },
    { id: 'summary', header: 'Trích yếu', value: (r) => r.summary },
    { id: 'value', header: 'Giá trị', kind: 'money', optional: true, value: (r) => (r.faceValue === undefined ? null : r.faceValue === null ? null : formatMoneyShort(r.faceValue)) },
    { id: 'status', header: 'Trạng thái văn bản', value: (r) => r.docStatus },
    { id: 'file', header: 'Tệp', cell: (r) => <div className="flex flex-col gap-1">{r.hasFile ? <span className="inline-flex items-center gap-1 text-success"><FileText className="size-3.5" />Có bản số</span> : <Badge tone="warning">Thiếu tệp</Badge>}{r.unsigned && <Badge tone="warning">Bản chưa ký/không dấu</Badge>}{r.legalRegister && <Badge tone="info">Sổ pháp lý</Badge>}</div> },
    { id: 'basis', header: 'Căn cứ', cell: (r) => (r.expiredBasis ? <Badge tone="warning">Căn cứ hết hiệu lực</Badge> : '—') },
    { id: 'reliability', header: 'Độ tin cậy', cell: (r) => <Badge tone={RELIABILITY[r.reliability]?.warn ? 'warning' : 'neutral'}>{RELIABILITY[r.reliability]?.label ?? r.reliability}</Badge> },
    { id: 'approval', header: 'Duyệt', kind: 'status', cell: (r) => <Badge tone={APPROVAL[r.approval].tone}>{APPROVAL[r.approval].label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <div className="flex gap-1">
        <RowAction label="Mở hồ sơ" icon={<ExternalLink />} onClick={() => router.push(`/van-ban/${r.id}?project=${project.code}`)} />
        {d?.canEdit && (r.approval === 'DRAFT' || r.approval === 'RETURNED') && <RowAction label="Gửi kiểm tra" icon={<Send />} onClick={() => act(api(`${path}/${r.id}/submit`, { method: 'POST' }), 'Đã gửi kiểm tra')} />}
        {d?.canApprove && r.approval === 'PENDING' && <RowAction label="Duyệt" icon={<Check />} onClick={() => act(api(`${path}/${r.id}/approve`, { method: 'POST', body: {} }), 'Đã duyệt văn bản')} />}
      </div>
    ) },
  ];
  const act2 = columns.at(-1)!;
  // Their «Sổ văn bản pháp lý» columns, in their order; the general book keeps its own.
  const legalColumns: Column<DocRow>[] = [
    columns[0]!, columns[1]!,
    { id: 'type', header: 'Loại · Bên ban hành', cell: (r) => <div className="min-w-0"><div>{r.docTypeName}</div><div className="truncate text-xs text-muted">{r.issuer || '—'}</div></div> },
    { id: 'summary', header: 'Trích yếu', value: (r) => r.summary },
    { id: 'status', header: 'Trạng thái · hiệu lực', cell: (r) => <div className="min-w-0"><div>{r.docStatus}</div>{validity(r) && <div className="text-xs text-muted">{validity(r)}</div>}</div> },
    { id: 'copy', header: 'Bản lưu · đối chiếu', cell: (r) => <div className="flex flex-col gap-1"><span>{labelOf(COPY_KINDS, r.copyKind ?? 'CHUA_CO')}</span>{r.hasFile ? <span className="inline-flex items-center gap-1 text-xs text-success"><FileText className="size-3.5" />Có bản số</span> : <span className="text-xs text-muted">Chưa có bản số</span>}</div> },
    { id: 'approval', header: 'Duyệt · độ tin cậy', cell: (r) => <div className="flex flex-col gap-1"><Badge tone={APPROVAL[r.approval].tone}>{APPROVAL[r.approval].label}</Badge><span className="text-xs text-muted">{RELIABILITY[r.reliability]?.label ?? r.reliability}</span></div> },
    { id: 'flags', header: 'Cờ', cell: (r) => <div className="flex flex-wrap gap-1">{flagsOf(r).map((f) => <Badge key={f} tone="warning">{f}</Badge>)}</div> },
    { id: 'phase', header: 'Giai đoạn', value: (r) => (r.phase ? labelOf(PHASES, r.phase) : null) },
    { id: 'paper', header: 'Đơn vị giữ bản gốc', value: (r) => r.paperLocation || null },
    { id: 'required', header: 'Dòng "phải có"', value: (r) => (r.requiredLines?.length ? r.requiredLines.join('; ') : null) },
    { id: 'index', header: 'Chỉ mục Trợ lý', cell: (r) => { const x = r.indexStatus ? INDEX[r.indexStatus] : null; return <Badge tone={x?.tone ?? 'neutral'}>{x?.label ?? 'Chưa nạp'}</Badge>; } },
    act2,
  ];
  const exportXlsx = async () => {
    const params = new URLSearchParams({ all: '1', addedFrom });
    if (legal) {
      // The legal register exports what it shows: its own book under the filters on screen.
      params.set('legalRegister', 'true');
      for (const k of ['docType', 'docStatus', 'issuer', 'phase', 'approval', 'reliability', 'hasFile', 'unsigned', 'flag', 'copyKind', 'indexed']) { const v = list.filter(k).value; if (v.length) params.set(k, v.join(',')); }
      if (list.search.value) params.set('q', list.search.value);
    }
    const all = await api<Register>(`${path}?${params}`);
    if (legal) {
      await downloadXlsx('So-van-ban-phap-ly', ['Số hiệu', 'Mã', 'Ngày ban hành', 'Loại', 'Bên ban hành', 'Trích yếu', 'Trạng thái', 'Hiệu lực', 'Bản lưu', 'Có bản số', 'Duyệt', 'Độ tin cậy', 'Cờ', 'Giai đoạn', 'Đơn vị giữ bản gốc', 'Dòng "phải có"', 'Chỉ mục Trợ lý'],
        all.items.map((r) => [r.number || 'Không số', r.code, r.issuedOn ? vnDate(r.issuedOn) : '', r.docTypeName, r.issuer, r.summary, r.docStatus, validity(r), labelOf(COPY_KINDS, r.copyKind ?? 'CHUA_CO'), r.hasFile ? 'Có' : 'Không', APPROVAL[r.approval].label, RELIABILITY[r.reliability]?.label ?? r.reliability, flagsOf(r).join(', '), r.phase ? labelOf(PHASES, r.phase) : '', r.paperLocation ?? '', (r.requiredLines ?? []).join('; '), r.indexStatus ? INDEX[r.indexStatus]?.label ?? r.indexStatus : 'Chưa nạp']));
      return;
    }
    await downloadXlsx('So-van-ban', ['Số hiệu', 'Mã', 'Ngày ban hành', 'Ngày thêm vào sổ', 'Loại', 'Bên ban hành', 'Trích yếu', 'Trạng thái văn bản', 'Có bản số', 'Bản chưa ký/không dấu', 'Độ tin cậy', 'Duyệt'],
      all.items.map((r) => [r.number || 'Không số', r.code, r.issuedOn ? vnDate(r.issuedOn) : '', vnDate(r.createdAt.slice(0, 10)), r.docTypeName, r.issuer, r.summary, r.docStatus, r.hasFile ? 'Có' : 'Không', r.unsigned ? 'Có' : '', RELIABILITY[r.reliability]?.label ?? r.reliability, APPROVAL[r.approval].label]));
  };
  return (
    <>
      {legal ? (
        <PageHeader title="Sổ văn bản pháp lý" description='Văn bản "Thuộc sổ pháp lý": bản số, thông tin mô tả văn bản đã kiểm tra, hiệu lực, quan hệ, bản lưu, căn cứ. Hệ thống chỉ hiển thị, gắn cờ, cảnh báo — không tự kết luận pháp lý.'
          actions={d?.canEdit && <><Link href="/hop-nap" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-sm text-navy hover:bg-surface-2"><Sparkles className="size-4" />Thêm bằng AI</Link><Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Thêm văn bản pháp lý</Button></>} />
      ) : <PageHeader title="Sổ văn bản dự án" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={<Link href="/ho-so" className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><FolderOpen className="size-4" />Cây thư mục hồ sơ</Link>} />}
      {tabs ?? <ScreenTabs />}
      {legal ? (
        <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Văn bản trong sổ pháp lý" value={c ? String(c.total) : undefined} hint={c ? `đã duyệt thông tin mô tả văn bản ${c.approved}` : undefined} icon={FolderOpen} tone="info" />
          <StatCard label="Có bản số" value={c ? `${c.withFile} / ${c.total}` : undefined} hint="văn bản có bản số; gồm cả bản chưa ký/không dấu" icon={FileText} tone="info" />
          <StatCard label="Căn cứ hết hiệu lực" value={c ? String(c.expiredBasis) : undefined} hint="văn bản dẫn căn cứ đã hết hiệu lực" icon={TriangleAlert} tone={c?.expiredBasis ? 'warning' : 'success'} />
          <StatCard label="Chưa đạt bản lưu tối thiểu" value={c ? String(c.noCopy) : undefined} hint="chưa có bản lưu nào" icon={CircleCheck} tone={c?.noCopy ? 'warning' : 'success'} />
        </div>
      ) : (
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Văn bản trong sổ" value={c ? String(c.total) : undefined} hint="Trừ văn bản đã hủy" icon={FolderOpen} tone="info" />
        <StatCard label="Đã duyệt thông tin mô tả" value={c ? String(c.approved) : undefined} hint={c?.total ? `${((c.approved / c.total) * 100).toFixed(1).replace('.', ',')}% số văn bản` : undefined} icon={CircleCheck} tone="success" />
        <StatCard label="Có bản số" value={c ? `${c.withFile} / ${c.total}` : undefined} hint={c ? `Độ phủ ${c.total ? ((c.withFile / c.total) * 100).toFixed(1).replace('.', ',') : 0}%${c.unsignedWithFile ? ` · ${c.unsignedWithFile} bản chưa ký/không dấu` : ''}` : undefined} icon={FileText} tone="info" />
        <StatCard label="Căn cứ hết hiệu lực" value={c ? String(c.expiredBasis) : undefined} hint="Văn bản dẫn căn cứ đã hết hiệu lực" icon={TriangleAlert} tone={c?.expiredBasis ? 'warning' : 'success'} />
      </div>
      )}
      {(() => { const f = list.filter('hasFile'); const missing = f.value.length === 1 && f.value[0] === 'false'; return (
        <Tabs className="mb-3" tabs={[{ value: 'all', label: 'Sổ văn bản' }, { value: 'missing', label: 'Thiếu tệp', count: c ? c.total - c.withFile : undefined }]} value={missing ? 'missing' : 'all'} onChange={(v) => f.onChange(v === 'missing' ? ['false'] : [])} />
      ); })()}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={legal ? legalColumns : columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        loading={list.loading}
        onRowClick={(r) => router.push(`/van-ban/${r.id}?project=${project.code}`)}
        search={{ ...list.search, placeholder: 'Tìm số hiệu, trích yếu (có dấu, không dấu)…' }}
        filters={[
          { id: 'docType', label: 'Loại', options: d?.options.docTypes ?? [], ...list.filter('docType') },
          { id: 'docStatus', label: 'Trạng thái VB', options: DOC_STATUSES.map((s) => ({ value: enc(s), label: s })), ...list.filter('docStatus') },
          { id: 'issuer', label: 'Bên ban hành', options: (d?.options.issuers ?? []).map((s) => ({ value: enc(s), label: s })), ...list.filter('issuer') },
          { id: 'phase', label: 'Giai đoạn', options: PHASES, ...list.filter('phase') },
          { id: 'approval', label: 'Duyệt', options: Object.entries(APPROVAL).map(([value, a]) => ({ value, label: a.label })), ...list.filter('approval') },
          { id: 'reliability', label: 'Độ tin cậy', options: Object.entries(RELIABILITY).map(([value, r]) => ({ value, label: r.label })), ...list.filter('reliability') },
          { id: 'hasFile', label: 'Bản số', options: YES_NO('Đã có bản số', 'Chưa có bản số'), ...list.filter('hasFile') },
          { id: 'unsigned', label: 'Bản chưa ký/không dấu', options: [{ value: 'true', label: 'Chỉ bản chưa ký/không dấu' }], ...list.filter('unsigned') },
          ...(legal ? [
            { id: 'copyKind', label: 'Tình trạng bản lưu', options: COPY_KINDS, ...list.filter('copyKind') },
            { id: 'flag', label: 'Cờ', options: FLAGS, ...list.filter('flag') },
            { id: 'indexed', label: 'Chỉ mục Trợ lý', options: YES_NO('Đã nạp vào chỉ mục', 'Chưa nạp'), ...list.filter('indexed') },
          ] : [{ id: 'legalRegister', label: 'Sổ pháp lý', options: YES_NO('Thuộc sổ pháp lý', 'Không thuộc sổ pháp lý'), ...list.filter('legalRegister') }]),
        ]}
        actions={
          <div className="flex items-center gap-2">
            <div className="w-40"><DatePicker value={addedFrom} onChange={setAddedFrom} placeholder="Thêm từ ngày" clearable /></div>
            <Button size="sm" onClick={exportXlsx}><FileDown />Xuất Excel</Button>
            {!legal && d?.canEdit && <Link href="/hop-nap" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-strong bg-card px-3 text-sm text-navy hover:bg-surface-2"><Sparkles className="size-4" />Thêm bằng AI</Link>}
            {!legal && d?.canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Thêm văn bản</Button>}
          </div>
        }
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có văn bản trong sổ của dự án"
      />
      <Sheet open={adding} onOpenChange={setAdding}>
        {adding && d && <DocForm path={path} row={null} docTypes={d.options.docTypes} issuers={d.options.issuers} onDone={(id) => { setAdding(false); list.reload(); if (id) router.push(`/van-ban/${id}?project=${project.code}`); }} />}
      </Sheet>
    </>
  );
}

export interface DocFields {
  docType: string; number: string; issuedOn: string | null; receivedOn: string | null; issuer: string; issuerTemp: boolean; signerTitle: string; summary: string; docStatus: string;
  validFrom: string | null; validTo: string | null; phase: string | null; faceValue?: number | null; copyKind: string; unsigned: boolean; paperLocation: string; legalRegister: boolean; reliability: string; note: string;
}

/** Adding or correcting the description of a document; an approved one is corrected by «Điều chỉnh», a new version. */
export function DocForm({ path, row, docTypes, issuers, onDone }: { path: string; row: (DocFields & { id: string; code: string }) | null; docTypes: Option[]; issuers?: string[]; onDone: (id?: string) => void }) {
  const [f, setF] = useState<DocFields>({
    docType: row?.docType ?? '', number: row?.number ?? '', issuedOn: row?.issuedOn ?? null, receivedOn: row?.receivedOn ?? null, issuer: row?.issuer ?? '', issuerTemp: row?.issuerTemp ?? false,
    signerTitle: row?.signerTitle ?? '', summary: row?.summary ?? '', docStatus: row?.docStatus ?? 'Còn hiệu lực', validFrom: row?.validFrom ?? null, validTo: row?.validTo ?? null, phase: row?.phase ?? null,
    faceValue: row?.faceValue ?? null, copyKind: row?.copyKind ?? 'CHUA_CO', unsigned: row?.unsigned ?? false, paperLocation: row?.paperLocation ?? '', legalRegister: row?.legalRegister ?? true,
    reliability: row?.reliability ?? 'NHAP_TRUC_TIEP', note: row?.note ?? '',
  });
  const set = <K extends keyof DocFields>(k: K, v: DocFields[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, faceValue: f.faceValue === undefined ? undefined : f.faceValue };
  return (
    <RecordSheet size="lg" title={row ? `Sửa ${row.number || row.code}` : 'Thêm văn bản'} canSave={!!f.docType && !!f.summary.trim()}
      onSave={async () => { if (row) return api(`${path}/${row.id}`, { method: 'PATCH', body }); return api<{ id: string }>(path, { method: 'POST', body }); }}
      saved={row ? 'Đã lưu văn bản' : 'Đã thêm văn bản vào sổ (nháp)'} onDone={(r) => onDone(row ? undefined : (r as { id: string }).id)}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Loại văn bản" htmlFor="d-type"><Select id="d-type" value={f.docType || undefined} options={docTypes} onChange={(v) => set('docType', v)} /></Field>
        <Field label="Số hiệu" htmlFor="d-no"><Input id="d-no" value={f.number} onChange={(e) => set('number', e.target.value)} placeholder="VD: 1606/QĐ-UBND" /></Field>
        <Field label="Ngày ban hành" htmlFor="d-on"><DatePicker id="d-on" value={f.issuedOn ?? ''} onChange={(v) => set('issuedOn', v || null)} clearable /></Field>
        <Field label="Ngày nhận" htmlFor="d-rec"><DatePicker id="d-rec" value={f.receivedOn ?? ''} onChange={(v) => set('receivedOn', v || null)} clearable /></Field>
      </div>
      <Field label="Bên ban hành" htmlFor="d-issuer"><SuggestInput id="d-issuer" value={f.issuer} onChange={(v) => set('issuer', v)} options={issuers} placeholder="Gõ vài chữ để chọn" /></Field>
      <Checkbox checked={f.issuerTemp} onChange={(v) => set('issuerTemp', v)}>Tên tạm, chưa có trong danh mục</Checkbox>
      <Field label="Trích yếu" htmlFor="d-sum"><Textarea id="d-sum" rows={3} value={f.summary} onChange={(e) => set('summary', e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Chức vụ người ký" htmlFor="d-signer"><Input id="d-signer" value={f.signerTitle} onChange={(e) => set('signerTitle', e.target.value)} /></Field>
        <Field label="Trạng thái văn bản" htmlFor="d-status"><Select id="d-status" value={f.docStatus} options={DOC_STATUSES.map((s) => ({ value: s, label: s }))} onChange={(v) => set('docStatus', v)} /></Field>
        <Field label="Hiệu lực từ" htmlFor="d-from"><DatePicker id="d-from" value={f.validFrom ?? ''} onChange={(v) => set('validFrom', v || null)} clearable /></Field>
        <Field label="Hiệu lực đến" htmlFor="d-to"><DatePicker id="d-to" value={f.validTo ?? ''} onChange={(v) => set('validTo', v || null)} clearable /></Field>
        <Field label="Giai đoạn" htmlFor="d-phase"><Select id="d-phase" value={f.phase ?? undefined} options={PHASES} onChange={(v) => set('phase', v)} /></Field>
        {f.faceValue !== undefined && <Field label="Giá trị" htmlFor="d-value"><MoneyInput id="d-value" value={f.faceValue} onChange={(v) => set('faceValue', v)} /></Field>}
        <Field label="Loại bản lưu" htmlFor="d-copy"><Select id="d-copy" value={f.copyKind} options={COPY_KINDS} onChange={(v) => set('copyKind', v)} /></Field>
        <Field label="Độ tin cậy" htmlFor="d-rel"><Select id="d-rel" value={f.reliability} options={Object.entries(RELIABILITY).map(([value, r]) => ({ value, label: r.label }))} onChange={(v) => set('reliability', v)} /></Field>
      </div>
      <Field label="Nơi lưu bản giấy" htmlFor="d-paper"><Input id="d-paper" value={f.paperLocation} onChange={(e) => set('paperLocation', e.target.value)} /></Field>
      <div className="flex flex-wrap gap-4">
        <Checkbox checked={f.unsigned} onChange={(v) => set('unsigned', v)}>Bản chưa ký/không dấu</Checkbox>
        <Checkbox checked={f.legalRegister} onChange={(v) => set('legalRegister', v)}>Thuộc sổ pháp lý</Checkbox>
      </div>
      <Field label="Ghi chú" htmlFor="d-note"><Textarea id="d-note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

