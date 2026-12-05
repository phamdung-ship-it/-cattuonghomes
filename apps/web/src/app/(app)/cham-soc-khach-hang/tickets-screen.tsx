'use client';

import { api, Badge, Button, DataTable, DateTimePicker, Dialog, DialogContent, Field, formatDateTime, Input, PageHeader, RecordSheet, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, toast, useData, useList, downloadXlsx, type Column, type Option, type Page } from '@home/ui';
import { AlertTriangle, BarChart3, CheckCircle2, ClipboardCheck, FileDown, Hand, Inbox, Pencil, PhoneMissed, Plus, Printer, RotateCcw, TrendingUp } from 'lucide-react';
import { useSaleProject } from '@/lib/sales';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { loadCustomers, TICKET_CATEGORY, TICKET_CATEGORY_OPTIONS, TICKET_CHANNEL, TICKET_CHANNEL_OPTIONS, TICKET_DEPARTMENT, TICKET_DEPARTMENT_OPTIONS, TICKET_KIND, TICKET_KIND_OPTIONS, TICKET_PLAN, TICKET_STATUS } from '@/lib/sale';
import { ProcessButtons } from '@/components/process-button';
import { SaleRecordTabs } from '@/components/sale-record';

interface Ticket {
  id: string; code: string; customerId: string; contractId: string | null; kind: string; category: string; channel: string; title: string; body: string; status: string;
  assignedSeat: string | null; respondBy: string; resolveBy: string; answer: string; answeredAt: string | null; escalatedAt: string | null; closedAt: string | null;
  rating: number | null; ratingNote: string; createdAt: string; assignee: string | null; respondLate: boolean; resolveLate: boolean; canAnswer: boolean;
  projectCode: string | null; urgent: boolean; priority: string; receivedAt: string | null; sla: string; attempts: { at: string; note: string }[]; cause: string;
  department: string; plan: string; planStatus: string; planNote: string; canReviewPlan: boolean;
  customer: { code: string; name: string; phone: string }; contract: { code: string; contractNo: string | null; unit?: { code: string } } | null;
}
type TicketPage = Page<Ticket> & { kpi: { open: number; late: number; rating: number | null; rated: number }; counts: Record<string, number>; canEdit: boolean };
const SEAT: Record<string, string> = {
  'HOME-FIN-02': 'Kế toán', 'HOME-PMO-03': 'Kỹ thuật', 'HOME-ADM-02': 'Pháp chế', 'HOME-SAL-02': 'Kinh doanh', 'HOME-SAL-01': 'Trưởng phòng Kinh doanh',
  'HOME-BKD-01': 'Giám đốc Ban', 'HOME-BKD-03': 'Quản lý cho thuê', 'HOME-BKD-04': 'Kế toán Ban', 'HOME-BKD-06': 'Chăm sóc khách hàng', 'HOME-BKD-07': 'Chuyên viên sổ đỏ',
};
interface Report { total: number; byCategory: { category: string; count: number }[]; answeredInTime: number | null; resolvedInTime: number | null; open: number; rating: number | null; causes: { cause: string; count: number }[] }
const PRIORITY: Record<string, { label: string; tone: 'danger' | 'warning' | 'neutral' }> = { URGENT: { label: 'Khẩn', tone: 'danger' }, HIGH: { label: 'Cao', tone: 'warning' }, NORMAL: { label: 'Thường', tone: 'neutral' } };
const PRIORITY_OPTIONS: Option[] = [{ value: 'NORMAL', label: 'Thường (phản hồi trong 72 giờ)' }, { value: 'HIGH', label: 'Cao (48 giờ)' }, { value: 'URGENT', label: 'Khẩn (24 giờ): an toàn, tài chính lớn, nguy cơ khiếu kiện' }];
/** The picker works in Vietnam time without a zone; the API takes an instant. */
const local = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 16).replace(' ', 'T') : '');
const instant = (v: string) => (v ? `${v}:00+07:00` : null);
const RATINGS: Option[] = [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} / 5` }));

/** SL-08 «Yêu cầu, khiếu nại»: tickets routed by matter, timed against the QT-KD-04 SLA. */
export function TicketsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const list = useList<Ticket, TicketPage>('/api/sale/tickets', { id: 'createdAt', dir: 'desc' });
  const [open, setOpen] = useState<string | 'new' | null>(params.get('id'));
  const close = () => { setOpen(null); if (params.get('id')) router.replace('/cham-soc-khach-hang'); list.reload(); };
  const late = list.filter('late');
  const status = list.filter('status');
  const kpi = list.data?.kpi;
  const canEdit = !!list.data?.canEdit;
  const [acting, setActing] = useState<{ t: Ticket; mode: 'edit' | 'close' } | null>(null);
  const stopActing = () => { setActing(null); list.reload(); };
  const escalate = (t: Ticket) => api(`/api/sale/tickets/${t.id}/escalate`, { method: 'POST' }).then(() => { toast.success('Đã báo cấp trên'); list.reload(); }, (e: Error) => toast.error(e.message));
  const [report, setReport] = useState(false);

  const act = (t: Ticket, path: string, ok: string) => api(`/api/sale/tickets/${t.id}/${path}`, { method: 'POST' }).then(() => { toast.success(ok); list.reload(); }, (e: Error) => toast.error(e.message));
  const columns: Column<Ticket>[] = [
    { id: 'code', header: 'Mã phiếu', kind: 'code', sortable: true, value: (t) => t.code },
    { id: 'customer', header: 'Khách hàng', cell: (t) => <div><div>{t.customer.name}</div><div className="text-xs text-muted">{t.customer.phone}</div></div> },
    { id: 'unit', header: 'Mã căn', optional: true, value: (t) => t.contract?.unit?.code ?? null },
    { id: 'kind', header: 'Loại', cell: (t) => <div><div>{TICKET_KIND[t.kind]}</div><div className="truncate text-xs text-muted">{t.title}</div></div> },
    { id: 'priority', header: 'Mức ưu tiên', kind: 'status', cell: (t) => <Badge tone={PRIORITY[t.priority]?.tone ?? 'neutral'}>{PRIORITY[t.priority]?.label ?? t.priority}</Badge> },
    { id: 'department', header: 'Bộ phận phụ trách', value: (t) => TICKET_DEPARTMENT[t.department] },
    { id: 'channel', header: 'Kênh', optional: true, value: (t) => TICKET_CHANNEL[t.channel] },
    { id: 'seat', header: 'Người xử lý', cell: (t) => <div><div>{t.assignee ?? ''}</div><div className="text-xs text-muted">{t.assignedSeat ? SEAT[t.assignedSeat] : ''}</div></div> },
    { id: 'respondBy', header: 'Hạn phản hồi', kind: 'date', sortable: true, value: (t) => formatDateTime(t.respondBy) },
    { id: 'sla', header: 'SLA', kind: 'status', cell: (t) => <Badge tone={t.sla.startsWith('Quá hạn') ? 'danger' : t.sla.startsWith('Còn') ? 'warning' : t.sla === 'Đã phản hồi' ? 'success' : 'neutral'}>{t.sla}</Badge> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (t) => (t.planStatus === 'PENDING' ? <Badge tone="warning">{TICKET_PLAN.PENDING}</Badge> : <Badge>{TICKET_STATUS[t.status]}{t.rating ? ` · ${t.rating}/5` : ''}</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (t) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {t.status === 'OPEN' && t.canAnswer && <RowAction label="Nhận xử lý" icon={<Hand />} onClick={() => act(t, 'start', 'Đã nhận xử lý')} />}
        {t.canReviewPlan && <RowAction label="Duyệt phương án" icon={<ClipboardCheck />} onClick={() => setOpen(t.id)} />}
        {canEdit && t.status !== 'CLOSED' && t.answer && <RowAction label="Khách xác nhận – đóng phiếu" icon={<CheckCircle2 />} onClick={() => setActing({ t, mode: 'close' })} />}
        {canEdit && t.status !== 'CLOSED' && t.status !== 'ESCALATED' && <RowAction label="Khách không đồng ý: báo cấp trên" icon={<AlertTriangle />} onClick={() => escalate(t)} />}
        {canEdit && (t.status === 'ANSWERED' || t.status === 'CLOSED') && <RowAction label="Mở lại" icon={<RotateCcw />} onClick={() => act(t, 'reopen', 'Đã mở lại phiếu')} />}
        {canEdit && t.status !== 'CLOSED' && <RowAction label="Sửa phiếu" icon={<Pencil />} onClick={() => setActing({ t, mode: 'edit' })} />}
      </span>
    ) },
  ];
  const counts = list.data?.counts ?? {};
  const exportRows = () => list.all().then((rows) => downloadXlsx('Phan-anh-khieu-nai', ['Mã phiếu', 'Khách hàng', 'Điện thoại', 'Mã căn', 'Loại', 'Nội dung', 'Mức ưu tiên', 'Người xử lý', 'Hạn phản hồi', 'Trạng thái', 'Mức độ hài lòng'],
    rows.map((t) => [t.code, t.customer.name, t.customer.phone, t.contract?.unit?.code ?? '', TICKET_KIND[t.kind], t.title, PRIORITY[t.priority]?.label ?? '', t.assignee ?? (t.assignedSeat ? SEAT[t.assignedSeat] : ''), formatDateTime(t.respondBy), TICKET_STATUS[t.status], t.rating ?? ''])), (e: Error) => toast.error(e.message));

  return (
    <>
      <PageHeader title="Phản ánh – khiếu nại – bảo hành" actions={<div className="flex gap-2"><ProcessButtons title="Phản ánh – khiếu nại – bảo hành" steps={['Tiếp nhận phản ánh, khiếu nại, yêu cầu bảo hành: khách, căn, kênh, nội dung, mức ưu tiên', 'Giao người xử lý và hạn phản hồi theo SLA', 'Nhận xử lý, lập phương án', 'Ghi nhận đã phản hồi khách', 'Khách xác nhận, chấm mức hài lòng và đóng phiếu; chưa đạt thì mở lại']} /><Button size="sm" disabled={!list.data?.total} onClick={exportRows}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button>{canEdit && <Button size="sm" onClick={() => setReport(true)}><BarChart3 />Báo cáo tháng</Button>}{canEdit && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Tiếp nhận phiếu</Button>}</div>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Đang mở" value={kpi ? String(kpi.open) : undefined} icon={Inbox} tone="info" onClick={() => { late.onChange([]); status.onChange(['OPEN', 'IN_PROGRESS', 'ANSWERED', 'ESCALATED']); }} />
        <StatCard label="Quá hạn" value={kpi ? String(kpi.late) : undefined} icon={AlertTriangle} tone={kpi?.late ? 'danger' : 'success'} onClick={() => late.onChange(late.value.length ? [] : ['true'])} active={!!late.value.length} />
        <StatCard label="Hài lòng trung bình" value={kpi ? (kpi.rating ? `${kpi.rating.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} / 5` : '—') : undefined} hint={kpi ? `${kpi.rated} phiếu đã chấm` : undefined} icon={TrendingUp} tone="neutral" />
      </div>
      <Tabs className="mb-3" value={status.value.length === 1 ? status.value[0]! : 'all'} onChange={(v) => status.onChange(v === 'all' ? [] : [v])} tabs={[
        { value: 'all', label: 'Tất cả', count: Object.values(counts).reduce((t, n) => t + n, 0) },
        ...Object.entries(TICKET_STATUS).map(([value, label]) => ({ value, label, count: counts[value] ?? 0 })),
      ]} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={list.rows}
        rowKey={(t) => t.id}
        loading={list.loading}
        onRowClick={(t) => setOpen(t.id)}
        search={{ ...list.search, placeholder: 'Tìm mã, nội dung, khách hàng…' }}
        filters={[
          { id: 'kind', label: 'Loại', options: TICKET_KIND_OPTIONS, ...list.filter('kind') },
          { id: 'category', label: 'Nhóm việc', options: TICKET_CATEGORY_OPTIONS, ...list.filter('category') },
          { id: 'late', label: 'Hạn', options: [{ value: 'true', label: 'Quá hạn' }], ...late },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có phiếu nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && close()}>
        {open === 'new' ? <TicketForm ticket={null} onDone={close} /> : open && <TicketSheet id={open} canEdit={canEdit} onDone={close} />}
      </Sheet>
      <Sheet open={report} onOpenChange={setReport}>{report && <ReportSheet />}</Sheet>
      <Sheet open={!!acting} onOpenChange={(v) => !v && stopActing()}>
        {acting && (acting.mode === 'edit' ? <TicketForm ticket={acting.t} onDone={stopActing} /> : <CloseForm ticket={acting.t} onDone={stopActing} />)}
      </Sheet>
    </>
  );
}

function TicketSheet({ id, canEdit, onDone }: { id: string; canEdit: boolean; onDone: () => void }) {
  const { data: t } = useData<Ticket>(`/api/sale/tickets/${id}`);
  const [mode, setMode] = useState<'view' | 'edit' | 'close'>('view');
  const [answer, setAnswer] = useState('');
  const [cause, setCause] = useState('');
  const [trying, setTrying] = useState(false);
  const [planning, setPlanning] = useState<'propose' | 'review' | null>(null);
  useEffect(() => { if (t) { setAnswer(t.answer); setCause(t.cause); } }, [t]);
  if (!t) return <RecordSheet title="Phiếu yêu cầu" onDone={onDone}><Skeleton className="h-96" /></RecordSheet>;
  if (mode === 'edit') return <TicketForm ticket={t} onDone={onDone} />;
  if (mode === 'close') return <CloseForm ticket={t} onDone={onDone} />;
  const closed = t.status === 'CLOSED';

  async function step(path: 'start' | 'reopen', ok: string) {
    try { await api(`/api/sale/tickets/${t!.id}/${path}`, { method: 'POST' }); toast.success(ok); onDone(); } catch (e) { toast.error((e as Error).message); }
  }

  async function escalate() {
    try { await api(`/api/sale/tickets/${t!.id}/escalate`, { method: 'POST' }); toast.success('Đã báo cấp trên'); onDone(); } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <RecordSheet
      title={`${t.code} · ${t.title}`}
      description={`${t.customer.code} · ${t.customer.name} · ${t.customer.phone}`}
      size="lg"
      readOnly={closed || !t.canAnswer}
      canSave={answer.trim().length >= 2 && (answer !== t.answer || cause !== t.cause)}
      onSave={() => api(`/api/sale/tickets/${t.id}/answer`, { method: 'POST', body: { answer, cause } })}
      saved="Đã lưu câu trả lời"
      actions={(canEdit || t.canAnswer || t.canReviewPlan) && (
        <>
          {t.status === 'OPEN' && t.canAnswer && <Button variant="primary" onClick={() => step('start', 'Đã nhận xử lý')}><Hand />Nhận xử lý</Button>}
          {canEdit && (t.status === 'ANSWERED' || closed) && <Button onClick={() => step('reopen', 'Đã mở lại phiếu')}><RotateCcw />Mở lại</Button>}
          {!closed && t.canAnswer && t.planStatus !== 'PENDING' && <Button onClick={() => setPlanning('propose')}><ClipboardCheck />{t.plan ? 'Sửa phương án' : 'Lập phương án xử lý'}</Button>}
          {t.canReviewPlan && <Button variant="primary" onClick={() => setPlanning('review')}><ClipboardCheck />Duyệt phương án</Button>}
          <Dialog open={!!planning} onOpenChange={(v) => !v && setPlanning(null)}>{planning && <PlanForm ticket={t} mode={planning} onDone={() => { setPlanning(null); onDone(); }} />}</Dialog>
          {canEdit && <>
          <Button onClick={() => setMode('edit')}><Pencil />Sửa phiếu</Button>
          {t.status !== 'ESCALATED' && <Button onClick={escalate}><AlertTriangle />Khách không đồng ý: báo cấp trên</Button>}
          {!closed && <Button onClick={() => setTrying(true)}><PhoneMissed />Gọi khách không được</Button>}
          {(t.answer || t.attempts.length > 0) && <Button onClick={() => setMode('close')}><CheckCircle2 />Đóng phiếu</Button>}
          <Dialog open={trying} onOpenChange={setTrying}>{trying && <AttemptForm ticket={t} onDone={() => { setTrying(false); onDone(); }} />}</Dialog>
          </>}
        </>
      )}
      onDone={onDone}
    >
      <SaleRecordTabs entity="ticket" id={t.id} ownerType="saleticket" canAttach={canEdit}>
      <div className="flex flex-col gap-4">
      <div className="grid gap-3 text-sm sm:grid-cols-2">
        <div><div className="text-xs text-muted">Loại, nhóm việc</div>{TICKET_KIND[t.kind]} · {TICKET_CATEGORY[t.category]}</div>
        <div><div className="text-xs text-muted">Bộ phận phụ trách</div>{TICKET_DEPARTMENT[t.department]} · {t.assignedSeat ? SEAT[t.assignedSeat] : '—'}{t.assignee ? ` · ${t.assignee}` : ''}</div>
        <div><div className="text-xs text-muted">Ngày tiếp nhận · Kênh</div>{formatDateTime(t.receivedAt ?? t.createdAt)} · {TICKET_CHANNEL[t.channel]}</div>
        <div><div className="text-xs text-muted">Mức ưu tiên · SLA</div>{PRIORITY[t.priority]?.label} · {t.sla}</div>
        <div><div className="text-xs text-muted">Hạn phản hồi</div><span className={t.respondLate ? 'font-medium text-danger' : ''}>{formatDateTime(t.respondBy)}</span></div>
        <div><div className="text-xs text-muted">Hạn giải quyết</div><span className={t.resolveLate ? 'font-medium text-danger' : ''}>{formatDateTime(t.resolveBy)}</span></div>
        {t.contract && <div><div className="text-xs text-muted">Hợp đồng</div>{t.contract.contractNo ?? t.contract.code}</div>}
        <div><div className="text-xs text-muted">Trạng thái</div>{TICKET_STATUS[t.status]}{t.rating ? ` · hài lòng ${t.rating}/5` : ''}</div>
      </div>
      {t.body && <p className="whitespace-pre-line rounded-md bg-surface-2 px-3 py-2 text-sm">{t.body}</p>}
      {t.plan && (
        <div className="text-sm">
          <div className="flex items-center gap-2 text-xs text-muted">Phương án xử lý {t.planStatus && <Badge tone={t.planStatus === 'APPROVED' ? 'success' : t.planStatus === 'RETURNED' ? 'danger' : 'warning'}>{TICKET_PLAN[t.planStatus]}</Badge>}</div>
          <p className="whitespace-pre-line">{t.plan}</p>
          {t.planNote && <p className="text-muted">Ý kiến trưởng bộ phận: {t.planNote}</p>}
        </div>
      )}
      <Field label="Kết quả phản hồi khách" htmlFor="ta"><Textarea id="ta" rows={6} value={answer} disabled={closed || !t.canAnswer} onChange={(e) => setAnswer(e.target.value)} /></Field>
      <Field label="Nguyên nhân (để tổng hợp hằng tháng)" htmlFor="tcs"><Input id="tcs" value={cause} disabled={closed || !t.canAnswer} placeholder="Sai lịch thanh toán, thấm dột…" onChange={(e) => setCause(e.target.value)} /></Field>
      {t.attempts.length > 0 && <p className="text-sm text-muted">Gọi không được {t.attempts.length} lần: {t.attempts.map((a) => `${formatDateTime(a.at)} ${a.note}`).join('; ')}</p>}
      {t.ratingNote && <p className="text-sm text-muted">{t.ratingNote}</p>}
      </div>
      </SaleRecordTabs>
    </RecordSheet>
  );
}

function TicketForm({ ticket, onDone }: { ticket: Ticket | null; onDone: () => void }) {
  const [f, setF] = useState({
    customerId: ticket?.customerId ?? '', customer: ticket ? `${ticket.customer.code} · ${ticket.customer.name} · ${ticket.customer.phone}` : '', contractId: ticket?.contractId ?? '',
    kind: ticket?.kind ?? 'REQUEST', category: ticket?.category ?? 'OTHER', channel: ticket?.channel ?? 'HOTLINE', title: ticket?.title ?? '', body: ticket?.body ?? '',
    priority: ticket?.priority ?? 'NORMAL', projectCode: ticket?.projectCode ?? '', department: ticket?.department ?? 'CSKH',
    receivedAt: local(ticket?.receivedAt ?? ticket?.createdAt ?? new Date().toISOString()), respondBy: '',
  });
  const { projects } = useSaleProject();
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const { data: contracts } = useData<Option[]>(f.customerId ? `/api/sale/tickets/contracts?customerId=${f.customerId}` : null);
  const body = { customerId: f.customerId, contractId: f.contractId || null, kind: f.kind, category: f.category, channel: f.channel, title: f.title, body: f.body, priority: f.priority, receivedAt: instant(f.receivedAt), respondBy: instant(f.respondBy), projectCode: f.projectCode || null, department: f.department };
  return (
    <RecordSheet
      title={ticket ? `Sửa ${ticket.code}` : 'Tiếp nhận phiếu'}
      size="lg"
      canSave={!!f.customerId && f.title.trim().length >= 2}
      onSave={() => (ticket ? api(`/api/sale/tickets/${ticket.id}`, { method: 'PATCH', body }) : api('/api/sale/tickets', { method: 'POST', body }))}
      saved={ticket ? 'Đã lưu phiếu' : 'Đã tiếp nhận phiếu'}
      onDelete={ticket && ticket.status === 'OPEN' && !ticket.answeredAt ? () => api(`/api/sale/tickets/${ticket.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={ticket ? `Xoá phiếu ${ticket.code}?` : undefined}
      onDone={onDone}
    >
      <Field label="Khách hàng" htmlFor="tc"><SearchSelect id="tc" value={f.customerId} label={f.customer} load={loadCustomers} onChange={(v, o) => set({ customerId: v ?? '', customer: o?.label ?? '', contractId: '' })} placeholder="Tìm tên, số điện thoại…" /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Hợp đồng" htmlFor="tk"><Select id="tk" value={f.contractId} options={[{ value: '', label: 'Không gắn hợp đồng' }, ...(contracts ?? [])]} onChange={(v) => set({ contractId: v })} /></Field>
        <Field label="Ngày tiếp nhận" htmlFor="trc"><DateTimePicker id="trc" value={f.receivedAt} onChange={(v) => set({ receivedAt: v })} /></Field>
        <Field label="Kênh" htmlFor="tch"><Select id="tch" value={f.channel} options={TICKET_CHANNEL_OPTIONS} onChange={(v) => set({ channel: v })} /></Field>
        <Field label="Bộ phận phụ trách" htmlFor="tdp"><Select id="tdp" value={f.department} options={TICKET_DEPARTMENT_OPTIONS} onChange={(v) => set({ department: v })} /></Field>
        <Field label="Loại phiếu" htmlFor="tkd"><Select id="tkd" value={f.kind} options={TICKET_KIND_OPTIONS} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Nhóm việc" htmlFor="tcg"><Select id="tcg" value={f.category} options={TICKET_CATEGORY_OPTIONS} onChange={(v) => set({ category: v })} /></Field>
        <Field label="Mức ưu tiên" htmlFor="tu"><Select id="tu" value={f.priority} options={PRIORITY_OPTIONS} onChange={(v) => set({ priority: v })} /></Field>
        <Field label="Hạn phản hồi" htmlFor="trb"><DateTimePicker id="trb" value={f.respondBy} clearable placeholder={ticket ? formatDateTime(ticket.respondBy) : 'Để trống = theo SLA của mức ưu tiên'} onChange={(v) => set({ respondBy: v })} /></Field>
        {!f.contractId && <Field label="Dự án" htmlFor="tp"><Select id="tp" value={f.projectCode} options={[{ value: '', label: 'Không gắn dự án' }, ...(projects ?? [])]} onChange={(v) => set({ projectCode: v })} /></Field>}
      </div>
      <Field label="Tiêu đề" htmlFor="tt"><Input id="tt" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="Nội dung" htmlFor="tb"><Textarea id="tb" rows={5} value={f.body} onChange={(e) => set({ body: e.target.value })} /></Field>
    </RecordSheet>
  );
}

function CloseForm({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const [rating, setRating] = useState(ticket.answer ? '5' : 'none');
  const [note, setNote] = useState('');
  const unreachable = rating === 'none';
  return (
    <RecordSheet
      title={`Đóng phiếu ${ticket.code}`}
      onSave={() => api(`/api/sale/tickets/${ticket.id}/close`, { method: 'POST', body: unreachable ? { unreachable: true, ratingNote: note } : { rating: Number(rating), ratingNote: note } })}
      saved="Đã đóng phiếu"
      onDone={onDone}
    >
      <Field label="Mức độ hài lòng (1–5)" htmlFor="cr"><Select id="cr" value={rating} options={[...(ticket.answer ? RATINGS : []), { value: 'none', label: `Không liên lạc được khách (đã gọi ${ticket.attempts.length} lần)` }]} onChange={setRating} /></Field>
      <Field label="Ý kiến khách hàng" htmlFor="cn"><Input id="cn" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </RecordSheet>
  );
}

function PlanForm({ ticket, mode, onDone }: { ticket: Ticket; mode: 'propose' | 'review'; onDone: () => void }) {
  const [plan, setPlan] = useState(ticket.plan);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (path: string, body: object, ok: string) => {
    setBusy(true);
    try { await api(`/api/sale/tickets/${ticket.id}/${path}`, { method: 'POST', body }); toast.success(ok); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  if (mode === 'review') return (
    <DialogContent title={`Duyệt phương án · ${ticket.code}`} description={TICKET_DEPARTMENT[ticket.department]} footer={<div className="flex gap-2"><Button disabled={busy || !note.trim()} onClick={() => send('plan/review', { approve: false, note }, 'Đã trả lại phương án')}><RotateCcw />Trả lại</Button><Button variant="primary" disabled={busy} onClick={() => send('plan/review', { approve: true, note }, 'Đã duyệt phương án')}><CheckCircle2 />Duyệt</Button></div>}>
      <p className="whitespace-pre-line text-sm">{ticket.plan}</p>
      <Field label="Ý kiến" htmlFor="pn"><Textarea id="pn" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
  return (
    <DialogContent title={`Phương án xử lý · ${ticket.code}`} description={`Trình trưởng bộ phận ${TICKET_DEPARTMENT[ticket.department]} duyệt`} footer={<Button variant="primary" disabled={busy || plan.trim().length < 5} onClick={() => send('plan', { plan }, 'Đã trình duyệt phương án')}>Trình duyệt</Button>}>
      <Field label="Phương án xử lý" htmlFor="pp"><Textarea id="pp" rows={6} value={plan} onChange={(e) => setPlan(e.target.value)} /></Field>
    </DialogContent>
  );
}

function AttemptForm({ ticket, onDone }: { ticket: Ticket; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/tickets/${ticket.id}/attempt`, { method: 'POST', body: { note } }); toast.success('Đã ghi lần gọi'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Gọi khách không được · lần ${ticket.attempts.length + 1}`} footer={<Button variant="primary" loading={busy} disabled={note.trim().length < 2} onClick={save}>Lưu</Button>}>
      <Field label="Ghi chú" htmlFor="an"><Input id="an" value={note} placeholder="Không nghe máy, thuê bao…" onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}

/** QT-16 step 8: the month's tickets by category, on time, and the three most repeated causes. */
function ReportSheet() {
  const { project, projects } = useSaleProject();
  const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const [month, setMonth] = useState(months[0]!);
  const [pick, setPick] = useState('');
  const p = pick || project;
  const { data } = useData<Report>(`/api/sale/tickets/report?month=${month}${p ? `&project=${p}` : ''}`);
  const pctText = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')} %`);
  const cols: Column<{ category: string; count: number }>[] = [
    { id: 'category', header: 'Nhóm việc', value: (c) => TICKET_CATEGORY[c.category] },
    { id: 'count', header: 'Số phiếu', kind: 'number', value: (c) => c.count },
  ];
  return (
    <SheetContent title="Báo cáo phản ánh tháng" size="lg">
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Tháng" htmlFor="rm"><Select id="rm" value={month} options={months.map((m) => ({ value: m, label: `Tháng ${m.slice(5)}/${m.slice(0, 4)}` }))} onChange={setMonth} /></Field>
          <Field label="Dự án" htmlFor="rp"><Select id="rp" value={p} options={projects ?? []} onChange={setPick} /></Field>
        </div>
        {!data ? <Skeleton className="h-48" /> : <>
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="Phản hồi đúng hạn" value={pctText(data.answeredInTime)} tone="info" />
            <StatCard label="Xử lý đúng hạn" value={pctText(data.resolvedInTime)} tone="info" />
            <StatCard label="Tổng phiếu, còn mở" value={`${data.total} · ${data.open}`} tone="neutral" />
            <StatCard label="Hài lòng trung bình" value={data.rating === null ? '—' : `${data.rating.toLocaleString('vi-VN')} / 5`} tone="neutral" />
          </div>
          {/* short list: the five ticket categories */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={data.byCategory} rowKey={(c) => c.category} emptyText="Không có phiếu" />
          <div>
            <h3 className="mb-1 text-base font-semibold text-navy">Nguyên nhân lặp lại nhiều nhất</h3>
            {data.causes.length ? <ol className="list-decimal pl-5 text-sm">{data.causes.map((c) => <li key={c.cause}>{c.cause} · {c.count} phiếu</li>)}</ol> : <p className="text-sm text-muted">Chưa ghi nguyên nhân</p>}
          </div>
        </>}
      </div>
    </SheetContent>
  );
}
