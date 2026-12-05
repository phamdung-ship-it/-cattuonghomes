'use client';

import { api, Badge, Button, Checkbox, DatePicker, Dialog, DialogContent, Field, formatDate, formatDateTime, formatMoney, Input, MoneyInput, SheetContent, Skeleton, Textarea, toast, useData } from '@home/ui';
import { Plus, Printer, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { printText, today } from '@/lib/sales';
import { SaleRecordTabs } from '@/components/sale-record';

interface Item { item: string; state?: string; note?: string }
interface Detail {
  contractId: string; code: string; unit: string; customer: string; phone: string; ban: boolean; paid: string; remaining: string; plannedOn: string | null; handedOn: string | null; noticeOn: string | null; rescheduled: boolean;
  debtAt: string | null; debtBy: string | null; debtNote: string; checklist: Item[]; electricity: number | null; water: number | null; keys: number | null; recipient: string; proxy: boolean; recordNo: string;
  defects: { text: string; dueOn: string; ticketId: string; code: string }[]; rules: { noticeDays: number; rescheduleDays: number };
  can: { debt: boolean; care: boolean; checklist: boolean; record: boolean; reschedule: boolean };
}
type Form = 'debt' | 'checklist' | 'notice' | 'reschedule' | 'record';

/** QT-07 for a Ban project: Kế toán Ban's debt check before the keys, the checklist, the notice, BM-09 with meters and defects. */
export function BanHandoverSheet({ contractId, onChanged }: { contractId: string; onChanged: () => void }) {
  const { data: h, reload } = useData<Detail>(`/api/sale/handovers/${contractId}`);
  const [form, setForm] = useState<Form | null>(null);
  if (!h) return <SheetContent title="Bàn giao"><Skeleton className="h-64" /></SheetContent>;
  const done = () => { setForm(null); reload(); onChanged(); };
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value}</span></div>;
  return (
    <SheetContent title={`Bàn giao ${h.unit} · ${h.code}`} description={`${h.customer} · ${h.phone}`} size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {h.can.debt && <Button variant={h.debtAt ? 'secondary' : 'primary'} onClick={() => setForm('debt')}>{h.debtAt ? 'Xác nhận lại công nợ' : 'Xác nhận công nợ'}</Button>}
          {h.can.checklist && <Button onClick={() => setForm('checklist')}>Kiểm tra hiện trạng</Button>}
          {h.can.care && <Button onClick={() => setForm('notice')}>{h.noticeOn ? 'Gửi lại thông báo' : 'Thông báo bàn giao'}</Button>}
          {h.can.reschedule && <Button onClick={() => setForm('reschedule')}>Khách đổi lịch</Button>}
          {h.can.care && <Button variant="primary" disabled={!h.can.record} onClick={() => setForm('record')} title={h.can.record ? undefined : 'Chờ Kế toán Ban xác nhận công nợ'}>Lập biên bản bàn giao</Button>}
          {h.handedOn && <Button onClick={() => printText(`/api/sale/handovers/${contractId}/print`).catch((e: Error) => toast.error(e.message))}><Printer />In biên bản</Button>}
        </div>
      }>
      <SaleRecordTabs entity="handover" id={h.contractId}>
      <div className="flex flex-col gap-4">
        <div>
          {row('Hợp đồng', <Link className="text-link" href={`/hop-dong-ban/${h.contractId}`}>{h.code}</Link>)}
          {row('Đã thu · còn phải thu', `${formatMoney(h.paid)} · ${formatMoney(h.remaining)}`)}
          {row('Xác nhận công nợ', h.debtAt ? `${h.debtBy} · ${formatDateTime(h.debtAt)}${h.debtNote ? ` · ${h.debtNote}` : ''}` : <Badge tone="warning">Chờ Kế toán Ban, chưa giao chìa khóa</Badge>)}
          {row('Thông báo', h.noticeOn ? `gửi ${formatDate(h.noticeOn)} · hẹn ${formatDate(h.plannedOn)}${h.rescheduled ? ' · khách đã đổi lịch' : ''}` : '—')}
          {h.handedOn && row('Đã bàn giao', `${formatDate(h.handedOn)} · ${h.recordNo} · người nhận ${h.recipient}${h.proxy ? ' (ủy quyền)' : ''}`)}
          {h.handedOn && row('Điện', h.electricity === null ? '—' : `${h.electricity.toLocaleString('vi-VN')} kWh`)}
          {h.handedOn && row('Nước', h.water === null ? '—' : `${h.water.toLocaleString('vi-VN')} m³`)}
          {h.handedOn && row('Chìa khóa', h.keys === null ? '—' : `${h.keys} bộ`)}
        </div>
        <div>
          <h3 className="mb-1 text-base font-semibold text-navy">Danh mục hiện trạng</h3>
          {h.checklist.map((x) => <div key={x.item}>{row(x.item, `${x.state || '—'}${x.note ? ` · ${x.note}` : ''}`)}</div>)}
        </div>
        {h.defects.length > 0 && (
          <div>
            <h3 className="mb-1 text-base font-semibold text-navy">Lỗi khách nêu</h3>
            {h.defects.map((d) => <div key={d.ticketId}>{row(d.text, <Link className="text-link underline" href={`/cham-soc-khach-hang?id=${d.ticketId}`}>{d.code} · hạn {formatDate(d.dueOn)}</Link>)}</div>)}
          </div>
        )}
      </div>
      </SaleRecordTabs>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>{form && <Step h={h} form={form} onDone={done} />}</Dialog>
    </SheetContent>
  );
}

function Step({ h, form, onDone }: { h: Detail; form: Form; onDone: () => void }) {
  const [f, setF] = useState({ note: '', noticeOn: today(), plannedOn: h.plannedOn ?? '', handedOn: today(), electricity: h.electricity, water: h.water, keys: h.keys, recipient: h.recipient || h.customer, proxy: h.proxy });
  const [items, setItems] = useState<Item[]>(h.checklist);
  const [defects, setDefects] = useState<{ text: string; dueOn: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const spec: Record<Form, [string, Record<string, unknown>, boolean]> = {
    debt: ['Xác nhận công nợ trước bàn giao', { note: f.note }, true],
    checklist: ['Kiểm tra hiện trạng', { items }, true],
    notice: ['Thông báo bàn giao', { noticeOn: f.noticeOn, plannedOn: f.plannedOn }, !!f.plannedOn],
    reschedule: ['Khách đổi lịch (một lần)', { plannedOn: f.plannedOn }, !!f.plannedOn && f.plannedOn !== h.plannedOn],
    record: ['Biên bản bàn giao (BM-09)', { handedOn: f.handedOn, items, electricity: f.electricity ?? 0, water: f.water ?? 0, keys: f.keys ?? 0, recipient: f.recipient, proxy: f.proxy, defects: defects.filter((d) => d.text.trim().length >= 3 && d.dueOn) }, f.electricity !== null && f.water !== null && f.keys !== null && f.recipient.trim().length >= 2],
  };
  const [title, payload, ok] = spec[form];
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/handovers/${h.contractId}/${form}`, { method: 'POST', body: payload }); toast.success(form === 'record' ? 'Đã bàn giao; căn vào danh sách làm sổ, lỗi khách nêu đã thành phiếu phản ánh' : 'Đã lưu'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const checklist = items.map((x, i) => (
    <div key={x.item} className="grid gap-2 sm:grid-cols-2">
      <Field label={x.item} htmlFor={`c${i}`}><Input id={`c${i}`} value={x.state ?? ''} placeholder="Tình trạng" onChange={(e) => setItems((xs) => xs.map((y, j) => (j === i ? { ...y, state: e.target.value } : y)))} /></Field>
      <Field label="Ghi chú" htmlFor={`n${i}`}><Input id={`n${i}`} value={x.note ?? ''} onChange={(e) => setItems((xs) => xs.map((y, j) => (j === i ? { ...y, note: e.target.value } : y)))} /></Field>
    </div>
  ));
  return (
    <DialogContent title={title} size={form === 'record' || form === 'checklist' ? 'lg' : 'md'} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {form === 'debt' && <>
          <p className="text-sm text-muted">Đã thu {formatMoney(h.paid)} · còn phải thu {formatMoney(h.remaining)}</p>
          <Field label="Ghi chú (đủ điều kiện bàn giao theo hợp đồng)" htmlFor="dn"><Textarea id="dn" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        </>}
        {form === 'checklist' && checklist}
        {form === 'notice' && <>
          <Field label="Ngày gửi thông báo" htmlFor="no"><DatePicker id="no" value={f.noticeOn} onChange={(v) => set({ noticeOn: v })} /></Field>
          <Field label={`Ngày hẹn bàn giao (sau tối thiểu ${h.rules.noticeDays} ngày)`} htmlFor="np"><DatePicker id="np" value={f.plannedOn} onChange={(v) => set({ plannedOn: v })} /></Field>
        </>}
        {form === 'reschedule' && <Field label={`Ngày mới (trong ${h.rules.rescheduleDays} ngày kể từ lịch cũ)`} htmlFor="rp"><DatePicker id="rp" value={f.plannedOn} onChange={(v) => set({ plannedOn: v })} /></Field>}
        {form === 'record' && <>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ngày bàn giao" htmlFor="rh"><DatePicker id="rh" value={f.handedOn} onChange={(v) => set({ handedOn: v })} /></Field>
            <Field label="Người nhận" htmlFor="rr"><Input id="rr" value={f.recipient} onChange={(e) => set({ recipient: e.target.value })} /></Field>
            <Field label="Chỉ số điện" htmlFor="re"><MoneyInput id="re" value={f.electricity} onChange={(v) => set({ electricity: v })} /></Field>
            <Field label="Chỉ số nước" htmlFor="rw"><MoneyInput id="rw" value={f.water} onChange={(v) => set({ water: v })} /></Field>
            <Field label="Số chìa khóa" htmlFor="rk"><MoneyInput id="rk" value={f.keys} onChange={(v) => set({ keys: v })} /></Field>
          </div>
          <Checkbox checked={f.proxy} onChange={(v) => set({ proxy: v })}>Người nhận được ủy quyền (đã kiểm tra văn bản ủy quyền)</Checkbox>
          {checklist}
          <h3 className="text-base font-semibold text-navy">Lỗi khách nêu (mỗi lỗi thành một phiếu phản ánh)</h3>
          {defects.map((d, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-3">
              <Field label="Lỗi" htmlFor={`d${i}`}><Input id={`d${i}`} value={d.text} onChange={(e) => setDefects((xs) => xs.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)))} /></Field>
              <Field label="Hạn khắc phục" htmlFor={`dd${i}`}><DatePicker id={`dd${i}`} value={d.dueOn} onChange={(v) => setDefects((xs) => xs.map((y, j) => (j === i ? { ...y, dueOn: v } : y)))} /></Field>
              <Button size="icon" variant="ghost" className="self-end" aria-label="Bỏ lỗi" onClick={() => setDefects((xs) => xs.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <Button size="sm" onClick={() => setDefects((xs) => [...xs, { text: '', dueOn: '' }])}><Plus />Thêm lỗi khách nêu</Button>
        </>}
      </div>
    </DialogContent>
  );
}
