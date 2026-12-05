'use client';

import { api, Badge, Button, Checkbox, Field, Input, MoneyInput, MultiSelect, Select, Textarea, toast, useData } from '@home/ui';
import { ArrowRight, GitBranch, RefreshCw, Send, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { ROUND_STATUS } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { SaleRecordSheet } from '@/components/sale-record';

/** Their «Đối tượng áp dụng»: who sells the unit to the investor (booking «Nguồn bán»). */
export const SELLERS: { value: string; label: string }[] = [
  { value: 'DIRECT', label: 'CĐT bán trực tiếp' }, { value: 'REFERRAL', label: 'Khách hàng cũ giới thiệu khách hàng mới' }, { value: 'CTV', label: 'Cộng tác viên' },
  { value: 'STAFF', label: 'Cán bộ nhân viên' }, { value: 'AGENCY', label: 'Đơn vị sàn phân phối' },
];
export const POLICY_TYPE: Record<string, string> = { SALE: 'Bán', LEASE: 'Cho thuê' };
export const sellerText = (types: string[]) => (types.length === SELLERS.length ? 'Mọi người bán' : types.map((t) => SELLERS.find((s) => s.value === t)?.label ?? t).join(', '));

export interface PolicyHeadValue { kind: string; docNo: string; content: string; sellerTypes: string[]; sellerIds: string[]; rentTerms: Record<string, unknown> }

type RentField = { k: string; l: string; t: 'money' | 'num' | 'int' | 'long' | 'bool' | 'sel' | 'tags'; o?: [string, string][]; show?: Record<string, string[]>; sec?: string };
/** Their lease policy form (meta.js price_policy, pkind=thue), kept as one JSON of terms. */
const RENT: RentField[] = [
  { k: 'rentMode', l: 'Cách tính tiền thuê', t: 'sel', o: [['don_gia', 'Theo m² — đơn giá × diện tích thông thủy'], ['co_dinh', 'Theo căn — tiền thuê cố định mỗi căn']], sec: 'Giá thuê' },
  { k: 'rentPrice', l: 'Đơn giá thuê căn thường (đ/m²/tháng)', t: 'money', show: { rentMode: ['don_gia'] } },
  { k: 'rentPriceGoc', l: 'Đơn giá thuê căn góc (đ/m²/tháng)', t: 'money', show: { rentMode: ['don_gia'] } },
  { k: 'rentPriceThang', l: 'Đơn giá thuê căn cạnh thang (đ/m²/tháng)', t: 'money', show: { rentMode: ['don_gia'] } },
  { k: 'rentFixed', l: 'Tiền thuê/tháng mỗi căn', t: 'money', show: { rentMode: ['co_dinh'] } },
  { k: 'rentVatPct', l: 'Thuế GTGT tiền thuê (%)', t: 'num' },
  { k: 'rentTerm', l: 'Thời hạn hợp đồng thuê (tháng)', t: 'int', sec: 'Thời hạn thuê' },
  { k: 'rentStart', l: 'Mốc bắt đầu tính tiền thuê', t: 'sel', o: [['ngay_ky', 'Ngày ký hợp đồng'], ['ban_giao', 'Ngày bàn giao căn hộ'], ['ngay_bd', 'Ngày bắt đầu thuê ghi trên hợp đồng']] },
  { k: 'depMode', l: 'Tiền đặt cọc', t: 'sel', o: [['thang', 'Theo số tháng tiền thuê'], ['so_tien', 'Số tiền cố định'], ['khong', 'Không đặt cọc']], sec: 'Tiền đặt cọc' },
  { k: 'depMonths', l: 'Số tháng tiền thuê đặt cọc', t: 'num', show: { depMode: ['thang'] } },
  { k: 'depAmount', l: 'Số tiền đặt cọc', t: 'money', show: { depMode: ['so_tien'] } },
  { k: 'depDays', l: 'Hạn nộp tiền cọc (số ngày kể từ ngày ký HĐ)', t: 'int' },
  { k: 'depSched', l: 'Đưa tiền cọc vào tiến độ thu', t: 'bool' },
  { k: 'depTerms', l: 'Điều kiện hoàn trả / khấu trừ tiền cọc', t: 'long' },
  { k: 'freeMonths', l: 'Miễn tiền thuê (số tháng đầu)', t: 'int', sec: 'Ưu đãi' },
  { k: 'discPct', l: 'Giảm tiền thuê (%)', t: 'num' },
  { k: 'discMonths', l: 'Thời gian giảm (tháng, sau thời gian miễn)', t: 'int' },
  { k: 'promoTerms', l: 'Điều kiện hưởng ưu đãi', t: 'long' },
  { k: 'adjFrom', l: 'Điều chỉnh giá thuê lần đầu sau (tháng)', t: 'int', sec: 'Điều chỉnh giá' },
  { k: 'adjCycle', l: 'Chu kỳ điều chỉnh (tháng)', t: 'int' },
  { k: 'adjPct', l: 'Mức điều chỉnh mỗi lần (%)', t: 'num' },
  { k: 'refFeeMode', l: 'Phí giới thiệu / phân phối tính theo', t: 'sel', o: [['khong', 'Không có'], ['thang', 'Số tháng tiền thuê'], ['pct', '% giá trị HĐ thuê'], ['so_tien', 'Số tiền cố định / HĐ']], sec: 'Phí giới thiệu / phân phối' },
  { k: 'refFeeVal', l: 'Mức hưởng', t: 'num' },
  { k: 'refFeeTypes', l: 'Đối tượng hưởng', t: 'tags', o: SELLERS.filter((s) => s.value !== 'DIRECT').map((s) => [s.value, s.label]) },
  { k: 'refFeeTerms', l: 'Điều kiện và thời điểm chi trả', t: 'long' },
  { k: 'payCycle', l: 'Kỳ thu tiền thuê', t: 'sel', o: [['1', 'Hàng tháng'], ['3', 'Hàng quý (3 tháng)'], ['6', '6 tháng'], ['12', 'Hàng năm'], ['khac', 'Tùy chọn (số tháng mỗi kỳ)']], sec: 'Tiến độ thu tiền thuê' },
  { k: 'payCycleN', l: 'Số tháng mỗi kỳ', t: 'int', show: { payCycle: ['khac'] } },
  { k: 'payWhen', l: 'Thanh toán', t: 'sel', o: [['dau_ky', 'Đầu kỳ (mốc = ngày đầu kỳ)'], ['cuoi_ky', 'Cuối kỳ (mốc = ngày cuối kỳ)']] },
  { k: 'payDays', l: 'Số ngày đến hạn (kể từ mốc của kỳ)', t: 'int' },
];
const RENT_DEFAULT: Record<string, unknown> = { rentMode: 'don_gia', rentVatPct: 0, rentTerm: 60, rentStart: 'ngay_ky', depMode: 'thang', depDays: 0, freeMonths: 0, refFeeMode: 'khong', payCycle: '1', payWhen: 'dau_ky', payDays: 0 };

/** Select has no disabled state; a read-only policy shows the chosen label instead. */
function Pick({ id, disabled, value, options, onChange }: { id: string; disabled?: boolean; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return disabled ? <Input id={id} disabled value={options.find((o) => o.value === value)?.label ?? ''} /> : <Select id={id} value={value} options={options} onChange={onChange} />;
}

const shown = (f: RentField, v: Record<string, unknown>) => !f.show || Object.entries(f.show).every(([k, vals]) => vals.includes(String(v[k] ?? RENT_DEFAULT[k] ?? '')));

/** «Đối tượng áp dụng», «Chỉ áp dụng cho sàn / CTV cụ thể», Số văn bản, Nội dung and, for a lease policy, its terms. */
export function PolicyHeadForm({ value, onChange, disabled }: { value: PolicyHeadValue; onChange: (v: PolicyHeadValue) => void; disabled?: boolean }) {
  const { data: agents } = useData<{ items: { id: string; code: string; name: string }[] }>('/api/sale/agents?active=true&size=100');
  const rent = { ...RENT_DEFAULT, ...value.rentTerms };
  const set = (patch: Partial<PolicyHeadValue>) => onChange({ ...value, ...patch });
  const setRent = (k: string, v: unknown) => set({ rentTerms: { ...rent, [k]: v } });
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Loại chính sách" htmlFor="pk"><Pick id="pk" disabled={disabled} value={value.kind} options={Object.entries(POLICY_TYPE).map(([v, l]) => ({ value: v, label: l }))} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Số văn bản" htmlFor="dn"><Input id="dn" disabled={disabled} value={value.docNo} placeholder="Số quyết định / văn bản ban hành" onChange={(e) => set({ docNo: e.target.value })} /></Field>
      </div>
      <Field label="Đối tượng áp dụng" htmlFor="st">
        <div id="st" className="flex flex-wrap gap-x-4 gap-y-1">
          {SELLERS.map((s) => <Checkbox key={s.value} disabled={disabled} checked={value.sellerTypes.includes(s.value)} onChange={(c) => set({ sellerTypes: c ? [...value.sellerTypes, s.value] : value.sellerTypes.filter((x) => x !== s.value) })}>{s.label}</Checkbox>)}
        </div>
      </Field>
      <Field label="Chỉ áp dụng cho sàn / CTV cụ thể" htmlFor="si"><MultiSelect id="si" disabled={disabled} value={value.sellerIds} placeholder="Để trống = mọi sàn / CTV thuộc đối tượng đã tích" options={(agents?.items ?? []).map((a) => ({ value: a.id, label: a.name, hint: a.code }))} onChange={(v) => set({ sellerIds: v })} /></Field>
      <Field label="Nội dung chính sách" htmlFor="ct"><Textarea id="ct" rows={3} disabled={disabled} value={value.content} placeholder="Ưu đãi, phương thức thanh toán, chính sách ngân hàng…" onChange={(e) => set({ content: e.target.value })} /></Field>
      {value.kind === 'LEASE' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {RENT.filter((f) => shown(f, rent)).map((f) => (
            <div key={f.k} className={f.t === 'long' || f.t === 'tags' || f.sec ? 'sm:col-span-2' : ''}>
              {f.sec && <h3 className="mb-2 mt-1 text-sm font-semibold text-navy">{f.sec}</h3>}
              <Field label={f.l} htmlFor={`r-${f.k}`}>
                {f.t === 'sel' ? <Pick id={`r-${f.k}`} disabled={disabled} value={String(rent[f.k] ?? '')} options={f.o!.map(([v, l]) => ({ value: v, label: l }))} onChange={(v) => setRent(f.k, v)} />
                  : f.t === 'money' ? <MoneyInput id={`r-${f.k}`} disabled={disabled} value={(rent[f.k] as number | null) ?? null} onChange={(v) => setRent(f.k, v)} />
                  : f.t === 'long' ? <Textarea id={`r-${f.k}`} rows={2} disabled={disabled} value={String(rent[f.k] ?? '')} onChange={(e) => setRent(f.k, e.target.value)} />
                  : f.t === 'bool' ? <Checkbox disabled={disabled} checked={!!rent[f.k]} onChange={(c) => setRent(f.k, c)}>Có</Checkbox>
                  : f.t === 'tags' ? <div className="flex flex-wrap gap-x-4 gap-y-1">{f.o!.map(([v, l]) => { const on = ((rent[f.k] as string[] | undefined) ?? []).includes(v); return <Checkbox key={v} disabled={disabled} checked={on} onChange={(c) => setRent(f.k, c ? [...((rent[f.k] as string[] | undefined) ?? []), v] : ((rent[f.k] as string[] | undefined) ?? []).filter((x) => x !== v))}>{l}</Checkbox>; })}</div>
                  : <Input id={`r-${f.k}`} inputMode={f.t === 'int' ? 'numeric' : 'decimal'} disabled={disabled} value={rent[f.k] === undefined || rent[f.k] === null ? '' : String(rent[f.k]).replace('.', ',')} onChange={(e) => { const n = e.target.value.trim() === '' ? null : Number(e.target.value.replace(',', '.')); setRent(f.k, n === null || Number.isNaN(n) ? null : n); }} />}
              </Field>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface PolicyRow extends PolicyHeadValue {
  id: string; code: string; name: string; version: number; status: string; effectiveFrom: string | null; effectiveTo: string | null; count: number; approvalRequestId: string | null; rolledAt: string | null;
  policies: { id: string; kind: string; name: string; warning?: string | null }[];
}

/** Their row click: the policy in a side panel, with the buttons its status allows. */
export function PolicySheet({ row, project, canEdit, onClose, onOpen, onDone }: { row: PolicyRow; project: string; canEdit: boolean; onClose: () => void; onOpen: (id: string) => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const act = async (path: string, done: (r: { id?: string; bookings?: number; contracts?: number }) => void) => {
    setBusy(true);
    try { done(await api(`/api/sale/price-lists/${row.id}${path}`, { method: 'POST' })); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const st = ROUND_STATUS[row.status]!;
  const line = (label: string, v: React.ReactNode) => <div className="grid grid-cols-[11rem_1fr] gap-2 py-1 text-sm"><span className="text-muted">{label}</span><span>{v || '—'}</span></div>;
  return (
    <SaleRecordSheet open onClose={onClose} title={`${row.code} v${row.version}`} description={row.name} entity="pricelist" id={row.id} ownerType="salepricelist" canAttach={canEdit && row.status === 'DRAFT'}
      actions={<>
        {canEdit && row.status === 'DRAFT' && <Button size="sm" variant="primary" disabled={busy} onClick={() => act('/submit', () => { toast.success('Đã trình duyệt'); onDone(); })}><Send />Trình duyệt</Button>}
        {canEdit && row.status === 'IN_APPROVAL' && <Button size="sm" disabled={busy} onClick={() => act('/withdraw', () => { toast.success('Đã rút về'); onDone(); })}><Undo2 />Rút về</Button>}
        {canEdit && row.status === 'ACTIVE' && <Button size="sm" disabled={busy} onClick={() => act('/new-version', (r) => { toast.success('Đã tạo phiên bản mới (nháp). Phiên bản đang phát hành giữ nguyên tới khi bản mới được duyệt.'); onOpen(r.id!); })}><GitBranch />Tạo phiên bản mới</Button>}
        {canEdit && row.status === 'ACTIVE' && <Button size="sm" disabled={busy} onClick={() => act('/apply', (r) => { toast.success(`Đã áp cho ${r.bookings} phiếu, ${r.contracts} hợp đồng dự thảo`); onDone(); })}><RefreshCw />Áp lại cho căn chưa bán</Button>}
        <Button size="sm" onClick={() => onOpen(row.id)}><ArrowRight />Chi tiết bảng giá</Button>
      </>}>
      <div>
        {line('Loại chính sách', POLICY_TYPE[row.kind] ?? row.kind)}
        {line('Mã chính sách', row.code)}
        {line('Tên chính sách', row.name)}
        {line('Số văn bản', row.docNo)}
        {line('Phiên bản', row.version)}
        {line('Dự án', project)}
        {line('Đối tượng áp dụng', sellerText(row.sellerTypes))}
        {line('Căn hộ áp dụng', `${row.count} căn`)}
        {line('Ngày bắt đầu áp dụng', vnDate(row.effectiveFrom))}
        {line('Ngày kết thúc áp dụng', row.effectiveTo ? vnDate(row.effectiveTo) : '')}
        {line('Trạng thái', <Badge tone={st.tone}>{st.label}</Badge>)}
        {line('Nội dung chính sách', <span className="whitespace-pre-wrap">{row.content}</span>)}
        {line('Chiết khấu, tiến độ, quà tặng', row.policies.map((p) => p.name).join(', '))}
        {row.policies.filter((p) => p.warning).map((p) => <p key={p.id} className="mt-1 text-sm text-warning">{p.warning}</p>)}
        {row.rolledAt && line('Đã áp cho căn chưa bán lúc', new Date(row.rolledAt).toLocaleString('vi-VN'))}
      </div>
    </SaleRecordSheet>
  );
}
