'use client';

import { api, Button, Checkbox, DatePicker, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, RowAction, Select, Textarea, toast, useData } from '@home/ui';
import { Banknote, BellRing, BookCheck, ClipboardCheck, FileCheck2, FileX2, HandHelping, Printer, ScanSearch, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { printText, today } from '@/lib/sales';

export interface Title {
  id: string; projectCode: string; unitCode: string; customerName: string; customerPhone: string; category: string; categoryLabel: string; batchId: string | null; batchCode: string | null;
  papers: { item: string; received: boolean }[]; papersDueOn: string | null; papersDoneOn: string | null; debtAt: string | null; checkedAt: string | null; submittedOn: string | null; receiptNo: string; appointmentOn: string | null;
  returnedOn: string | null; returnReason: string; fixBy: string | null; issuedOn: string | null; issueNo: string; finalDebtAt: string | null; noticeOn: string | null; deliveredOn: string | null; recordNo: string;
  step: string; stepLabel: string; seat: string; dueOn: string | null; late: boolean;
  khoiStep: number; khoiStepLabel: string; receivedOn: string | null; deptOn: string | null; ownersKind: string; owner1: { name?: string }; owner2: { name?: string }; feeStatusLabel: string; feeAmountShown: string | null; certFee: string | null; appraisalFee: string | null; totalFee: string;
}
type Can = { title: boolean; care: boolean; confirm: boolean } | undefined;
type Form = 'papers' | 'debt' | 'return' | 'receipt' | 'issued' | 'notice' | 'deliver';
const RETURN_KINDS = [{ value: 'PAPERS', label: 'Thiếu giấy tờ' }, { value: 'INFO', label: 'Sai thông tin' }, { value: 'AREA', label: 'Lệch diện tích' }, { value: 'PROJECT', label: 'Pháp lý dự án' }, { value: 'OTHER', label: 'Khác' }];

/** The step a pink-book file is at, as row actions for the seat whose turn it is. */
export function TitleActions({ t, can, onDone }: { t: Title; can: Can; onDone: () => void }) {
  const [form, setForm] = useState<Form | null>(null);
  const post = async (path: string, ok: string) => {
    try { await api(`/api/sale/titles/${t.id}/${path}`, { method: 'POST' }); toast.success(ok); onDone(); } catch (e) { toast.error((e as Error).message); }
  };
  const done = () => { setForm(null); onDone(); };
  const s = t.step;
  return (
    <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
      {can?.care && s === 'PAPERS' && <RowAction label="Thu hồ sơ khách" icon={<ClipboardCheck />} onClick={() => setForm('papers')} />}
      {can?.confirm && s === 'DEBT' && <RowAction label="Xác nhận công nợ, thuế phí" icon={<Banknote />} onClick={() => setForm('debt')} />}
      {can?.title && s === 'CHECK' && <RowAction label="Kiểm tra chéo" icon={<ScanSearch />} onClick={() => post('check', 'Đã kiểm tra chéo')} />}
      {can?.title && s === 'SUBMITTED' && <RowAction label="Nhận sổ vào kho" icon={<BookCheck />} onClick={() => setForm('issued')} />}
      {can?.title && s === 'SUBMITTED' && <RowAction label="Bị trả lại" icon={<FileX2 />} onClick={() => setForm('return')} />}
      {can?.title && (s === 'RETURNED' || s === 'SUBMITTED') && <RowAction label={s === 'RETURNED' ? 'Nộp lại' : 'Sửa phiếu tiếp nhận, ngày hẹn'} icon={<FileCheck2 />} onClick={() => setForm('receipt')} />}
      {can?.confirm && s === 'IN_STOCK' && !t.finalDebtAt && <RowAction label="Xác nhận thanh toán đợt cuối" icon={<Banknote />} onClick={() => post('final-debt', 'Đã xác nhận công nợ cuối')} />}
      {can?.care && s === 'IN_STOCK' && t.finalDebtAt && <RowAction label={t.noticeOn ? 'Thông báo lần hai' : 'Thông báo nhận sổ'} icon={<BellRing />} onClick={() => setForm('notice')} />}
      {can?.care && s === 'IN_STOCK' && <RowAction label="Trả sổ" icon={<HandHelping />} blocked={t.finalDebtAt ? undefined : 'Chờ Kế toán Ban xác nhận thanh toán đợt cuối'} onClick={() => setForm('deliver')} />}
      {s === 'DELIVERED' && <RowAction label="In biên bản giao nhận sổ" icon={<Printer />} onClick={() => printText(`/api/sale/titles/${t.id}/record`).catch((e: Error) => toast.error(e.message))} />}
      {can?.title && t.batchId && ['BATCH', 'PAPERS'].includes(s) && <RowAction label="Đưa ra khỏi lô" icon={<Undo2 />} onClick={() => post('unbatch', 'Đã đưa ra khỏi lô')} />}
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>{form && <TitleStep t={t} form={form} onDone={done} />}</Dialog>
    </span>
  );
}

function TitleStep({ t, form, onDone }: { t: Title; form: Form; onDone: () => void }) {
  const { data: full } = useData<Title & { owed: string; files: number }>(`/api/sale/titles/${t.id}`);
  const [papers, setPapers] = useState(t.papers);
  const [f, setF] = useState<Record<string, unknown>>({ dueOn: '', taxAmount: null, taxNote: '', kind: '', reason: '', returnedOn: today(), submittedOn: today(), receiptNo: t.receiptNo, appointmentOn: t.appointmentOn ?? '', issuedOn: today(), issueNo: '', bookNo: '', noticeOn: today(), deliveredOn: today(), recipient: t.customerName, recipientIdNo: '', proxy: false, leadName: '', leadPhone: '', leadNeed: '', consent: false });
  const [busy, setBusy] = useState(false);
  const set = (patch: Record<string, unknown>) => setF((x) => ({ ...x, ...patch }));
  const s = (k: string) => String(f[k] ?? '');
  const spec: Record<Form, [string, string, string, Record<string, unknown>, boolean]> = {
    papers: ['Hồ sơ khách (BM-17)', 'papers', 'POST', { papers, dueOn: f.dueOn || null }, true],
    debt: ['Xác nhận công nợ, thuế phí', 'debt', 'POST', { taxAmount: f.taxAmount, taxNote: f.taxNote }, true],
    return: ['Hồ sơ bị trả lại', 'return', 'POST', { kind: f.kind, reason: f.reason, returnedOn: f.returnedOn }, !!f.kind && s('reason').trim().length >= 3],
    receipt: ['Nộp lại hồ sơ', 'receipt', 'PATCH', { submittedOn: f.submittedOn, receiptNo: f.receiptNo, appointmentOn: f.appointmentOn }, s('receiptNo').trim().length >= 1 && !!f.appointmentOn],
    issued: ['Nhận sổ, nhập kho', 'issued', 'POST', { issuedOn: f.issuedOn, issueNo: f.issueNo, bookNo: f.bookNo }, s('issueNo').trim().length >= 2],
    notice: ['Thông báo khách đến nhận sổ', 'notice', 'POST', { noticeOn: f.noticeOn }, !!f.noticeOn],
    deliver: ['Trả sổ (BM-19)', 'deliver', 'POST', { deliveredOn: f.deliveredOn, recipient: f.recipient, recipientIdNo: f.recipientIdNo, proxy: f.proxy }, s('recipient').trim().length >= 2 && s('recipientIdNo').trim().length >= 4],
  };
  const [title, path, method, payload, ok] = spec[form];
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/sale/titles/${t.id}/${path}`, { method, body: payload });
      // QT-15 step 5: someone met at the handover goes in as a lead, with the old owner as the source.
      if (form === 'deliver' && s('leadName').trim() && s('leadPhone').trim()) {
        await api('/api/sale/leads', { method: 'POST', body: { name: f.leadName, phone: f.leadPhone, source: 'REFERRAL', projectCode: t.projectCode, interest: f.leadNeed, note: `Khách cũ ${t.customerName}, căn ${t.unitCode} giới thiệu tại buổi trả sổ`, consent: f.consent } });
      }
      toast.success(form === 'deliver' ? 'Đã trả sổ; in biên bản giao nhận ở dòng của căn' : 'Đã lưu');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`${title} · ${t.unitCode}`} size={form === 'deliver' || form === 'papers' ? 'lg' : 'md'} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {form === 'papers' && <>
          {papers.map((p, i) => <Checkbox key={p.item} checked={p.received} onChange={(v) => setPapers((xs) => xs.map((x, j) => (j === i ? { ...x, received: v } : x)))}>{p.item}</Checkbox>)}
          <Field label="Hạn bổ sung giấy tờ còn thiếu" htmlFor="pd"><DatePicker id="pd" value={s('dueOn')} clearable onChange={(v) => set({ dueOn: v })} /></Field>
        </>}
        {form === 'debt' && <>
          <p className="text-sm text-muted">Khách còn phải thanh toán theo hợp đồng: {full ? formatMoney(full.owed) : '…'}</p>
          <Field label="Thuế, phí khách phải nộp (đồng)" htmlFor="dt"><MoneyInput id="dt" value={(f.taxAmount as number | null) ?? null} onChange={(v) => set({ taxAmount: v })} /></Field>
          <Field label="Ghi chú" htmlFor="dn"><Textarea id="dn" rows={2} value={s('taxNote')} onChange={(e) => set({ taxNote: e.target.value })} /></Field>
        </>}
        {form === 'return' && <>
          <Field label="Nhóm lý do" htmlFor="rk"><Select id="rk" value={s('kind')} options={RETURN_KINDS} onChange={(v) => set({ kind: v })} /></Field>
          <Field label="Lý do cụ thể (dùng để sửa bộ hồ sơ mẫu)" htmlFor="rr"><Textarea id="rr" rows={3} value={s('reason')} onChange={(e) => set({ reason: e.target.value })} /></Field>
          <Field label="Ngày bị trả lại" htmlFor="ro"><DatePicker id="ro" value={s('returnedOn')} onChange={(v) => set({ returnedOn: v })} /></Field>
        </>}
        {form === 'receipt' && <>
          {t.returnReason && <p className="text-sm text-muted">Bị trả lại: {t.returnReason}</p>}
          <Field label="Ngày nộp lại" htmlFor="sd"><DatePicker id="sd" value={s('submittedOn')} onChange={(v) => set({ submittedOn: v })} /></Field>
          <Field label="Số phiếu tiếp nhận" htmlFor="sn"><Input id="sn" value={s('receiptNo')} onChange={(e) => set({ receiptNo: e.target.value })} /></Field>
          <Field label="Ngày hẹn trả kết quả" htmlFor="sa"><DatePicker id="sa" value={s('appointmentOn')} onChange={(v) => set({ appointmentOn: v })} /></Field>
        </>}
        {form === 'issued' && <>
          <Field label="Ngày nhận sổ" htmlFor="id"><DatePicker id="id" value={s('issuedOn')} onChange={(v) => set({ issuedOn: v })} /></Field>
          <Field label="Số phát hành của giấy chứng nhận" htmlFor="in"><Input id="in" value={s('issueNo')} onChange={(e) => set({ issueNo: e.target.value })} /></Field>
          <Field label="Số vào sổ cấp giấy chứng nhận" htmlFor="ib"><Input id="ib" value={s('bookNo')} onChange={(e) => set({ bookNo: e.target.value })} /></Field>
          <p className="text-sm text-muted">Đối chiếu họ tên, giấy tờ nhân thân, mã căn, diện tích với hợp đồng trước khi nhập kho.</p>
        </>}
        {form === 'notice' && <Field label="Ngày gửi thông báo" htmlFor="no"><DatePicker id="no" value={s('noticeOn')} onChange={(v) => set({ noticeOn: v })} /></Field>}
        {form === 'deliver' && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ngày trả sổ" htmlFor="vd"><DatePicker id="vd" value={s('deliveredOn')} onChange={(v) => set({ deliveredOn: v })} /></Field>
            <Field label="Người nhận" htmlFor="vr"><Input id="vr" value={s('recipient')} onChange={(e) => set({ recipient: e.target.value })} /></Field>
            <Field label="Số giấy tờ nhân thân người nhận (đã đối chiếu bản chính)" htmlFor="vi"><Input id="vi" value={s('recipientIdNo')} onChange={(e) => set({ recipientIdNo: e.target.value })} /></Field>
          </div>
          <Checkbox checked={!!f.proxy} onChange={(v) => set({ proxy: v })}>Nhận thay theo văn bản ủy quyền</Checkbox>
          {!!f.proxy && <Attachments ownerType="saletitle" ownerId={t.id} canEdit />}
          <h3 className="text-base font-semibold text-navy">Khách tiềm năng mới tại buổi trả sổ (nếu có)</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Họ tên" htmlFor="ln"><Input id="ln" value={s('leadName')} onChange={(e) => set({ leadName: e.target.value })} /></Field>
            <Field label="Số điện thoại" htmlFor="lp"><Input id="lp" inputMode="tel" value={s('leadPhone')} onChange={(e) => set({ leadPhone: e.target.value })} /></Field>
          </div>
          <Field label="Quan tâm" htmlFor="li"><Input id="li" value={s('leadNeed')} onChange={(e) => set({ leadNeed: e.target.value })} /></Field>
          {s('leadName').trim() && <Checkbox checked={!!f.consent} onChange={(v) => set({ consent: v })}>Khách đồng ý cho lưu thông tin để liên hệ</Checkbox>}
        </>}
      </div>
    </DialogContent>
  );
}
