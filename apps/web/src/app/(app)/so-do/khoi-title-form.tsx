'use client';

import { api, Button, Checkbox, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, Select, Textarea, toast, useData } from '@home/ui';
import { useState } from 'react';
import { printText } from '@/lib/sales';

interface Owner { title?: string; name?: string; birth?: string | null; idNo?: string; idDate?: string | null; idPlace?: string; address?: string; phone?: string; relation?: string }
interface Full {
  id: string; unitCode: string; customerName: string; khoiStep: number; khoiStepLabel: string; receivedOn: string | null; ownersKind: string; owner1: Owner; owner2: Owner; bankLoan: boolean; caseKind: string; papers: { item: string; received: boolean }[];
  supplementNote: string; deptOn: string | null; deptTo: string; deptNote: string; submittedOn: string | null; agency: string; appointmentOn: string | null; issueNo: string; bookNo: string; issuedOn: string | null; certDate: string | null;
  feeStatus: string; feeBaseShown: string | null; feeRate: number; feeAmountShown: string | null; certFee: string | null; appraisalFee: string | null; totalFee: string; feePaidOn: string | null; feeNote: string;
  backOn: string | null; backFrom: string; backNote: string; noticeOn: string | null; noticeNo: string; pickupFrom: string | null; pickupTo: string | null; debtLeft: string; feeLeft: string; dueLeft: string;
  feeGot: string | null; feeGotOn: string | null; noticeNote: string; deliveredOn: string | null; recipient: string; deliveredNote: string;
}

const OWNERS = [{ value: '', label: 'Chưa chọn' }, { value: '1', label: '1 người đứng tên' }, { value: '2c', label: '2 người — vợ chồng, chung 1 sổ' }, { value: '2k', label: '2 người — vợ chồng, 2 hộ khẩu' }];
const CASES = [{ value: 'COUPLE_BOTH', label: 'TH1a · Đã lập gia đình — xét duyệt 2 vợ chồng' }, { value: 'COUPLE_ONE', label: 'TH1b · Đã lập gia đình — xét duyệt 1 người / vợ chồng người nước ngoài' }, { value: 'SINGLE', label: 'TH2 · Độc thân — chưa kết hôn lần nào' }, { value: 'DIVORCED', label: 'TH2 · Độc thân — đã ly hôn' }, { value: 'WIDOWED', label: 'TH2 · Độc thân — vợ / chồng đã qua đời' }];
const FEE = [{ value: 'NOT_PAID', label: 'Chưa nộp' }, { value: 'FILED', label: 'Đã nộp tờ khai' }, { value: 'NOTICED', label: 'Đã có thông báo nộp' }, { value: 'PAID', label: 'Đã nộp' }, { value: 'EXEMPT', label: 'Được miễn' }];
const TITLES = [{ value: '', label: 'Danh xưng' }, { value: 'MR', label: 'Ông' }, { value: 'MS', label: 'Bà' }];
const N = (v: string | null) => (v === null || v === undefined ? null : Number(v));

/** Their «Hồ sơ cấp sổ hồng»: seven steps in one record, each step's fields together; the step shown is the furthest date entered. */
export function KhoiTitleForm({ id, onClose }: { id: string; onClose: (changed: boolean) => void }) {
  const { data, reload } = useData<Full>(`/api/sale/titles/${id}`);
  const [f, setF] = useState<Partial<Full>>({});
  const [busy, setBusy] = useState(false);
  const v = { ...data, ...f } as Full;
  if (!data) return <DialogContent title="Hồ sơ cấp sổ hồng"><p className="p-6 text-sm text-muted">Đang tải…</p></DialogContent>;
  const set = (p: Partial<Full>) => setF((x) => ({ ...x, ...p }));
  const owner = (k: 'owner1' | 'owner2', p: Owner) => set({ [k]: { ...v[k], ...p } });
  const txt = (k: keyof Full, label: string) => <Field label={label} htmlFor={`k-${k}`}><Input id={`k-${k}`} value={String(v[k] ?? '')} onChange={(e) => set({ [k]: e.target.value })} /></Field>;
  const day = (k: keyof Full, label: string) => <Field label={label} htmlFor={`k-${k}`}><DatePicker id={`k-${k}`} clearable value={(v[k] as string | null) ?? ''} onChange={(x) => set({ [k]: x || null })} /></Field>;
  const money = (k: keyof Full, label: string) => <Field label={label} htmlFor={`k-${k}`}><MoneyInput id={`k-${k}`} value={N(v[k] as string | null)} onChange={(x) => set({ [k]: x === null ? null : String(x) })} /></Field>;
  const person = (k: 'owner1' | 'owner2', head: string) => (
    <>
      <p className="col-span-full text-sm font-semibold text-navy">{head}</p>
      <Field label="Danh xưng" htmlFor={`${k}t`}><Select id={`${k}t`} value={v[k].title ?? ''} options={TITLES} onChange={(x) => owner(k, { title: x })} /></Field>
      <Field label="Họ tên" htmlFor={`${k}n`}><Input id={`${k}n`} value={v[k].name ?? ''} onChange={(e) => owner(k, { name: e.target.value })} /></Field>
      <Field label="Ngày sinh" htmlFor={`${k}b`}><DatePicker id={`${k}b`} clearable value={v[k].birth ?? ''} onChange={(x) => owner(k, { birth: x || null })} /></Field>
      <Field label="Số CCCD" htmlFor={`${k}i`}><Input id={`${k}i`} value={v[k].idNo ?? ''} onChange={(e) => owner(k, { idNo: e.target.value })} /></Field>
      <Field label="Ngày cấp" htmlFor={`${k}d`}><DatePicker id={`${k}d`} clearable value={v[k].idDate ?? ''} onChange={(x) => owner(k, { idDate: x || null })} /></Field>
      <Field label="Nơi cấp" htmlFor={`${k}p`}><Input id={`${k}p`} value={v[k].idPlace ?? ''} onChange={(e) => owner(k, { idPlace: e.target.value })} /></Field>
      {(k === 'owner1' || v.ownersKind === '2k') && <Field label="Địa chỉ thường trú (HKTT)" htmlFor={`${k}a`}><Input id={`${k}a`} value={v[k].address ?? ''} onChange={(e) => owner(k, { address: e.target.value })} /></Field>}
    </>
  );
  const save = async () => {
    setBusy(true);
    // Only what changed goes up: a taxable value or fee left untouched stays computed from the contract, not pinned.
    const alias: Record<string, string> = { feeBaseShown: 'feeBase', feeAmountShown: 'feeAmount' };
    const money = new Set(['feeBase', 'feeAmount', 'certFee', 'appraisalFee', 'feeGot']);
    const body = Object.fromEntries(Object.entries(f).map(([k, x]) => [alias[k] ?? k, money.has(alias[k] ?? k) ? N(x as string | null) : x]));
    try { await api(`/api/sale/titles/${id}`, { method: 'PATCH', body }); toast.success('Đã lưu hồ sơ'); setF({}); reload(); onClose(true); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const section = (title: string, children: React.ReactNode) => <section><h3 className="mb-2 text-sm font-semibold text-navy">{title}</h3><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div></section>;
  return (
    <DialogContent title={`Hồ sơ cấp sổ hồng · căn ${v.unitCode}`} description={`${v.customerName} · ${v.khoiStepLabel}`} footer={<>
      <Button onClick={() => printText(`/api/sale/titles/${id}/pay-notice`).catch((e: Error) => toast.error(e.message))}>In thông báo thu tiền</Button>
      <Button onClick={() => api(`/api/sale/titles/${id}/refill`, { method: 'POST' }).then(() => { toast.success('Đã lấy lại từ khách hàng / HĐ'); setF({}); reload(); }, (e: Error) => toast.error(e.message))}>Lấy lại từ khách hàng / HĐ</Button>
      <Button variant="primary" disabled={busy || !Object.keys(f).length} onClick={save}>Lưu</Button>
    </>}>
      <div className="flex max-h-[70vh] flex-col gap-5 overflow-y-auto pr-1">
        {section('1. Tiếp nhận hồ sơ', <>
          {day('receivedOn', 'Ngày tiếp nhận hồ sơ')}
          <Field label="Sổ đứng tên" htmlFor="k-own"><Select id="k-own" value={v.ownersKind} options={OWNERS} onChange={(x) => set({ ownersKind: x })} /></Field>
          <div className="flex items-end pb-2"><Checkbox checked={v.bankLoan} onChange={(x) => set({ bankLoan: x })}>Có vay ngân hàng khi mua căn</Checkbox></div>
          {person('owner1', v.ownersKind === '1' || !v.ownersKind ? 'Người đứng tên (người ký HĐMB)' : 'Người đứng tên thứ nhất (người ký HĐMB)')}
          {(v.ownersKind === '2c' || v.ownersKind === '2k') && <>{person('owner2', 'Vợ / chồng')}<Field label="Quan hệ" htmlFor="o2r"><Select id="o2r" value={v.owner2.relation ?? ''} options={[{ value: '', label: 'Chọn' }, { value: 'HUSBAND', label: 'Chồng' }, { value: 'WIFE', label: 'Vợ' }]} onChange={(x) => owner('owner2', { relation: x })} /></Field></>}
          <Field label="Trường hợp hồ sơ — danh mục giấy tờ đổi theo" htmlFor="k-case"><Select id="k-case" value={v.caseKind} options={CASES} onChange={(x) => set({ caseKind: x })} /></Field>
          <div className="col-span-full flex flex-col gap-1.5">
            {v.papers.map((p, i) => <Checkbox key={p.item} checked={p.received} onChange={(x) => set({ papers: v.papers.map((q, j) => (j === i ? { ...q, received: x } : q)) })}>{p.item}</Checkbox>)}
          </div>
          <Field label="Tài liệu thiếu / yêu cầu bổ sung" htmlFor="k-sup"><Textarea id="k-sup" rows={2} value={v.supplementNote} onChange={(e) => set({ supplementNote: e.target.value })} /></Field>
        </>)}
        {section('2. Bàn giao cho bộ phận cấp sổ', <>{day('deptOn', 'Ngày bàn giao cho bộ phận cấp sổ')}{txt('deptTo', 'Người / bộ phận nhận hồ sơ')}{txt('deptNote', 'Ghi chú bàn giao')}</>)}
        {section('3. Chuyển hành chính công', <>{day('submittedOn', 'Ngày chuyển hành chính công')}{txt('agency', 'Nơi tiếp nhận')}{day('appointmentOn', 'Ngày hẹn trả kết quả')}</>)}
        {section('4. Có kết quả', <>{txt('issueNo', 'Số Giấy chứng nhận (seri)')}{txt('bookNo', 'Số vào sổ cấp GCN')}{day('certDate', 'Ngày cấp GCN')}</>)}
        {section('Lệ phí trước bạ và chi phí', <>
          <Field label="Tình trạng lệ phí trước bạ" htmlFor="k-fs"><Select id="k-fs" value={v.feeStatus} options={FEE} onChange={(x) => set({ feeStatus: x })} /></Field>
          {money('feeBaseShown', 'Giá trị nhà tính lệ phí (đ)')}
          <Field label="Tỷ lệ lệ phí (%)" htmlFor="k-fr"><Input id="k-fr" type="number" min={0} max={100} step="0.01" value={v.feeRate} onChange={(e) => set({ feeRate: Number(e.target.value) })} /></Field>
          {money('feeAmountShown', 'Lệ phí trước bạ (đ)')}{money('certFee', 'Phí cấp sổ (đ)')}{money('appraisalFee', 'Phí thẩm định (đ)')}
          <Field label="Tổng chi phí (đ)" htmlFor="k-tf"><Input id="k-tf" disabled value={Number(v.totalFee).toLocaleString('vi-VN')} /></Field>
          {day('feePaidOn', 'Ngày nộp lệ phí')}{txt('feeNote', 'Ghi chú lệ phí')}
        </>)}
        {section('5. Nhận sổ từ bộ phận cấp sổ', <>{day('backOn', 'Ngày nhận sổ từ bộ phận cấp sổ')}{txt('backFrom', 'Người bàn giao (bộ phận cấp sổ)')}{txt('backNote', 'Ghi chú nhận sổ')}</>)}
        {section('6. Thông báo thu tiền và trả sổ', <>
          {day('noticeOn', 'Ngày gửi thông báo')}{txt('noticeNo', 'Số thông báo')}{day('pickupFrom', 'Thời gian nhận sổ: từ ngày')}{day('pickupTo', 'Đến ngày')}
          <Field label="Công nợ HĐMB còn phải thu (đ)" htmlFor="k-dl"><Input id="k-dl" disabled value={Number(v.debtLeft).toLocaleString('vi-VN')} /></Field>
          <Field label="Lệ phí trước bạ còn phải thu (đ)" htmlFor="k-fl"><Input id="k-fl" disabled value={Number(v.feeLeft).toLocaleString('vi-VN')} /></Field>
          <Field label="Tổng còn phải thu (đ)" htmlFor="k-ql"><Input id="k-ql" disabled value={Number(v.dueLeft).toLocaleString('vi-VN')} /></Field>
          {money('feeGot', 'Lệ phí trước bạ đã thu của khách (đ)')}{day('feeGotOn', 'Ngày thu lệ phí')}{txt('noticeNote', 'Ghi chú thông báo / thu tiền')}
        </>)}
        {section('7. Bàn giao khách hàng', <>{day('deliveredOn', 'Ngày bàn giao sổ cho khách')}{txt('recipient', 'Người nhận sổ')}{txt('deliveredNote', 'Ghi chú bàn giao sổ')}</>)}
      </div>
    </DialogContent>
  );
}

/** «Tạo hồ sơ»: pick a unit with a signed contract; the file opens filled from the customer and the contract. */
export function KhoiTitleCreate({ onDone }: { onDone: (id: string | null) => void }) {
  const { data } = useData<{ value: string; label: string }[]>('/api/sale/titles/signed-options');
  const [unitId, setUnit] = useState('');
  const [busy, setBusy] = useState(false);
  const make = async () => {
    setBusy(true);
    try { const r = await api<{ id: string }>('/api/sale/titles', { method: 'POST', body: { unitId } }); toast.success('Đã tạo hồ sơ cấp sổ hồng'); onDone(r.id); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Tạo hồ sơ cấp sổ hồng" footer={<Button variant="primary" disabled={busy || !unitId} onClick={make}>Tạo hồ sơ</Button>}>
      <Field label="Mã căn (căn đã có hợp đồng ký)" htmlFor="kc"><Select id="kc" value={unitId} options={data ?? []} placeholder="Chọn căn" onChange={setUnit} /></Field>
    </DialogContent>
  );
}

export function KhoiTitleDialog({ id, onClose }: { id: string | null; onClose: (changed: boolean) => void }) {
  return <Dialog open={!!id} onOpenChange={(o) => !o && onClose(false)}>{id && <KhoiTitleForm id={id} onClose={onClose} />}</Dialog>;
}
