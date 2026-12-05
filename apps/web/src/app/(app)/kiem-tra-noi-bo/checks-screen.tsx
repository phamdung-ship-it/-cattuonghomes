'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Field, formatDate, Input, MultiSelect, PageHeader, RecordSheet, RowAction, SearchSelect, Select, Sheet, Textarea, toast, useData, useList, type Column, type Option, type Page } from '@home/ui';
import { CheckCircle2, ClipboardCheck, ClipboardPen, Megaphone, Pencil, Play, Plus, Sparkles, XCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useProjectOptions } from '@/lib/catalog';
import { PendingFiles, uploadPending } from '@/components/attachments';
import { CHECK_STATUS, CHECK_STATUS_OPTIONS, METHOD_OPTIONS, useSeatOptions } from '@/lib/control';

export interface CheckRow {
  id: string; code: string; title: string; adHoc: boolean; area: string; scope: string; itemId: string | null; unitSeat: string | null; unitTitle: string | null; projectCode: string | null;
  startOn: string | null; endOn: string | null; status: string; concludeBy: string | null; concludeLate: boolean; openActions?: number; lateActions?: number; _count?: { findings: number };
  item: { title: string; year: number; quarter: number } | null;
  purpose: string; basis: string; method: string; dataFrom: string | null; dataTo: string | null; leaderId: string | null; memberIds: string[]; relatedSeats: string[];
  requestedDocs: string; riskIds: string[]; note: string; planText: string;
}

/** IC-03 «Kết luận kiểm soát»: every check, planned or ad hoc, with where it stands and what is still open. */
export function ChecksScreen() {
  const router = useRouter();
  const list = useList<CheckRow, Page<CheckRow> & { canWork: boolean }>('/api/control/checks', { id: 'createdAt', dir: 'desc' });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<CheckRow | null>(null);
  const work = !!list.data?.canWork;
  const step = async (c: CheckRow, path: string, done: string) => {
    try { await api(`/api/control/checks/${c.id}/${path}`, { method: 'POST' }); toast.success(done); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const columns: Column<CheckRow>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (c) => c.code },
    { id: 'title', header: 'Cuộc kiểm tra', cell: (c) => <div><div className="font-medium text-navy">{c.title}</div><div className="text-xs text-muted">{c.adHoc ? 'Đột xuất' : c.item ? `Kế hoạch ${c.item.year} · Quý ${c.item.quarter}` : ''}{c.unitTitle ? ` · ${c.unitTitle}` : ''}</div></div> },
    { id: 'startOn', header: 'Thời gian', kind: 'date', sortable: true, value: (c) => (c.startOn ? `${formatDate(c.startOn)} – ${formatDate(c.endOn)}` : null) },
    { id: 'findings', header: 'Phát hiện', kind: 'number', value: (c) => c._count?.findings ?? 0 },
    { id: 'actions', header: 'Kiến nghị mở', cell: (c) => <span className={c.lateActions ? 'text-danger' : ''}>{c.openActions ?? 0}{c.lateActions ? ` · ${c.lateActions} quá hạn` : ''}</span> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (c) => <Badge tone={c.concludeLate ? 'danger' : 'neutral'}>{c.concludeLate ? 'Quá hạn kết luận' : CHECK_STATUS[c.status]}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (c) => {
        const running = !['CONCLUDED', 'CANCELLED'].includes(c.status);
        if (c.status === 'CONCLUDED' && c.openActions) return <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Theo dõi khắc phục" icon={<ClipboardCheck />} onClick={() => router.push(`/kiem-tra-noi-bo/${c.id}?tab=actions`)} /></span>;
        if (!work || !running) return null;
        return (
          <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
            {c.status === 'PLANNED' && !c.adHoc && <RowAction label="Thông báo kiểm tra" icon={<Megaphone />} onClick={() => step(c, 'notify', 'Đã gửi thông báo kiểm tra')} />}
            {(c.status === 'NOTIFIED' || (c.adHoc && c.status === 'PLANNED')) && <RowAction label="Bắt đầu kiểm tra" icon={<Play />} onClick={() => step(c, 'start', 'Đã bắt đầu kiểm tra')} />}
            {c.status === 'FIELDWORK' && <RowAction label="Ghi phát hiện" icon={<ClipboardPen />} onClick={() => router.push(`/kiem-tra-noi-bo/${c.id}?tab=findings`)} />}
            {['FIELDWORK', 'DRAFT_REPORT'].includes(c.status) && <RowAction label="Kết luận" icon={<CheckCircle2 />} onClick={() => router.push(`/kiem-tra-noi-bo/${c.id}?tab=report`)} />}
            <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(c)} />
            <RowAction label="Huỷ cuộc kiểm tra" icon={<XCircle />} danger onClick={async () => { if (await confirm(`Huỷ cuộc kiểm tra ${c.code}?`)) await step(c, 'cancel', 'Đã huỷ cuộc kiểm tra'); }} />
          </span>
        );
      },
    },
  ];
  return (
    <>
      <PageHeader title="Cuộc kiểm tra" actions={list.data?.canWork && <Button variant="primary" size="sm" onClick={() => setAdding(true)}><Plus />Thêm cuộc kiểm tra</Button>} />
      <DataTable
        columns={columns}
        rows={list.rows}
        rowKey={(c) => c.id}
        loading={list.loading}
        onRowClick={(c) => router.push(`/kiem-tra-noi-bo/${c.id}`)}
        search={{ ...list.search, placeholder: 'Tìm mã, tên, lĩnh vực…' }}
        filters={[
          { id: 'status', label: 'Trạng thái', options: CHECK_STATUS_OPTIONS, ...list.filter('status') },
          { id: 'adHoc', label: 'Loại', options: [{ value: 'true', label: 'Đột xuất' }], ...list.filter('adHoc') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có cuộc kiểm tra nào"
      />
      <Sheet open={adding} onOpenChange={setAdding}>
        {adding && <CheckForm check={null} onDone={(id) => { setAdding(false); if (id) router.push(`/kiem-tra-noi-bo/${id}`); }} />}
      </Sheet>
      <Sheet open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && <CheckForm check={editing} onDone={() => { setEditing(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

/** The plan of a check (customer log L28–L30); a new one also takes the checklist template it starts from. */
export function CheckForm({ check, itemId, onDone }: { check: CheckRow | null; itemId?: string; onDone: (id?: string) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const { data: items } = useData<(Option & { area: string })[]>('/api/control/control-items');
  const { data: templates } = useData<Page<{ id: string; name: string; active: boolean }>>(check ? null : '/api/control/checklist-templates?active=true&size=100');
  const seats = useSeatOptions();
  const projects = useProjectOptions();
  const { data: people } = useData<Option[]>('/api/meetings/people?q=');
  const { data: risks } = useData<Page<{ id: string; title: string; score: number | null }>>('/api/control/risks?status=OPEN&size=100');
  const [drafting, setDrafting] = useState(false);
  const [f, setF] = useState({
    title: check?.title ?? '', itemId: check?.itemId ?? itemId ?? '', adHoc: check?.adHoc ?? false, area: check?.area ?? '', scope: check?.scope ?? '', unitSeat: check?.unitSeat ?? '', projectCode: check?.projectCode ?? '',
    startOn: check?.startOn?.slice(0, 10) ?? '', endOn: check?.endOn?.slice(0, 10) ?? '', templateId: '',
    purpose: check?.purpose ?? '', basis: check?.basis ?? '', method: check?.method ?? 'ONSITE', dataFrom: check?.dataFrom?.slice(0, 10) ?? '', dataTo: check?.dataTo?.slice(0, 10) ?? '',
    leaderId: check?.leaderId ?? '', memberIds: check?.memberIds ?? [], relatedSeats: check?.relatedSeats ?? [], requestedDocs: check?.requestedDocs ?? '', riskIds: check?.riskIds ?? [], note: check?.note ?? '', planText: check?.planText ?? '',
  });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  // The API refuses moving the start or the ad hoc mark once the unit was told (L52).
  const announced = !!check && check.status !== 'PLANNED';
  const body = {
    ...f, itemId: f.adHoc ? f.itemId || null : f.itemId, unitSeat: f.unitSeat || null, projectCode: f.projectCode || null, dataFrom: f.dataFrom || null, dataTo: f.dataTo || null, leaderId: f.leaderId || null,
    ...(check ? { templateId: undefined } : { templateId: f.templateId || null }),
  };
  const ready = f.title.trim().length >= 2 && !!f.startOn && !!f.endOn && (f.adHoc || !!f.itemId);
  const draft = async () => {
    if (f.planText.trim() && !(await confirm('Thay nội dung kế hoạch đang có bằng bản AI soạn?'))) return;
    setDrafting(true);
    try { set({ planText: (await api<{ text: string }>('/api/control/checks/ai-plan', { method: 'POST', body: { ...body, templateId: undefined } })).text }); toast.success('AI đã soạn kế hoạch, hãy đọc và sửa trước khi lưu'); } catch (e) { toast.error((e as Error).message); } finally { setDrafting(false); }
  };
  return (
    <RecordSheet
      title={check ? `Sửa ${check.code}` : 'Thêm cuộc kiểm tra'}
      size="lg"
      canSave={ready}
      onSave={async () => {
        const saved = await (check ? api<{ id: string }>(`/api/control/checks/${check.id}`, { method: 'PATCH', body }) : api<{ id: string }>('/api/control/checks', { method: 'POST', body }));
        if (!check) await uploadPending('controlcheck', saved.id, files);
        if (!check) setTimeout(() => onDone(saved.id));
      }}
      saved={check ? 'Đã lưu cuộc kiểm tra' : 'Đã thêm cuộc kiểm tra'}
      onDone={() => onDone()}
    >
      <Field label="Tên cuộc kiểm tra" htmlFor="ct"><Input id="ct" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Checkbox checked={f.adHoc} disabled={announced} onChange={(v) => set({ adHoc: v })}>Kiểm tra đột xuất</Checkbox>
      <Field label="Nội dung trong kế hoạch" htmlFor="ci"><Select id="ci" value={f.itemId} options={[...(f.adHoc ? [{ value: '', label: 'Ngoài kế hoạch' }] : []), ...(items ?? [])]} onChange={(v) => set({ itemId: v, area: f.area || items?.find((i) => i.value === v)?.area || '' })} /></Field>
      <Field label="Mục đích" htmlFor="cpu"><Textarea id="cpu" rows={2} value={f.purpose} onChange={(e) => set({ purpose: e.target.value })} /></Field>
      <Field label="Căn cứ" htmlFor="cbl"><SearchSelect id="cbl" value={null} load={(q) => api<Option[]>(`/api/legal/law-picker?q=${encodeURIComponent(q)}`)} placeholder="Tìm văn bản pháp luật để thêm vào căn cứ" onChange={(_, o) => o && set({ basis: [f.basis.trim(), `Căn cứ ${o.label};`].filter(Boolean).join('\n') })} /></Field>
      <Textarea aria-label="Căn cứ" rows={3} value={f.basis} placeholder="Mỗi căn cứ một dòng: quy chế, quyết định, kế hoạch năm…" onChange={(e) => set({ basis: e.target.value })} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Đơn vị được kiểm tra (chính)" htmlFor="cu"><Select id="cu" value={f.unitSeat} options={[{ value: '', label: 'Không chọn' }, ...seats]} onChange={(v) => set({ unitSeat: v, relatedSeats: f.relatedSeats.filter((s) => s !== v) })} /></Field>
        <Field label="Đơn vị, vị trí liên quan" htmlFor="cr"><MultiSelect id="cr" value={f.relatedSeats} options={seats.filter((s) => s.value !== f.unitSeat)} onChange={(v) => set({ relatedSeats: v })} placeholder="Không có" /></Field>
        <Field label="Hình thức" htmlFor="cmt"><Select id="cmt" value={f.method} options={METHOD_OPTIONS} onChange={(v) => set({ method: v })} /></Field>
        <Field label="Dự án" htmlFor="cp"><Select id="cp" value={f.projectCode} options={[{ value: '', label: 'Không gắn dự án' }, ...projects]} onChange={(v) => set({ projectCode: v })} /></Field>
        <Field label="Bắt đầu" htmlFor="cs"><DatePicker id="cs" value={f.startOn} disabled={announced} onChange={(v) => set({ startOn: v })} /></Field>
        <Field label="Kết thúc" htmlFor="ce"><DatePicker id="ce" value={f.endOn} onChange={(v) => set({ endOn: v })} /></Field>
        <Field label="Kỳ dữ liệu từ" htmlFor="cdf"><DatePicker id="cdf" value={f.dataFrom} onChange={(v) => set({ dataFrom: v })} /></Field>
        <Field label="Kỳ dữ liệu đến" htmlFor="cdt"><DatePicker id="cdt" value={f.dataTo} onChange={(v) => set({ dataTo: v })} /></Field>
        <Field label="Trưởng đoàn" htmlFor="cl"><Select id="cl" value={f.leaderId} options={[{ value: '', label: 'Chưa chọn' }, ...(people ?? [])]} onChange={(v) => set({ leaderId: v, memberIds: f.memberIds.filter((m) => m !== v) })} /></Field>
        <Field label="Thành viên đoàn" htmlFor="cmb"><MultiSelect id="cmb" value={f.memberIds} options={(people ?? []).filter((p) => p.value !== f.leaderId)} onChange={(v) => set({ memberIds: v })} /></Field>
        <Field label="Lĩnh vực" htmlFor="ca"><Input id="ca" value={f.area} onChange={(e) => set({ area: e.target.value })} /></Field>
        {!check && <Field label="Mẫu danh mục kiểm tra" htmlFor="cm"><Select id="cm" value={f.templateId} options={[{ value: '', label: 'Không dùng mẫu' }, ...(templates?.items ?? []).map((t) => ({ value: t.id, label: t.name }))]} onChange={(v) => set({ templateId: v })} /></Field>}
      </div>
      <Field label="Phạm vi, nội dung kiểm tra" htmlFor="csc"><Textarea id="csc" rows={4} value={f.scope} placeholder="Mỗi nội dung một dòng" onChange={(e) => set({ scope: e.target.value })} /></Field>
      <Field label="Rủi ro trọng tâm" htmlFor="crk"><MultiSelect id="crk" value={f.riskIds} options={(risks?.items ?? []).map((r) => ({ value: r.id, label: r.score ? `${r.title} (${r.score} điểm)` : r.title }))} onChange={(v) => set({ riskIds: v })} placeholder="Chọn từ sổ rủi ro" /></Field>
      <Field label="Tài liệu yêu cầu đơn vị chuẩn bị" htmlFor="cdoc"><Textarea id="cdoc" rows={3} value={f.requestedDocs} placeholder="Mỗi tài liệu một dòng" onChange={(e) => set({ requestedDocs: e.target.value })} /></Field>
      <Field label="Ghi chú" htmlFor="cno"><Textarea id="cno" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      <div className="flex items-center justify-between gap-2"><span className="text-sm font-medium">Nội dung kế hoạch (in ra Word)</span><Button size="sm" loading={drafting} disabled={!ready} onClick={draft}><Sparkles />AI soạn kế hoạch</Button></div>
      <Textarea aria-label="Nội dung kế hoạch" rows={12} value={f.planText} placeholder="Bấm «AI soạn kế hoạch» để có bản nháp từ các ô trên, rồi sửa tại đây" onChange={(e) => set({ planText: e.target.value })} />
      {!check && <Field label="Tệp đính kèm" htmlFor="files"><PendingFiles id="files" files={files} onChange={setFiles} /></Field>}
    </RecordSheet>
  );
}
