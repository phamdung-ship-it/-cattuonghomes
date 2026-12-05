'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, MoneyInput, PageHeader, RowAction, Select, Tabs, toast, useData, useList, type Column } from '@home/ui';
import Link from 'next/link';
import { FileDown, FileSignature, FileText, FileUp, FileX2, Info, Plus, Printer, Send, Trash2, Wallet } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { CONTRACT_STATUS, money, useLedgerSource, useSalePlace, type ContractStatus } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

interface Row {
  id: string; code: string; contractNo: string | null; status: ContractStatus; unit: { code: string; block: string; floorArea: string | null; kind: string };
  customer: { code: string; name: string; phone: string; email: string; idNo: string; idIssuedOn: string | null; idIssuedBy: string; address: string };
  kind: string; price: string; discount: string; vatAmount: string; total: string; value: string; paid: string; outstanding: string; signedOn: string | null; liquidatedOn: string | null; createdAt: string; edited: boolean; overdue: boolean; slow: boolean;
  terms: { basePricePerM2?: number; maintFee?: number; areaFloor?: number; cornerAmount?: number; commissionAmount?: number; commissionPct?: number; planSignOn?: string; signStatus?: string };
}
interface Data { items: Row[]; total: number; ledgerCount: number; signed: { count: number; total: string; paid: string }; counts: Partial<Record<ContractStatus, number>>; blocks: string[]; totals: { price: string; discount: string; vatAmount: string; total: string; value: string; paid: string; outstanding: string } }

// Their status tabs (Dự thảo, Đang rà soát, Chờ ký, Đã ký, Đã thanh lý, Đã hủy), on our contract steps.
const TABS: [ContractStatus, string][] = [['DRAFT', 'Dự thảo'], ['LEGAL_REVIEW', 'Đang rà soát'], ['READY', 'Chờ ký'], ['SIGNED', 'Đã ký'], ['LIQUIDATING', 'Chờ duyệt thanh lý'], ['LIQUIDATED', 'Đã thanh lý'], ['CANCELLED', 'Đã hủy']];
const num = (v: string | null) => (v === null ? null : Number(v));
// Contracts taken over from the debt workbooks carry no VAT split: leave the tax cells blank rather than show 0 %.
const vatPct = (r: Row) => (Number(r.vatAmount) > 0 && Number(r.price) - Number(r.discount) > 0 ? Math.round((Number(r.vatAmount) / (Number(r.price) - Number(r.discount))) * 1000) / 10 : null);
const SIGN_LABEL: Record<string, string> = { NOT_CONTACTED: 'Chưa liên hệ', CONTACTED: 'Đã liên hệ', BOOKED: 'Đã hẹn', NEED_PAPERS: 'Cần bổ sung hồ sơ', SIGNED: 'Đã ký' };
const TITLE: Record<string, string> = { 'can-ho': 'Hợp đồng căn hộ chung cư', 'lien-ke': 'Hợp đồng nhà liền kề' };
// The steps behind «Tạo hợp đồng»: a contract is drawn from a deposited hold, so it starts on «Đăng ký mua / thuê – giữ chỗ».
const STEPS = ['Giữ chỗ căn trên Bảng hàng, nhận cọc', 'Lập hợp đồng từ phiếu giữ chỗ đã cọc (theo mẫu Pháp chế)', 'Sửa nội dung thì gửi Pháp chế rà soát; không sửa thì sẵn sàng ký', 'Ký hợp đồng: lịch thanh toán tính từ ngày ký, tiền cọc trừ vào các đợt đầu', 'Tải bản đã ký lên hồ sơ hợp đồng'];

/** SL-04 «Hợp đồng mua bán»: drafts waiting to be signed and signed contracts with what is still owed. */
export function ContractsScreen({ canDeal, canReceive, group }: { canDeal: boolean; canReceive: boolean; group?: string }) {
  const place = useSalePlace();
  const project = place.project;
  const [steps, setSteps] = useState(false);
  const [tab, setTab] = useState<ContractStatus | 'all'>('all');
  const [mine, setMine] = useState(false);
  const [docType, setDocType] = useState(useSearchParams().get('loai') === 'hoan-thien' ? 'hoan-thien' : 'mua-ban');
  const ledger = useLedgerSource();
  const list = useList<Row, Data>('/api/sale/contracts', { id: 'createdAt', dir: 'desc' }, { ...place.params, status: tab === 'all' ? undefined : tab, group, mine: mine ? '1' : undefined, source: group ? ledger.source : undefined });
  const router = useRouter();
  const s = list.data?.signed;
  const counts = list.data?.counts ?? {};
  const run = (r: Row, path: string, ok: string, method = 'POST') => api(`/api/sale/contracts/${r.id}${path}`, { method }).then(() => { toast.success(ok); list.reload(); }, (e: Error) => toast.error(e.message));
  const statusCell = (r: Row) => <div className="flex flex-col items-start gap-1"><Badge tone={CONTRACT_STATUS[r.status].tone}>{TABS.find((t) => t[0] === r.status)![1]}</Badge>{r.slow && <Badge tone="danger">Quá 3 ngày từ khi cọc</Badge>}{r.overdue && <Badge tone="danger">Quá hạn thu</Badge>}</div>;
  const no = (r: Row) => r.contractNo ?? r.code;
  // Their «Hợp đồng nhà liền kề» keeps the short contract register; «căn hộ chung cư» has the buyer and price columns.
  const register = group === 'lien-ke';
  const T = list.data?.totals;
  const cols: Column<Row>[] = register ? [
    { id: 'code', header: 'Số hợp đồng', cell: (r) => <div><div className="font-medium text-navy">{no(r)}</div>{r.contractNo && <div className="text-xs text-muted">{r.code}</div>}</div> },
    { id: 'signedOn', header: 'Ngày ký hợp đồng', kind: 'date', value: (r) => vnDate(r.signedOn), sortable: true },
    { id: 'kind', header: 'Loại hợp đồng', value: () => 'Hợp đồng mua bán' },
    { id: 'unit', header: 'Mã căn hộ', value: (r) => r.unit.code },
    { id: 'customer', header: 'Khách hàng (chủ hợp đồng)', cell: (r) => <div><div>{r.customer.name}</div><div className="text-xs text-muted">{r.customer.phone}</div></div> },
    { id: 'total', header: 'Tổng tiền (giá trị hợp đồng)', kind: 'money', value: (r) => Number(r.value), sortable: true },
    { id: 'paid', header: 'Đã thu', kind: 'money', value: (r) => Number(r.paid) },
    { id: 'outstanding', header: 'Còn phải thu', kind: 'money', cell: (r) => <span className={r.overdue ? 'font-medium text-danger' : ''}>{Number(r.outstanding).toLocaleString('vi-VN')}</span> },
    { id: 'planSignOn', header: 'Ngày dự kiến ký', kind: 'date', value: (r) => (r.terms?.planSignOn ? vnDate(r.terms.planSignOn) : null) },
    { id: 'signStatus', header: 'Tình trạng lịch ký', value: (r) => SIGN_LABEL[r.terms?.signStatus ?? ''] ?? null },
    { id: 'signedActual', header: 'Ngày ký thực tế', kind: 'date', value: (r) => (r.signedOn ? vnDate(r.signedOn) : null) },
    { id: 'liquidatedOn', header: 'Ngày thanh lý', kind: 'date', optional: true, value: (r) => (r.liquidatedOn ? vnDate(r.liquidatedOn) : null) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: statusCell },
  ] : [
    { id: 'code', group: 'Hợp đồng', footer: T ? 'Tổng' : undefined, header: 'Số hợp đồng', cell: (r) => <div><div className="font-medium text-navy">{no(r)}</div>{r.contractNo && <div className="text-xs text-muted">{r.code}</div>}</div> },
    { id: 'kind', group: 'Hợp đồng', header: 'Loại hợp đồng', value: () => 'HĐ mua bán' },
    { id: 'signedOn', group: 'Hợp đồng', header: 'Ngày ký HĐMB', kind: 'date', value: (r) => vnDate(r.signedOn), sortable: true },
    { id: 'unit', group: 'Căn hộ', header: 'Mã căn', value: (r) => r.unit.code },
    { id: 'customer', group: 'Thông tin bên mua nhà', header: 'Họ và tên', value: (r) => r.customer.name },
    { id: 'idNo', group: 'Thông tin bên mua nhà', header: 'Số CCCD', value: (r) => r.customer.idNo || null },
    { id: 'idIssuedOn', group: 'Thông tin bên mua nhà', header: 'Ngày cấp', kind: 'date', value: (r) => (r.customer.idIssuedOn ? vnDate(r.customer.idIssuedOn) : null) },
    { id: 'idIssuedBy', group: 'Thông tin bên mua nhà', header: 'Nơi cấp', value: (r) => r.customer.idIssuedBy || null },
    { id: 'address', group: 'Thông tin bên mua nhà', header: 'Địa chỉ', value: (r) => r.customer.address || null },
    { id: 'phone', group: 'Thông tin bên mua nhà', header: 'Điện thoại', value: (r) => r.customer.phone || null },
    { id: 'area', group: 'Căn hộ', header: 'Diện tích nền (T.thủy)', kind: 'number', value: (r) => (r.unit.floorArea ? Number(r.unit.floorArea).toLocaleString('vi-VN') : null) },
    { id: 'areaFloor', group: 'Căn hộ', header: 'Diện tích sàn', kind: 'number', value: (r) => r.terms?.areaFloor ?? null },
    { id: 'base', group: 'Giá trị hợp đồng', header: 'Giá nền (chưa VAT)', kind: 'money', value: (r) => r.terms?.basePricePerM2 ?? null },
    { id: 'price', group: 'Giá trị hợp đồng', footer: T ? Number(T.price).toLocaleString('vi-VN') : undefined, header: 'Tiền trước thuế', kind: 'money', value: (r) => Number(r.price) - Number(r.discount) },
    { id: 'vatPct', group: 'Giá trị hợp đồng', header: 'Thuế suất %', kind: 'number', value: vatPct },
    { id: 'vat', group: 'Giá trị hợp đồng', footer: T ? Number(T.vatAmount).toLocaleString('vi-VN') : undefined, header: 'Tiền thuế', kind: 'money', value: (r) => num(r.vatAmount) || null },
    // Their «Tiền sau thuế» is rounded to the thousand on its own, so it is the stored total, not price + tax.
    { id: 'after', group: 'Giá trị hợp đồng', header: 'Tiền sau thuế', kind: 'money', value: (r) => (num(r.vatAmount) ? Number(r.total) : null) },
    { id: 'corner', group: 'Hệ số góc', header: 'Tiền hệ số góc', kind: 'money', value: (r) => r.terms?.cornerAmount ?? null },
    { id: 'maint', group: 'Giá trị hợp đồng', header: 'Phí bảo trì', kind: 'money', value: (r) => r.terms?.maintFee ?? null },
    { id: 'discount', group: 'Giá trị hợp đồng', footer: T ? Number(T.discount).toLocaleString('vi-VN') : undefined, header: 'Tiền giảm giá', kind: 'money', value: (r) => num(r.discount) || null },
    { id: 'total', group: 'Giá trị hợp đồng', footer: T ? Number(T.value).toLocaleString('vi-VN') : undefined, header: 'Tổng tiền cả VAT', kind: 'money', value: (r) => Number(r.value), sortable: true },
    { id: 'paid', group: 'Thanh toán', footer: T ? Number(T.paid).toLocaleString('vi-VN') : undefined, header: 'Đã thu', kind: 'money', value: (r) => Number(r.paid) },
    { id: 'outstanding', group: 'Thanh toán', footer: T ? Number(T.outstanding).toLocaleString('vi-VN') : undefined, header: 'Còn phải thu', kind: 'money', cell: (r) => <span className={r.overdue ? 'font-medium text-danger' : ''}>{Number(r.outstanding).toLocaleString('vi-VN')}</span> },
    { id: 'signedActual', header: 'Ngày ký thực tế', kind: 'date', value: (r) => (r.signedOn ? vnDate(r.signedOn) : null) },
    { id: 'commission', group: 'Hoa hồng', header: 'Tiền hoa hồng', kind: 'money', value: (r) => r.terms?.commissionAmount ?? null },
    { id: 'commissionPct', group: 'Hoa hồng', header: 'Tỷ lệ hoa hồng (%)', kind: 'number', value: (r) => r.terms?.commissionPct ?? null },
    { id: 'liquidatedOn', header: 'Ngày thanh lý', kind: 'date', value: (r) => (r.liquidatedOn ? vnDate(r.liquidatedOn) : null) },
    { id: 'status', header: 'Tình trạng', kind: 'status', cell: statusCell },
  ];
  // Same rule as the API's `can` flags: drafts and signed contracts belong to sale.deal. «Duyệt & chuyển Đã ký», review and liquidation need their dialogs on the contract page, which shows them only to who may use them.
  cols.push({ id: 'act', header: '', kind: 'actions', cell: (r) => (
    <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
      {r.status === 'DRAFT' && canDeal && <RowAction label={r.edited ? 'Gửi Pháp chế rà soát' : 'Gửi trình duyệt (sẵn sàng ký)'} icon={<Send />} onClick={() => run(r, '/ready', r.edited ? 'Đã gửi Pháp chế rà soát' : 'Hợp đồng sẵn sàng ký')} />}
      {r.status === 'READY' && <RowAction label="Mở hợp đồng chờ ký" icon={<FileSignature />} onClick={() => router.push(`/hop-dong-ban/${r.id}`)} />}
      {r.status === 'SIGNED' && canReceive && <RowAction label="Ghi thu" icon={<Wallet />} onClick={() => router.push(`/thu-tien?contract=${r.id}`)} />}
      {r.status === 'SIGNED' && canDeal && <RowAction label="Thanh lý" icon={<FileX2 />} onClick={() => router.push(`/hop-dong-ban/${r.id}`)} />}
      <RowAction label="In theo mẫu" icon={<Printer />} onClick={() => router.push(`/hop-dong-ban/${r.id}`)} />
      {r.status === 'DRAFT' && canDeal && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm('Xoá bản hợp đồng đang soạn? Giữ chỗ trở lại trạng thái đã cọc.')) await run(r, '', 'Đã xoá', 'DELETE'); }} />}
    </span>
  ) });
  const exportRows = async () => {
    try {
      const rows = await list.all();
      downloadXlsx('Hop-dong', ['Số hợp đồng', 'Ngày ký', 'Mã căn', 'Mã khách hàng', 'Họ và tên', 'Điện thoại', 'Địa chỉ', 'Tiền trước thuế', 'Tiền thuế', 'Tiền giảm giá', 'Tổng tiền (giá trị hợp đồng)', 'Đã thu', 'Còn phải thu', 'Tình trạng'],
        rows.map((r) => [no(r), r.signedOn ? vnDate(r.signedOn) : '', r.unit.code, r.customer.code, r.customer.name, r.customer.phone, r.customer.address, Number(r.price) - Number(r.discount), Number(r.vatAmount), Number(r.discount), Number(r.value), Number(r.paid), Number(r.outstanding), TABS.find((t) => t[0] === r.status)![1]]));
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <>
      <PageHeader title={TITLE[group ?? ''] ?? 'Hợp đồng mua bán'} description={list.data ? `${list.data.total} hợp đồng · đã ký ${money(s?.total ?? 0) || '0'}, còn phải thu ${money(Number(s?.total ?? 0) - Number(s?.paid ?? 0)) || '0'}` : undefined} actions={<>
        <Button size="sm" variant="ghost" onClick={() => setSteps(true)}><Info />Quy trình</Button>
        <Button size="sm" asChild><Link href="/nap-du-lieu"><FileUp />Nhập file</Link></Button>
        <Button size="sm" asChild><Link href="/thu-vien-mau?group=A"><FileText />Mẫu biểu</Link></Button>
        <Button size="sm" disabled={!list.data?.total} onClick={exportRows}><FileDown />Xuất file</Button>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />In / PDF</Button>
        {canDeal && <Button size="sm" variant="primary" asChild><Link href="/booking"><Plus />Tạo hợp đồng</Link></Button>}
      </>} />
      <Dialog open={steps} onOpenChange={setSteps}>
        <DialogContent title="Quy trình hợp đồng">
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-text-2">
            {STEPS.map((x) => <li key={x}>{x}</li>)}
          </ol>
        </DialogContent>
      </Dialog>
      {/* Their doc-type row: lease and loan contracts live on their own screens here; finishing contracts are not kept yet. */}
      <Tabs className="mb-3" value={docType} onChange={(v) => (v === 'thue' ? router.push('/cho-thue') : v === 'vay' ? router.push('/hop-dong-3-ben') : setDocType(v))} tabs={[
        { value: 'mua-ban', label: 'HĐ mua bán' }, { value: 'hoan-thien', label: 'HĐ hoàn thiện căn hộ' }, { value: 'thue', label: 'HĐ thuê' }, { value: 'vay', label: 'HĐ vay' },
      ]} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'all' as const, label: 'Tất cả', count: Object.values(counts).reduce((t, c) => t + (c ?? 0), 0) },
        ...TABS.filter(([k]) => counts[k] || k === tab || k === 'DRAFT' || k === 'SIGNED').map(([k, label]) => ({ value: k, label, count: counts[k] ?? 0 })),
      ]} />
      {docType === 'hoan-thien' ? <FinishContracts project={project} canDeal={canDeal} /> : (
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm số hợp đồng, mã căn, khách hàng, số điện thoại…' }} onRowClick={(r) => router.push(`/hop-dong-ban/${r.id}`)}
        wide
        actions={<div className="flex flex-wrap items-center gap-2">{place.bar}{group && ledger.picker(list.data?.ledgerCount ?? 0)}<Checkbox checked={mine} onChange={setMine}>Của tôi</Checkbox></div>}
        emptyText="Chưa có hợp đồng nào · hợp đồng lập từ giữ chỗ đã cọc"
        emptyAction={canDeal && <Button size="sm" variant="primary" onClick={() => router.push('/booking')}><FileSignature />Lập hợp đồng từ giữ chỗ</Button>} />
      )}
    </>
  );
}

interface Finish {
  id: string; code: string; contractNo: string | null; status: string; signedOn: string | null; value: number; discount: number; net: number; note: string;
  sale: { id: string; no: string; project: string }; unit: string; customer: { name: string; idNo: string; idIssuedOn: string | null; idIssuedBy: string; address: string; phone: string };
}

/** Their «HĐ hoàn thiện căn hộ» tab: finishing contracts beside the sale contracts, with their columns. */
function FinishContracts({ project, canDeal }: { project: string; canDeal: boolean }) {
  const { data, reload } = useData<Finish[]>(`/api/sale/finish-contracts${project ? `?project=${project}` : ''}`);
  const [adding, setAdding] = useState(false);
  const [signing, setSigning] = useState<Finish | null>(null);
  const router = useRouter();
  const rows = data ?? [];
  const sum = (f: (r: Finish) => number) => rows.reduce((t, r) => t + f(r), 0).toLocaleString('vi-VN');
  const remove = async (r: Finish) => { if (await confirm(`Xoá hợp đồng hoàn thiện ${r.code}?`, { danger: true })) api(`/api/sale/finish-contracts/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, (e: Error) => toast.error(e.message)); };
  const cols: Column<Finish>[] = [
    { id: 'stt', header: 'STT', kind: 'number', value: (r) => rows.indexOf(r) + 1, footer: 'Tổng' },
    { id: 'no', header: 'Số HĐ', cell: (r) => <div><div className="font-medium text-navy">{r.contractNo ?? r.code}</div><div className="text-xs text-muted">HĐMB {r.sale.no}</div></div> },
    { id: 'on', header: 'Ngày ký', kind: 'date', value: (r) => vnDate(r.signedOn) },
    { id: 'unit', header: 'Mã căn', value: (r) => r.unit },
    { id: 'name', header: 'Họ và tên', value: (r) => r.customer.name },
    { id: 'id', header: 'Số CCCD', optional: true, value: (r) => r.customer.idNo || null },
    { id: 'idOn', header: 'Ngày cấp', kind: 'date', optional: true, value: (r) => (r.customer.idIssuedOn ? vnDate(r.customer.idIssuedOn) : null) },
    { id: 'idBy', header: 'Nơi cấp', optional: true, value: (r) => r.customer.idIssuedBy || null },
    { id: 'addr', header: 'Địa chỉ', optional: true, value: (r) => r.customer.address || null },
    { id: 'phone', header: 'Điện thoại', optional: true, value: (r) => r.customer.phone || null },
    { id: 'value', header: 'Giá trị trước giảm giá', kind: 'money', value: (r) => r.value, footer: sum((r) => r.value) },
    { id: 'discount', header: 'Số giảm giá', kind: 'money', value: (r) => r.discount, footer: sum((r) => r.discount) },
    { id: 'net', header: 'Giá trị sau giảm giá', kind: 'money', value: (r) => r.net, footer: sum((r) => r.net) },
    { id: 'status', header: 'Tình trạng', kind: 'status', cell: (r) => <Badge tone={r.status === 'SIGNED' ? 'success' : 'neutral'}>{r.status === 'SIGNED' ? 'Đã ký' : 'Dự thảo'}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => canDeal && r.status === 'DRAFT' && <span className="flex justify-end"><RowAction label="Ký hợp đồng" icon={<FileSignature />} onClick={() => setSigning(r)} /><RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(r)} /></span> },
  ];
  return (
    <>
      {canDeal && <div className="mb-3"><Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Lập HĐ hoàn thiện</Button></div>}
      {/* short list: finishing contracts are a few per project. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data} rowKey={(r) => r.id} loading={!data} onRowClick={(r) => router.push(`/hop-dong-ban/${r.sale.id}`)} emptyText="Chưa có hợp đồng hoàn thiện căn hộ nào" />
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <FinishForm onDone={() => { setAdding(false); reload(); }} />}</Dialog>
      <Dialog open={!!signing} onOpenChange={(v) => !v && setSigning(null)}>{signing && <FinishSign f={signing} onDone={() => { setSigning(null); reload(); }} />}</Dialog>
    </>
  );
}

function FinishForm({ onDone }: { onDone: () => void }) {
  const { data: options } = useData<{ value: string; label: string }[]>('/api/sale/finish-contracts/options');
  const [contractId, setContract] = useState('');
  const [value, setValue] = useState<number | null>(null);
  const [discount, setDiscount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api('/api/sale/finish-contracts', { method: 'POST', body: { contractId, value, discount: discount ?? 0 } }); toast.success('Đã lập hợp đồng hoàn thiện'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Lập hợp đồng hoàn thiện căn hộ" footer={<Button variant="primary" disabled={busy || !contractId || !value} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Hợp đồng mua bán" htmlFor="fc"><Select id="fc" value={contractId} options={options ?? []} placeholder="Chọn hợp đồng đã ký" onChange={setContract} /></Field>
        <Field label="Giá trị trước giảm giá (đồng)" htmlFor="fv"><MoneyInput id="fv" value={value} onChange={setValue} /></Field>
        <Field label="Số giảm giá (đồng)" htmlFor="fd"><MoneyInput id="fd" value={discount} onChange={setDiscount} /></Field>
      </div>
    </DialogContent>
  );
}

function FinishSign({ f, onDone }: { f: Finish; onDone: () => void }) {
  const [no, setNo] = useState('');
  const [on, setOn] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/finish-contracts/${f.id}/sign`, { method: 'POST', body: { contractNo: no, signedOn: on } }); toast.success('Đã ghi nhận ký'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Ký hợp đồng hoàn thiện · ${f.unit}`} footer={<Button variant="primary" disabled={busy || no.trim().length < 3 || !on} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số hợp đồng" htmlFor="sn"><Input id="sn" value={no} onChange={(e) => setNo(e.target.value)} /></Field>
        <Field label="Ngày ký" htmlFor="so"><DatePicker id="so" value={on} onChange={setOn} /></Field>
      </div>
    </DialogContent>
  );
}
