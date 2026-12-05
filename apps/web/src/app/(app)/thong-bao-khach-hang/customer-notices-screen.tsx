'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, formatDateTime, Input, MultiSelect, PageHeader, prompt, RowAction, Select, Skeleton, Tabs, Textarea, toast, useData, type Column, type Tone } from '@home/ui';
import { Check, Eye, FileDown, ListChecks, Pencil, Plus, Printer, Send, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSalePlace } from '@/lib/sales';
import { ProcessButtons } from '@/components/process-button';
import { SaleRecordSheet } from '@/components/sale-record';
import { projectUnits } from '../dieu-kien-mo-ban/notices-screen';

interface Notice { id: string; code: string; title: string; kind: string; audience: string; channel: string; projectCode: string | null; block: string; content: string; status: Status; recipients: number; listedAt: string | null; canDecide: boolean; unitIds: string[]; fillOn: string | null; toOn: string | null; place: string; payDays: number }
type Status = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'LISTED';
interface Person { contract: string; unit: string; name: string; phone: string; email: string; message: string }
const KIND: Record<string, string> = { SIGN: 'Ký hợp đồng', PAYMENT: 'Thu tiền', HANDOVER: 'Bàn giao', PAPERS: 'Bổ sung hồ sơ', TITLE: 'Cấp sổ', OTHER: 'Khác' };
const AUDIENCE: Record<string, string> = { PROJECT: 'Theo dự án / tòa', OVERDUE: 'Khách có nợ quá hạn', DUE7: 'Khách có kỳ đến hạn trong 7 ngày', TO_SIGN: 'Hợp đồng chờ ký', HANDOVER_READY: 'Căn đủ điều kiện bàn giao', UNITS: 'Chọn từng căn' };
const CHANNEL: Record<string, string> = { ZNS: 'Zalo ZNS — gửi theo SĐT', SMS: 'SMS — lập danh sách', EMAIL: 'Email — lập danh sách', LETTER: 'Thư giấy — lập danh sách để in' };
const STATUS: Record<Status, { label: string; tone: Tone }> = { DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'info' }, REJECTED: { label: 'Từ chối', tone: 'danger' }, LISTED: { label: 'Đã lập danh sách', tone: 'success' } };
const opts = (m: Record<string, string>) => Object.entries(m).map(([value, label]) => ({ value, label }));
const fail = (e: Error) => toast.error(e.message);

/** Their «Thông báo khách hàng»: notices to a group of buyers, approved, then listed for the channel. */
export function CustomerNoticesScreen() {
  const place = useSalePlace();
  const projects = place.projects;
  const { data, reload } = useData<{ items: Notice[]; canEdit: boolean }>(`/api/sale/customer-notices${place.project ? `?project=${place.project}` : ''}`);
  const [tab, setTab] = useState<Status | 'all'>('all');
  const [editing, setEditing] = useState<Notice | 'new' | null>(null);
  const [viewing, setViewing] = useState<Notice | null>(null);
  const run = (path: string, ok: string, body?: unknown) => api(`/api/sale/customer-notices/${path}`, { method: 'POST', body }).then(() => { toast.success(ok); reload(); }, fail);
  const items = data?.items ?? [];
  // A notice to a whole project reaches every block of it.
  const rows = items.filter((n) => (tab === 'all' || n.status === tab) && (!place.block || !n.block || n.block === place.block));
  const cols: Column<Notice>[] = [
    { id: 'title', header: 'Tiêu đề', cell: (n) => <div><div className="font-medium text-navy">{n.title}</div><div className="text-xs text-muted">{n.code}</div></div> },
    { id: 'kind', header: 'Loại thông báo', value: (n) => KIND[n.kind] },
    { id: 'aud', header: 'Nhóm khách hàng', value: (n) => [AUDIENCE[n.audience], n.projectCode && place.name(n.projectCode), n.block && `Tòa ${n.block}`].filter(Boolean).join(' · ') },
    { id: 'ch', header: 'Kênh gửi', value: (n) => CHANNEL[n.channel] },
    { id: 'n', header: 'Khách nhận', kind: 'number', value: (n) => (n.listedAt ? n.recipients : null) },
    { id: 'at', header: 'Thời điểm gửi', kind: 'date', value: (n) => (n.listedAt ? formatDateTime(n.listedAt) : null) },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (n) => <Badge tone={STATUS[n.status].tone}>{STATUS[n.status].label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (n) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label="Xem trước người nhận" icon={<Eye />} onClick={() => setViewing(n)} />
        {data?.canEdit && (n.status === 'DRAFT' || n.status === 'REJECTED') && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(n)} />}
        {data?.canEdit && (n.status === 'DRAFT' || n.status === 'REJECTED') && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => run(`${n.id}/submit`, 'Đã trình duyệt')} />}
        {n.canDecide && <RowAction label="Duyệt" icon={<Check />} onClick={() => run(`${n.id}/decide`, 'Đã duyệt', { decision: 'APPROVE' })} />}
        {n.canDecide && <RowAction label="Từ chối" icon={<X />} danger onClick={async () => { const note = await prompt('Lý do từ chối'); if (note) await run(`${n.id}/decide`, 'Đã từ chối', { decision: 'REJECT', note }); }} />}
        {data?.canEdit && (n.status === 'APPROVED' || n.status === 'LISTED') && <RowAction label="Lập danh sách gửi" icon={<ListChecks />} onClick={() => api<Person[]>(`/api/sale/customer-notices/${n.id}/list`, { method: 'POST' }).then((p) => { downloadXlsx(`Danh-sach-${n.code}`, ['Hợp đồng', 'Mã căn', 'Khách hàng', 'Điện thoại', 'Email'], p.map((x) => [x.contract, x.unit, x.name, x.phone, x.email])); toast.success(`Đã lập danh sách ${p.length} khách`); reload(); }, fail)} />}
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Thông báo khách hàng" actions={<div className="flex flex-wrap gap-2">
        <ProcessButtons title="Thông báo khách hàng" steps={['Soạn thông báo: loại, nhóm khách hàng, kênh gửi, nội dung', 'Xem trước người nhận', 'Trình Trưởng phòng duyệt', 'Lập danh sách gửi theo kênh (Zalo ZNS, SMS, email, thư giấy)']} />
        <Button size="sm" disabled={!rows.length} onClick={() => downloadXlsx('Thong-bao-khach-hang', ['Mã', 'Tiêu đề', 'Loại', 'Nhóm khách hàng', 'Kênh', 'Số khách nhận', 'Trạng thái'], rows.map((n) => [n.code, n.title, KIND[n.kind], AUDIENCE[n.audience], CHANNEL[n.channel], n.recipients, STATUS[n.status].label]))}><FileDown />Xuất file</Button>
        <Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button>
        {data?.canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Tạo thông báo</Button>}
      </div>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'all' as const, label: 'Tất cả', count: items.length }, ...(Object.keys(STATUS) as Status[]).filter((s) => items.some((n) => n.status === s)).map((s) => ({ value: s, label: STATUS[s].label, count: items.filter((n) => n.status === s).length }))]} />
      {/* short list: a handful of notices a month. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data ? rows : undefined} rowKey={(n) => n.id} loading={!data} wide onRowClick={setViewing}
        actions={<div className="flex flex-wrap items-center gap-2">{place.bar}</div>} emptyText="Chưa có thông báo nào. Bấm «Tạo thông báo» để bắt đầu." />
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <NoticeForm notice={editing === 'new' ? null : editing} projects={projects ?? []} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
      {viewing && (
        <SaleRecordSheet open onClose={() => setViewing(null)} title={`${viewing.code} · ${viewing.title}`} description={STATUS[viewing.status].label} entity="customernotice" id={viewing.id} ownerType="salecustomernotice" canAttach={!!data?.canEdit}
          actions={<>
            {data?.canEdit && (viewing.status === 'DRAFT' || viewing.status === 'REJECTED') && <Button size="sm" onClick={() => { setEditing(viewing); setViewing(null); }}><Pencil />Sửa</Button>}
            {data?.canEdit && (viewing.status === 'DRAFT' || viewing.status === 'REJECTED') && <Button size="sm" variant="primary" onClick={() => run(`${viewing.id}/submit`, 'Đã trình duyệt').then(() => setViewing(null))}><Send />Trình duyệt</Button>}
            {viewing.canDecide && <Button size="sm" variant="primary" onClick={() => run(`${viewing.id}/decide`, 'Đã duyệt', { decision: 'APPROVE' }).then(() => setViewing(null))}><Check />Duyệt</Button>}
          </>}>
          <div className="mb-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
            {([['Loại thông báo', KIND[viewing.kind]], ['Kênh gửi', CHANNEL[viewing.channel]], ['Nhóm khách hàng', AUDIENCE[viewing.audience]], ['Dự án / tòa', [viewing.projectCode && place.name(viewing.projectCode), viewing.block && `Tòa ${viewing.block}`].filter(Boolean).join(' · ')],
              ['Ngày điền vào mẫu', viewing.fillOn ? viewing.fillOn.split('-').reverse().join('/') : ''], ['Đến ngày', viewing.toOn ? viewing.toOn.split('-').reverse().join('/') : ''], ['Địa điểm', viewing.place], ['Số ngày hạn thanh toán', String(viewing.payDays)],
              ['Khách nhận', viewing.listedAt ? String(viewing.recipients) : ''], ['Thời điểm gửi', viewing.listedAt ? formatDateTime(viewing.listedAt) : '']] as const).map(([k, v]) => <div key={k}><span className="text-muted">{k}: </span>{v || '—'}</div>)}
          </div>
          {viewing.content && <p className="mb-3 whitespace-pre-wrap rounded-md bg-surface-2 px-3 py-2 text-sm">{viewing.content}</p>}
          <Recipients notice={viewing} />
        </SaleRecordSheet>
      )}
    </>
  );
}

/** «Kết quả gửi / danh sách»: who the group picks today and the text each one gets. */
function Recipients({ notice }: { notice: Notice }) {
  const { data } = useData<Person[]>(`/api/sale/customer-notices/${notice.id}/recipients`);
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-navy">Người nhận{data ? ` (${data.length} khách)` : ''}</h3>
      {!data ? <Skeleton className="h-64" /> : (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={[
          { id: 'u', header: 'Mã căn', kind: 'code', value: (p) => p.unit },
          { id: 'n', header: 'Khách hàng', value: (p) => p.name },
          { id: 'p', header: 'Điện thoại', value: (p) => p.phone || null },
          { id: 'c', header: 'Hợp đồng', value: (p) => p.contract },
          { id: 'm', header: 'Nội dung gửi', value: (p) => p.message || null },
        ]} rows={data} rowKey={(p) => `${p.contract}|${p.unit}`} paging="local" emptyText="Nhóm này hôm nay không có khách nào" />
      )}
    </div>
  );
}

function NoticeForm({ notice, projects, onDone }: { notice: Notice | null; projects: { value: string; label: string }[]; onDone: () => void }) {
  const [f, setF] = useState({ title: notice?.title ?? '', kind: notice?.kind ?? 'PAYMENT', audience: notice?.audience ?? 'OVERDUE', channel: notice?.channel ?? 'ZNS', projectCode: notice?.projectCode ?? '', block: notice?.block ?? '', content: notice?.content ?? '',
    unitIds: notice?.unitIds ?? [], fillOn: notice?.fillOn ?? '', toOn: notice?.toOn ?? '', place: notice?.place ?? '', payDays: String(notice?.payDays ?? 10) });
  const [units, setUnits] = useState<Awaited<ReturnType<typeof projectUnits>>>([]);
  useEffect(() => { if (f.audience === 'UNITS' && f.projectCode) projectUnits(f.projectCode).then(setUnits, fail); }, [f.audience, f.projectCode]);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = async () => {
    setBusy(true);
    try { await api(notice ? `/api/sale/customer-notices/${notice.id}` : '/api/sale/customer-notices', { method: notice ? 'PUT' : 'POST', body: { ...f, projectCode: f.projectCode || null, fillOn: f.fillOn || null, toOn: f.toOn || null, payDays: Number(f.payDays) || 0 } }); toast.success('Đã lưu thông báo'); onDone(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={notice ? `Sửa ${notice.code}` : 'Tạo thông báo khách hàng'} size="lg" footer={<Button variant="primary" disabled={busy || f.title.trim().length < 3} onClick={save}>Lưu nháp</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Tiêu đề" htmlFor="nt"><Input id="nt" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
        <Field label="Loại thông báo" htmlFor="nk"><Select id="nk" value={f.kind} options={opts(KIND)} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Kênh gửi" htmlFor="nc"><Select id="nc" value={f.channel} options={opts(CHANNEL)} onChange={(v) => set({ channel: v })} /></Field>
        <Field label="Nhóm khách hàng" htmlFor="na"><Select id="na" value={f.audience} options={opts(AUDIENCE)} onChange={(v) => set({ audience: v })} /></Field>
        <Field label="Dự án" htmlFor="np"><Select id="np" value={f.projectCode} options={[{ value: '', label: 'Tất cả dự án' }, ...projects]} onChange={(v) => set({ projectCode: v })} /></Field>
        <Field label="Tòa" htmlFor="nb"><Input id="nb" value={f.block} onChange={(e) => set({ block: e.target.value })} /></Field>
        {f.audience === 'UNITS' && <div className="sm:col-span-2"><Field label="Căn nhận" htmlFor="nu">{!f.projectCode ? <Input id="nu" disabled value="Chọn dự án trước" /> : <MultiSelect id="nu" value={f.unitIds} options={units.map((u) => ({ value: u.id, label: `Căn ${u.code}`, hint: u.block }))} onChange={(v) => set({ unitIds: v })} placeholder="Chọn căn" />}</Field></div>}
        <Field label="Ngày điền vào mẫu" htmlFor="nf"><DatePicker id="nf" value={f.fillOn} clearable onChange={(v) => set({ fillOn: v })} /></Field>
        <Field label="Đến ngày" htmlFor="nto"><DatePicker id="nto" value={f.toOn} clearable onChange={(v) => set({ toOn: v })} /></Field>
        <Field label="Địa điểm" htmlFor="npl"><Input id="npl" value={f.place} onChange={(e) => set({ place: e.target.value })} /></Field>
        <Field label="Số ngày hạn thanh toán" htmlFor="npd"><Input id="npd" inputMode="numeric" value={f.payDays} onChange={(e) => set({ payDays: e.target.value.replace(/\D/g, '') })} /></Field>
        <div className="sm:col-span-2"><Field label="Mẫu nội dung" htmlFor="nn"><Textarea id="nn" rows={5} value={f.content} placeholder="Kính gửi {ten_kh}, căn {ma_can} còn nợ {cong_no}…" onChange={(e) => set({ content: e.target.value })} /></Field></div>
      </div>
    </DialogContent>
  );
}
