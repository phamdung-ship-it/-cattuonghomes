'use client';

import { api, downloadXlsx, Select, useData, type Column, type Option, type Tone } from '@home/ui';
import { useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { onPicked, readLast, remember } from './schedule';

export type UnitStatus = 'NOT_LAUNCHED' | 'AVAILABLE' | 'RESERVED' | 'DEPOSITED' | 'CONTRACTED' | 'HANDED_OVER' | 'TITLED' | 'BLOCKED' | 'LEASED';
export type BookingStatus = 'PENDING_APPROVAL' | 'HELD' | 'DEPOSITED' | 'CONVERTED' | 'EXPIRED' | 'CANCELLED';
export type ContractStatus = 'DRAFT' | 'LEGAL_REVIEW' | 'READY' | 'SIGNED' | 'LIQUIDATING' | 'LIQUIDATED' | 'CANCELLED';

/** Their «Nguồn bán» on a sign-up: who brought the buyer. Same keys as the API's SELLER_SOURCE. */
export const SELLER_SOURCE = { DIRECT: 'Trực tiếp', REFERRAL: 'Khách hàng cũ giới thiệu', CTV: 'Cộng tác viên', STAFF: 'Cán bộ nhân viên', AGENCY: 'Đơn vị sàn phân phối' } as const;
export type SellerSource = keyof typeof SELLER_SOURCE;

export const UNIT_STATUS: Record<UnitStatus, { label: string; tone: Tone; tile: string }> = {
  AVAILABLE: { label: 'Còn bán', tone: 'success', tile: 'border-success/50 bg-success-soft text-foreground hover:border-success' },
  RESERVED: { label: 'Đang giữ chỗ', tone: 'warning', tile: 'border-warning/60 bg-warning-soft text-foreground' },
  DEPOSITED: { label: 'Đã đặt cọc', tone: 'info', tile: 'border-info/60 bg-info-soft text-foreground' },
  CONTRACTED: { label: 'Đã ký hợp đồng', tone: 'neutral', tile: 'border-border bg-surface-2 text-muted' },
  HANDED_OVER: { label: 'Đã bàn giao', tone: 'neutral', tile: 'border-border bg-surface-2 text-muted' },
  TITLED: { label: 'Đã có sổ', tone: 'neutral', tile: 'border-border bg-surface-2 text-muted' },
  NOT_LAUNCHED: { label: 'Chưa mở bán', tone: 'neutral', tile: 'border-dashed border-border bg-transparent text-faint' },
  BLOCKED: { label: 'Tạm khóa', tone: 'danger', tile: 'border-danger/60 bg-danger-soft text-foreground' },
  LEASED: { label: 'Đang cho thuê', tone: 'violet', tile: 'border-violet/50 bg-violet-soft text-foreground' },
};

export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: Tone }> = {
  PENDING_APPROVAL: { label: 'Chờ duyệt chiết khấu', tone: 'warning' }, HELD: { label: 'Đang giữ chỗ', tone: 'info' }, DEPOSITED: { label: 'Đã cọc', tone: 'success' },
  CONVERTED: { label: 'Đã chuyển hợp đồng', tone: 'neutral' }, EXPIRED: { label: 'Quá hạn giữ chỗ', tone: 'warning' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

export const CONTRACT_STATUS: Record<ContractStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Đang soạn', tone: 'neutral' }, LEGAL_REVIEW: { label: 'Pháp chế rà soát', tone: 'warning' }, READY: { label: 'Chờ ký', tone: 'info' }, SIGNED: { label: 'Đã ký', tone: 'success' },
  LIQUIDATING: { label: 'Chờ duyệt thanh lý', tone: 'warning' }, LIQUIDATED: { label: 'Đã thanh lý', tone: 'neutral' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};

export type AppendixStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'SIGNED';
export const SALE_APPENDIX_STATUS: Record<AppendixStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt, chờ ký', tone: 'info' }, REJECTED: { label: 'Bị trả lại', tone: 'danger' }, SIGNED: { label: 'Phụ lục có hiệu lực', tone: 'success' },
};

export const ROUND_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, IN_APPROVAL: { label: 'Chờ duyệt', tone: 'warning' }, ACTIVE: { label: 'Đã phát hành', tone: 'success' }, RETIRED: { label: 'Đã thay thế', tone: 'neutral' }, REJECTED: { label: 'Bị trả lại', tone: 'danger' },
};

export const POLICY_KIND: Record<string, string> = { DISCOUNT: 'Chiết khấu', PAYMENT_PLAN: 'Tiến độ thanh toán', GIFT: 'Quà tặng' };
export const LEAD_SOURCE: Record<string, string> = { ADS: 'Quảng cáo', FACEBOOK: 'Facebook', ZALO: 'Zalo', WEBSITE: 'Website', AGENT: 'Sàn, đại lý', REFERRAL: 'Giới thiệu', EVENT: 'Sự kiện', WALK_IN: 'Khách đến trực tiếp', OTHER: 'Khác' };
export const RECEIPT_KIND: Record<string, string> = { DEPOSIT: 'Đặt cọc', INSTALLMENT: 'Thanh toán đợt', PENALTY: 'Phạt chậm', FINISH: 'Thu hoàn thiện' };
export const METHOD: Option[] = [{ value: 'BANK', label: 'Chuyển khoản' }, { value: 'CASH', label: 'Tiền mặt' }];

export interface SaleProject { value: string; label: string; units: number; priceList: string | null; eligible: boolean; owner: 'BLOCK' | 'BAN' }


/**
 * The projects a sales screen offers: those of its owner (the Khối's 06/07, the Ban's 01/04/05) with units on the board,
 * as the Khối's app lists only its two (customer 04/12: «bảng hàng ở khách có 2 dự án, ta 1 đống»). Construction projects
 * with nothing to sell stay out. A person who sees none of them (a Ban agent on a shared screen) keeps what the API gave.
 */
export function ownProjects(all: SaleProject[], owner: SaleProject['owner'], stocked: boolean) {
  const own = all.filter((x) => x.owner === owner && (!stocked || x.units > 0));
  return own.length ? own : all.filter((x) => !stocked || x.units > 0);
}

/**
 * The project the sales screens show; remembered across screens and visits. With nothing remembered a Khối screen opens
 * on the Khối's first project with units, as the Khối's app does; the Ban's own screens pass `owner` «BAN».
 */
export function useSaleProject(stocked = true, owner: SaleProject['owner'] = 'BLOCK') {
  const { data: all } = useData<SaleProject[]>('/api/sale/projects');
  const projects = useMemo(() => (all ? ownProjects(all, owner, stocked) : undefined), [all, owner, stocked]);
  // The same remembered project as the header and the plan screens, so a pick anywhere follows everywhere. A screen of
  // units (`stocked`) skips a remembered project with none, which a pick in another module can leave behind.
  // A link that names the project («?project=07», a dashboard figure) becomes the remembered one; a later pick still wins.
  const asked = useSearchParams().get('project');
  useEffect(() => { if (asked) remember(asked); }, [asked]);
  const last = useSyncExternalStore(onPicked, readLast, () => null);
  const project = projects?.some((x) => x.value === last && (!stocked || x.units > 0)) ? last! : projects?.length ? (projects.find((x) => x.units > 0 && x.owner === owner) ?? projects.find((x) => x.units > 0) ?? projects[0])!.value : '';
  const picker = projects && projects.length > 0 ? <div className="w-64"><Select value={project} options={projects} onChange={remember} placeholder="Chọn dự án" /></div> : null;
  return { project, projects, picker, current: projects?.find((p) => p.value === project) };
}

/**
 * The Khối's list toolbar: «Tất cả dự án» first, then «Tòa — chọn dự án trước» and «Căn — chọn tòa trước». A list opens
 * on every project, as theirs does, never on the first one.
 */
export function useSalePlace() {
  const { data: all } = useData<SaleProject[]>('/api/sale/projects');
  const projects = useMemo(() => (all ? ownProjects(all, 'BLOCK', true) : undefined), [all]);
  // A figure on the dashboard opens its list already narrowed: «?project=07&block=A».
  const sp = useSearchParams();
  const [project, setProject] = useState(sp.get('project') ?? '');
  const [block, setBlock] = useState(sp.get('block') ?? '');
  const [unit, setUnit] = useState(sp.get('unit') ?? '');
  const { data } = useData<{ blocks: Option[]; units: Option[] }>(project ? `/api/sale/places?project=${encodeURIComponent(project)}${block ? `&block=${encodeURIComponent(block)}` : ''}` : null);
  const bar = (
    <>
      <div className="w-56"><Select aria-label="Dự án" value={project} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} onChange={(v) => { setProject(v); setBlock(''); setUnit(''); }} /></div>
      <div className="w-44"><Select aria-label="Tòa" value={block} placeholder={project ? 'Tất cả tòa' : 'Tòa — chọn dự án trước'} options={project ? [{ value: '', label: 'Tất cả tòa' }, ...(data?.blocks ?? [])] : []} onChange={(v) => { setBlock(v); setUnit(''); }} /></div>
      <div className="w-44"><Select aria-label="Căn" value={unit} placeholder={block ? 'Tất cả căn' : 'Căn — chọn tòa trước'} options={block ? [{ value: '', label: 'Tất cả căn' }, ...(data?.units ?? [])] : []} onChange={setUnit} /></div>
    </>
  );
  // Their lists name a project («CTS · Cát Tường Smart City»), never its bare code.
  const name = (code: string | null | undefined) => (code ? projects?.find((p) => p.value === code)?.label ?? code : '');
  const params = { project: project || undefined, block: block || undefined, unit: unit || undefined };
  // The same choice as query parameters, «&project=…&block=…», for a screen that loads with useData.
  const query = Object.entries(params).flatMap(([k, v]) => (v ? [`&${k}=${encodeURIComponent(v)}`] : [])).join('');
  return { project, block, unit, projects, name, params, query, bar };
}

/**
 * The Khối's registers show what was drawn up in the app, as the Khối's own app does; records taken over from the debt
 * workbooks before it («?source=ledger») are a second choice, labelled with how many there are.
 */
export function useLedgerSource() {
  const [source, setSource] = useState(useSearchParams().get('source') === 'ledger' ? 'ledger' : 'app');
  // `count` undefined: the screen does not count the other source, so the choice is always offered.
  const picker = (count: number | undefined) => (source === 'ledger' || count !== 0 ? (
    <div className="w-72"><Select aria-label="Nguồn dữ liệu" value={source} onChange={setSource} options={[{ value: 'app', label: 'Lập trên app Kinh doanh' }, { value: 'ledger', label: `Theo sổ công nợ trước khi có app${count ? ` (${count.toLocaleString('vi-VN')})` : ''}` }]} /></div>
  ) : null);
  return { source, picker };
}

/** A «Tổng» cell of a register: the server's sum over every filtered row, or nothing while it loads. */
export const tally = (v: string | number | null | undefined) => (v === null || v === undefined ? undefined : Number(v).toLocaleString('vi-VN'));

/** In place of a Ban-only screen when the project picked is run by the Khối's sales department. */
export function KhoiProject({ what }: { what: string }) {
  return <div className="rounded-lg border border-border bg-card p-4 text-sm text-text-2 shadow-card">Dự án này do phòng Kinh doanh Khối phụ trách nên không có {what} của Ban Dự án Kinh doanh. Chọn dự án do Ban phụ trách ở ô dự án phía trên.</div>;
}

/** «6,2 tỷ», «850 triệu» for cards; tables keep whole đồng. */
export function money(v: string | number | null | undefined) {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(v);
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} tỷ`;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} triệu`;
  return n.toLocaleString('vi-VN');
}

export const dong = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '' : `${Number(v).toLocaleString('vi-VN')} đ`);

/** «còn 5 giờ», «còn 2 ngày», for a hold's clock. */
export function left(at: string) {
  const ms = Date.parse(at) - Date.now();
  if (ms <= 0) return 'hết hạn';
  const h = Math.floor(ms / 3_600_000);
  return h >= 48 ? `còn ${Math.floor(h / 24)} ngày` : h >= 1 ? `còn ${h} giờ` : `còn ${Math.max(1, Math.floor(ms / 60_000))} phút`;
}

export const customerOptions = async (q: string): Promise<Option[]> => {
  return api<Option[]>(`/api/sale/customers/options?q=${encodeURIComponent(q)}`);
};

export const agentOptions = async (q: string): Promise<Option[]> =>
  (await api<{ items: { id: string; code: string; name: string }[] }>(`/api/sale/agents?active=true&size=50&q=${encodeURIComponent(q)}`)).items.map((a) => ({ value: a.id, label: a.name, hint: a.code }));

/** A record the API drew as text (BM-09, BM-11, BM-13, BM-17, BM-19), opened in a new window to print. */
export async function printText(path: string) {
  const a = await api<{ title: string; body: string }>(path);
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.title = a.title;
  w.document.body.innerHTML = a.body.split('\f').map((page) => `<pre style="font: 14px/1.6 'Times New Roman', serif; white-space: pre-wrap; max-width: 760px; margin: 40px auto; break-after: page">${page.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!)}</pre>`).join('');
  w.print();
}

export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

/** A contract taken over from the debt workbook keeps its not-yet-due part on this date until the paper schedule is entered. */
export const dueText = (d: string) => (d === '2099-12-31' ? 'Theo hợp đồng giấy' : d.split('-').reverse().join('/'));

/** «Xuất file» of a list loaded whole: the columns that carry a plain value, as the table shows them. */
export function exportTable<T>(name: string, cols: Column<T>[], rows: T[]) {
  const plain = cols.filter((c) => c.value && c.kind !== 'actions');
  downloadXlsx(name, plain.map((c) => c.header), rows.map((r) => plain.map((c) => { const v = c.value!(r); return v instanceof Date ? v.toLocaleDateString('vi-VN') : v ?? ''; })));
}
