'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, Input, MultiSelect, PageHeader, prompt, QuantityInput, RecordSheet, RowAction, Select, Sheet, Skeleton, Tabs, Textarea, toast, useData, useList, type Column, type Option, type Page, type Tone } from '@home/ui';
import { Ban, Check, FileDown, Pencil, Plus, Printer, Send, Trash2, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useSalePlace, useSaleProject } from '@/lib/sales';
import { ProcessButtons } from '@/components/process-button';
import { SaleRecordSheet } from '@/components/sale-record';
import { vnDate } from '@/lib/schedule';

type State = 'DRAFT' | 'PENDING' | 'ISSUED' | 'REJECTED' | 'CANCELLED';
interface Notice {
  id: string; code: string; projectCode: string; block: string; docNo: string; noticeOn: string | null; fromOn: string; toOn: string; payFrom: 'HANDOVER' | 'NOTICE'; payDays: number; unitIds: string[];
  note: string; issuedOn: string | null; buildingFrom?: string | null; contracts: number; units: number; amount: string; status: State; cancelReason: string;
}
interface Item { id: string; no: number; title: string; amount: string; days: number; dueOld: string; dueNew: string; paid: boolean }
interface Detail extends Notice { rows: { unitId: string; unit: string; contract: string | null; customer: string | null; items: Item[] }[]; canDecide: boolean }
const STATE: Record<State, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, ISSUED: { label: 'Đã phát hành', tone: 'success' }, REJECTED: { label: 'Từ chối', tone: 'danger' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};
const fail = (e: Error) => toast.error(e.message);

/**
 * BG-00 «Thông báo bàn giao căn hộ» / SH-02 «Thông báo bàn giao Giấy chứng nhận»: the units of a tòa with a signed HĐMB,
 * approved by the head of sales; issuing sets the due date of each contract's handover (or GCN) installment, cancelling puts it back.
 */
export function HandoverNoticesScreen({ canEdit, kind = 'HANDOVER' }: { canEdit: boolean; kind?: 'HANDOVER' | 'GCN' }) {
  const gcn = kind === 'GCN';
  const { project: home } = useSaleProject();
  const place = useSalePlace();
  const project = place.project || home;
  const [tab, setTab] = useState<State | 'all'>('all');
  const list = useList<Notice, Page<Notice> & { counts: Record<State, number> }>('/api/sale/handover-notices', { id: 'createdAt', dir: 'desc' }, { ...place.params, kind, status: tab === 'all' ? undefined : tab });
  const counts = list.data?.counts;
  const [open, setOpen] = useState<Notice | 'new' | null>(null);
  // Links from the approval centre name the notice to open.
  const [shown, setShown] = useState<string | null>(useSearchParams().get('id'));
  const run = (id: string, path: string, ok: string, body?: unknown) => api(`/api/sale/handover-notices/${id}/${path}`, { method: 'POST', body }).then(() => { toast.success(ok); list.reload(); }, fail);
  const cancel = async (n: Pick<Notice, 'id'>) => {
    const reason = await prompt('Lý do hủy thông báo', { confirmLabel: 'Hủy thông báo' });
    if (reason) api<{ restored: number }>(`/api/sale/handover-notices/${n.id}/cancel`, { method: 'POST', body: { reason } }).then((r) => { toast.success(`Đã hủy thông báo, trả lại hạn của ${r.restored} đợt thu`); list.reload(); }, fail);
  };
  const cols: Column<Notice>[] = [
    { id: 'docNo', header: 'Số thông báo', kind: 'code', value: (n) => n.docNo || n.code },
    { id: 'project', header: 'Dự án', value: (n) => place.name(n.projectCode) },
    { id: 'block', header: 'Mã tòa', value: (n) => n.block || 'Cả dự án' },
    { id: 'noticeOn', header: 'Ngày thông báo', kind: 'date', value: (n) => vnDate(n.noticeOn ?? n.issuedOn) },
    { id: 'fromOn', header: gcn ? 'Ngày bàn giao Giấy chứng nhận' : 'Ngày bàn giao', kind: 'date', value: (n) => vnDate(n.fromOn), sortable: true },
    { id: 'buildingFrom', header: 'Tòa bàn giao từ ngày', kind: 'date', value: (n) => vnDate(n.buildingFrom ?? null) },
    { id: 'payDays', header: 'Hạn nộp tiền', value: (n) => `${n.payFrom === 'NOTICE' ? 'Ngày thông báo' : gcn ? 'Ngày bàn giao GCN' : 'Ngày bàn giao'} + ${n.payDays} ngày` },
    { id: 'units', header: 'Số căn', kind: 'number', value: (n) => n.units },
    { id: 'contracts', header: 'Căn có HĐMB', kind: 'number', value: (n) => n.contracts },
    { id: 'amount', header: gcn ? 'Tiền đợt GCN' : 'Tiền đợt bàn giao', kind: 'money', value: (n) => Number(n.amount) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (n) => <Badge tone={STATE[n.status].tone}>{STATE[n.status].label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (n) => (canEdit ? (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {(n.status === 'DRAFT' || n.status === 'REJECTED') && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => run(n.id, 'submit', 'Đã trình duyệt')} />}
        {(n.status === 'DRAFT' || n.status === 'REJECTED') && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setOpen(n)} />}
        {n.status === 'ISSUED' && <RowAction label="Hủy thông báo" icon={<Ban />} danger onClick={() => cancel(n)} />}
        {(n.status === 'DRAFT' || n.status === 'REJECTED') && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => api(`/api/sale/handover-notices/${n.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); list.reload(); }, fail)} />}
      </span>
    ) : null) },
  ];
  const exportRows = () => list.all().then((rows) => downloadXlsx(gcn ? 'Thong-bao-ban-giao-GCN' : 'Thong-bao-ban-giao', ['Số thông báo', 'Dự án', 'Mã tòa', 'Ngày thông báo', 'Ngày bàn giao', 'Số ngày nộp tiền', 'Số căn', 'Căn có HĐMB', 'Trạng thái'],
    rows.map((n) => [n.docNo || n.code, place.name(n.projectCode), n.block || 'Cả dự án', vnDate(n.noticeOn ?? n.issuedOn), vnDate(n.fromOn), n.payDays, n.units, n.contracts, STATE[n.status].label])), fail);
  const title = gcn ? 'Thông báo bàn giao Giấy chứng nhận' : 'Thông báo bàn giao căn hộ';
  return (
    <>
      <PageHeader title={title} description={list.data ? `${list.data.total} thông báo` : undefined} actions={<><ProcessButtons title={title} steps={['Chọn dự án, tòa → tích các căn có HĐMB đã ký', `Điền ${gcn ? 'ngày bàn giao Giấy chứng nhận' : 'ngày bàn giao'} và số ngày nộp tiền, xem trước hạn thu mới`, 'Trình duyệt', `Duyệt là phát hành: hạn đợt thu gắn ${gcn ? 'Giấy chứng nhận' : 'bàn giao'} của các HĐMB tự cập nhật`, 'Hủy thông báo: trả lại hạn cũ']} /><Button size="sm" disabled={!list.data?.total} onClick={exportRows}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button>{canEdit && <Button size="sm" variant="primary" disabled={!project} onClick={() => setOpen('new')}><Plus />{gcn ? 'Tạo thông báo bàn giao GCN' : 'Tạo thông báo bàn giao'}</Button>}</>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'all' as const, label: 'Tất cả', count: counts ? Object.values(counts).reduce((t, c) => t + c, 0) : undefined },
        ...(Object.keys(STATE) as State[]).map((k) => ({ value: k, label: STATE[k].label, count: counts?.[k] })),
      ]} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={list.rows} rowKey={(n) => n.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange} onRowClick={(n) => setShown(n.id)}
        search={{ ...list.search, placeholder: 'Tìm số thông báo, tòa…' }} wide actions={<div className="flex flex-wrap items-center gap-2">{place.bar}</div>} emptyText={gcn ? 'Chưa có thông báo bàn giao Giấy chứng nhận nào' : 'Chưa có thông báo bàn giao nào. Bấm «Tạo thông báo bàn giao» để bắt đầu.'} />
      {shown && <NoticeDetail id={shown} gcn={gcn} canEdit={canEdit} name={place.name} onClose={() => setShown(null)} onEdit={(n) => { setShown(null); setOpen(n); }} onCancel={(n) => { setShown(null); void cancel(n); }} onChanged={list.reload} />}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <NoticeForm project={project} kind={kind} notice={open === 'new' ? null : open} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function NoticeDetail({ id, gcn, canEdit, name, onClose, onEdit, onCancel, onChanged }: { id: string; gcn: boolean; canEdit: boolean; name: (code: string) => string; onClose: () => void; onEdit: (n: Notice) => void; onCancel: (n: Notice) => void; onChanged: () => void }) {
  const { data: n, reload } = useData<Detail>(`/api/sale/handover-notices/${id}`);
  const run = (path: string, ok: string, body?: unknown) => api(`/api/sale/handover-notices/${id}/${path}`, { method: 'POST', body }).then(() => { toast.success(ok); reload(); onChanged(); }, fail);
  const reject = async () => { const note = await prompt('Lý do từ chối', { confirmLabel: 'Từ chối' }); if (note) await run('decide', 'Đã từ chối thông báo', { decision: 'REJECT', note }); };
  const items = (n?.rows ?? []).flatMap((r) => (r.items.length ? r.items.map((i) => ({ ...r, item: i })) : [{ ...r, item: null as Item | null }]));
  return (
    <SaleRecordSheet open onClose={onClose} title={n ? `Thông báo ${n.docNo || n.code}` : 'Thông báo'} description={n ? STATE[n.status].label : undefined} entity="handovernotice" id={id}
      actions={n && <>
        {canEdit && (n.status === 'DRAFT' || n.status === 'REJECTED') && <Button onClick={() => onEdit(n)}><Pencil />Sửa</Button>}
        {canEdit && (n.status === 'DRAFT' || n.status === 'REJECTED') && <Button variant="primary" onClick={() => run('submit', 'Đã trình duyệt')}><Send />Trình duyệt</Button>}
        {n.canDecide && <Button variant="primary" onClick={() => run('decide', 'Đã duyệt và phát hành', { decision: 'APPROVE' })}><Check />Duyệt và phát hành</Button>}
        {n.canDecide && <Button variant="danger" onClick={reject}><X />Từ chối</Button>}
        {canEdit && n.status === 'ISSUED' && <Button variant="danger" onClick={() => onCancel(n)}><Ban />Hủy thông báo</Button>}
      </>}>
      {!n ? <Skeleton className="h-64" /> : (
        <div className="flex flex-col gap-4">
          <div>
            {([['Mã thông báo', n.code], ['Số thông báo', n.docNo || n.code], ['Dự án', name(n.projectCode)], ['Mã tòa', n.block || 'Cả dự án'], ['Ngày thông báo', vnDate(n.noticeOn ?? n.issuedOn)],
              [gcn ? 'Ngày bàn giao Giấy chứng nhận' : 'Ngày bàn giao', vnDate(n.fromOn)], ['Đến ngày', vnDate(n.toOn)], [gcn ? 'Hạn nộp tiền tính từ' : 'Hạn nộp tiền đợt bàn giao tính từ', `${n.payFrom === 'NOTICE' ? 'Ngày thông báo' : 'Ngày bàn giao'} + ${n.payDays} ngày (đợt có ghi số ngày riêng thì theo đợt)`],
              ['Ghi chú', n.note], ...(n.cancelReason ? [['Lý do hủy', n.cancelReason]] : [])] as [string, string][]).map(([l, v]) => (
              <div key={l} className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{l}</span><span className="text-right">{v || '—'}</span></div>
            ))}
          </div>
          {/* short list: the units of one notice */}
          <DataTable
            // no export: the notice prints and exports from the list
            noExport
            rows={items} rowKey={(r) => `${r.unitId}-${r.item?.id ?? ''}`} columns={[
              { id: 'u', header: 'Mã căn', kind: 'code', value: (r) => r.unit },
              { id: 'k', header: 'Số HĐMB', value: (r) => r.contract ?? 'Chưa có HĐMB đã ký' },
              { id: 'c', header: 'Khách hàng', value: (r) => r.customer },
              { id: 'i', header: gcn ? 'Đợt thu gắn GCN' : 'Đợt thu gắn bàn giao', value: (r) => r.item?.title ?? null },
              { id: 'd', header: 'Số ngày', kind: 'number', value: (r) => r.item?.days ?? null },
              { id: 'o', header: 'Hạn cũ', kind: 'date', value: (r) => vnDate(r.item?.dueOld ?? null) },
              { id: 'n', header: 'Hạn mới', kind: 'date', cell: (r) => (r.item ? <span className={r.item.dueNew !== r.item.dueOld ? 'font-medium text-navy' : ''}>{vnDate(r.item.dueNew)}{r.item.paid ? ' · đã thu đủ' : ''}</span> : null) },
            ]} emptyText="Thông báo chưa có căn nào" />
        </div>
      )}
    </SaleRecordSheet>
  );
}

function NoticeForm({ project: first, kind, notice, onDone }: { project: string; kind: 'HANDOVER' | 'GCN'; notice: Notice | null; onDone: () => void }) {
  const { projects } = useSaleProject();
  const [project, setProject] = useState(notice?.projectCode ?? first);
  const [f, setF] = useState({ block: notice?.block ?? '', docNo: notice?.docNo ?? '', noticeOn: notice?.noticeOn ?? '', fromOn: notice?.fromOn ?? '', toOn: notice?.toOn ?? '', payFrom: notice?.payFrom ?? 'HANDOVER', payDays: String(notice?.payDays ?? 0), note: notice?.note ?? '' });
  const [unitIds, setUnits] = useState<string[]>(notice?.unitIds ?? []);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const { data: places } = useData<{ blocks: Option[] }>(project ? `/api/sale/places?project=${encodeURIComponent(project)}` : null);
  const { data: units } = useData<Option[]>(project ? `/api/sale/handover-notices/units/options?project=${encodeURIComponent(project)}&kind=${kind}${f.block ? `&block=${encodeURIComponent(f.block)}` : ''}` : null);
  // Their form ticks every unit of the tòa with a signed HĐMB; units on another live notice show it beside them.
  const options = (units ?? []).map((u) => ({ ...u, label: u.hint ? `${u.label} · đang ở ${u.hint}` : u.label }));
  const save = () => api(notice ? `/api/sale/handover-notices/${notice.id}` : '/api/sale/handover-notices', { method: notice ? 'PUT' : 'POST', body: { projectCode: project, kind, ...f, noticeOn: f.noticeOn || null, toOn: f.toOn || null, payDays: Number(f.payDays) || 0, unitIds } });
  return (
    <RecordSheet title={notice ? `Thông báo ${notice.docNo || notice.code}` : kind === 'GCN' ? 'Tạo thông báo bàn giao Giấy chứng nhận' : 'Tạo thông báo bàn giao'} canSave={!!f.fromOn && unitIds.length > 0} onSave={save} saved="Đã lưu thông báo" onDone={onDone}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mã thông báo" htmlFor="hc"><Input id="hc" disabled value={notice?.code ?? 'Tự động khi lưu'} /></Field>
        <Field label="Số thông báo" htmlFor="hd"><Input id="hd" value={f.docNo} onChange={(e) => set({ docNo: e.target.value })} /></Field>
        <Field label="Dự án" htmlFor="hp"><Select id="hp" value={project} options={projects ?? []} onChange={(v) => { setProject(v); set({ block: '' }); setUnits([]); }} /></Field>
        <Field label="Mã tòa" htmlFor="hb"><Select id="hb" value={f.block} options={[{ value: '', label: 'Cả dự án' }, ...(places?.blocks ?? [])]} onChange={(v) => { set({ block: v }); setUnits([]); }} /></Field>
        <Field label="Ngày thông báo" htmlFor="hn0"><DatePicker id="hn0" value={f.noticeOn} onChange={(v) => set({ noticeOn: v })} clearable /></Field>
        <Field label={kind === 'GCN' ? 'Ngày bàn giao Giấy chứng nhận' : 'Ngày bàn giao'} htmlFor="hf"><DatePicker id="hf" value={f.fromOn} onChange={(v) => set({ fromOn: v })} /></Field>
        <Field label="Đến ngày" htmlFor="ht"><DatePicker id="ht" value={f.toOn} onChange={(v) => set({ toOn: v })} clearable /></Field>
        <Field label={kind === 'GCN' ? 'Hạn nộp tiền tính từ' : 'Hạn nộp tiền đợt bàn giao tính từ'} htmlFor="hpf"><Select id="hpf" value={f.payFrom} options={[{ value: 'HANDOVER', label: kind === 'GCN' ? 'Ngày bàn giao Giấy chứng nhận' : 'Ngày bàn giao' }, { value: 'NOTICE', label: 'Ngày thông báo' }]} onChange={(v) => set({ payFrom: v as 'HANDOVER' | 'NOTICE' })} /></Field>
        <Field label="Số ngày được nộp tiền (mặc định)" htmlFor="hpd"><QuantityInput id="hpd" value={f.payDays} onChange={(v) => set({ payDays: v })} /></Field>
      </div>
      <Field label={kind === 'GCN' ? 'Căn hộ được bàn giao Giấy chứng nhận' : 'Căn hộ bàn giao'} htmlFor="hu">
        {!units ? <Skeleton className="h-9" /> : <MultiSelect id="hu" value={unitIds} options={options} onChange={setUnits} placeholder="Tích các căn có HĐMB đã ký" />}
      </Field>
      {units && units.length > 0 && <Button size="sm" onClick={() => setUnits(units.filter((u) => !u.hint).map((u) => u.value))}>Chọn cả {units.filter((u) => !u.hint).length} căn có HĐMB</Button>}
      <Field label="Ghi chú" htmlFor="hn"><Textarea id="hn" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
    </RecordSheet>
  );
}
