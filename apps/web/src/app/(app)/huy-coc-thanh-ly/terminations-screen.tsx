'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, formatDate, formatMoney, Input, MoneyInput, PageHeader, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, SuggestInput, Tabs, Textarea, toast, useData, useList, type Column, type Page, type Tone } from '@home/ui';
import { Banknote, FileDown, FileSearch, FolderInput, Pencil, Plus, Printer, RotateCw, Scale, Send, Undo2 } from 'lucide-react';
import { printText } from '@/lib/print';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { SaleRecordTabs, UnitRecordLinks } from '@/components/sale-record';
import { useSalePlace } from '@/lib/sales';
import { loadCustomers, loadUnitOptions } from '@/lib/sale';

type Status = 'DRAFT' | 'IN_APPROVAL' | 'APPROVED' | 'REFUNDED' | 'REJECTED' | 'CANCELLED';
type Request = 'CANCEL' | 'SWAP_UNIT' | 'SWAP_CUSTOMER' | 'LIQUIDATE';
type Plan = 'REFUND' | 'TRANSFER' | 'OTHER';
interface Khoi { ban: boolean; requestKind: Request | ''; moneyPlan: Plan; moneyNote: string; handlerDept: string; papers: string; note: string; waitDays: number; payStatus: 'PAID' | 'NONE' | 'UNPAID'; paidOut: string }
interface Row extends Khoi { id: string; code: string; kind: 'DEPOSIT' | 'CONTRACT'; kindLabel: string; status: Status; statusLabel: string; unit: string; booking: string; contract: string; reason: string; paid: string; penalty: string; waived: string; refund: string; createdAt: string; signedOn: string | null; refundOn: string | null; legalAt: string | null; sheetAt: string | null;
  swapUnit: string; deduction: string; deductionNote: string; refundPlanOn: string | null; accountingAt: string | null;
  project: string; customer: { code: string; name: string; phone: string } | null; contractStatus: string | null; liquidateOn: string | null;
}
interface Liquidated { id: string; code: string; contractNo: string | null; status: 'LIQUIDATING' | 'LIQUIDATED'; unit: { code: string }; customer: { name: string; phone: string }; total: string; paid: string; liquidatedOn: string | null; liquidation: { reason?: string; refund?: string; offTerms?: boolean } | null }
interface Detail extends Omit<Row, 'unit' | 'booking' | 'contract' | 'swapUnit' | 'customer'> {
  reason: string; retention: string; legalOpinion: string; approvalRequestId: string | null; signedOn: string | null; refundOn: string | null; refundRef: string;
  unit: { id: string; code: string; kind: string }; booking: { id: string; code: string } | null; contract: { id: string; code: string } | null; customer: { name: string; phone: string } | null;
  legalBy: string | null; sheetBy: string | null; refundBy: string | null; createdBy: string | null; accountingBy: string | null;
  swapUnit: { id: string; code: string; projectCode: string } | null; newCustomer: { id: string; code: string; name: string; phone: string } | null;
  can: { edit: boolean; legal: boolean; sheet: boolean; submit: boolean; withdraw: boolean; refund: boolean; files: boolean; toAccounting: boolean; track: boolean; recalc: boolean };
}

export const TERMINATION_TONE: Record<Status, Tone> = { DRAFT: 'neutral', IN_APPROVAL: 'warning', APPROVED: 'info', REFUNDED: 'success', REJECTED: 'danger', CANCELLED: 'neutral' };
// Both the Khối's requests and the Ban's (QT-17) are listed; each row carries its own wording.
const STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Nháp' }, { value: 'IN_APPROVAL', label: 'Chờ duyệt' }, { value: 'APPROVED', label: 'Đã duyệt' },
  { value: 'REFUNDED', label: 'Đã chi trả' }, { value: 'REJECTED', label: 'Từ chối' },
];
const REQUEST: Record<Request, string> = { CANCEL: 'Hủy giao dịch', SWAP_UNIT: 'Đổi căn', SWAP_CUSTOMER: 'Thay đổi khách hàng', LIQUIDATE: 'Thanh lý hợp đồng' };
const PLAN: Record<Plan, string> = { REFUND: 'Hoàn tiền', TRANSFER: 'Chuyển tiền/bù trừ', OTHER: 'Khác' };
const PAY: Record<Row['payStatus'], { label: string; tone: Tone }> = { PAID: { label: 'Đã chi trả đủ', tone: 'success' }, NONE: { label: 'Không phát sinh chi', tone: 'neutral' }, UNPAID: { label: 'Chưa chi trả', tone: 'warning' } };
const CONTRACT_STATE: Record<string, string> = { SIGNED: 'Đã ký', LIQUIDATING: 'Chờ duyệt thanh lý', LIQUIDATED: 'Đã thanh lý', DRAFT: 'Dự thảo', READY: 'Chờ ký', LEGAL_REVIEW: 'Pháp chế rà soát', CANCELLED: 'Đã hủy' };
const DEPTS = ['Phòng Kế toán', 'Phòng Kinh doanh', 'Phòng Pháp chế', 'Ban Giám đốc'];
const remain = (r: { refund: string; paidOut: string }) => Number(r.refund) - Number(r.paidOut);
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

/** «Theo dõi thanh lý & chi trả»: the Ban's cancellation and liquidation requests (QT-17) and the Khối's liquidated contracts, with what is to be paid back. */
export function TerminationsScreen() {
  const place = useSalePlace();
  const params = useSearchParams();
  const router = useRouter();
  const [part, setPart] = useState<'requests' | 'contracts'>('requests');
  const [tab, setTab] = useState<Status | 'all'>('all');
  const list = useList<Row, Page<Row> & { counts: Partial<Record<Status, number>> }>('/api/sale/terminations', { id: 'createdAt', dir: 'desc' }, { ...place.params, status: tab === 'all' ? undefined : tab });
  const openId = params.get('id');
  const counts = list.data?.counts ?? {};
  const [creating, setCreating] = useState(false);
  // Their «Theo dõi thanh lý & chi trả» columns (PAY_COLS), in their order; the request code and state lead.
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã đề nghị', kind: 'code', sortable: true, value: (r) => r.code },
    { id: 'project', header: 'Dự án', value: (r) => r.project },
    { id: 'unit', header: 'Mã căn hộ', kind: 'code', value: (r) => r.unit },
    { id: 'customerCode', header: 'Mã khách hàng', kind: 'code', value: (r) => r.customer?.code || null },
    { id: 'customer', header: 'Họ tên khách hàng', value: (r) => r.customer?.name ?? null },
    { id: 'phone', header: 'Số điện thoại', value: (r) => r.customer?.phone || null },
    { id: 'kind', header: 'Loại đề nghị', value: (r) => r.kindLabel },
    { id: 'booking', header: 'Phiếu giữ chỗ', kind: 'code', value: (r) => r.booking || null },
    { id: 'contract', header: 'Số hợp đồng', kind: 'code', value: (r) => r.contract || null },
    { id: 'liquidateOn', header: 'Ngày thanh lý', kind: 'date', value: (r) => (r.liquidateOn ? vnDate(r.liquidateOn) : null) },
    { id: 'contractStatus', header: 'Tình trạng hợp đồng', value: (r) => (r.contractStatus ? CONTRACT_STATE[r.contractStatus] ?? r.contractStatus : null) },
    { id: 'paid', header: 'Tổng tiền đã thu', kind: 'money', value: (r) => Number(r.paid) },
    { id: 'deduction', header: 'Các khoản khấu trừ', kind: 'money', value: (r) => (Number(r.deduction) ? Number(r.deduction) : null) },
    { id: 'refund', header: 'Số tiền phải hoàn trả', kind: 'money', sortable: true, value: (r) => Number(r.refund) },
    { id: 'paidOut', header: 'Số tiền đã chi trả', kind: 'money', value: (r) => Number(r.paidOut) },
    { id: 'remain', header: 'Số tiền còn phải trả', kind: 'money', value: remain },
    { id: 'payStatus', header: 'Trạng thái chi trả', kind: 'status', cell: (r) => <Badge tone={PAY[r.payStatus].tone}>{PAY[r.payStatus].label}</Badge> },
    { id: 'waitDays', header: 'Số ngày chi trả tiền', kind: 'number', value: (r) => r.waitDays },
    { id: 'refundPlanOn', header: 'Ngày dự kiến chi trả', kind: 'date', value: (r) => (r.refundPlanOn ? vnDate(r.refundPlanOn) : null) },
    { id: 'moneyPlan', header: 'Phương án xử lý tiền đã nộp', value: (r) => (r.ban ? r.reason : [PLAN[r.moneyPlan], r.moneyNote].filter(Boolean).join(': ')) },
    { id: 'accounting', header: 'Tình trạng bàn giao hồ sơ cho kế toán', value: (r) => (r.accountingAt ? 'Đã bàn giao' : 'Chưa bàn giao') },
    { id: 'accountingAt', header: 'Ngày bàn giao hồ sơ', kind: 'date', value: (r) => (r.accountingAt ? vnDate(r.accountingAt.slice(0, 10)) : null) },
    { id: 'refundOn', header: 'Ngày chi tiền thực tế', kind: 'date', value: (r) => (r.refundOn ? vnDate(r.refundOn) : null) },
    { id: 'note', header: 'Ghi chú', value: (r) => r.note || null },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={TERMINATION_TONE[r.status]}>{r.statusLabel}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở đề nghị" icon={<FileSearch />} onClick={() => router.push(`/huy-coc-thanh-ly?id=${r.id}`)} /> },
  ];
  const exportRows = () => list.all().then((rows) => downloadXlsx('Theo-doi-thanh-ly-chi-tra', cols.filter((c) => c.id !== 'act').map((c) => c.header as string),
    rows.map((r) => [r.code, r.project, r.unit, r.customer?.code ?? '', r.customer?.name ?? '', r.customer?.phone ?? '', r.kindLabel, r.booking, r.contract, r.liquidateOn ? vnDate(r.liquidateOn) : '', r.contractStatus ? CONTRACT_STATE[r.contractStatus] ?? '' : '',
      Number(r.paid), Number(r.deduction), Number(r.refund), Number(r.paidOut), remain(r), PAY[r.payStatus].label, r.waitDays, r.refundPlanOn ? vnDate(r.refundPlanOn) : '', r.ban ? r.reason : PLAN[r.moneyPlan],
      r.accountingAt ? 'Đã bàn giao' : 'Chưa bàn giao', r.accountingAt ? vnDate(r.accountingAt.slice(0, 10)) : '', r.refundOn ? vnDate(r.refundOn) : '', r.note, r.statusLabel])), (e: Error) => toast.error(e.message));
  return (
    <>
      <PageHeader title="Theo dõi hủy giao dịch, thanh lý hợp đồng và chi trả tiền" actions={<div className="flex flex-wrap gap-2">{(list.data as { canCreate?: boolean } | undefined)?.canCreate && <Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus />Tạo đề nghị</Button>}{part === 'requests' && <Button size="sm" disabled={!list.data?.total} onClick={exportRows}><FileDown />Xuất file</Button>}<Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></div>} />
      <Tabs className="mb-3" value={part} onChange={setPart} tabs={[{ value: 'requests', label: 'Đề nghị hủy cọc, thanh lý', count: Object.values(counts).reduce((t, n) => t + (n ?? 0), 0) }, { value: 'contracts', label: 'Hợp đồng thanh lý' }]} />
      {part === 'contracts' ? <LiquidatedContracts place={place.params} bar={place.bar} /> : (
        <>
          <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
            { value: 'all' as const, label: 'Tất cả', count: Object.values(counts).reduce((t, n) => t + (n ?? 0), 0) },
            ...STATUS_OPTIONS.map((o) => ({ value: o.value as Status, label: o.label, count: counts[o.value as Status] ?? 0 })),
          ]} />
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
            search={{ ...list.search, placeholder: 'Tìm mã đề nghị, mã căn…' }} wide
            actions={<div className="flex flex-wrap items-center gap-2">{place.bar}</div>}
            onRowClick={(r) => router.push(`/huy-coc-thanh-ly?id=${r.id}`)} emptyText="Chưa có đề nghị hủy cọc hoặc thanh lý" emptyAction={<><Button size="sm" asChild><Link href="/booking">Lập từ giữ chỗ đã cọc</Link></Button><Button size="sm" asChild><Link href="/hop-dong-ban">Lập từ hợp đồng đã ký</Link></Button></>} />
        </>
      )}
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/huy-coc-thanh-ly')}>{openId && <TerminationSheet id={openId} onChanged={list.reload} />}</Sheet>
      <Dialog open={creating} onOpenChange={setCreating}>{creating && <KhoiForm onDone={(id) => { setCreating(false); list.reload(); if (id) router.push(`/huy-coc-thanh-ly?id=${id}`); }} />}</Dialog>
    </>
  );
}

/** Khối contracts liquidated through the approval centre (Điều 13), with the refund agreed. */
function LiquidatedContracts({ place, bar }: { place: Record<string, string | undefined>; bar: React.ReactNode }) {
  const router = useRouter();
  const list = useList<Liquidated>('/api/sale/contracts', { id: 'createdAt', dir: 'desc' }, { ...place, status: 'LIQUIDATING,LIQUIDATED' });
  const cols: Column<Liquidated>[] = [
    { id: 'code', header: 'Mã hợp đồng', kind: 'code', value: (c) => c.contractNo ?? c.code },
    { id: 'unit', header: 'Mã căn', kind: 'code', value: (c) => c.unit.code },
    { id: 'customer', header: 'Khách hàng', cell: (c) => <div><div>{c.customer.name}</div><div className="text-xs text-muted">{c.customer.phone}</div></div> },
    { id: 'reason', header: 'Lý do thanh lý', value: (c) => c.liquidation?.reason ?? null },
    { id: 'liquidatedOn', header: 'Ngày thanh lý', kind: 'date', value: (c) => (c.liquidatedOn ? vnDate(c.liquidatedOn) : null) },
    { id: 'total', header: 'Giá trị hợp đồng', kind: 'money', value: (c) => Number(c.total) },
    { id: 'paid', header: 'Đã thu', kind: 'money', value: (c) => Number(c.paid) },
    { id: 'refund', header: 'Số tiền phải hoàn trả (đồng)', kind: 'money', value: (c) => (c.liquidation?.refund ? Number(c.liquidation.refund) : null) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (c) => <Badge tone={c.status === 'LIQUIDATED' ? 'neutral' : 'warning'}>{c.status === 'LIQUIDATED' ? 'Đã thanh lý' : 'Chờ duyệt thanh lý'}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (c) => <RowAction label="Mở hợp đồng" icon={<FileSearch />} onClick={() => router.push(`/hop-dong-ban/${c.id}`)} /> },
  ];
  return <DataTable
    // no export: the screen has its own Excel button
    noExport
    columns={cols} rows={list.rows} rowKey={(c) => c.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
    search={{ ...list.search, placeholder: 'Tìm số hợp đồng, mã căn, khách hàng…' }} wide actions={<div className="flex flex-wrap items-center gap-2">{bar}</div>} onRowClick={(c) => router.push(`/hop-dong-ban/${c.id}`)} emptyText="Chưa có hợp đồng nào thanh lý" />;
}

const vnDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

function TerminationSheet({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data: t, reload } = useData<Detail>(`/api/sale/terminations/${id}`);
  const [form, setForm] = useState<'legal' | 'sheet' | 'refund' | 'edit' | 'khoi' | null>(null);
  const [busy, setBusy] = useState(false);
  if (!t) return <SheetContent title="Đề nghị"><Skeleton className="h-64" /></SheetContent>;
  const done = () => { setForm(null); reload(); onChanged(); };
  const act = async (path: string, ok: string) => {
    setBusy(true);
    try { await api(`/api/sale/terminations/${id}${path}`, { method: 'POST' }); toast.success(ok); done(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value}</span></div>;
  if (!t.ban) return <KhoiSheet t={t} row={row} busy={busy} act={act} done={done} form={form} setForm={setForm} />;
  return (
    <SheetContent title={`${t.kindLabel} ${t.code}`} description={t.statusLabel} size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {t.can.legal && <Button onClick={() => setForm('legal')}><Scale />Ý kiến pháp lý</Button>}
          {t.can.sheet && <Button onClick={() => setForm('sheet')}><Banknote />Bảng tính phạt, hoàn tiền</Button>}
          {t.can.submit && <Button variant="primary" disabled={busy || !t.legalAt || !t.sheetAt} onClick={() => act('/submit', 'Đã trình Tổng giám đốc')}><Send />Trình Tổng giám đốc</Button>}
          {t.can.withdraw && <Button disabled={busy} onClick={() => act('/withdraw', 'Đã rút về')}><Undo2 />Rút về</Button>}
          {t.can.toAccounting && <Button variant="primary" disabled={busy} onClick={() => act('/to-accounting', 'Đã bàn giao hồ sơ cho kế toán')}><FolderInput />Bàn giao hồ sơ cho kế toán</Button>}
          {t.can.refund && <Button variant="primary" onClick={() => setForm('refund')}><Banknote />Ghi hoàn tiền</Button>}
          {t.can.edit && <Button onClick={() => setForm('edit')}><Pencil />Sửa</Button>}
          <UnitRecordLinks unit={t.unit} contract={t.contract?.id} />
        </div>
      }>
      <SaleRecordTabs entity="termination" id={t.id}>
      <div className="flex flex-col gap-4">
        <div>
          {row('Căn', `${t.unit.code} · ${t.unit.kind}`)}
          {t.customer && row('Khách hàng', `${t.customer.name} · ${t.customer.phone}`)}
          {t.booking && row('Booking', <Link className="text-link underline" href={`/booking?id=${t.booking.id}`}>{t.booking.code}</Link>)}
          {t.contract && row('Hợp đồng', <Link className="text-link underline" href={`/hop-dong-ban/${t.contract.id}`}>{t.contract.code}</Link>)}
          {row('Lý do', t.reason)}
          {t.retention && row('Kết quả gặp khách giữ giao dịch', t.retention)}
          {t.swapUnit && row('Đổi sang căn', `${t.swapUnit.code} (dự án ${t.swapUnit.projectCode})`)}
          {t.newCustomer && row('Khách mới', `${t.newCustomer.name} · ${t.newCustomer.phone}`)}
          {row('Người lập', t.createdBy ?? '—')}
        </div>
        <div>
          <h3 className="mb-1 text-base font-semibold text-navy">Ý kiến pháp lý</h3>
          {t.legalAt ? <p className="whitespace-pre-wrap text-sm">{t.legalOpinion}<span className="block text-xs text-muted">{t.legalBy} · {formatDate(t.legalAt)}</span></p> : <p className="text-sm text-faint">Chờ Pháp chế</p>}
        </div>
        <div>
          <h3 className="mb-1 text-base font-semibold text-navy">Bảng tính của Kế toán Ban</h3>
          {row('Đã thu', formatMoney(t.paid))}
          {t.sheetAt ? (
            <>
              {row('Khoản phạt', formatMoney(t.penalty))}
              {Number(t.waived) > 0 && row('Miễn giảm phạt', formatMoney(t.waived))}
              {Number(t.deduction) > 0 && row('Khấu trừ khác', `${formatMoney(t.deduction)} · ${t.deductionNote}`)}
              {t.refundPlanOn && row('Ngày dự kiến chi', formatDate(t.refundPlanOn))}
              {row('Hoàn lại khách', <span className="font-semibold text-navy">{formatMoney(t.refund)}</span>)}
              {row('Người lập bảng tính', `${t.sheetBy} · ${formatDate(t.sheetAt)}`)}
            </>
          ) : <p className="text-sm text-faint">Chờ Kế toán Ban</p>}
        </div>
        {t.accountingAt && row('Bàn giao hồ sơ cho kế toán', `${t.accountingBy ?? ''} · ${formatDate(t.accountingAt)}`)}
        {t.approvalRequestId && row('Phê duyệt', <Link className="text-link underline" href={`/phe-duyet/${t.approvalRequestId}`}>Xem hồ sơ duyệt</Link>)}
        {t.refundOn && (
          <div>
            {row('Ngày ký biên bản thanh lý', formatDate(t.signedOn))}
            {row('Ngày hoàn tiền', formatDate(t.refundOn))}
            {t.refundRef && row('Mã giao dịch', t.refundRef)}
            {row('Người ghi', t.refundBy ?? '—')}
          </div>
        )}
        <div>
          <h3 className="mb-1 text-base font-semibold text-navy">Hồ sơ: văn bản đề nghị, biên bản làm việc, biên bản thanh lý đã ký, chứng từ hoàn tiền</h3>
          <Attachments ownerType="saletermination" ownerId={id} canEdit={t.can.files} />
        </div>
      </div>
      </SaleRecordTabs>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form === 'legal' && <LegalForm t={t} onDone={done} />}
        {form === 'sheet' && <SheetForm t={t} onDone={done} />}
        {form === 'refund' && <RefundForm t={t} onDone={done} />}
        {form === 'edit' && <EditForm t={t} onDone={done} />}
      </Dialog>
    </SheetContent>
  );
}

/** A Khối request (their cancel_req): customer, request, hand-over to accounting and pay-out follow-up; approved in the approvals inbox. */
function KhoiSheet({ t, row, busy, act, done, form, setForm }: { t: Detail; row: (l: string, v: React.ReactNode) => React.ReactNode; busy: boolean; act: (path: string, ok: string) => void; done: () => void; form: string | null; setForm: (f: 'refund' | 'khoi' | null) => void }) {
  const head = (s: string) => <h3 className="mt-2 mb-1 text-base font-semibold text-navy">{s}</h3>;
  return (
    <SheetContent title={`${t.kindLabel} ${t.code}`} description={t.statusLabel} size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {t.can.submit && <Button variant="primary" disabled={busy} onClick={() => act('/submit', 'Đã trình duyệt')}><Send />Trình duyệt</Button>}
          {t.can.withdraw && <Button disabled={busy} onClick={() => act('/withdraw', 'Đã rút về')}><Undo2 />Rút về</Button>}
          {(t.can.edit || t.can.track) && <Button onClick={() => setForm('khoi')}><Pencil />Sửa</Button>}
          {t.can.toAccounting && <Button variant="primary" disabled={busy} onClick={() => act('/to-accounting', 'Đã bàn giao hồ sơ cho kế toán')}><FolderInput />Bàn giao hồ sơ cho kế toán</Button>}
          {t.can.refund && <Button variant="primary" onClick={() => setForm('refund')}><Banknote />Ghi chi trả</Button>}
          {t.can.recalc && <Button disabled={busy} onClick={() => act('/recalc', 'Đã tính lại theo phiếu thu')}><RotateCw />Tính lại tự động</Button>}
          <Button onClick={() => printRequest(t)}><Printer />In phiếu đề nghị</Button>
          <UnitRecordLinks unit={t.unit} contract={t.contract?.id} />
        </div>
      }>
      <SaleRecordTabs entity="termination" id={t.id} ownerType="saletermination" canAttach={t.can.files}>
        <div className="flex flex-col">
          {head('1. Thông tin khách hàng')}
          {row('Mã căn hộ', `${t.unit.code} · ${t.unit.kind}`)}
          {row('Mã hợp đồng', t.contract ? <Link className="text-link underline" href={`/hop-dong-ban/${t.contract.id}`}>{t.contract.code}</Link> : '—')}
          {row('Phiếu giữ chỗ', t.booking ? <Link className="text-link underline" href={`/booking?id=${t.booking.id}`}>{t.booking.code}</Link> : '—')}
          {row('Họ tên khách hàng', t.customer?.name ?? '—')}
          {row('Số điện thoại', t.customer?.phone || '—')}
          {row('Dự án', t.project)}
          {head('2. Nội dung đề nghị')}
          {row('Loại đề nghị', t.kindLabel)}
          {t.swapUnit && row('Căn mới', `${t.swapUnit.code} (dự án ${t.swapUnit.projectCode})`)}
          {t.newCustomer && row('Khách hàng mới', `${t.newCustomer.name} · ${t.newCustomer.phone}`)}
          {row('Phương án xử lý', [PLAN[t.moneyPlan], t.moneyNote].filter(Boolean).join(': '))}
          {row('Tổng tiền đã thu (đồng)', formatMoney(t.paid))}
          {row('Các khoản khấu trừ (đồng)', Number(t.deduction) ? `${formatMoney(t.deduction)}${t.deductionNote ? ` · ${t.deductionNote}` : ''}` : '0')}
          {row('Số tiền phải hoàn trả (đồng)', <span className="font-semibold text-navy">{formatMoney(t.refund)}</span>)}
          {row('Số tiền đã chi trả (đồng)', formatMoney(t.paidOut))}
          {row('Ngày thanh lý', t.signedOn ? formatDate(t.signedOn) : '—')}
          {row('Ngày dự kiến chi trả', t.refundPlanOn ? formatDate(t.refundPlanOn) : '—')}
          {row('Lý do', t.reason)}
          {head('3. Chuyển xử lý')}
          {row('Bộ phận tiếp nhận xử lý', t.handlerDept)}
          {row('Hồ sơ kèm theo', t.papers || '—')}
          {row('Ghi chú', t.note || '—')}
          {head('Theo dõi thanh lý & chi trả')}
          {row('Số ngày chi trả tiền', t.waitDays)}
          {row('Tình trạng bàn giao hồ sơ cho kế toán', t.accountingAt ? `Đã bàn giao · ${formatDate(t.accountingAt)}${t.accountingBy ? ` · ${t.accountingBy}` : ''}` : 'Chưa bàn giao')}
          {row('Trạng thái chi trả', PAY[t.payStatus].label)}
          {row('Ngày chi tiền thực tế', t.refundOn ? formatDate(t.refundOn) : '—')}
          {t.approvalRequestId && row('Phê duyệt', <Link className="text-link underline" href={`/phe-duyet/${t.approvalRequestId}`}>Xem hồ sơ duyệt</Link>)}
          {row('Người lập', t.createdBy ?? '—')}
        </div>
      </SaleRecordTabs>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form === 'refund' && <RefundForm t={t} onDone={done} />}
        {form === 'khoi' && <KhoiForm t={t} onDone={done} />}
      </Dialog>
    </SheetContent>
  );
}

/** Their «In phiếu đề nghị»: the three parts of the request and the three signatures. */
function printRequest(t: Detail) {
  printText(`Phiếu đề nghị ${t.code}`, [
    `PHIẾU ĐỀ NGHỊ ${t.kindLabel.toUpperCase()}`, `Số: ${t.code}`, '',
    '1. THÔNG TIN KHÁCH HÀNG', `Họ tên: ${t.customer?.name ?? ''}    Điện thoại: ${t.customer?.phone ?? ''}`, `Dự án: ${t.project}    Mã căn hộ: ${t.unit.code}`,
    `Hợp đồng: ${t.contract?.code ?? '—'}    Phiếu giữ chỗ: ${t.booking?.code ?? '—'}`, '',
    '2. NỘI DUNG ĐỀ NGHỊ', `Loại đề nghị: ${t.kindLabel}`, ...(t.swapUnit ? [`Căn mới: ${t.swapUnit.code}`] : []), ...(t.newCustomer ? [`Khách hàng mới: ${t.newCustomer.name}`] : []),
    `Phương án xử lý: ${[PLAN[t.moneyPlan], t.moneyNote].filter(Boolean).join(': ')}`, `Tổng tiền đã thu: ${formatMoney(t.paid)} đồng`, `Các khoản khấu trừ: ${formatMoney(t.deduction)} đồng${t.deductionNote ? ` (${t.deductionNote})` : ''}`,
    `Số tiền phải hoàn trả: ${formatMoney(t.refund)} đồng`, `Lý do: ${t.reason}`, '',
    '3. CHUYỂN XỬ LÝ', `Bộ phận tiếp nhận: ${t.handlerDept}`, `Hồ sơ kèm theo: ${t.papers}`, '',
    'NGƯỜI LẬP                  BỘ PHẬN KIỂM TRA                  NGƯỜI PHÊ DUYỆT',
  ].join('\n'));
}

const loadHolds = (q: string) => api<Page<{ id: string; code: string; status: string; unit: { code: string }; customer: { name: string } }>>(`/api/sale/bookings?size=20&q=${encodeURIComponent(q)}`)
  .then((r) => r.items.filter((b) => ['HELD', 'DEPOSITED', 'EXPIRED'].includes(b.status)).map((b) => ({ value: b.id, label: `${b.customer.name} · căn ${b.unit.code}`, hint: b.code })));
const loadSigned = (q: string) => api<Page<{ id: string; code: string; contractNo: string | null; unit: { code: string }; customer: { name: string } }>>(`/api/sale/contracts?size=20&status=SIGNED&q=${encodeURIComponent(q)}`)
  .then((r) => r.items.map((c) => ({ value: c.id, label: `${c.customer.name} · căn ${c.unit.code}`, hint: c.contractNo ?? c.code })));

/** Their cancel_req form for Khối projects; once sent, only the follow-up of the pay-out still changes. */
function KhoiForm({ t, onDone }: { t?: Detail; onDone: (id?: string) => void }) {
  const track = !!t && t.status !== 'DRAFT';
  const [from, setFrom] = useState<'booking' | 'contract'>(t?.contract ? 'contract' : 'booking');
  const [deal, setDeal] = useState<{ id: string | null; label: string | null }>({ id: null, label: null });
  const [f, setF] = useState({
    requestKind: (t?.requestKind || (t?.contract ? 'LIQUIDATE' : 'CANCEL')) as Request, moneyPlan: t?.moneyPlan ?? 'REFUND', moneyNote: t?.moneyNote ?? '', reason: t?.reason ?? '',
    deduction: t ? Number(t.deduction) || null : null, deductionNote: t?.deductionNote ?? '', refund: t ? Number(t.refund) : null as number | null,
    handlerDept: t?.handlerDept ?? 'Phòng Kế toán', papers: t?.papers ?? 'Đơn đề nghị của khách hàng; bản gốc hợp đồng / phiếu đăng ký; phiếu thu đã nộp', note: t?.note ?? '', waitDays: t?.waitDays ?? 30, refundPlanOn: t?.refundPlanOn ?? '',
    swap: { id: t?.swapUnit?.id ?? null, label: t?.swapUnit?.code ?? null }, buyer: { id: t?.newCustomer?.id ?? null, label: t?.newCustomer?.name ?? null },
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const body = {
      reason: f.reason, requestKind: f.requestKind, moneyPlan: f.moneyPlan, moneyNote: f.moneyNote, deduction: f.deduction ?? 0, deductionNote: f.deductionNote, ...(f.refund !== null && { refund: f.refund }),
      handlerDept: f.handlerDept, papers: f.papers, note: f.note, waitDays: f.waitDays, refundPlanOn: f.refundPlanOn || null, swapUnitId: f.swap.id, newCustomerId: f.buyer.id,
    };
    try {
      const r = await api<{ id: string }>(t ? `/api/sale/terminations/${t.id}` : '/api/sale/terminations', { method: t ? 'PATCH' : 'POST', body: t ? body : { ...body, [from === 'booking' ? 'bookingId' : 'contractId']: deal.id } });
      toast.success(t ? 'Đã lưu đề nghị' : 'Đã lập đề nghị');
      onDone(t ? undefined : r.id);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const ok = f.reason.trim().length >= 5 && (!!t || !!deal.id) && (f.moneyPlan !== 'OTHER' || !!f.moneyNote.trim()) && (f.requestKind !== 'SWAP_UNIT' || !!f.swap.id) && (f.requestKind !== 'SWAP_CUSTOMER' || !!f.buyer.id);
  return (
    <DialogContent title={t ? `Sửa đề nghị ${t.code}` : 'Tạo đề nghị hủy giao dịch – đổi căn – đổi khách – thanh lý'} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
      <div className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto">
        {!track && <>
          {!t && <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Lập từ" htmlFor="kf"><Select id="kf" value={from} onChange={(v) => { setFrom(v as 'booking' | 'contract'); setDeal({ id: null, label: null }); set({ requestKind: v === 'contract' ? 'LIQUIDATE' : 'CANCEL' }); }} options={[{ value: 'booking', label: 'Phiếu giữ chỗ' }, { value: 'contract', label: 'Hợp đồng đã ký' }]} /></Field>
            <Field label={from === 'booking' ? 'Phiếu giữ chỗ' : 'Mã hợp đồng'} htmlFor="kd"><SearchSelect id="kd" value={deal.id} label={deal.label} load={from === 'booking' ? loadHolds : loadSigned} onChange={(v, o) => setDeal({ id: v, label: o?.label ?? null })} placeholder="Tìm mã, mã căn, khách hàng…" /></Field>
          </div>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Loại đề nghị" htmlFor="kk"><Select id="kk" value={f.requestKind} onChange={(v) => set({ requestKind: v as Request })} options={Object.entries(REQUEST).map(([value, label]) => ({ value, label }))} /></Field>
            {f.requestKind === 'SWAP_UNIT' && <Field label="Căn mới" htmlFor="ku"><SearchSelect id="ku" value={f.swap.id} label={f.swap.label} load={loadUnitOptions} clearable onChange={(v, o) => set({ swap: { id: v, label: o?.label ?? null } })} placeholder="Tìm mã căn còn bán…" /></Field>}
            {f.requestKind === 'SWAP_CUSTOMER' && <Field label="Khách hàng mới" htmlFor="kc"><SearchSelect id="kc" value={f.buyer.id} label={f.buyer.label} load={loadCustomers} clearable onChange={(v, o) => set({ buyer: { id: v, label: o?.label ?? null } })} placeholder="Tìm tên, số điện thoại…" /></Field>}
            <Field label="Phương án xử lý" htmlFor="kp"><Select id="kp" value={f.moneyPlan} onChange={(v) => set({ moneyPlan: v as Plan })} options={Object.entries(PLAN).map(([value, label]) => ({ value, label }))} /></Field>
            {f.moneyPlan === 'OTHER' && <Field label="Diễn giải phương án khác" htmlFor="kn"><Input id="kn" value={f.moneyNote} onChange={(e) => set({ moneyNote: e.target.value })} /></Field>}
            <Field label="Các khoản khấu trừ (đồng)" htmlFor="kde"><MoneyInput id="kde" value={f.deduction} onChange={(v) => set({ deduction: v })} /></Field>
            {!!f.deduction && <Field label="Diễn giải khấu trừ" htmlFor="kdn"><Input id="kdn" value={f.deductionNote} onChange={(e) => set({ deductionNote: e.target.value })} /></Field>}
            <Field label="Số tiền phải hoàn trả (đồng)" htmlFor="kr"><MoneyInput id="kr" value={f.refund} placeholder="Để trống = đã thu trừ khấu trừ" onChange={(v) => set({ refund: v })} /></Field>
          </div>
          <Field label="Lý do" htmlFor="kl"><Textarea id="kl" rows={2} value={f.reason} onChange={(e) => set({ reason: e.target.value })} /></Field>
        </>}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bộ phận tiếp nhận xử lý" htmlFor="kb"><SuggestInput id="kb" value={f.handlerDept} options={DEPTS} onChange={(v) => set({ handlerDept: v })} /></Field>
          <Field label="Số ngày chi trả tiền" htmlFor="kw"><Input id="kw" inputMode="numeric" value={String(f.waitDays)} onChange={(e) => set({ waitDays: Number(e.target.value.replace(/\D/g, '') || 0) })} /></Field>
          <Field label="Ngày dự kiến chi trả" htmlFor="kpd"><DatePicker id="kpd" value={f.refundPlanOn} clearable onChange={(v) => set({ refundPlanOn: v })} /></Field>
        </div>
        <Field label="Hồ sơ kèm theo" htmlFor="kh"><Textarea id="kh" rows={2} value={f.papers} onChange={(e) => set({ papers: e.target.value })} /></Field>
        <Field label="Ghi chú" htmlFor="kg"><Textarea id="kg" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      </div>
    </DialogContent>
  );
}

function useSave(path: string, ok: string, onDone: () => void, method = 'POST') {
  const [busy, setBusy] = useState(false);
  const save = async (body: unknown) => {
    setBusy(true);
    try { await api(path, { method, body }); toast.success(ok); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, save };
}

function LegalForm({ t, onDone }: { t: Detail; onDone: () => void }) {
  const [opinion, setOpinion] = useState(t.legalOpinion);
  const { busy, save } = useSave(`/api/sale/terminations/${t.id}/legal`, 'Đã ghi ý kiến pháp lý', onDone);
  return (
    <DialogContent title="Ý kiến pháp lý" footer={<Button variant="primary" disabled={busy || opinion.trim().length < 5} onClick={() => save({ opinion })}>Lưu</Button>}>
      <Field label="Căn cứ hợp đồng và mức xử lý" htmlFor="o"><Textarea id="o" rows={6} value={opinion} onChange={(e) => setOpinion(e.target.value)} /></Field>
    </DialogContent>
  );
}

function SheetForm({ t, onDone }: { t: Detail; onDone: () => void }) {
  const [penalty, setPenalty] = useState<number | null>(t.sheetAt ? Number(t.penalty) : null);
  const [waived, setWaived] = useState<number | null>(t.sheetAt ? Number(t.waived) : 0);
  const [refund, setRefund] = useState<number | null>(t.sheetAt ? Number(t.refund) : null);
  const [deduction, setDeduction] = useState<number | null>(Number(t.deduction) || null);
  const [deductionNote, setDeductionNote] = useState(t.deductionNote);
  const [planOn, setPlanOn] = useState(t.refundPlanOn ?? '');
  const { busy, save } = useSave(`/api/sale/terminations/${t.id}/sheet`, 'Đã lưu bảng tính', onDone);
  const kept = (penalty ?? 0) - (waived ?? 0) + (deduction ?? 0);
  return (
    <DialogContent title="Bảng tính phạt và hoàn tiền" footer={<Button variant="primary" disabled={busy || penalty === null || refund === null || (!!deduction && !deductionNote.trim())} onClick={() => save({ penalty, waived: waived ?? 0, refund, deduction: deduction ?? 0, deductionNote, refundPlanOn: planOn || null })}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">Đã thu của khách: {formatMoney(t.paid)}</p>
        <Field label="Khoản phạt, khấu trừ (đồng)" htmlFor="p"><MoneyInput id="p" value={penalty} onChange={(v) => { setPenalty(v); if (refund === null) setRefund(Math.max(0, Number(t.paid) - (v ?? 0))); }} /></Field>
        <Field label="Đề nghị miễn giảm phạt (đồng)" htmlFor="w"><MoneyInput id="w" value={waived} onChange={setWaived} /></Field>
        <Field label="Khấu trừ khác (đồng)" htmlFor="dd"><MoneyInput id="dd" value={deduction} onChange={setDeduction} /></Field>
        {!!deduction && <Field label="Diễn giải khấu trừ" htmlFor="dn"><Input id="dn" value={deductionNote} placeholder="Phí môi giới, phí quản lý đã dùng…" onChange={(e) => setDeductionNote(e.target.value)} /></Field>}
        <Field label="Hoàn lại khách (đồng)" htmlFor="r"><MoneyInput id="r" value={refund} onChange={setRefund} /></Field>
        <Button size="sm" onClick={() => setRefund(Math.max(0, Number(t.paid) - kept))}>Tính lại: đã thu trừ phạt sau miễn giảm và khấu trừ</Button>
        <Field label="Ngày dự kiến chi" htmlFor="pl"><DatePicker id="pl" value={planOn} clearable onChange={setPlanOn} /></Field>
      </div>
    </DialogContent>
  );
}

function RefundForm({ t, onDone }: { t: Detail; onDone: () => void }) {
  const [signedOn, setSignedOn] = useState('');
  const [refundOn, setRefundOn] = useState(today());
  const [refundRef, setRef] = useState('');
  const { busy, save } = useSave(`/api/sale/terminations/${t.id}/refund`, 'Đã ghi hoàn tiền', onDone);
  return (
    <DialogContent title={`Ghi hoàn tiền ${formatMoney(t.refund)}`} footer={<Button variant="primary" disabled={busy || !signedOn || !refundOn || (Number(t.refund) > 0 && !refundRef.trim())} onClick={() => save({ signedOn, refundOn, refundRef })}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Ngày ký biên bản thanh lý" htmlFor="s"><DatePicker id="s" value={signedOn} onChange={setSignedOn} /></Field>
        <Field label="Ngày hoàn tiền" htmlFor="d"><DatePicker id="d" value={refundOn} onChange={setRefundOn} /></Field>
        <Field label="Mã giao dịch chuyển khoản" htmlFor="r"><Input id="r" value={refundRef} onChange={(e) => setRef(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function EditForm({ t, onDone }: { t: Detail; onDone: () => void }) {
  const [reason, setReason] = useState(t.reason);
  const [retention, setRetention] = useState(t.retention);
  const [swap, setSwap] = useState<{ id: string | null; label: string | null }>({ id: t.swapUnit?.id ?? null, label: t.swapUnit?.code ?? null });
  const [buyer, setBuyer] = useState<{ id: string | null; label: string | null }>({ id: t.newCustomer?.id ?? null, label: t.newCustomer?.name ?? null });
  const { busy, save } = useSave(`/api/sale/terminations/${t.id}`, 'Đã lưu', onDone, 'PATCH');
  const drop = useSave(`/api/sale/terminations/${t.id}`, 'Đã hủy đề nghị', onDone, 'DELETE');
  return (
    <DialogContent title="Sửa đề nghị" footer={<div className="flex gap-2"><Button variant="danger" disabled={drop.busy} onClick={() => drop.save(undefined)}>Hủy đề nghị</Button><Button variant="primary" disabled={busy || reason.trim().length < 5} onClick={() => save({ reason, retention, swapUnitId: swap.id, newCustomerId: buyer.id })}>Lưu</Button></div>}>
      <div className="flex flex-col gap-3">
        <Field label="Lý do" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field label="Kết quả gặp khách giữ giao dịch" htmlFor="k"><Textarea id="k" rows={3} value={retention} onChange={(e) => setRetention(e.target.value)} /></Field>
        <Field label="Đổi căn: căn mới" htmlFor="su"><SearchSelect id="su" value={swap.id} label={swap.label} load={loadUnitOptions} clearable onChange={(v, o) => setSwap({ id: v, label: o?.label ?? null })} placeholder="Tìm mã căn đang mở bán…" /></Field>
        <Field label="Khách mới (khi chuyển cho người khác)" htmlFor="nc"><SearchSelect id="nc" value={buyer.id} label={buyer.label} load={loadCustomers} clearable onChange={(v, o) => setBuyer({ id: v, label: o?.label ?? null })} placeholder="Tìm tên, số điện thoại…" /></Field>
      </div>
    </DialogContent>
  );
}

/** Opened from a deposited booking or a signed contract of a Ban project. */
export function TerminationRequest({ bookingId, contractId, title, onDone }: { bookingId?: string; contractId?: string; title: string; onDone: (id?: string) => void }) {
  const [reason, setReason] = useState('');
  const [retention, setRetention] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const t = await api<{ id: string }>('/api/sale/terminations', { method: 'POST', body: { bookingId, contractId, reason, retention } }); toast.success('Đã lập đề nghị; Pháp chế và Kế toán Ban được báo'); onDone(t.id); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={title} footer={<Button variant="primary" disabled={busy || reason.trim().length < 5} onClick={save}>Lập đề nghị</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Lý do (theo văn bản đề nghị của khách hoặc hồ sơ vi phạm)" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field label="Kết quả gặp khách giữ giao dịch" htmlFor="k"><Textarea id="k" rows={3} value={retention} placeholder="Đổi sản phẩm, giãn tiến độ trong khung…" onChange={(e) => setRetention(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
