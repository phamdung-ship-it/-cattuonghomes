'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Select, Textarea, toast, useData, type Column } from '@home/ui';
import { ClipboardPaste, FileSpreadsheet, GitBranchPlus, OctagonPause } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ASBUILT, options, ORIGIN, REVISION_KIND } from '@/lib/design-track';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

export interface CatalogueRow {
  code: string; id: string; name: string; discipline: string; lotCode: string | null; dossier: { id: string; code: string; name: string } | null; origin: string; revision: string; revisionKind: string; status: string; completeness: string; issuedOn: string | null;
  revisions: { id: string; revision: string; kind: string; status: string; issuedOn: string | null; changeId: string | null; preparedBy: string; changeNote: string }[];
  openChanges: number; halted: boolean; asBuilt: string | null; asBuiltState: string; changes: { total: number; shown: number; missing: number; list: { id: string; number: number; title: string; shown: boolean }[] };
}
const STATUS: Record<string, string> = { DRAFT: 'Chờ phát hành', ISSUED: 'Phát hành thi công', CHANGE: 'Thay đổi đang duyệt', SUPERSEDED: 'Đã thay thế' };

/** SCR-T2-10 «Danh mục bản vẽ và phiên bản»: every sheet of the project with its Rev history, pasted from Excel or added by hand. */
export function CatalogueScreen({ canEdit }: { canEdit: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const dossier = params.get('ho-so');
  const { data, reload } = useData<CatalogueRow[]>(project.code ? `/api/projects/${project.code}/drawing-catalogue` : null);
  const [pasting, setPasting] = useState(false);
  const [adding, setAdding] = useState<CatalogueRow | null>(null);
  const rows = (data ?? []).filter((r) => !dossier || r.dossier?.code === dossier);
  const columns: Column<CatalogueRow>[] = [
    { id: 'code', header: 'Số hiệu', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên bản vẽ', value: (r) => r.name },
    { id: 'discipline', header: 'Bộ môn', filter: true, value: (r) => r.discipline },
    { id: 'lot', header: 'Hạng mục', optional: true, value: (r) => r.lotCode },
    { id: 'dossier', header: 'Hồ sơ', cell: (r) => (r.dossier ? <Link href={`/thiet-ke/ho-so/${r.dossier.id}?project=${project.code}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{r.dossier.name}</Link> : '—') },
    { id: 'origin', header: 'Nguồn', filter: true, value: (r) => ORIGIN[r.origin] ?? r.origin },
    { id: 'rev', header: 'Rev mới nhất', kind: 'code', value: (r) => `${r.revision} · ${REVISION_KIND[r.revisionKind] ?? r.revisionKind}` },
    { id: 'status', header: 'Tình trạng', kind: 'status', value: (r) => STATUS[r.status] ?? r.status },
    { id: 'completeness', header: 'Mức hoàn thiện', optional: true, value: (r) => r.completeness || null },
    { id: 'open', header: 'Thay đổi đang mở', kind: 'number', value: (r) => r.openChanges || null },
    { id: 'halted', header: 'Dừng thi công', kind: 'status', filter: false, cell: (r) => (r.halted ? <Badge tone="danger"><OctagonPause className="size-3" />Đang dừng</Badge> : null) },
    { id: 'asBuilt', header: 'Hoàn công', kind: 'status', filter: false, cell: (r) => <Badge tone={ASBUILT[r.asBuiltState]!.tone}>{r.asBuilt ? `Rev ${r.asBuilt}` : ASBUILT[r.asBuiltState]!.label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (canEdit ? <RowAction label="Thêm Rev" icon={<GitBranchPlus />} onClick={() => setAdding(r)} /> : null) },
  ];
  const exportXlsx = () => downloadXlsx('danh-muc-ban-ve', ['Số hiệu', 'Tên bản vẽ', 'Bộ môn', 'Hồ sơ', 'Nguồn', 'Rev mới nhất', 'Loại Rev', 'Tình trạng', 'Ngày', 'Thay đổi đang mở', 'Dừng thi công', 'Hoàn công'],
    rows.map((r) => [r.code, r.name, r.discipline, r.dossier?.name ?? '', ORIGIN[r.origin] ?? r.origin, r.revision, REVISION_KIND[r.revisionKind] ?? '', STATUS[r.status] ?? r.status, vnDate(r.issuedOn), r.openChanges, r.halted ? 'Có' : '', r.asBuilt ?? ASBUILT[r.asBuiltState]!.label]));
  return (
    <>
      <PageHeader title="Danh mục bản vẽ và phiên bản" description={dossier ? `Hồ sơ ${dossier}` : project.current ? project.current.displayName ?? project.current.name : undefined}
        actions={<div className="flex gap-2"><Button onClick={exportXlsx}><FileSpreadsheet />Xuất Excel</Button>{canEdit && <Button variant="primary" onClick={() => setPasting(true)}><ClipboardPaste />Dán danh mục từ Excel</Button>}</div>} />
      <ScreenTabs />
      {/* read only: a row's one action is «Thêm Rev» on the row itself */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={data ? rows : undefined} rowKey={(r) => r.code} loading={!data} paging="local" emptyText="Chưa có bản vẽ; dán danh mục từ Excel" />
      <Dialog open={pasting} onOpenChange={setPasting}>{pasting && project.code && <PasteDialog project={project.code} onDone={() => { setPasting(false); reload(); }} />}</Dialog>
      <Dialog open={!!adding} onOpenChange={(v) => !v && setAdding(null)}>{adding && project.code && <AddRevision row={adding} project={project.code} onDone={() => { setAdding(null); reload(); }} />}</Dialog>
    </>
  );
}

interface Preview { rows: { line: number; code: string; name: string; discipline: string; revision: string; issuedOn: string | null; errors: string[] }[]; errors: number; written?: number }

function PasteDialog({ project, onDone }: { project: string; onDone: () => void }) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (apply: boolean) => {
    setBusy(true);
    try {
      const r = await api<Preview>('/api/drawings/paste', { method: 'POST', body: { project, text, apply } });
      if (apply) { toast.success(`Đã ghi ${r.written} bản vẽ`); onDone(); } else setPreview(r);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const columns: Column<Preview['rows'][number]>[] = [
    { id: 'line', header: 'Dòng', kind: 'number', value: (r) => r.line },
    { id: 'code', header: 'Số hiệu', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên bản vẽ', value: (r) => r.name },
    { id: 'discipline', header: 'Bộ môn', value: (r) => r.discipline },
    { id: 'rev', header: 'Rev', kind: 'code', value: (r) => r.revision },
    { id: 'date', header: 'Ngày', kind: 'date', value: (r) => (r.issuedOn ? vnDate(r.issuedOn) : null) },
    { id: 'err', header: 'Lỗi', cell: (r) => (r.errors.length ? <span className="text-danger">{r.errors.join('; ')}</span> : <Badge tone="success">Hợp lệ</Badge>) },
  ];
  return (
    <DialogContent title="Dán danh mục từ Excel" size="xl" description="Cột: Số hiệu, Tên bản vẽ, Bộ môn, Rev, Ngày (dd/mm/yyyy), Ghi chú"
      footer={<>
        <Button disabled={busy || !text.trim()} onClick={() => run(false)}>Xem trước</Button>
        <Button variant="primary" disabled={busy || !preview || preview.errors > 0} onClick={() => run(true)}>Ghi {preview ? preview.rows.length : ''} bản vẽ</Button>
      </>}>
      <div className="flex flex-col gap-4">
        <Textarea rows={6} value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} aria-label="Danh mục dán từ Excel" />
        {preview && <>
          {preview.errors > 0 && <p className="text-sm text-danger">{preview.errors} dòng lỗi; sửa trong Excel rồi dán lại. Dòng lỗi không được ghi.</p>}
          {/* short list: one pasted sheet, checked before it is written */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={preview.rows} rowKey={(r) => String(r.line)} emptyText="Không đọc được dòng nào" />
        </>}
      </div>
    </DialogContent>
  );
}

interface Change { id: string; number: number; title: string; status: string; kind?: string | null }

function AddRevision({ row, project, onDone }: { row: CatalogueRow; project: string; onDone: () => void }) {
  const { data: changes } = useData<Change[]>(`/api/design-changes?project=${project}`);
  const [f, setF] = useState({ revision: '', kind: 'ISSUE', issuedOn: '', preparedBy: '', changeNote: '', changeId: '', completeness: row.completeness });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const mine = (changes ?? []).filter((c) => c.status === 'APPROVED' || (c.status !== 'REJECTED' && c.kind !== 'MAJOR'));
  const save = async () => {
    setBusy(true);
    try { await api(`/api/drawings/${row.id}/revisions`, { method: 'POST', body: { ...f, issuedOn: f.issuedOn || null, changeId: f.kind === 'ADJUST' ? f.changeId : null } }); toast.success(`Đã thêm Rev ${f.revision} cho ${row.code}`); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Thêm Rev · ${row.code}`} description={row.name} footer={<Button variant="primary" disabled={busy || !f.revision.trim() || (f.kind === 'ADJUST' && !f.changeId)} onClick={save}>Thêm Rev</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ký hiệu Rev" htmlFor="ar-rev"><Input id="ar-rev" value={f.revision} onChange={(e) => set('revision', e.target.value)} placeholder={`Sau ${row.revision}`} autoFocus /></Field>
        <Field label="Ngày" htmlFor="ar-date"><DatePicker id="ar-date" value={f.issuedOn} onChange={(v) => set('issuedOn', v)} /></Field>
        <Field label="Loại Rev" htmlFor="ar-kind"><Select id="ar-kind" value={f.kind} options={options(REVISION_KIND)} onChange={(v) => set('kind', v)} /></Field>
        <Field label="Mức hoàn thiện" htmlFor="ar-done"><Input id="ar-done" value={f.completeness} onChange={(e) => set('completeness', e.target.value)} /></Field>
        {f.kind === 'ADJUST' && <div className="sm:col-span-2"><Field label="Thay đổi thiết kế thực hiện" htmlFor="ar-change"><Select id="ar-change" value={f.changeId || undefined} options={mine.map((c) => ({ value: c.id, label: `Số ${c.number} · ${c.title}` }))} onChange={(v) => set('changeId', v)} placeholder="Chọn thay đổi" /></Field></div>}
        <div className="sm:col-span-2"><Field label="Đơn vị lập" htmlFor="ar-by"><Input id="ar-by" value={f.preparedBy} onChange={(e) => set('preparedBy', e.target.value)} /></Field></div>
        <div className="sm:col-span-2"><Field label="Mô tả thay đổi" htmlFor="ar-note"><Textarea id="ar-note" rows={2} value={f.changeNote} onChange={(e) => set('changeNote', e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}
