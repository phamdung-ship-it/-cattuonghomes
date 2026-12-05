'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, formatMoneyShort, Input, MoneyInput, PageHeader, RowAction, RowActions, Select, Sheet, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { ArrowLeft, CheckCheck, ListChecks, ExternalLink, FileSignature, Hourglass, Pencil, Plus, Send, Undo2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Appendices } from '@/components/appendices';
import { Attachments } from '@/components/attachments';
import { TracePanel } from '@/components/trace';
import { ContractChecks } from '@/components/voucher-checks';
import { CONTRACT_STATUS, flagTone, options, STAGE } from '@/lib/contracts';
import { vnDate } from '@/lib/schedule';
import { ContractForm, type Contract } from '../contracts-screen';

type RecordStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';
interface Approval { status: RecordStatus; requestId: string | null }
interface Acceptance extends Approval { id: string; number: number; kind: AcceptanceKind; minutesOn: string; fromOn: string | null; toOn: string | null; minutesRef: string; valueBeforeTax: string; tax: string; value: string; extraValue: string; appendixId: string | null; note: string; cumulative: string; percent: number | null }
interface Advance extends Approval { id: string; number: number; requestedOn: string; docsCompleteOn: string | null; amount: string; documentRef: string; note: string; recovered: string; outstanding: string; percent: number | null }
interface Invoice extends Approval { id: string; symbol: string; number: string; issuedOn: string; kind: InvoiceKind; sellerTaxCode: string; sellerName: string; beforeTax: string; vatRate: number | null; tax: string; total: string; acceptanceId: string | null; advanceId: string | null; claimId: string | null; checked: boolean; note: string }
interface Event { id: string; kind: EventKind; on: string; effectiveOn: string | null; reason: string; basisRef: string; sunkCost: boolean }
interface LedgerEntry { id: string | null; on: string | null; kind: string; kindLabel: string; refCode: string | null; description: string; debit: string; credit: string; info: string | null; balance: string }
interface Overview {
  stage: { code: string; label: string }; costCode: { code: string; name: string } | null; flags: { code: string; label: string }[];
  cards: { effective: string; accepted: string; approvedSpend: string | null; paid: string; advanceBalance: string; retained: string; pending: number; pendingAmount: string };
  acceptances: Acceptance[]; advances: Advance[]; invoices: Invoice[]; events: Event[];
  ledger: { entries: LedgerEntry[]; debit: string; credit: string; balance: string; payable: string; overpaid: string };
}
interface Claim { id: string; number: number; periodTo: string; status: 'SUBMITTED' | 'CONFIRMED' | 'APPROVED' | 'REJECTED'; completed: string; current: string; recovery: string; retention: string; penalty: string; requested: string }
interface Item { id: string; code: string; name: string; unit: string; quantity: string; extraQuantity: string; unitPrice: string; accepted: string; amount: string }
interface Book { items: Item[]; claims: Claim[] }

type AcceptanceKind = 'PERIOD' | 'COMPLETION' | 'TERMINATION';
type InvoiceKind = 'ADVANCE' | 'ACCEPTANCE' | 'SETTLEMENT' | 'ADJUSTMENT' | 'OTHER';
type EventKind = 'SIGNED' | 'STARTED' | 'EXTENDED' | 'SUSPENDED' | 'RESUMED' | 'COMPLETED' | 'TERMINATED' | 'LIQUIDATED' | 'OTHER';
const ACCEPTANCE_KIND: Record<AcceptanceKind, string> = { PERIOD: 'Theo kỳ', COMPLETION: 'Hoàn thành HĐ', TERMINATION: 'Khối lượng đã làm khi chấm dứt' };
const INVOICE_KIND: Record<InvoiceKind, string> = { ADVANCE: 'Tạm ứng', ACCEPTANCE: 'Nghiệm thu', SETTLEMENT: 'Quyết toán', ADJUSTMENT: 'Điều chỉnh', OTHER: 'Khác' };
const EVENT_KIND: Record<EventKind, string> = {
  SIGNED: 'Ký hợp đồng', STARTED: 'Khởi công, bắt đầu thực hiện', EXTENDED: 'Gia hạn', SUSPENDED: 'Tạm dừng', RESUMED: 'Tiếp tục thực hiện', COMPLETED: 'Hoàn thành',
  TERMINATED: 'Chấm dứt trước hạn', LIQUIDATED: 'Thanh lý', OTHER: 'Khác',
};
const CLAIM: Record<Claim['status'], { label: string; tone: 'warning' | 'info' | 'success' | 'neutral' }> = {
  SUBMITTED: { label: 'Chờ xác nhận khối lượng', tone: 'warning' }, CONFIRMED: { label: 'Chờ duyệt giá trị', tone: 'info' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Trả lại', tone: 'neutral' },
};
type Tab = 'thong-tin' | 'phu-luc' | 'nghiem-thu' | 'tam-ung' | 'thanh-toan' | 'khoi-luong' | 'hoa-don' | 'su-kien' | 'cong-no' | 'van-ban' | 'chung-tu' | 'lich-su';
const TABS: Tab[] = ['thong-tin', 'phu-luc', 'nghiem-thu', 'tam-ung', 'thanh-toan', 'khoi-luong', 'hoa-don', 'su-kien', 'cong-no', 'van-ban', 'chung-tu', 'lich-su'];
const short = (v: string | number) => formatMoneyShort(Number(v));
const whole = (v: number | null) => (v === null ? undefined : String(Math.round(v)));

/** MN-09 → SCR-T3-05: one contract with every record the Khối's app keeps on it, one tab each. */
export function ContractScreen({ id, canEdit, canPay }: { id: string; canEdit: boolean; canPay: boolean }) {
  const router = useRouter();
  const params = useSearchParams();
  const { data: c, reload: reloadContract } = useData<Contract>(`/api/contracts/${id}`);
  const { data: o, reload: reloadOverview } = useData<Overview>(`/api/contracts/${id}/overview`);
  const initial = params.get('tab') as Tab | null;
  const [tab, setTab] = useState<Tab>(initial && TABS.includes(initial) ? initial : 'thong-tin');
  const [editing, setEditing] = useState(false);
  const [dry, setDry] = useState(false);
  const book = useData<Book>(tab === 'thanh-toan' || tab === 'khoi-luong' || tab === 'hoa-don' ? `/api/payments/${id}` : null);
  const reload = () => { reloadContract(); reloadOverview(); };
  if (!c || !o) return <><PageHeader title="Hợp đồng" /><Skeleton className="h-96" /></>;
  const open = c.status === 'ACTIVE' || c.status === 'SUSPENDED';
  const tabs = [
    { value: 'thong-tin' as Tab, label: 'Thông tin' }, { value: 'phu-luc' as Tab, label: 'PLHĐ' },
    { value: 'nghiem-thu' as Tab, label: 'Nghiệm thu', count: o.acceptances.length }, { value: 'tam-ung' as Tab, label: 'Tạm ứng', count: o.advances.length },
    { value: 'thanh-toan' as Tab, label: 'Thanh toán' }, { value: 'khoi-luong' as Tab, label: 'Khối lượng' },
    { value: 'hoa-don' as Tab, label: 'Hóa đơn', count: o.invoices.length }, { value: 'su-kien' as Tab, label: 'Sự kiện', count: o.events.length },
    { value: 'cong-no' as Tab, label: 'Công nợ' }, { value: 'van-ban' as Tab, label: 'Văn bản' }, { value: 'chung-tu' as Tab, label: 'Chứng từ' }, { value: 'lich-su' as Tab, label: 'Lịch sử' },
  ];
  return (
    <>
      <PageHeader
        title={c.number ?? c.name}
        description={`${c.name} · ${c.contractor}`}
        actions={
          <>
            <Button size="sm" onClick={() => router.push('/so-hop-dong')}><ArrowLeft />Danh sách</Button>
            <Button size="sm" onClick={() => setDry(true)}><ListChecks />Kiểm tra lũy kế</Button>
            {canEdit && <Button size="sm" variant="primary" onClick={() => setEditing(true)}><Pencil />Sửa hợp đồng</Button>}
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {CONTRACT_STATUS[c.status].label !== o.stage.label && <Badge tone={CONTRACT_STATUS[c.status].tone}>{CONTRACT_STATUS[c.status].label}</Badge>}
        <Badge tone={STAGE[o.stage.code]?.tone ?? 'neutral'}>{o.stage.label}</Badge>
        {o.costCode && <Badge tone="info" title={o.costCode.name}>{o.costCode.code}</Badge>}
        {o.flags.map((f) => <Badge key={f.code} tone={flagTone(f.code)}>{f.label}</Badge>)}
      </div>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Giá HĐ hiệu lực" value={short(o.cards.effective)} hint={`Đang giữ lại ${short(o.cards.retained)}`} icon={FileSignature} tone="info" />
        <StatCard label="Nghiệm thu lũy kế" value={short(o.cards.accepted)} icon={CheckCheck} tone="success" onClick={() => setTab('nghiem-thu')} active={tab === 'nghiem-thu'} />
        <StatCard label="Đã duyệt chi" value={o.cards.approvedSpend === null ? '—' : short(o.cards.approvedSpend)} hint={`Đã chi ${short(o.cards.paid)} · dư tạm ứng ${short(o.cards.advanceBalance)}`} icon={Wallet} tone="success" onClick={() => setTab('cong-no')} active={tab === 'cong-no'} />
        <StatCard label="Đề nghị đang xử lý" value={`${o.cards.pending} hồ sơ`} hint={o.cards.pending ? short(o.cards.pendingAmount) : undefined} icon={Hourglass} tone={o.cards.pending ? 'warning' : 'success'} onClick={() => setTab('thanh-toan')} active={tab === 'thanh-toan'} />
      </div>
      <Tabs className="mb-4" tabs={tabs} value={tab} onChange={setTab} />
      {tab === 'thong-tin' && <Info c={c} o={o} />}
      {tab === 'phu-luc' && (c.status === 'DRAFT' ? <p className="text-sm text-muted">Hợp đồng chưa ký.</p> : <Appendices contractId={id} canEdit={canEdit} />)}
      {tab === 'nghiem-thu' && <AcceptancesTab id={id} rows={o.acceptances} effective={o.cards.effective} canAdd={canPay && open} startOpen={params.get('them') === '1'} onChange={reload} />}
      {tab === 'tam-ung' && <AdvancesTab id={id} rows={o.advances} canAdd={canPay && open} startOpen={params.get('them') === '1'} onChange={reload} />}
      {tab === 'thanh-toan' && <ClaimsTab id={id} project={c.projectCode} claims={book.data?.claims} construction={c.kind === 'CONSTRUCTION'} />}
      {tab === 'khoi-luong' && <ItemsTab id={id} project={c.projectCode} items={book.data?.items} effective={o.cards.effective} retained={o.cards.retained} advance={o.cards.advanceBalance} construction={c.kind === 'CONSTRUCTION'} />}
      {tab === 'hoa-don' && <InvoicesTab id={id} rows={o.invoices} acceptances={o.acceptances} advances={o.advances} claims={book.data?.claims ?? []} canEdit={canPay} onChange={reload} />}
      {tab === 'su-kien' && <EventsTab id={id} rows={o.events} canEdit={canEdit} onChange={reload} />}
      {tab === 'cong-no' && <LedgerTab ledger={o.ledger} />}
      {tab === 'van-ban' && <Attachments ownerType="contract" ownerId={id} canEdit={canEdit} />}
      {tab === 'chung-tu' && <ContractChecks project={c.projectCode} contractId={id} />}
      {tab === 'lich-su' && <TracePanel owner="contract" id={id} />}
      <Dialog open={dry} onOpenChange={setDry}>{dry && <DryRun id={id} />}</Dialog>
      <Sheet open={editing} onOpenChange={setEditing}>
        {editing && <ContractForm project={c.projectCode} row={c} readOnly={!canEdit} onDone={() => { setEditing(false); reload(); }} />}
      </Sheet>
    </>
  );
}

function Info({ c, o }: { c: Contract; o: Overview }) {
  const rate = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`);
  const rows: [string, string][] = [
    ['Số hợp đồng', c.number ?? 'Chưa có số'], ['Nội dung', c.name], ['Bên A', c.partyA || 'Chủ đầu tư dự án'], ['Nhà thầu', c.contractor],
    ['Gói thầu', c.lot ? `${c.lot.code} · ${c.lot.name}` : '—'], ['Mã chi phí', o.costCode ? `${o.costCode.code} · ${o.costCode.name}` : '—'],
    ['Giá trước thuế', c.valueBeforeTax ? formatMoney(c.valueBeforeTax) : '—'], ['Thuế', c.taxAmount ? `${formatMoney(c.taxAmount)}${c.vatRate !== null ? ` (${rate(c.vatRate)})` : ''}` : '—'],
    ['Giá sau thuế', formatMoney(c.value)], ['Giá trị phụ lục', c.appendixValue ? formatMoney(c.appendixValue) : '—'], ['Giá trị quyết toán', c.settledValue ? formatMoney(c.settledValue) : '—'],
    ['Tạm ứng', `${rate(c.advanceRate)}${c.advanceMax ? ` · tối đa ${formatMoney(c.advanceMax)}` : ''}`], ['Thu hồi mỗi đợt', rate(c.recoveryRate)], ['Giữ lại', rate(c.retentionRate)],
    ['Hạn thanh toán', c.paymentTermDays === null ? '—' : `${c.paymentTermDays} ngày làm việc`], ['Ngày ký', vnDate(c.signedOn)], ['Ngày hoàn thành theo HĐ', vnDate(c.endsOn)],
    ['Đã tạm ứng, thanh toán', formatMoney(c.paid)], ['Còn phải trả', c.remaining === null ? 'Chờ biên bản thanh lý' : formatMoney(c.remaining)], ['Ghi chú', c.note || '—'],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[14rem_1fr] lg:grid-cols-[14rem_1fr_14rem_1fr]">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="tabular-nums">{v}</dd></div>)}
      {c.taxMismatch && <p className="text-sm text-warning sm:col-span-2 lg:col-span-4">Giá trước thuế cộng thuế chưa bằng giá sau thuế.</p>}
    </dl>
  );
}

function AcceptancesTab({ id, rows, effective, canAdd, startOpen, onChange }: { id: string; rows: Acceptance[]; effective: string; canAdd: boolean; startOpen: boolean; onChange: () => void }) {
  const [open, setOpen] = useState<Acceptance | 'new' | null>(startOpen && canAdd ? 'new' : null);
  const columns: Column<Acceptance>[] = [
    { id: 'number', header: 'Kỳ', kind: 'number', value: (a) => a.number },
    { id: 'kind', header: 'Loại', value: (a) => ACCEPTANCE_KIND[a.kind] },
    { id: 'period', header: 'Từ – đến', value: (a) => (a.fromOn || a.toOn ? `${vnDate(a.fromOn)} – ${vnDate(a.toOn)}` : null) },
    { id: 'minutesOn', header: 'Ngày BB', kind: 'date', value: (a) => vnDate(a.minutesOn) },
    { id: 'minutesRef', header: 'Số biên bản', kind: 'code', value: (a) => a.minutesRef, optional: true },
    { id: 'value', header: 'Giá trị kỳ', kind: 'money', value: (a) => Number(a.value) },
    { id: 'extra', header: 'Phát sinh', kind: 'money', value: (a) => (a.extraValue === '0' ? null : Number(a.extraValue)) },
    { id: 'cumulative', header: 'NT lũy kế sau kỳ', kind: 'money', value: (a) => Number(a.cumulative) },
    { id: 'percent', header: '% giá HĐ', kind: 'number', value: (a) => (a.percent === null ? null : `${a.percent}%`) },
    statusColumn<Acceptance>(),
    { id: 'actions', header: '', kind: 'actions', cell: (a) => (canAdd ? <FlowActions kind="acceptances" row={a} label={`biên bản nghiệm thu kỳ ${a.number}`} onEdit={() => setOpen(a)} onChange={onChange} /> : null) },
  ];
  return (
    <>
      {/* short list: a contract has a handful of acceptance periods */}
      <DataTable columns={columns} rows={rows} rowKey={(a) => a.id} onRowClick={canAdd ? (a) => editable(a) && setOpen(a) : undefined}
        actions={canAdd && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Nghiệm thu kỳ mới</Button>} emptyText="Chưa có biên bản nghiệm thu" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <AcceptanceForm id={id} row={open === 'new' ? null : open} rows={rows} effective={effective} onDone={() => { setOpen(null); onChange(); }} />}
      </Dialog>
    </>
  );
}

function AcceptanceForm({ id, row, rows, effective, onDone }: { id: string; row: Acceptance | null; rows: Acceptance[]; effective: string; onDone: () => void }) {
  const { data: appendices } = useData<{ id: string; number: string; status: string }[]>(`/api/contract-appendices?contract=${id}`);
  const [f, setF] = useState({
    kind: row?.kind ?? 'PERIOD' as AcceptanceKind, minutesOn: row?.minutesOn ?? '', fromOn: row?.fromOn ?? '', toOn: row?.toOn ?? '', minutesRef: row?.minutesRef ?? '',
    valueBeforeTax: row ? Number(row.valueBeforeTax) : null as number | null, tax: row ? Number(row.tax) : null as number | null,
    extraValue: row && row.extraValue !== '0' ? Number(row.extraValue) : null as number | null, appendixId: row?.appendixId ?? '', note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const value = (f.valueBeforeTax ?? 0) + (f.tax ?? 0);
  const before = rows.filter((r) => r.id !== row?.id).reduce((s, r) => s + Number(r.value), 0);
  const after = before + value;
  const save = async () => {
    setBusy(true);
    const body = { kind: f.kind, minutesOn: f.minutesOn, fromOn: f.fromOn || null, toOn: f.toOn || null, minutesRef: f.minutesRef, valueBeforeTax: whole(f.valueBeforeTax), tax: whole(f.tax) ?? '0', extraValue: whole(f.extraValue) ?? '0', appendixId: f.appendixId || null, note: f.note };
    await (row ? api(`/api/contracts/acceptances/${row.id}`, { method: 'PATCH', body }) : api(`/api/contracts/${id}/acceptances`, { method: 'POST', body }))
      .then(() => { toast.success(row ? 'Đã lưu biên bản nghiệm thu' : 'Đã ghi nghiệm thu kỳ mới'); onDone(); }, (e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <DialogContent title={row ? `Nghiệm thu kỳ ${row.number}` : 'Nghiệm thu kỳ mới'} size="lg" footer={<Button variant="primary" loading={busy} disabled={!f.minutesOn || !f.valueBeforeTax} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Loại nghiệm thu" htmlFor="akind"><Select id="akind" value={f.kind} options={options(ACCEPTANCE_KIND)} onChange={(v) => set('kind', v as AcceptanceKind)} /></Field>
        <Field label="Ngày biên bản" htmlFor="aon"><DatePicker id="aon" value={f.minutesOn} onChange={(v) => set('minutesOn', v)} /></Field>
        <Field label="Từ ngày" htmlFor="afrom"><DatePicker id="afrom" value={f.fromOn} onChange={(v) => set('fromOn', v)} /></Field>
        <Field label="Đến ngày" htmlFor="ato"><DatePicker id="ato" value={f.toOn} onChange={(v) => set('toOn', v)} /></Field>
        <Field label="Số biên bản" htmlFor="aref"><Input id="aref" value={f.minutesRef} onChange={(e) => set('minutesRef', e.target.value)} /></Field>
        <Field label="Giá trị kỳ trước thuế" htmlFor="abefore"><MoneyInput id="abefore" value={f.valueBeforeTax} onChange={(v) => set('valueBeforeTax', v)} /></Field>
        <Field label="Thuế" htmlFor="atax"><MoneyInput id="atax" value={f.tax} onChange={(v) => set('tax', v)} /></Field>
        <Field label="Giá trị sau thuế" htmlFor="aafter"><Input id="aafter" disabled value={formatMoney(value)} /></Field>
        <Field label="Trong đó phần phát sinh" htmlFor="aextra"><MoneyInput id="aextra" value={f.extraValue} onChange={(v) => set('extraValue', v)} /></Field>
        <Field label="PLHĐ của phần phát sinh" htmlFor="aapp"><Select id="aapp" value={f.appendixId || undefined} options={(appendices ?? []).filter((a) => a.status === 'SIGNED').map((a) => ({ value: a.id, label: a.number }))} onChange={(v) => set('appendixId', v)} placeholder="Không có" /></Field>
        <Field label="NT lũy kế sau kỳ (tạm tính)" htmlFor="acum"><Input id="acum" disabled value={formatMoney(after)} /></Field>
        <Field label="% so giá HĐ hiệu lực" htmlFor="apct"><Input id="apct" disabled value={Number(effective) > 0 ? `${Math.round((after / Number(effective)) * 10000) / 100}%` : '—'} /></Field>
      </div>
      <Field label="Ghi chú, tồn tại" htmlFor="anote"><Textarea id="anote" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </DialogContent>
  );
}

function AdvancesTab({ id, rows, canAdd, startOpen, onChange }: { id: string; rows: Advance[]; canAdd: boolean; startOpen: boolean; onChange: () => void }) {
  const [open, setOpen] = useState<Advance | 'new' | null>(startOpen && canAdd ? 'new' : null);
  const columns: Column<Advance>[] = [
    { id: 'number', header: 'Lần', kind: 'number', value: (a) => a.number },
    { id: 'requestedOn', header: 'Ngày đề nghị', kind: 'date', value: (a) => vnDate(a.requestedOn) },
    { id: 'docs', header: 'Nhận đủ hồ sơ', kind: 'date', value: (a) => vnDate(a.docsCompleteOn) },
    { id: 'amount', header: 'Số tiền', kind: 'money', value: (a) => Number(a.amount) },
    { id: 'percent', header: '% giá HĐ khi ký', kind: 'number', value: (a) => (a.percent === null ? null : `${a.percent}%`) },
    { id: 'recovered', header: 'Đã thu hồi', kind: 'money', value: (a) => Number(a.recovered) },
    { id: 'outstanding', header: 'Còn phải thu hồi', kind: 'money', value: (a) => Number(a.outstanding) },
    statusColumn<Advance>(),
    { id: 'actions', header: '', kind: 'actions', cell: (a) => (canAdd ? <FlowActions kind="advances" row={a} label={`tạm ứng lần ${a.number}`} onEdit={() => setOpen(a)} onChange={onChange} /> : null) },
  ];
  return (
    <>
      {/* short list: a contract is advanced a few times */}
      <DataTable columns={columns} rows={rows} rowKey={(a) => a.id} onRowClick={canAdd ? (a) => editable(a) && setOpen(a) : undefined}
        actions={canAdd && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm tạm ứng</Button>} emptyText="Chưa có lần tạm ứng nào" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <AdvanceForm id={id} row={open === 'new' ? null : open} onDone={() => { setOpen(null); onChange(); }} />}
      </Dialog>
    </>
  );
}

function AdvanceForm({ id, row, onDone }: { id: string; row: Advance | null; onDone: () => void }) {
  const [f, setF] = useState({ requestedOn: row?.requestedOn ?? '', docsCompleteOn: row?.docsCompleteOn ?? '', amount: row ? Number(row.amount) : null as number | null, documentRef: row?.documentRef ?? '', note: row?.note ?? '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const body = { requestedOn: f.requestedOn, docsCompleteOn: f.docsCompleteOn || null, amount: whole(f.amount), documentRef: f.documentRef, note: f.note };
    await (row ? api(`/api/contracts/advances/${row.id}`, { method: 'PATCH', body }) : api(`/api/contracts/${id}/advances`, { method: 'POST', body }))
      .then(() => { toast.success(row ? 'Đã lưu tạm ứng' : 'Đã ghi tạm ứng'); onDone(); }, (e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <DialogContent title={row ? `Tạm ứng lần ${row.number}` : 'Thêm tạm ứng'} footer={<Button variant="primary" loading={busy} disabled={!f.requestedOn || !f.amount} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày đề nghị" htmlFor="vreq"><DatePicker id="vreq" value={f.requestedOn} onChange={(v) => setF((x) => ({ ...x, requestedOn: v }))} /></Field>
        <Field label="Ngày nhận đủ hồ sơ hợp lệ" htmlFor="vdocs"><DatePicker id="vdocs" value={f.docsCompleteOn} onChange={(v) => setF((x) => ({ ...x, docsCompleteOn: v }))} /></Field>
        <Field label="Số tiền" htmlFor="vamount"><MoneyInput id="vamount" value={f.amount} onChange={(v) => setF((x) => ({ ...x, amount: v }))} /></Field>
        <Field label="Văn bản" htmlFor="vdoc"><Input id="vdoc" value={f.documentRef} onChange={(e) => setF((x) => ({ ...x, documentRef: e.target.value }))} placeholder="Số công văn đề nghị tạm ứng" /></Field>
      </div>
      <Field label="Ghi chú" htmlFor="vnote"><Textarea id="vnote" rows={2} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
    </DialogContent>
  );
}

function ClaimsTab({ id, project, claims, construction }: { id: string; project: string; claims: Claim[] | undefined; construction: boolean }) {
  const router = useRouter();
  const columns: Column<Claim>[] = [
    { id: 'number', header: 'Đợt', kind: 'number', value: (p) => p.number },
    { id: 'periodTo', header: 'Đến ngày', kind: 'date', value: (p) => vnDate(p.periodTo) },
    { id: 'current', header: 'NT đưa vào kỳ', kind: 'money', value: (p) => Number(p.current) },
    { id: 'recovery', header: 'Thu hồi TƯ', kind: 'money', value: (p) => Number(p.recovery) },
    { id: 'retention', header: 'Giữ lại', kind: 'money', value: (p) => Number(p.retention) },
    { id: 'penalty', header: 'Phạt, khấu trừ', kind: 'money', value: (p) => Number(p.penalty) },
    { id: 'requested', header: 'Số đề nghị (net)', kind: 'money', value: (p) => Number(p.requested) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (p) => <Badge tone={CLAIM[p.status].tone}>{CLAIM[p.status].label}</Badge> },
    { id: 'actions', header: '', kind: 'actions', cell: (p) => <Link className="text-sm text-primary hover:underline" href={`/thanh-toan?project=${project}&contract=${id}&claim=${p.id}`}>Mở</Link> },
  ];
  return (
    // short list: a contract has a few dozen payment periods at most
    <DataTable columns={columns} rows={claims} loading={!claims} rowKey={(p) => p.id} onRowClick={(p) => router.push(`/thanh-toan?project=${project}&contract=${id}&claim=${p.id}`)}
      actions={construction && <Button size="sm" variant="primary" onClick={() => router.push(`/thanh-toan?project=${project}&contract=${id}`)}><Plus />Lập đợt thanh toán</Button>}
      emptyText="Chưa có đợt thanh toán" />
  );
}

function ItemsTab({ id, project, items, effective, retained, advance, construction }: { id: string; project: string; items: Item[] | undefined; effective: string; retained: string; advance: string; construction: boolean }) {
  const router = useRouter();
  const total = (items ?? []).reduce((s, i) => s + Math.round(Number(i.quantity) * Number(i.unitPrice)), 0);
  const columns: Column<Item>[] = [
    { id: 'code', header: 'STT', kind: 'code', value: (i) => i.code },
    { id: 'name', header: 'Tên công việc', value: (i) => i.name },
    { id: 'unit', header: 'Đơn vị', value: (i) => i.unit },
    { id: 'quantity', header: 'Khối lượng', kind: 'number', value: (i) => Number(i.quantity) },
    { id: 'extra', header: 'Phát sinh', kind: 'number', value: (i) => (Number(i.extraQuantity) ? Number(i.extraQuantity) : null), optional: true },
    { id: 'unitPrice', header: 'Đơn giá', kind: 'money', value: (i) => Number(i.unitPrice) },
    { id: 'amount', header: 'Thành tiền', kind: 'money', value: (i) => Math.round(Number(i.quantity) * Number(i.unitPrice)) },
    { id: 'accepted', header: 'Đã nghiệm thu', kind: 'number', value: (i) => Number(i.accepted) },
    { id: 'actions', header: '', kind: 'actions', cell: () => (construction ? <Link className="text-sm text-primary hover:underline" href={`/thanh-toan?project=${project}&contract=${id}`}>Sửa</Link> : null) },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng bảng khối lượng" value={short(total)} hint={`Giá hợp đồng hiệu lực ${short(effective)}`} tone="info" />
        <StatCard label="Chênh lệch" value={short(total - Number(effective))} tone={items && total !== Number(effective) ? 'warning' : 'success'} />
        <StatCard label="Đang giữ lại" value={short(retained)} tone="neutral" />
        <StatCard label="Dư tạm ứng" value={short(advance)} tone="neutral" />
      </div>
      <DataTable columns={columns} rows={items} loading={!items} rowKey={(i) => i.id} paging="local"
        actions={construction && <Button size="sm" onClick={() => router.push(`/thanh-toan?project=${project}&contract=${id}`)}>Sửa bảng khối lượng</Button>} emptyText="Chưa có bảng khối lượng" />
    </div>
  );
}

function InvoicesTab({ id, rows, acceptances, advances, claims, canEdit, onChange }: { id: string; rows: Invoice[]; acceptances: Acceptance[]; advances: Advance[]; claims: Claim[]; canEdit: boolean; onChange: () => void }) {
  const [open, setOpen] = useState<Invoice | 'new' | null>(null);
  const link = (i: Invoice) => {
    const a = acceptances.find((x) => x.id === i.acceptanceId), v = advances.find((x) => x.id === i.advanceId), p = claims.find((x) => x.id === i.claimId);
    return a ? `Nghiệm thu kỳ ${a.number}` : v ? `Tạm ứng lần ${v.number}` : p ? `Thanh toán đợt ${p.number}` : null;
  };
  const columns: Column<Invoice>[] = [
    { id: 'number', header: 'Ký hiệu · số', kind: 'code', value: (i) => `${i.symbol ? `${i.symbol} · ` : ''}${i.number}` },
    { id: 'issuedOn', header: 'Ngày', kind: 'date', value: (i) => vnDate(i.issuedOn) },
    { id: 'kind', header: 'Loại', value: (i) => INVOICE_KIND[i.kind] },
    { id: 'tax', header: 'MST người bán', kind: 'code', value: (i) => i.sellerTaxCode, optional: true },
    { id: 'seller', header: 'Tên người bán', value: (i) => i.sellerName, optional: true },
    { id: 'before', header: 'Trước thuế', kind: 'money', value: (i) => Number(i.beforeTax) },
    { id: 'rate', header: 'Thuế suất', kind: 'number', value: (i) => (i.vatRate === null ? null : `${i.vatRate}%`) },
    { id: 'taxAmount', header: 'Tiền thuế', kind: 'money', value: (i) => Number(i.tax) },
    { id: 'total', header: 'Tổng', kind: 'money', value: (i) => Number(i.total) },
    { id: 'link', header: 'Liên kết', value: link },
    { id: 'checked', header: 'Kiểm tra', kind: 'status', cell: (i) => <Badge tone={i.checked ? 'success' : 'warning'}>{i.checked ? 'Đã kiểm tra' : 'Chưa kiểm tra'}</Badge> },
    statusColumn<Invoice>(),
    { id: 'actions', header: '', kind: 'actions', cell: (i) => (canEdit ? <FlowActions kind="invoices" row={i} label={`hóa đơn ${i.number}`} onEdit={() => setOpen(i)} onChange={onChange} /> : null) },
  ];
  return (
    <>
      {/* short list: invoices of one contract */}
      <DataTable columns={columns} rows={rows} rowKey={(i) => i.id} onRowClick={canEdit ? (i) => editable(i) && setOpen(i) : undefined}
        actions={canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm hóa đơn</Button>} emptyText="Chưa có hóa đơn" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <InvoiceForm id={id} row={open === 'new' ? null : open} acceptances={acceptances} advances={advances} claims={claims} onDone={() => { setOpen(null); onChange(); }} />}
      </Dialog>
    </>
  );
}

function InvoiceForm({ id, row, acceptances, advances, claims, onDone }: { id: string; row: Invoice | null; acceptances: Acceptance[]; advances: Advance[]; claims: Claim[]; onDone: () => void }) {
  const [f, setF] = useState({
    symbol: row?.symbol ?? '', number: row?.number ?? '', issuedOn: row?.issuedOn ?? '', kind: row?.kind ?? 'ACCEPTANCE' as InvoiceKind, sellerTaxCode: row?.sellerTaxCode ?? '', sellerName: row?.sellerName ?? '',
    beforeTax: row ? Number(row.beforeTax) : null as number | null, vatRate: row?.vatRate ?? null as number | null, tax: row ? Number(row.tax) : null as number | null,
    link: row?.acceptanceId ? `a:${row.acceptanceId}` : row?.advanceId ? `v:${row.advanceId}` : row?.claimId ? `p:${row.claimId}` : '', checked: row?.checked ?? false, note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const links: Option[] = [
    ...acceptances.map((a) => ({ value: `a:${a.id}`, label: `Nghiệm thu kỳ ${a.number}` })),
    ...advances.map((a) => ({ value: `v:${a.id}`, label: `Tạm ứng lần ${a.number}` })),
    ...claims.map((p) => ({ value: `p:${p.id}`, label: `Thanh toán đợt ${p.number}` })),
  ];
  const save = async () => {
    setBusy(true);
    const [k, ref] = f.link.split(':');
    const body = {
      symbol: f.symbol, number: f.number, issuedOn: f.issuedOn, kind: f.kind, sellerTaxCode: f.sellerTaxCode, sellerName: f.sellerName, beforeTax: whole(f.beforeTax), vatRate: f.vatRate, tax: whole(f.tax) ?? '0',
      acceptanceId: k === 'a' ? ref : null, advanceId: k === 'v' ? ref : null, claimId: k === 'p' ? ref : null, checked: f.checked, note: f.note,
    };
    await (row ? api(`/api/contracts/invoices/${row.id}`, { method: 'PATCH', body }) : api(`/api/contracts/${id}/invoices`, { method: 'POST', body }))
      .then(() => { toast.success(row ? 'Đã lưu hóa đơn' : 'Đã thêm hóa đơn'); onDone(); }, (e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <DialogContent title={row ? `Hóa đơn ${row.number}` : 'Thêm hóa đơn'} size="lg" footer={<Button variant="primary" loading={busy} disabled={!f.number || !f.issuedOn || f.beforeTax === null} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Ký hiệu" htmlFor="isym"><Input id="isym" value={f.symbol} onChange={(e) => set('symbol', e.target.value)} placeholder="VD: 1C26TYY" /></Field>
        <Field label="Số" htmlFor="inum"><Input id="inum" value={f.number} onChange={(e) => set('number', e.target.value)} /></Field>
        <Field label="Ngày" htmlFor="ion"><DatePicker id="ion" value={f.issuedOn} onChange={(v) => set('issuedOn', v)} /></Field>
        <Field label="Loại" htmlFor="ikind"><Select id="ikind" value={f.kind} options={options(INVOICE_KIND)} onChange={(v) => set('kind', v as InvoiceKind)} /></Field>
        <Field label="MST người bán" htmlFor="itax"><Input id="itax" value={f.sellerTaxCode} onChange={(e) => set('sellerTaxCode', e.target.value)} /></Field>
        <Field label="Tên người bán" htmlFor="iseller"><Input id="iseller" value={f.sellerName} onChange={(e) => set('sellerName', e.target.value)} /></Field>
        <Field label="Trước thuế" htmlFor="ibefore"><MoneyInput id="ibefore" value={f.beforeTax} onChange={(v) => set('beforeTax', v)} /></Field>
        <Field label="Thuế suất (%)" htmlFor="irate"><Input id="irate" inputMode="decimal" value={f.vatRate ?? ''} onChange={(e) => { const v = e.target.value.replace(',', '.').replace(/[^\d.]/g, ''); set('vatRate', v === '' ? null : Math.min(100, Number(v))); }} /></Field>
        <Field label="Tiền thuế" htmlFor="itaxa"><MoneyInput id="itaxa" value={f.tax} onChange={(v) => set('tax', v)} /></Field>
        <Field label="Tổng" htmlFor="itotal"><Input id="itotal" disabled value={formatMoney((f.beforeTax ?? 0) + (f.tax ?? 0))} /></Field>
        <Field label="Liên kết" htmlFor="ilink"><Select id="ilink" value={f.link || undefined} options={links} onChange={(v) => set('link', v)} placeholder="Không gắn" /></Field>
      </div>
      <Checkbox checked={f.checked} onChange={(v) => set('checked', v)}>Đã kiểm tra hóa đơn</Checkbox>
      <Field label="Ghi chú" htmlFor="inote"><Textarea id="inote" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </DialogContent>
  );
}

function EventsTab({ id, rows, canEdit, onChange }: { id: string; rows: Event[]; canEdit: boolean; onChange: () => void }) {
  const [open, setOpen] = useState<Event | 'new' | null>(null);
  const columns: Column<Event>[] = [
    { id: 'kind', header: 'Sự kiện', value: (e) => EVENT_KIND[e.kind] },
    { id: 'on', header: 'Ngày sự kiện', kind: 'date', value: (e) => vnDate(e.on) },
    { id: 'effectiveOn', header: 'Ngày có hiệu lực', kind: 'date', value: (e) => vnDate(e.effectiveOn) },
    { id: 'reason', header: 'Lý do', value: (e) => e.reason },
    { id: 'basis', header: 'Văn bản căn cứ', value: (e) => e.basisRef },
    { id: 'sunk', header: 'Chi phí chìm', kind: 'status', cell: (e) => (e.sunkCost ? <Badge tone="warning">Chi phí chìm</Badge> : null), filter: false },
    { id: 'actions', header: '', kind: 'actions', cell: (e) => (canEdit ? <RowActions onEdit={() => setOpen(e)} onDelete={() => api(`/api/contracts/events/${e.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá sự kiện ${EVENT_KIND[e.kind]}?`} onDeleted={onChange} /> : null) },
  ];
  return (
    <>
      {/* short list: the events of one contract */}
      <DataTable columns={columns} rows={rows} rowKey={(e) => e.id} onRowClick={canEdit ? setOpen : undefined}
        actions={canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Ghi sự kiện</Button>} emptyText="Chưa ghi sự kiện nào" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <EventForm id={id} row={open === 'new' ? null : open} onDone={() => { setOpen(null); onChange(); }} />}
      </Dialog>
    </>
  );
}

function EventForm({ id, row, onDone }: { id: string; row: Event | null; onDone: () => void }) {
  const [f, setF] = useState({ kind: row?.kind ?? 'SIGNED' as EventKind, on: row?.on ?? '', effectiveOn: row?.effectiveOn ?? '', reason: row?.reason ?? '', basisRef: row?.basisRef ?? '', sunkCost: row?.sunkCost ?? false });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const body = { ...f, effectiveOn: f.effectiveOn || null };
    await (row ? api(`/api/contracts/events/${row.id}`, { method: 'PATCH', body }) : api(`/api/contracts/${id}/events`, { method: 'POST', body }))
      .then(() => { toast.success('Đã ghi sự kiện'); onDone(); }, (e: Error) => toast.error(e.message))
      .finally(() => setBusy(false));
  };
  return (
    <DialogContent title={row ? 'Sửa sự kiện' : 'Ghi sự kiện hợp đồng'} footer={<Button variant="primary" loading={busy} disabled={!f.on} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Sự kiện" htmlFor="ekind"><Select id="ekind" value={f.kind} options={options(EVENT_KIND)} onChange={(v) => setF((x) => ({ ...x, kind: v as EventKind }))} /></Field>
        <Field label="Ngày sự kiện" htmlFor="eon"><DatePicker id="eon" value={f.on} onChange={(v) => setF((x) => ({ ...x, on: v }))} /></Field>
        <Field label="Ngày có hiệu lực" htmlFor="eeff"><DatePicker id="eeff" value={f.effectiveOn} onChange={(v) => setF((x) => ({ ...x, effectiveOn: v }))} /></Field>
      </div>
      <Field label="Văn bản căn cứ" htmlFor="ebasis"><Input id="ebasis" value={f.basisRef} onChange={(e) => setF((x) => ({ ...x, basisRef: e.target.value }))} /></Field>
      <Field label="Lý do" htmlFor="ereason"><Textarea id="ereason" rows={2} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
      <Checkbox checked={f.sunkCost} onChange={(v) => setF((x) => ({ ...x, sunkCost: v }))}>Đặt cờ chi phí chìm</Checkbox>
    </DialogContent>
  );
}

function LedgerTab({ ledger }: { ledger: Overview['ledger'] }) {
  const columns: Column<LedgerEntry>[] = [
    { id: 'on', header: 'Ngày', kind: 'date', value: (e) => vnDate(e.on) },
    { id: 'kind', header: 'Loại', value: (e) => e.kindLabel },
    { id: 'description', header: 'Nội dung', cell: (e) => <span className="flex flex-col">{e.description}{e.info !== null && <span className="text-xs text-muted">{formatMoney(e.info)}</span>}</span> },
    { id: 'debit', header: 'Phát sinh tăng', kind: 'money', value: (e) => (e.debit === '0' ? null : Number(e.debit)) },
    { id: 'credit', header: 'Phát sinh giảm', kind: 'money', value: (e) => (e.credit === '0' ? null : Number(e.credit)) },
    { id: 'balance', header: 'Số dư', kind: 'money', value: (e) => Number(e.balance) },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-3 gap-3">
        <StatCard label="Đã phát sinh" value={short(ledger.debit)} tone="info" />
        <StatCard label="Đã trả" value={short(ledger.credit)} tone="success" />
        <StatCard label={ledger.overpaid !== '0' ? 'Đã chi nhiều hơn nghiệm thu' : 'Còn phải trả'} value={short(ledger.overpaid !== '0' ? ledger.overpaid : ledger.payable)} tone={ledger.overpaid !== '0' ? 'danger' : 'warning'} />
      </div>
      {/* read only: the ledger is worked out from the records in the other tabs */}
      <DataTable columns={columns} rows={ledger.entries} rowKey={(e) => `${e.on}-${e.kind}-${e.description}-${e.balance}`} paging="local" emptyText="Chưa có chứng từ" />
    </div>
  );
}

const RECORD_STATUS: Record<RecordStatus, { label: string; tone: 'neutral' | 'warning' | 'success' | 'danger' }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Trả lại', tone: 'danger' },
};
const editable = (r: Approval) => r.status === 'DRAFT' || r.status === 'REJECTED';
function statusColumn<T extends Approval>(): Column<T> {
  return { id: 'status', header: 'Trạng thái duyệt', kind: 'status', cell: (r) => <Badge tone={RECORD_STATUS[r.status].tone}>{RECORD_STATUS[r.status].label}</Badge> };
}

/** «Nháp → Gửi → Kiểm tra → Duyệt»: a draft is edited, deleted or sent; a sent one is withdrawn or opened in the approval file. */
function FlowActions({ kind, row, label, onEdit, onChange }: { kind: 'acceptances' | 'advances' | 'invoices'; row: Approval & { id: string }; label: string; onEdit: () => void; onChange: () => void }) {
  const router = useRouter();
  const post = (path: string, ok: string) => api(`/api/contracts/${kind}/${row.id}/${path}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); onChange(); }, (e: Error) => toast.error(e.message));
  if (editable(row)) {
    return (
      <RowActions onEdit={onEdit} onDelete={() => api(`/api/contracts/${kind}/${row.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá ${label}?`} onDeleted={onChange}>
        <RowAction label="Gửi duyệt" icon={<Send />} onClick={async () => { if (await confirm(`Gửi duyệt ${label}?`)) await post('submit', 'Đã gửi duyệt'); }} />
      </RowActions>
    );
  }
  return (
    <span className="flex justify-end">
      {row.requestId && <RowAction label="Hồ sơ duyệt" icon={<ExternalLink />} onClick={() => router.push(`/phe-duyet/${row.requestId}`)} />}
      {row.status === 'PENDING' && <RowAction label="Rút về" icon={<Undo2 />} onClick={async () => { if (await confirm(`Rút ${label} về nháp?`)) await post('withdraw', 'Đã rút về'); }} />}
    </span>
  );
}

/** «Kiểm tra lũy kế»: the blocking rules against today's records; nothing is written. */
function DryRun({ id }: { id: string }) {
  const [rows, setRows] = useState<{ code: string; label: string; ok: boolean; detail: string }[]>();
  useEffect(() => { api<NonNullable<typeof rows>>(`/api/contracts/${id}/dry-run`, { method: 'POST', body: {} }).then(setRows, (e: Error) => toast.error(e.message)); }, [id]);
  return (
    <DialogContent title="Kiểm tra lũy kế" size="lg">
      {!rows ? <Skeleton className="h-40" /> : (
        <ul className="flex flex-col gap-2 text-sm">
          {rows.map((r) => (
            <li key={r.code} className="flex items-start justify-between gap-3 rounded-md border border-border p-2">
              <span className="flex flex-col"><span>{r.label}</span><span className="text-xs text-muted">{r.detail}</span></span>
              <Badge tone={r.ok ? 'success' : 'danger'}>{r.ok ? 'Đạt' : 'Chặn'}</Badge>
            </li>
          ))}
        </ul>
      )}
    </DialogContent>
  );
}
