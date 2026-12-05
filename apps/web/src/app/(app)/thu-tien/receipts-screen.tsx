'use client';

import { api, Badge, Button, confirm, DataTable, RowAction, prompt, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, PageHeader, Select, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { Ban, FileDown, FileText, FileUp, Link2, Plus, Printer, ReceiptText, Wallet } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import { dong, METHOD, money, RECEIPT_KIND, tally, useSalePlace, useSaleProject } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { ProjectName } from '@/components/project-name';
import { SaleRecordSheet, UnitRecordLinks } from '@/components/sale-record';

interface Daily { on: string; total: string; byProject: { projectCode: string; amount: string }[]; items: { id: string; code: string; kind: string; amount: string; method: string; account: string; bankRef: string; matched: boolean; projectCode: string; customer: string; unit: string; doc: string; installment: string }[] }
interface Lines { contracts: Option[]; items: { id: string; account: string; on: string; amount: string; content: string; ref: string; suggest: string | null; owed: string | null }[] }
interface Inv { canEdit: boolean; items: { id: string; no: number; title: string; amount: string; paidOn: string | null; contract: { id: string; code: string; contractNo: string | null; customer: { name: string }; unit: string } }[] }
type Tab = 'vouchers' | 'daily' | 'bank' | 'invoice';
interface Voucher { id: string; contractId?: string | null; payee?: string; type: 'IN' | 'OUT'; code: string; on: string; project: string; unit: string; customer: string; content: string; method: string; amount: number; kind: string; contract: string; installment: string; bankRef: string; payment?: boolean; cancelled?: boolean; off?: boolean; cancelReason?: string; source?: string }
interface Source { mode: 'TCKT' | 'EXCEL'; tckt: { n: number; s: number }; excel: { n: number; s: number }; canSwitch: boolean }
interface Vouchers { from: string; to: string; rows: Voucher[]; totals: { in: number; out: number; inCount: number; outCount: number } }
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

// Their «Loại thu» (thu nợ / bán mới) and «Nhóm thu» (tiền căn, đặt cọc…), read from what the receipt paid.
const THU_KIND: Record<string, string> = { DEPOSIT: 'Bán mới', INSTALLMENT: 'Thu nợ', PENALTY: 'Thu nợ', FINISH: 'Thu nợ', REFUND: 'Chi hoàn tiền' };
// Their «Nhóm chi» of a payment voucher; keys match PAYMENT_GROUPS in the API.
const CHI_GROUP: Record<string, string> = { LOAN_INTEREST: 'Trả lãi HĐ vay', LOAN_PRINCIPAL: 'Trả gốc HĐ vay', REFUND: 'Hoàn tiền khách', LEASE_DEPOSIT_REFUND: 'Hoàn tiền đặt cọc HĐ thuê', LIQUIDATION_REFUND: 'Hoàn tiền thanh lý hợp đồng', OTHER: 'Khác' };
const THU_GROUP: Record<string, string> = { DEPOSIT: 'Đặt cọc', INSTALLMENT: 'Tiền căn', PENALTY: 'Lãi chậm trả', FINISH: 'Hoàn thiện nội thất', REFUND: 'Hoàn tiền' };

/** SL-05 / QT-KD-03 for FIN-02: book money received the same day, match the bank statement, list the invoices MISA must issue. */
export function ReceiptsScreen({ canEdit }: { canEdit: boolean }) {
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>('vouchers');
  const [kind, setKind] = useState<'' | 'IN' | 'OUT'>('');
  // Their register opens on every voucher, the dates left empty.
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const place = useSalePlace();
  const router = useRouter();
  const { data: src, reload: reloadSource } = useData<Source>('/api/sale/receipts/source');
  const { data: vouchers, reload: reloadVouchers } = useData<Vouchers>(`/api/sale/vouchers?from=${from}&to=${to}${place.query}`);
  const shown = (vouchers?.rows ?? []).filter((r) => !kind || r.type === kind);
  const T = vouchers?.totals;
  // Their CN-09 register: one column for money in and one for money out, each summed over the whole window.
  const VOUCHER_COLS: Column<Voucher>[] = [
    { id: 'stt', header: 'STT', kind: 'number', value: (r) => shown.indexOf(r) + 1, footer: 'Tổng' },
    { id: 'type', header: 'Loại', kind: 'status', cell: (r) => <Badge tone={r.type === 'IN' ? 'success' : 'danger'}>{r.type === 'IN' ? 'Phiếu thu' : 'Phiếu chi'}</Badge>, value: (r) => (r.type === 'IN' ? 'Phiếu thu' : 'Phiếu chi') },
    { id: 'code', header: 'Số phiếu thu', kind: 'code', value: (r) => r.code },
    { id: 'on', header: 'Ngày thu', kind: 'date', value: (r) => vnDate(r.on) },
    { id: 'contract', header: 'Mã hợp đồng', value: (r) => r.contract || null },
    { id: 'unit', header: 'Mã căn hộ', value: (r) => r.unit },
    { id: 'customer', header: 'Họ tên khách hàng', value: (r) => r.customer },
    { id: 'kind', header: 'Loại thu', filter: true, value: (r) => (r.type === 'OUT' ? 'Chi' : THU_KIND[r.kind] ?? '') },
    { id: 'group', header: 'Nhóm thu', filter: true, value: (r) => (r.payment ? CHI_GROUP[r.kind] : THU_GROUP[r.kind]) ?? '' },
    { id: 'installment', header: 'Đợt thu', value: (r) => r.installment || null },
    { id: 'in', header: 'Số tiền thu', kind: 'money', value: (r) => (r.type === 'IN' ? r.amount : null), footer: tally(T?.in) },
    { id: 'out', header: 'Số tiền chi', kind: 'money', value: (r) => (r.type === 'OUT' ? r.amount : null), footer: tally(T?.out) },
    { id: 'content', header: 'Nội dung thanh toán', value: (r) => r.content },
    { id: 'payee', header: 'Người nhận', value: (r) => r.payee || null },
    { id: 'method', header: 'Hình thức', value: (r) => (r.method === 'CASH' ? 'Tiền mặt' : r.method === 'OFFSET' ? 'Cấn trừ' : 'Chuyển khoản') },
    { id: 'source', header: 'Nguồn', filter: true, value: (r) => r.source ?? '' },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => (r.cancelled ? <Badge tone="neutral">Đã hủy</Badge> : r.off ? <Badge tone="warning">Không tính (nguồn khác)</Badge> : <Badge tone="success">Hợp lệ</Badge>), value: (r) => (r.cancelled ? `Đã hủy · ${r.cancelReason ?? ''}` : r.off ? 'Không tính (nguồn khác)' : 'Hợp lệ') },
    { id: 'project', header: 'Dự án', filter: true, value: (r) => place.name(r.project) },
  ];
  const [paying, setPaying] = useState(false);
  const [opened, setOpened] = useState<Voucher | null>(null);
  const cancelPayment = async (r: Voucher) => {
    const reason = await prompt(`Lý do hủy phiếu chi ${r.code}`, { confirmLabel: 'Hủy phiếu chi' });
    if (reason) api(`/api/sale/payments/${r.id}/cancel`, { method: 'POST', body: { reason } }).then(() => { toast.success('Đã hủy phiếu chi'); reloadVouchers(); }, (e: Error) => toast.error(e.message));
  };
  const cancelReceipt = async (r: Voucher) => {
    const reason = await prompt(`Lý do hủy phiếu thu ${r.code}`, { confirmLabel: 'Hủy phiếu thu' });
    if (reason) api(`/api/sale/receipts/${r.id}/cancel`, { method: 'POST', body: { reason } }).then(() => { toast.success('Đã hủy phiếu thu, công nợ của hợp đồng đã tính lại'); reloadAll(); }, (e: Error) => toast.error(e.message));
  };
  const voucherCols: Column<Voucher>[] = canEdit ? [...VOUCHER_COLS, { id: 'act', header: '', kind: 'actions', cell: (r) => !r.cancelled && (
    r.payment ? <RowAction label="Hủy phiếu chi" icon={<Ban />} danger onClick={() => cancelPayment(r)} />
      : r.type === 'IN' && r.contract && r.kind !== 'DEPOSIT' ? <RowAction label="Hủy phiếu thu" icon={<Ban />} danger onClick={() => cancelReceipt(r)} /> : null
  ) }] : VOUCHER_COLS;
  const [on, setOn] = useState(today());
  const { data: daily, reload: reloadDaily } = useData<Daily>(`/api/sale/receipts/daily?on=${on}`);
  const { data: lines, reload: reloadLines } = useData<Lines>(canEdit ? '/api/sale/bank-lines' : null);
  const { data: inv, reload: reloadInv } = useData<Inv>('/api/sale/invoices');
  const [receiving, setReceiving] = useState(!!params.get('contract'));
  const reloadAll = () => { reloadDaily(); reloadLines(); reloadInv(); reloadVouchers(); reloadSource(); };
  const switchSource = async () => {
    if (!src) return;
    const to = src.mode === 'TCKT' ? 'EXCEL' : 'TCKT';
    const next = to === 'TCKT' ? src.tckt : src.excel;
    const other = to === 'TCKT' ? src.excel : src.tckt;
    const ok = await confirm(to === 'TCKT'
      ? `Tính số đã thu theo «Ghi nhận thu» của module Tài chính (${next.n} phiếu · ${money(next.s) || '0'}). ${other.n} phiếu nhập tay / Excel chuyển «Không tính (nguồn khác)», vẫn giữ và chuyển lại được.`
      : `Tính số đã thu theo phiếu nhập tay / Excel (${next.n} phiếu · ${money(next.s) || '0'}). ${other.n} phiếu từ Tài chính chuyển «Không tính (nguồn khác)», vẫn giữ và chuyển lại được.`, { confirmLabel: 'Đổi nguồn' });
    if (ok) api<{ moved: number; back: number; kept: number }>('/api/sale/receipts/source', { method: 'POST', body: { mode: to } }).then((r) => { toast.success(`Đã đổi nguồn: ${r.moved} phiếu chuyển sang không tính, ${r.back} phiếu tính lại${r.kept ? `, ${r.kept} phiếu chưa tính lại được vì vượt công nợ` : ''}`); reloadAll(); }, (e: Error) => toast.error(e.message));
  };
  return (
    <>
      <PageHeader title="Phiếu thu – Phiếu chi" actions={<>
        <Button size="sm" disabled={!vouchers?.rows.length} onClick={() => vouchers && import('@home/ui').then(({ downloadXlsx }) => downloadXlsx(`Phieu-thu-chi-${from}-${to}`, ['Số phiếu', 'Ngày', 'Mã hợp đồng', 'Mã căn hộ', 'Họ tên khách hàng', 'Loại', 'Loại thu', 'Nhóm thu', 'Đợt thu', 'Số tiền', 'Nội dung thanh toán', 'Hình thức', 'Dự án'], vouchers.rows.map((r) => [r.code, vnDate(r.on), r.contract, r.unit, r.customer, r.type === 'IN' ? 'Phiếu thu' : 'Phiếu chi', THU_KIND[r.kind] ?? '', THU_GROUP[r.kind] ?? '', r.installment, r.amount, r.content, r.method === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản', r.project])))}><FileDown />Xuất file</Button>
        <Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button>
        {canEdit && <Button size="sm" disabled={!lines} onClick={() => setPaying(true)}><Plus />Phiếu chi</Button>}
        {canEdit && <Button size="sm" variant="primary" disabled={!lines} onClick={() => setReceiving(true)}><Plus />Phiếu thu</Button>}
      </>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng thu" value={money(vouchers?.totals.in ?? 0) || '0'} hint={`${vouchers?.totals.inCount ?? 0} phiếu thu · thu − chi ${money((vouchers?.totals.in ?? 0) - (vouchers?.totals.out ?? 0)) || '0'}`} icon={Wallet} tone="success" onClick={() => { setTab('vouchers'); setKind(tab === 'vouchers' && kind === 'IN' ? '' : 'IN'); }} active={tab === 'vouchers' && kind === 'IN'} />
        <StatCard label="Tổng chi" value={money(vouchers?.totals.out ?? 0) || '0'} hint={`${vouchers?.totals.outCount ?? 0} phiếu chi · ${vouchers?.rows.filter((r) => r.cancelled).length ?? 0} phiếu đã hủy không cộng`} icon={ReceiptText} tone="danger" onClick={() => { setTab('vouchers'); setKind(tab === 'vouchers' && kind === 'OUT' ? '' : 'OUT'); }} active={tab === 'vouchers' && kind === 'OUT'} />
        {canEdit && <StatCard label="Sao kê chưa đối soát" value={String(lines?.items.length ?? 0)} icon={Link2} tone={(lines?.items.length ?? 0) > 0 ? 'warning' : 'success'} onClick={() => setTab('bank')} active={tab === 'bank'} />}
        <StatCard label="Chờ xuất hóa đơn" value={String(inv?.items.length ?? 0)} icon={ReceiptText} tone={(inv?.items.length ?? 0) > 0 ? 'warning' : 'success'} onClick={() => setTab('invoice')} active={tab === 'invoice'} />
      </div>
      {src && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm">
          <span className="font-medium">Nguồn số đã thu đang tính:</span>
          <Badge tone="info">{src.mode === 'TCKT' ? 'Module Tài chính (Ghi nhận thu)' : 'Phiếu nhập tay / Excel kế toán'}</Badge>
          <span className="text-muted">Từ Tài chính {src.tckt.n} phiếu · {money(src.tckt.s) || '0'} — nhập tay / Excel {src.excel.n} phiếu · {money(src.excel.s) || '0'}</span>
          {src.canSwitch && <Button size="sm" className="ml-auto" onClick={switchSource}>{src.mode === 'TCKT' ? 'Chuyển sang nhập tay / Excel' : 'Chuyển sang Tài chính'}</Button>}
        </div>
      )}
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'vouchers', label: 'Phiếu thu – chi' }, { value: 'daily', label: 'Báo cáo thu ngày' }, ...(canEdit ? [{ value: 'bank' as const, label: 'Đối soát sao kê' }] : []), { value: 'invoice', label: 'Chờ xuất hóa đơn' }]} />
      {tab === 'vouchers' && (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <Tabs value={kind} onChange={setKind} tabs={[{ value: '', label: 'Tất cả' }, { value: 'IN', label: 'Phiếu thu' }, { value: 'OUT', label: 'Phiếu chi' }]} />
            {place.bar}
            <Field label="Từ ngày" htmlFor="vf"><DatePicker id="vf" value={from} onChange={setFrom} /></Field>
            <Field label="Đến ngày" htmlFor="vt"><DatePicker id="vt" value={to} onChange={setTo} /></Field>
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={voucherCols} rows={shown} rowKey={(r) => `${r.type}-${r.id}`} paging="local" loading={!vouchers} wide
            onRowClick={setOpened} emptyText="Không có phiếu nào trong khoảng thời gian này" />
        </>
      )}
      {tab === 'daily' && <DailyView data={daily} on={on} setOn={setOn} />}
      {tab === 'bank' && lines && <BankView lines={lines} onChange={reloadAll} />}
      {tab === 'invoice' && inv && <InvoiceView inv={inv} onChange={reloadAll} />}
      {opened && (
        <SaleRecordSheet open onClose={() => setOpened(null)} title={`${opened.type === 'IN' ? 'Phiếu thu' : 'Phiếu chi'} ${opened.code}`} description={opened.cancelled ? `Đã hủy · ${opened.cancelReason ?? ''}` : 'Hợp lệ'}
          entity={opened.type === 'IN' ? 'receipt' : opened.payment ? 'payment' : 'termination'} id={opened.id} ownerType={opened.type === 'IN' ? 'salereceipt' : undefined} canAttach={canEdit}
          actions={<>
            {canEdit && !opened.cancelled && opened.payment && <Button variant="danger" onClick={() => { void cancelPayment(opened); setOpened(null); }}><Ban />Hủy phiếu chi</Button>}
            {canEdit && !opened.cancelled && opened.type === 'IN' && opened.contract && opened.kind !== 'DEPOSIT' && <Button variant="danger" onClick={() => { void cancelReceipt(opened); setOpened(null); }}><Ban />Hủy phiếu thu</Button>}
            {opened.contractId && <Button onClick={() => router.push(`/hop-dong-ban/${opened.contractId}`)}><FileText />Mở hợp đồng</Button>}
            {opened.unit && <UnitRecordLinks unit={{ code: opened.unit }} />}
          </>}>
          <VoucherInfo v={opened} place={place.name} />
        </SaleRecordSheet>
      )}
      <Dialog open={paying} onOpenChange={setPaying}>{paying && lines && <PaymentForm contracts={lines.contracts} onDone={() => { setPaying(false); reloadAll(); }} />}</Dialog>
      <Dialog open={receiving} onOpenChange={setReceiving}>{receiving && lines && <ReceiveForm contracts={lines.contracts} initial={params.get('contract')} onDone={() => { setReceiving(false); reloadAll(); }} />}</Dialog>
    </>
  );
}

/** The receipt drawer of their CN-09: what the voucher says, read-only. */
function VoucherInfo({ v, place }: { v: Voucher; place: (code: string) => string }) {
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value || '—'}</span></div>;
  return (
    <div>
      {row(v.type === 'IN' ? 'Số phiếu thu' : 'Số phiếu chi', v.code)}
      {row(v.type === 'IN' ? 'Ngày thu' : 'Ngày chi', vnDate(v.on))}
      {row('Mã hợp đồng', v.contract)}
      {row('Mã căn hộ', v.unit)}
      {row('Họ tên khách hàng', v.customer)}
      {row('Dự án', place(v.project))}
      {row(v.type === 'IN' ? 'Loại thu' : 'Loại', v.type === 'OUT' ? 'Chi' : THU_KIND[v.kind] ?? '')}
      {row(v.type === 'IN' ? 'Nhóm thu' : 'Nhóm chi', (v.payment ? CHI_GROUP[v.kind] : THU_GROUP[v.kind]) ?? '')}
      {row('Đợt thu / kỳ trả', v.installment)}
      {row('Số tiền', <span className="font-semibold text-navy">{dong(v.amount)}</span>)}
      {row(v.type === 'IN' ? 'Nội dung thanh toán' : 'Diễn giải', v.content)}
      {v.payee && row('Người nhận', v.payee)}
      {row('Hình thức', v.method === 'CASH' ? 'Tiền mặt' : v.method === 'OFFSET' ? 'Cấn trừ' : 'Chuyển khoản')}
      {v.bankRef && row('Mã giao dịch', v.bankRef)}
      {row('Nguồn', v.source)}
      {row('Trạng thái', v.cancelled ? 'Đã hủy' : 'Hợp lệ')}
      {v.cancelled && row('Lý do hủy', v.cancelReason)}
    </div>
  );
}

function DailyView({ data, on, setOn }: { data: Daily | undefined; on: string; setOn: (v: string) => void }) {
  if (!data) return <Skeleton className="h-64" />;
  const cols: Column<Daily['items'][number]>[] = [
    { id: 'c', header: 'Phiếu thu', kind: 'code', value: (r) => r.code },
    { id: 'p', header: 'Dự án', filter: true, cell: (r) => <ProjectName code={r.projectCode} />, value: (r) => r.projectCode },
    { id: 'k', header: 'Khách hàng', cell: (r) => <div><div>{r.customer}</div><div className="text-xs text-muted">{r.unit} · {r.doc}</div></div> },
    { id: 'n', header: 'Nội dung', value: (r) => [RECEIPT_KIND[r.kind] ?? r.kind, r.installment].filter(Boolean).join(' · ') },
    { id: 'm', header: 'Hình thức', value: (r) => (r.method === 'CASH' ? 'Tiền mặt' : `Chuyển khoản${r.account ? ` · ${r.account}` : ''}`) },
    { id: 'r', header: 'Đối soát', cell: (r) => (r.method === 'BANK' ? (r.matched ? <Badge tone="success">Khớp sao kê</Badge> : <span className="text-xs text-muted">{r.bankRef}</span>) : null) },
    { id: 'a', header: 'Số tiền', kind: 'money', value: (r) => Number(r.amount) },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48"><Field label="Ngày" htmlFor="d"><DatePicker id="d" value={on} onChange={setOn} /></Field></div>
        {data.byProject.map((p) => <Badge key={p.projectCode} tone="info">Dự án {p.projectCode}: {dong(p.amount)}</Badge>)}
        <Button size="sm" onClick={() => import('@home/ui').then(({ downloadXlsx }) => downloadXlsx(`Bao-cao-thu-tien-${on}`, ['Phiếu thu', 'Dự án', 'Khách hàng', 'Sản phẩm', 'Chứng từ', 'Nội dung', 'Hình thức', 'Tài khoản', 'Mã giao dịch', 'Số tiền'], data.items.map((r) => [r.code, r.projectCode, r.customer, r.unit, r.doc, [RECEIPT_KIND[r.kind], r.installment].filter(Boolean).join(' · '), r.method === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản', r.account, r.bankRef, Number(r.amount)])))}><FileDown />Xuất báo cáo</Button>
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data.items} paging="local" rowKey={(r) => r.id} emptyText="Không có khoản thu nào trong ngày" />
    </div>
  );
}

function BankView({ lines, onChange }: { lines: Lines; onChange: () => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [account, setAccount] = useState('');
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const upload = async (f: File) => {
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', f);
      const r = await api<{ added: number; skipped: number; errors: { row: number; message: string }[] }>(`/api/sale/bank-lines?account=${encodeURIComponent(account)}`, { method: 'POST', body: form });
      toast.success(`Đã nạp ${r.added} dòng${r.skipped ? `, bỏ qua ${r.skipped} dòng đã có` : ''}${r.errors.length ? `, ${r.errors.length} dòng lỗi` : ''}`);
      onChange();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); if (file.current) file.current.value = ''; }
  };
  const match = async (id: string) => {
    try { await api(`/api/sale/bank-lines/${id}/match`, { method: 'POST', body: { contractId: pick[id] } }); toast.success('Đã đối soát và ghi thu'); onChange(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Lines['items'][number]>[] = [
    { id: 'd', header: 'Ngày', kind: 'date', value: (l) => vnDate(l.on) },
    { id: 'a', header: 'Số tiền', kind: 'money', value: (l) => Number(l.amount) },
    { id: 'c', header: 'Nội dung', cell: (l) => <div><div>{l.content}</div><div className="text-xs text-muted">{l.account}{l.ref ? ` · ${l.ref}` : ''}</div></div> },
    { id: 'm', header: 'Hợp đồng', cell: (l) => <div className="w-72"><Select value={pick[l.id] ?? l.suggest ?? ''} options={lines.contracts} placeholder="Chọn hợp đồng" onChange={(v) => setPick((p) => ({ ...p, [l.id]: v }))} />{l.suggest && l.owed && <div className="mt-1 text-xs text-muted">Còn nợ {dong(l.owed)}</div>}</div> },
    { id: 'x', header: '', kind: 'actions', cell: (l) => <Button size="sm" variant="primary" disabled={!(pick[l.id] ?? l.suggest)} onClick={() => { if (!pick[l.id] && l.suggest) pick[l.id] = l.suggest; match(l.id); }}>Đối soát</Button> },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-72"><Field label="Tài khoản của sao kê" htmlFor="ac"><Input id="ac" value={account} placeholder="BIDV 12010000…" onChange={(e) => setAccount(e.target.value)} /></Field></div>
        <input ref={file} type="file" accept=".xlsx" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        <Button disabled={busy || !account.trim()} onClick={() => file.current?.click()}><FileUp />Nạp sao kê (.xlsx)</Button>
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={lines.items} paging="local" rowKey={(l) => l.id} emptyText="Không có dòng sao kê nào chờ đối soát" />
    </div>
  );
}

function InvoiceView({ inv, onChange }: { inv: Inv; onChange: () => void }) {
  const [editing, setEditing] = useState<Inv['items'][number] | null>(null);
  const cols: Column<Inv['items'][number]>[] = [
    { id: 'c', header: 'Hợp đồng', cell: (r) => <div><div className="font-medium text-navy">{r.contract.contractNo ?? r.contract.code}</div><div className="text-xs text-muted">{r.contract.unit}</div></div> },
    { id: 'k', header: 'Khách hàng', value: (r) => r.contract.customer.name },
    { id: 'n', header: 'Đợt', value: (r) => `${r.no}. ${r.title}` },
    { id: 'p', header: 'Thu đủ ngày', kind: 'date', value: (r) => vnDate(r.paidOn) },
    { id: 'a', header: 'Số tiền gồm VAT', kind: 'money', value: (r) => Number(r.amount) },
    ...(inv.canEdit ? [{ id: 'x', header: '', kind: 'actions' as const, cell: (r: Inv['items'][number]) => <Button size="sm" onClick={() => setEditing(r)}>Ghi số hóa đơn</Button> }] : []),
  ];
  return (
    <div className="flex flex-col gap-3">
      {inv.canEdit && inv.items.length > 0 && <div><Button size="sm" asChild><a href="/api/sale/invoices.xlsx"><FileDown />Tải danh sách gửi MISA</a></Button></div>}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={inv.items} paging="local" rowKey={(r) => r.id} emptyText="Không có đợt nào chờ xuất hóa đơn" />
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <InvoiceForm id={editing.id} onDone={() => { setEditing(null); onChange(); }} />}</Dialog>
    </div>
  );
}

function InvoiceForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [no, setNo] = useState('');
  const [on, setOn] = useState(today());
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/installments/${id}/invoice`, { method: 'PUT', body: { invoiceNo: no, invoiceOn: on } }); toast.success('Đã ghi số hóa đơn'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Hóa đơn đã xuất trên MISA" footer={<Button variant="primary" disabled={busy || !no.trim()} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số hóa đơn" htmlFor="n"><Input id="n" value={no} onChange={(e) => setNo(e.target.value)} /></Field>
        <Field label="Ngày hóa đơn" htmlFor="d"><DatePicker id="d" value={on} onChange={setOn} /></Field>
      </div>
    </DialogContent>
  );
}

function ReceiveForm({ contracts, initial, onDone }: { contracts: Option[]; initial: string | null; onDone: () => void }) {
  const [contractId, setContract] = useState(initial ?? '');
  const [amount, setAmount] = useState<number | null>(null);
  const [paidOn, setOn] = useState(today());
  const [method, setMethod] = useState('BANK');
  const [kind, setKind] = useState('INSTALLMENT');
  const [bankRef, setRef] = useState('');
  const [note, setNote] = useState('');
  const [installmentId, setInst] = useState('');
  const { data: fines } = useData<{ items: { id: string; no: number; fine: string }[] }>(kind === 'PENALTY' && contractId ? `/api/sale/schedule?state=fine&q=${encodeURIComponent(contracts.find((c) => c.value === contractId)?.label.split(' · ')[0] ?? '')}` : null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api('/api/sale/receipts', { method: 'POST', body: { contractId, amount, paidOn, method, kind, bankRef, note, installmentId: kind === 'PENALTY' ? installmentId : null } }); toast.success('Đã ghi nhận thu'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Ghi nhận thu" footer={<Button variant="primary" disabled={busy || !contractId || !amount || (kind === 'PENALTY' && !installmentId)} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Hợp đồng" htmlFor="c"><Select id="c" value={contractId} options={contracts} placeholder="Chọn hợp đồng" onChange={setContract} /></Field>
        <Field label="Khoản thu" htmlFor="k"><Select id="k" value={kind} options={[{ value: 'INSTALLMENT', label: 'Tiền theo tiến độ (trừ dần các đợt)' }, { value: 'PENALTY', label: 'Tiền phạt chậm thanh toán' }]} onChange={setKind} /></Field>
        {kind === 'PENALTY' && <Field label="Đợt bị phạt" htmlFor="i"><Select id="i" value={installmentId} options={(fines?.items ?? []).map((f) => ({ value: f.id, label: `Đợt ${f.no} · phạt ${dong(f.fine)}` }))} placeholder="Chọn đợt" onChange={setInst} /></Field>}
        <Field label="Số tiền (đồng)" htmlFor="a"><MoneyInput id="a" value={amount} onChange={setAmount} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ngày thu" htmlFor="d"><DatePicker id="d" value={paidOn} onChange={setOn} /></Field>
          <Field label="Hình thức" htmlFor="m"><Select id="m" value={method} options={METHOD} onChange={setMethod} /></Field>
        </div>
        {method === 'BANK' && <Field label="Mã giao dịch ngân hàng" htmlFor="r"><Input id="r" value={bankRef} onChange={(e) => setRef(e.target.value)} /></Field>}
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

/** Their «Phiếu chi»: on a contract or, without one, on a project. */
function PaymentForm({ contracts, onDone }: { contracts: Option[]; onDone: () => void }) {
  const { projects } = useSaleProject();
  const [contractId, setContract] = useState('');
  const [projectCode, setProject] = useState('');
  const [group, setGroup] = useState('REFUND');
  const [amount, setAmount] = useState<number | null>(null);
  const [paidOn, setOn] = useState(today());
  const [method, setMethod] = useState('BANK');
  const [payee, setPayee] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api('/api/sale/payments', { method: 'POST', body: { contractId: contractId || null, projectCode: contractId ? undefined : projectCode, group, amount, paidOn, method, payee, note } }); toast.success('Đã lập phiếu chi'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Lập phiếu chi" footer={<Button variant="primary" disabled={busy || !amount || (!contractId && !projectCode)} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Mã hợp đồng" htmlFor="pc"><Select id="pc" value={contractId} options={[{ value: '', label: 'Không gắn hợp đồng' }, ...contracts]} onChange={setContract} /></Field>
        {!contractId && <Field label="Dự án" htmlFor="pp"><Select id="pp" value={projectCode} options={projects ?? []} placeholder="Chọn dự án" onChange={setProject} /></Field>}
        <Field label="Nhóm chi" htmlFor="pg"><Select id="pg" value={group} options={Object.entries(CHI_GROUP).map(([value, label]) => ({ value, label }))} onChange={setGroup} /></Field>
        <Field label="Số tiền (đồng)" htmlFor="pa"><MoneyInput id="pa" value={amount} onChange={setAmount} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ngày chi" htmlFor="pd"><DatePicker id="pd" value={paidOn} onChange={setOn} /></Field>
          <Field label="Hình thức chi" htmlFor="pm"><Select id="pm" value={method} options={[{ value: 'BANK', label: 'Chuyển khoản' }, { value: 'CASH', label: 'Tiền mặt' }, { value: 'OFFSET', label: 'Cấn trừ' }]} onChange={setMethod} /></Field>
        </div>
        <Field label="Người nhận" htmlFor="pr"><Input id="pr" value={payee} onChange={(e) => setPayee(e.target.value)} /></Field>
        <Field label="Diễn giải" htmlFor="pn"><Textarea id="pn" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
