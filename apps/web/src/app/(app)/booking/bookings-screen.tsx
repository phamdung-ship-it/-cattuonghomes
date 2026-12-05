'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, DateTimePicker, Dialog, downloadXlsx, DialogContent, Field, formatDate, formatDateTime, Input, MoneyInput, PageHeader, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, useData, useList, type Column } from '@home/ui';
import { CalendarClock, FileDown, FileSignature, HandCoins, Pencil, Printer, XCircle } from 'lucide-react';
import Link from 'next/link';
import { printText } from '@/lib/print';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { agentOptions, BOOKING_STATUS, customerOptions, dong, left, METHOD, money, POLICY_KIND, RECEIPT_KIND, SELLER_SOURCE, tally, useSalePlace, type BookingStatus, type SellerSource } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { TerminationRequest } from '../huy-coc-thanh-ly/terminations-screen';
import { ProcessButtons } from '@/components/process-button';
import { SaleRecordTabs, UnitRecordLinks } from '@/components/sale-record';

const STEPS = ['Bảng hàng: bấm căn Còn bán', 'Lập phiếu đăng ký căn hộ; căn chuyển «Đang giữ chỗ»', 'Phiếu tự vào danh sách này', 'Cập nhật tiến trình: ghi nhận cọc, hồ sơ, trả hồ sơ', 'In bản đăng ký căn hộ / nội thất', 'Lập hợp đồng từ phiếu đang giữ chỗ hoặc đã cọc'];

interface Row {
  id: string; code: string; status: BookingStatus; statusLabel: string; netPrice: string; total: string; maintFee: string; unitValue: string; depositAmount: string; depositOn: string | null; expiresAt: string; createdAt: string; extraDiscount: string;
  unit: { code: string; projectCode: string; block: string }; customer: { id?: string; code?: string; name: string; phone: string; idNo?: string; idIssuedOn?: string | null; idIssuedBy?: string; address?: string }; agent: string | null; salesUser: string;
  ban: boolean; signBy: string | null; extended: boolean; extendRequestId: string | null; signExtended: boolean; signRequestId: string | null;
  notice: { id: string; code: string; title: string } | null; sellerSource: SellerSource; sellerSourceLabel: string; referrer: string | null; referrerStaff: string;
  agentId: string | null; referrerId: string | null; finishValue: string; docsDueOn: string | null; papersReturnedOn: string | null; note: string;
}
interface ListData { items: Row[]; total: number; counts: Partial<Record<BookingStatus, { count: number; value: string }>>; canDeal: boolean; canDeposit: boolean; canConfirm: boolean; canExtend: boolean; blocks: string[]; totals: { unitValue: string; finish: string; total: string } }
interface Detail extends Row {
  basePrice: string; policyDiscount: string; vatRate: number; holdAmount: string; extraReason: string; note: string; contractId: string | null; approvalRequestId: string | null; cancelReason: string; contractSigned: boolean;
  unit: Row['unit'] & { id: string; kind: string }; customer: Row['customer'] & { idNo: string };
  policies: { id: string; kind: string; name: string; percent: number | null; amount: number | null; gift: string; plan: { title: string; percent: number; days: number | null; maint?: boolean }[] }[];
  receipts: { id: string; code: string; kind: string; amount: string; paidOn: string; method: string; bankRef: string }[];
}

const LIVE: BookingStatus[] = ['HELD', 'DEPOSITED', 'PENDING_APPROVAL'];
// Khối: «Lập hợp đồng» from an active hold, deposit or not; Ban projects still need the deposit first.
const draftable = (r: { ban: boolean; status: BookingStatus }) => r.status === 'DEPOSITED' || (!r.ban && r.status === 'HELD');
// Khối: only the head of sales or the director releases a hold, a lapsed one too; Ban staff cancel their own.
const releasable = (r: { ban: boolean; status: BookingStatus }, canDeal: boolean, head: boolean) => (r.ban ? LIVE.includes(r.status) && canDeal : head && [...LIVE, 'EXPIRED'].includes(r.status));
// Their status tabs, in their order; a deposit is its own step here, so «Đã cọc» sits between holding and the contract.
const TABS: BookingStatus[] = ['PENDING_APPROVAL', 'HELD', 'DEPOSITED', 'CONVERTED', 'EXPIRED', 'CANCELLED'];
// Their «Trạng thái căn hộ» column: what the hold means for the unit.
const UNIT_STATE: Record<BookingStatus, string> = { PENDING_APPROVAL: 'Đang giữ chỗ', HELD: 'Đang giữ chỗ', DEPOSITED: 'Đã đặt cọc', CONVERTED: 'Ký HĐMB', EXPIRED: 'Quá hạn giữ chỗ', CANCELLED: 'Hủy' };
const at = (v: string) => new Date(v).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });

/** GD-01 «Đăng ký mua / thuê – giữ chỗ»: holds and deposits; the deposit is recorded here and the contract drawn from it. */
export function BookingsScreen() {
  const place = useSalePlace();
  const params = useSearchParams();
  const router = useRouter();
  const [tab, setTab] = useState<BookingStatus | 'all'>('all');
  const [mine, setMine] = useState(false);
  const list = useList<Row, ListData>('/api/sale/bookings', { id: 'createdAt', dir: 'desc' }, { ...place.params, status: tab === 'all' ? undefined : tab, mine: mine ? '1' : undefined });
  const openId = params.get('id');
  const counts = list.data?.counts ?? {};
  const [depositing, setDepositing] = useState<Row | null>(null);
  const [cancelling, setCancelling] = useState<Row | null>(null);
  const [terminating, setTerminating] = useState<Row | null>(null);
  const [extending, setExtending] = useState<Row | null>(null);
  const mayDeposit = (r: Row) => (r.ban ? !!list.data?.canConfirm : !!list.data?.canDeposit);
  const cancel = (r: Row) => (r.ban && r.status === 'DEPOSITED' ? setTerminating(r) : setCancelling(r));
  const contract = (r: Row) => api<{ id: string }>('/api/sale/contracts', { method: 'POST', body: { bookingId: r.id } }).then((c) => router.push(`/hop-dong-ban/${c.id}`), (e: Error) => toast.error(e.message));
  const source = (r: Row) => r.sellerSourceLabel;
  const who = (r: Row) => r.agent ?? r.referrer ?? (r.referrerStaff || null);
  const holdEnd = (r: Row) => (['HELD', 'PENDING_APPROVAL', 'EXPIRED'].includes(r.status) ? at(r.expiresAt) : r.depositOn ? `Cọc ${vnDate(r.depositOn)}` : '');
  const cols: Column<Row>[] = [
    { id: 'stt', header: 'STT', kind: 'number', value: (r) => list.paging.page * list.paging.pageSize + (list.rows?.indexOf(r) ?? 0) + 1, footer: 'Tổng' },
    { id: 'unit', header: 'Mã căn hộ', cell: (r) => <div><div className="font-medium text-navy">{r.unit.code}</div><div className="text-xs text-muted">{r.code}</div></div>, value: (r) => r.unit.code },
    { id: 'notice', header: 'Thông báo mở bán / cho thuê', cell: (r) => (r.notice ? <Link className="text-navy hover:underline" href={`/dieu-kien-mo-ban?id=${r.notice.id}`} onClick={(e) => e.stopPropagation()}>✓ {r.notice.code}</Link> : <span className="text-warning">⚠ Chưa gắn thông báo</span>), value: (r) => r.notice?.code ?? null },
    { id: 'customerCode', header: 'Mã khách hàng', kind: 'code', value: (r) => r.customer.code ?? null },
    { id: 'customer', header: 'Họ tên khách hàng', value: (r) => r.customer.name, cell: (r) => (r.customer.id ? <Link className="text-navy hover:underline" href={`/khach-hang/${r.customer.id}`} onClick={(e) => e.stopPropagation()}>{r.customer.name}</Link> : r.customer.name) },
    { id: 'idNo', header: 'Căn cước công dân', value: (r) => r.customer.idNo || null },
    { id: 'idIssuedOn', header: 'Ngày cấp', kind: 'date', value: (r) => (r.customer.idIssuedOn ? vnDate(r.customer.idIssuedOn.slice(0, 10)) : null) },
    { id: 'idIssuedBy', header: 'Nơi cấp', value: (r) => r.customer.idIssuedBy || null },
    { id: 'address', header: 'Địa chỉ', value: (r) => r.customer.address || null },
    { id: 'phone', header: 'Số điện thoại', value: (r) => r.customer.phone || null },
    { id: 'unitValue', header: 'Giá trị căn hộ', kind: 'money', value: (r) => Number(r.unitValue), footer: tally(list.data?.totals.unitValue) },
    { id: 'finish', header: 'Giá trị hoàn thiện nội thất', kind: 'money', value: (r) => Number(r.finishValue) || null, footer: tally(list.data?.totals.finish) },
    { id: 'netPrice', header: 'Tổng giá bán', kind: 'money', sortable: true, value: (r) => Number(r.unitValue) + Number(r.finishValue), footer: tally(list.data?.totals.total) },
    { id: 'createdAt', header: 'Ngày giờ đăng ký', kind: 'date', sortable: true, value: (r) => at(r.createdAt) },
    { id: 'expiresAt', header: 'Hạn giữ chỗ', sortable: true, cell: (r) => <span className={r.status === 'HELD' && Date.parse(r.expiresAt) - Date.now() < 6 * 3_600_000 ? 'font-medium text-danger' : ''}>{holdEnd(r)}{r.status === 'HELD' && <span className="block text-xs text-muted">{left(r.expiresAt)}</span>}</span> },
    { id: 'unitState', header: 'Trạng thái căn hộ', value: (r) => UNIT_STATE[r.status] },
    { id: 'status', header: 'Tiến trình giao dịch', kind: 'status', cell: (r) => <Badge tone={BOOKING_STATUS[r.status].tone}>{BOOKING_STATUS[r.status].label}</Badge> },
    { id: 'source', header: 'Nguồn bán', value: source },
    { id: 'who', header: 'Đơn vị sàn / CTV', value: who },
    { id: 'print', header: 'In bản đăng ký', cell: (r) => (
      <span className="flex gap-1" onClick={(e) => e.stopPropagation()}>
        <Button size="sm" variant="ghost" onClick={() => printAgreement(r.id)}><Printer />Căn hộ</Button>
        {Number(r.finishValue) > 0 && <Button size="sm" variant="ghost" onClick={() => printFinish(r)}><Printer />Nội thất</Button>}
      </span>
    ) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {r.status === 'HELD' && mayDeposit(r) && <RowAction label={r.ban ? 'Xác nhận tiền cọc về tài khoản' : 'Ghi nhận cọc'} icon={<HandCoins />} onClick={() => setDepositing(r)} />}
        {!r.ban && ['HELD', 'EXPIRED'].includes(r.status) && list.data?.canExtend && <RowAction label="Gia hạn giữ chỗ" icon={<CalendarClock />} onClick={() => setExtending(r)} />}
        {draftable(r) && list.data?.canDeal && <RowAction label="Lập hợp đồng" icon={<FileSignature />} onClick={() => contract(r)} />}
        {list.data && releasable(r, list.data.canDeal, list.data.canExtend) && <RowAction label={r.status === 'DEPOSITED' ? (r.ban ? 'Đề nghị hủy cọc' : 'Hủy cọc') : 'Giải phóng / Hủy đăng ký'} icon={<XCircle />} danger onClick={() => cancel(r)} />}
      </span>
    ) },
  ];
  const exportRows = async () => {
    try {
      const rows = await list.all();
      downloadXlsx('Dang-ky-giu-cho', ['STT', 'Mã căn hộ', 'Mã phiếu', 'Thông báo mở bán / cho thuê', 'Mã khách hàng', 'Họ tên khách hàng', 'Số điện thoại', 'Giá trị căn hộ', 'Giá trị hoàn thiện nội thất', 'Tổng giá bán', 'Ngày giờ đăng ký', 'Hạn giữ chỗ', 'Hạn hoàn thiện hồ sơ', 'Trạng thái căn hộ', 'Tiến trình giao dịch', 'Nguồn bán', 'Đơn vị sàn / CTV'],
        rows.map((r, i) => [i + 1, r.unit.code, r.code, r.notice?.code ?? '', r.customer.code ?? '', r.customer.name, r.customer.phone, Number(r.unitValue), Number(r.finishValue), Number(r.unitValue) + Number(r.finishValue), at(r.createdAt), holdEnd(r), r.docsDueOn ? vnDate(r.docsDueOn) : '', UNIT_STATE[r.status], BOOKING_STATUS[r.status].label, source(r), who(r) ?? '']));
    } catch (e) { toast.error((e as Error).message); }
  };
  const all = Object.values(counts).reduce((t, c) => t + (c?.count ?? 0), 0);
  return (
    <>
      <PageHeader title="Đăng ký mua / thuê – giữ chỗ" actions={<div className="flex flex-wrap gap-2"><ProcessButtons title="Đăng ký mua / thuê – giữ chỗ" steps={STEPS} /><Button size="sm" onClick={exportRows} disabled={!list.data?.total}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button><Button size="sm" variant="primary" onClick={() => router.push('/bang-hang')}><CalendarClock />Tạo phiếu đăng ký</Button></div>} />
      {/* Their «Đăng ký thuê» tab: lease sign-ups are the prospects of the lease screen here. */}
      <Tabs className="mb-3" value="mua" onChange={(v) => v === 'thue' && router.push('/cho-thue?tab=prospects')} tabs={[{ value: 'mua', label: 'Đăng ký mua' }, { value: 'thue', label: 'Đăng ký thuê' }]} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'all' as const, label: 'Tất cả', count: all },
        ...TABS.filter((s) => counts[s]?.count || s === tab || s === 'CANCELLED' || s === 'CONVERTED').map((s) => ({ value: s, label: BOOKING_STATUS[s].label, count: counts[s]?.count ?? 0 })),
      ]} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm mã, tên, mã căn, khách hàng, số điện thoại…' }}
        wide
        actions={<div className="flex flex-wrap items-center gap-2">{place.bar}<Checkbox checked={mine} onChange={setMine}>Của tôi</Checkbox></div>}
        onRowClick={(r) => router.push(`/booking?id=${r.id}`)} emptyText="Chưa có phiếu đăng ký nào. Mở Bảng hàng, chọn căn còn trống rồi bấm Giữ chỗ để tạo phiếu." />
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/booking')}>
        {openId && list.data && <BookingSheet id={openId} canDeal={list.data.canDeal} canDeposit={list.data.canDeposit} canConfirm={list.data.canConfirm} canExtend={list.data.canExtend} onChanged={list.reload} />}
      </Sheet>
      <Dialog open={!!depositing} onOpenChange={(v) => !v && setDepositing(null)}>{depositing && <DepositForm booking={depositing} onDone={() => { setDepositing(null); list.reload(); }} />}</Dialog>
      <Dialog open={!!cancelling} onOpenChange={(v) => !v && setCancelling(null)}>{cancelling && <CancelForm booking={cancelling} onDone={() => { setCancelling(null); list.reload(); }} />}</Dialog>
      <Dialog open={!!extending} onOpenChange={(v) => !v && setExtending(null)}>{extending && <HoldExtendForm booking={extending} onDone={() => { setExtending(null); list.reload(); }} />}</Dialog>
      <Dialog open={!!terminating} onOpenChange={(v) => !v && setTerminating(null)}>{terminating && <TerminationRequest bookingId={terminating.id} title={`Đề nghị hủy cọc · ${terminating.code}`} onDone={(id) => { setTerminating(null); if (id) router.push(`/huy-coc-thanh-ly?id=${id}`); }} />}</Dialog>
    </>
  );
}

/** Their «In bản đăng ký › Nội thất»: the finishing package signed up for with the unit. */
function printFinish(r: Row) {
  printText(`Đăng ký hoàn thiện nội thất ${r.unit.code}`, [
    'BẢN ĐĂNG KÝ HOÀN THIỆN NỘI THẤT', '', `Phiếu đăng ký: ${r.code}`, `Căn hộ: ${r.unit.code} · dự án ${r.unit.projectCode}`, `Khách hàng: ${r.customer.name}${r.customer.phone ? ` · ${r.customer.phone}` : ''}`,
    `Giá trị hoàn thiện nội thất: ${Number(r.finishValue).toLocaleString('vi-VN')} đồng`, `Ngày đăng ký: ${at(r.createdAt)}`, '', 'Khách hàng ký tên                                   Đại diện chủ đầu tư',
  ].join('\n'));
}

async function printAgreement(id: string) {
  try {
    const a = await api<{ title: string; body: string }>(`/api/sale/bookings/${id}/agreement`);
    printText(a.title, a.body);
  } catch (e) { toast.error((e as Error).message); }
}

/** Khối projects: the head of sales sets the new hold end directly, with a reason, as in their «Gia hạn giữ chỗ». */
function HoldExtendForm({ booking, onDone }: { booking: Row; onDone: () => void }) {
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/bookings/${booking.id}/extend`, { method: 'POST', body: { to: new Date(to).toISOString(), reason } }); toast.success('Đã gia hạn giữ chỗ'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Gia hạn giữ chỗ · ${booking.code}`} footer={<Button variant="primary" disabled={busy || !to || reason.trim().length < 3} onClick={save}>Gia hạn</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Hạn giữ chỗ mới" htmlFor="t"><DateTimePicker id="t" value={to} onChange={setTo} /></Field>
        <Field label="Lý do" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function BookingSheet({ id, canDeal, canDeposit, canConfirm, canExtend, onChanged }: { id: string; canDeal: boolean; canDeposit: boolean; canConfirm: boolean; canExtend: boolean; onChanged: () => void }) {
  const { data: b, reload } = useData<Detail>(`/api/sale/bookings/${id}`);
  const [depositing, setDepositing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [extending, setExtending] = useState<'hold' | 'sign' | null>(null);
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);
  const [editing, setEditing] = useState(false);
  const router = useRouter();
  const done = () => { reload(); onChanged(); };
  if (!b) return <SheetContent title="Đăng ký mua / thuê – giữ chỗ"><Skeleton className="h-64" /></SheetContent>;
  const print = async () => {
    try {
      const a = await api<{ title: string; body: string }>(`/api/sale/bookings/${id}/agreement`);
      printText(a.title, a.body);
    } catch (e) { toast.error((e as Error).message); }
  };
  const contract = async () => {
    setBusy(true);
    try { const c = await api<{ id: string }>('/api/sale/contracts', { method: 'POST', body: { bookingId: id } }); router.push(`/hop-dong-ban/${c.id}`); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const row = (label: string, value: React.ReactNode, key?: string) => <div key={key} className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value}</span></div>;
  const plan = b.policies.find((p) => p.kind === 'PAYMENT_PLAN');
  return (
    <SheetContent title={`${b.code} · căn ${b.unit.code}`} description={b.statusLabel} size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {b.status === 'HELD' && (b.ban ? canConfirm : canDeposit) && <Button variant="primary" onClick={() => setDepositing(true)}><HandCoins />{b.ban ? 'Xác nhận tiền cọc' : 'Ghi nhận cọc'}</Button>}
          {b.ban && b.status === 'HELD' && canDeal && !b.extended && !b.extendRequestId && <Button onClick={() => setExtending('hold')}><CalendarClock />Xin gia hạn giữ chỗ</Button>}
          {!b.ban && ['HELD', 'EXPIRED'].includes(b.status) && canExtend && <Button onClick={() => setMoving(true)}><CalendarClock />Gia hạn giữ chỗ</Button>}
          {b.ban && ['DEPOSITED', 'CONVERTED'].includes(b.status) && b.signBy && !b.contractSigned && canDeal && !b.signExtended && !b.signRequestId && <Button onClick={() => setExtending('sign')}><CalendarClock />Gia hạn ký hợp đồng (khách vay)</Button>}
          {draftable(b) && canDeal && <Button variant="primary" disabled={busy} onClick={contract}><FileSignature />Lập hợp đồng mua bán</Button>}
          {b.contractId && <Button onClick={() => router.push(`/hop-dong-ban/${b.contractId}`)}><FileSignature />Mở hợp đồng</Button>}
          {canDeal && <Button onClick={() => setEditing(true)}><Pencil />Sửa</Button>}
          <UnitRecordLinks unit={b.unit} contract={b.contractId} />
          {['HELD', 'DEPOSITED', 'PENDING_APPROVAL'].includes(b.status) && <Button onClick={print}><Printer />In thỏa thuận đặt cọc</Button>}
          {releasable(b, canDeal, canExtend) && <Button variant="danger" onClick={() => setCancelling(true)}><XCircle />{b.status === 'DEPOSITED' ? (b.ban ? 'Đề nghị hủy cọc' : 'Hủy cọc') : 'Hủy giữ chỗ'}</Button>}
        </div>
      }>
      <SaleRecordTabs entity="booking" id={b.id} ownerType="salebooking" canAttach={canDeal}>
      <div className="flex flex-col gap-4">
        <div>
          {row('Thông báo mở bán / cho thuê', b.notice ? `✓ ${b.notice.code}` : '⚠ Chưa gắn thông báo')}
          {row('Đợt thông báo', b.notice ? `${b.notice.code} · ${b.notice.title}` : '—')}
          {row('Mã căn hộ', `${b.unit.code} · ${b.unit.kind}`)}
          {row('Hình thức đăng ký', 'Đăng ký mua')}
          {row('Mã khách hàng', b.customer.code ?? '—')}
          {row('Họ tên khách hàng', b.customer.name)}
          {row('Căn cước công dân', [b.customer.idNo, b.customer.idIssuedOn && vnDate(b.customer.idIssuedOn.slice(0, 10)), b.customer.idIssuedBy].filter(Boolean).join(' · ') || '—')}
          {row('Địa chỉ', b.customer.address || '—')}
          {row('Số điện thoại', b.customer.phone || '—')}
          {row('Ngày giờ đăng ký', at(b.createdAt))}
          {row('Trạng thái căn hộ', UNIT_STATE[b.status])}
          {row('Tiến trình giao dịch', BOOKING_STATUS[b.status].label)}
          {row('Chính sách áp dụng', b.policies.filter((p) => p.kind !== 'PAYMENT_PLAN').map((p) => p.name).join(', ') || '—')}
          {row('Giá bán trước thuế', dong(b.basePrice))}
          {Number(b.policyDiscount) > 0 && row('Chiết khấu chính sách', `− ${dong(b.policyDiscount)}`)}
          {Number(b.extraDiscount) > 0 && row('Chiết khấu bổ sung', <span>− {dong(b.extraDiscount)}{b.extraReason && <span className="block text-xs text-muted">{b.extraReason}</span>}</span>)}
          {row(`Tiền sau thuế (VAT ${b.vatRate}%)`, dong(b.total))}
          {Number(b.maintFee) > 0 && row('Phí bảo trì', dong(b.maintFee))}
          {row('Giá trị căn hộ', dong(b.unitValue))}
          {Number(b.finishValue) > 0 && row('Giá trị hoàn thiện nội thất', dong(b.finishValue))}
          {row('Tổng giá bán', <span className="font-semibold text-navy">{dong(String(Number(b.unitValue) + Number(b.finishValue)))}</span>)}
          {row('Tiến độ thanh toán', plan ? `${plan.name} · ${plan.plan.filter((s) => !s.maint).map((s) => `${s.percent.toLocaleString('vi-VN')}%`).join(' – ')}` : '')}
          {b.policies.filter((p) => p.kind === 'GIFT').map((p) => row(POLICY_KIND.GIFT, p.gift, p.id))}
          {(b.status === 'HELD' || b.status === 'PENDING_APPROVAL') && row('Hạn giữ chỗ', `${formatDateTime(b.expiresAt)} (${left(b.expiresAt)})${b.extended ? ' · đã gia hạn' : b.extendRequestId ? ' · chờ duyệt gia hạn' : ''}`)}
          {b.signBy && row('Hạn ký hợp đồng', `${formatDate(b.signBy)}${b.signExtended ? ' · đã gia hạn' : b.signRequestId ? ' · chờ duyệt gia hạn' : ''}`)}
          {row('Tiền cọc', b.depositOn ? `${dong(b.depositAmount)} · ${vnDate(b.depositOn)}` : `tối thiểu ${dong(b.depositAmount)}`)}
          {b.status === 'PENDING_APPROVAL' && b.approvalRequestId && row('Phê duyệt', <Link className="text-link underline" href={`/phe-duyet/${b.approvalRequestId}`}>Xem hồ sơ duyệt</Link>)}
          {row('Nguồn bán', [b.sellerSourceLabel, b.agent ?? b.referrer ?? b.referrerStaff].filter(Boolean).join(' · '))}
          {b.docsDueOn && row('Hạn hoàn thiện hồ sơ', vnDate(b.docsDueOn))}
          {row('Trạng thái trả hồ sơ', b.papersReturnedOn ? `Đã trả hồ sơ · ${vnDate(b.papersReturnedOn)}` : 'Chưa trả hồ sơ')}
          {b.cancelReason && row('Lý do hủy', b.cancelReason)}
          {b.note && row('Ghi chú', b.note)}
        </div>
        {b.receipts.length > 0 && (
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={[
            { id: 'c', header: 'Phiếu thu', kind: 'code', value: (r) => r.code },
            { id: 'k', header: 'Nội dung', value: (r) => RECEIPT_KIND[r.kind] ?? r.kind },
            { id: 'd', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.paidOn) },
            { id: 'a', header: 'Số tiền', kind: 'money', value: (r) => Number(r.amount) },
          ]} rows={b.receipts} rowKey={(r) => r.id} />
        )}
      </div>
      </SaleRecordTabs>
      <Dialog open={depositing} onOpenChange={setDepositing}>{depositing && <DepositForm booking={b} onDone={() => { setDepositing(false); done(); }} />}</Dialog>
      <Dialog open={cancelling} onOpenChange={setCancelling}>
        {cancelling && (b.ban && b.status === 'DEPOSITED'
          ? <TerminationRequest bookingId={b.id} title={`Đề nghị hủy cọc · ${b.code}`} onDone={(t) => { setCancelling(false); if (t) router.push(`/huy-coc-thanh-ly?id=${t}`); }} />
          : <CancelForm booking={b} onDone={() => { setCancelling(false); done(); }} />)}
      </Dialog>
      <Dialog open={editing} onOpenChange={setEditing}>{editing && <RegisterForm booking={b} onDone={() => { setEditing(false); done(); }} />}</Dialog>
      <Dialog open={moving} onOpenChange={setMoving}>{moving && <HoldExtendForm booking={b} onDone={() => { setMoving(false); done(); }} />}</Dialog>
      <Dialog open={!!extending} onOpenChange={(v) => !v && setExtending(null)}>{extending && <ExtendForm booking={b} kind={extending} onDone={() => { setExtending(null); done(); }} />}</Dialog>
    </SheetContent>
  );
}

function DepositForm({ booking, onDone }: { booking: Row; onDone: () => void }) {
  const [amount, setAmount] = useState<number | null>(Number(booking.depositAmount) || null);
  const [on, setOn] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const [method, setMethod] = useState('BANK');
  const [bankRef, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/bookings/${booking.id}/deposit`, { method: 'POST', body: { amount, on, method, bankRef } }); toast.success('Đã ghi nhận cọc'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Ghi nhận cọc · ${booking.code}`} footer={<Button variant="primary" disabled={busy || !amount || !on} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số tiền cọc (đồng)" htmlFor="a"><MoneyInput id="a" value={amount} onChange={setAmount} /></Field>
        <Field label="Ngày nhận" htmlFor="d"><DatePicker id="d" value={on} onChange={setOn} /></Field>
        {booking.ban ? <p className="text-sm text-muted">Dự án của Ban chỉ nhận chuyển khoản vào tài khoản công ty.</p> : <Field label="Hình thức" htmlFor="m"><Select id="m" value={method} options={METHOD} onChange={setMethod} /></Field>}
        {method === 'BANK' && <Field label="Mã giao dịch ngân hàng" htmlFor="r"><Input id="r" value={bankRef} onChange={(e) => setRef(e.target.value)} /></Field>}
      </div>
    </DialogContent>
  );
}

function ExtendForm({ booking, kind, onDone }: { booking: Detail; kind: 'hold' | 'sign'; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/sale/bookings/${booking.id}/${kind === 'hold' ? 'extend' : 'sign-extension'}`, { method: 'POST', body: kind === 'hold' ? { reason } : { reason, to } });
      toast.success('Đã gửi Giám đốc Ban duyệt');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={kind === 'hold' ? `Xin gia hạn giữ chỗ · ${booking.code}` : `Gia hạn ký hợp đồng · ${booking.code}`}
      footer={<Button variant="primary" disabled={busy || reason.trim().length < 3 || (kind === 'sign' && !to)} onClick={save}>Gửi duyệt</Button>}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">Chỉ được gia hạn một lần, do Giám đốc Ban duyệt.</p>
        {kind === 'sign' && <Field label="Hạn ký mới" htmlFor="t"><DatePicker id="t" value={to} onChange={setTo} /></Field>}
        <Field label={kind === 'sign' ? 'Ngân hàng, cam kết giải ngân' : 'Lý do'} htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function CancelForm({ booking, onDone }: { booking: Row; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (booking.status === 'DEPOSITED' && !(await confirm('Hủy cọc sẽ trả căn về giỏ hàng. Tiếp tục?'))) return;
    setBusy(true);
    try { await api(`/api/sale/bookings/${booking.id}/cancel`, { method: 'POST', body: { reason } }); toast.success('Đã hủy'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={booking.status === 'DEPOSITED' ? `Hủy cọc · ${booking.code}` : `Hủy giữ chỗ · ${booking.code}`} footer={<Button variant="danger" disabled={busy || reason.trim().length < 3} onClick={save}>Hủy</Button>}>
      <Field label="Lý do" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </DialogContent>
  );
}

/** The sign-up fields that do not change the price, as their record form keeps them editable. */
function RegisterForm({ booking, onDone }: { booking: Detail; onDone: () => void }) {
  const [source, setSource] = useState<SellerSource>(booking.sellerSource);
  const [agentId, setAgent] = useState(booking.agentId);
  const [referrerId, setReferrer] = useState(booking.referrerId);
  const [staff, setStaff] = useState(booking.referrerStaff);
  const [finish, setFinish] = useState<number | null>(Number(booking.finishValue) || null);
  const [docsDue, setDocsDue] = useState(booking.docsDueOn ?? '');
  const [returned, setReturned] = useState(booking.papersReturnedOn ?? '');
  const [note, setNote] = useState(booking.note);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/sale/bookings/${booking.id}`, { method: 'PATCH', body: { sellerSource: source, agentId, referrerId, referrerStaff: staff, finishValue: finish ?? 0, docsDueOn: docsDue || null, papersReturnedOn: returned || null, note } });
      toast.success('Đã lưu thông tin đăng ký');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Thông tin đăng ký · ${booking.code}`} footer={<Button variant="primary" disabled={busy} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Giá trị hoàn thiện nội thất (đồng)" htmlFor="fv"><MoneyInput id="fv" value={finish} onChange={setFinish} /></Field>
        <Field label="Hạn hoàn thiện hồ sơ" htmlFor="dd"><DatePicker id="dd" value={docsDue} onChange={setDocsDue} clearable /></Field>
        <Field label="Nguồn bán" htmlFor="src"><Select id="src" value={source} options={Object.entries(SELLER_SOURCE).map(([value, label]) => ({ value, label }))} onChange={(v) => setSource(v as SellerSource)} /></Field>
        {(source === 'CTV' || source === 'AGENCY') && <Field label="Đơn vị sàn / CTV" htmlFor="ag"><SearchSelect id="ag" value={agentId} label={booking.agent} load={agentOptions} onChange={(v) => setAgent(v)} placeholder="Tìm tên, mã đơn vị" /></Field>}
        {source === 'REFERRAL' && <Field label="Khách hàng cũ giới thiệu" htmlFor="rf"><SearchSelect id="rf" value={referrerId} label={booking.referrer} load={customerOptions} onChange={(v) => setReferrer(v)} placeholder="Tìm tên, điện thoại, mã khách" /></Field>}
        {source === 'STAFF' && <Field label="Cán bộ nhân viên giới thiệu" htmlFor="st"><Input id="st" value={staff} onChange={(e) => setStaff(e.target.value)} /></Field>}
        <Field label="Ngày trả hồ sơ" htmlFor="rt"><DatePicker id="rt" value={returned} onChange={setReturned} clearable /></Field>
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
