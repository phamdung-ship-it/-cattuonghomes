'use client';

import { api, Badge, Button, DatePicker, Field, Input, MoneyInput, RecordSheet, SearchSelect, Select, Sheet, Textarea, type Column, type Tone } from '@home/ui';
import { useState } from 'react';

// Who picked up a debt call, as the Khối's debt log records it.
const LISTENERS = ['Chủ hộ', 'Vợ / chồng', 'Người thân', 'Người khác', 'Không nghe máy'].map((v) => ({ value: v, label: v }));

export interface JournalRow {
  id: string; on: string; project: string; unitCode: string; customer: string; contractNo: string; entity: string; entityName: string;
  text: string; debitAccount: string; creditAccount: string; amount: number; part: 'HOUSE' | 'FURNITURE';
  due: number; paid: number; interest: number; balance: number; source: 'FILE' | 'INSTALLMENT' | 'RECEIPT' | 'MANUAL'; entryId: string | null;
}
export interface JournalTotals { houseDue: number; housePaid: number; furnitureDue: number; furniturePaid: number; interest: number; balance: number }

export const SOURCE: Record<JournalRow['source'], { label: string; tone: Tone }> = {
  FILE: { label: 'Số liệu nạp', tone: 'neutral' }, INSTALLMENT: { label: 'Đợt thu', tone: 'info' }, RECEIPT: { label: 'Chứng từ thu', tone: 'success' }, MANUAL: { label: 'Ghi tay', tone: 'warning' },
};
export const vnDate = (d: string | null) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
export const statementLink = (project: string, unit: string) => `/cong-no-khach-hang/so-chi-tiet?project=${encodeURIComponent(project)}&unit=${encodeURIComponent(unit)}`;
const amt = (v: number) => v || null;

/** The Bravo layout the accountants know: house and furniture each owed and paid, then the running balance. */
export function journalColumns(withUnit: boolean): Column<JournalRow>[] {
  return [
    { id: 'on', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.on), sortable: true },
    ...(withUnit ? [
      { id: 'u', header: 'Mã căn', kind: 'code', value: (r) => r.unitCode },
      { id: 'c', header: 'Khách hàng', value: (r) => r.customer },
      { id: 'e', header: 'Pháp nhân', kind: 'code', value: (r) => r.entity },
    ] as Column<JournalRow>[] : []),
    { id: 't', header: 'Diễn giải', value: (r) => r.text },
    { id: 'acc', header: 'Nợ / Có', kind: 'code', value: (r) => (r.debitAccount || r.creditAccount ? `${r.debitAccount || '—'} / ${r.creditAccount || '—'}` : '') },
    { id: 'hd', header: 'Tiền nhà phải thu', kind: 'money', value: (r) => amt(r.part === 'HOUSE' ? r.due : 0) },
    { id: 'hp', header: 'Tiền nhà đã thu', kind: 'money', value: (r) => amt(r.part === 'HOUSE' ? r.paid : 0) },
    { id: 'fd', header: 'Nội thất phải thu', kind: 'money', value: (r) => amt(r.part === 'FURNITURE' ? r.due : 0) },
    { id: 'fp', header: 'Nội thất đã thu', kind: 'money', value: (r) => amt(r.part === 'FURNITURE' ? r.paid : 0) },
    { id: 'b', header: 'Số dư', kind: 'status', cell: (r) => <span className={`tabular-nums font-medium ${r.balance < 0 ? 'text-success' : ''}`}>{r.balance.toLocaleString('vi-VN')}</span> },
    { id: 'i', header: 'Lãi quá hạn', kind: 'money', value: (r) => amt(r.interest) },
    { id: 's', header: 'Nguồn', kind: 'status', cell: (r) => <Badge tone={SOURCE[r.source].tone}>{SOURCE[r.source].label}</Badge> },
  ];
}

export function TotalsStrip({ t }: { t: JournalTotals }) {
  const items = [
    ['Tiền nhà phải thu', t.houseDue], ['Tiền nhà đã thu', t.housePaid], ['Nội thất phải thu', t.furnitureDue], ['Nội thất đã thu', t.furniturePaid], ['Lãi quá hạn', t.interest], ['Phát sinh còn phải thu', t.balance],
  ] as const;
  return (
    <div className="mb-3 grid grid-cols-2 gap-2 rounded-xl border border-border bg-surface p-3 text-sm sm:grid-cols-3 xl:grid-cols-6">
      {items.map(([label, v]) => <div key={label}><div className="text-xs text-muted">{label}</div><div className="font-semibold tabular-nums">{v.toLocaleString('vi-VN')} đ</div></div>)}
    </div>
  );
}

const loadUnits = (q: string) => api<{ value: string; label: string }[]>(`/api/sale/journal/units?q=${encodeURIComponent(q)}`);

/** A hand line of Kế toán. `fixed` is the unit when opened from its statement. */
export function EntryForm({ row, fixed, onDone }: { row: JournalRow | null; fixed?: { project: string; unit: string }; onDone: () => void }) {
  const [f, setF] = useState({
    unit: row ? `${row.project}|${row.unitCode}` : fixed ? `${fixed.project}|${fixed.unit}` : '', unitLabel: row?.unitCode ?? fixed?.unit ?? '',
    on: row?.on ?? new Date().toISOString().slice(0, 10), text: row?.text ?? '', debitAccount: row?.debitAccount ?? '131', creditAccount: row?.creditAccount ?? '',
    amount: row ? row.amount : (null as number | null), part: row?.part ?? 'HOUSE', note: '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [project, unitCode] = f.unit.split('|');
  const payload = { on: f.on, text: f.text, debitAccount: f.debitAccount, creditAccount: f.creditAccount, amount: f.amount ?? 0, part: f.part, note: f.note };
  const kind = f.debitAccount === '131' ? 'Ghi tăng phải thu' : f.creditAccount === '131' ? 'Ghi đã thu' : 'Không làm đổi số dư công nợ (không có tài khoản 131)';
  return (
    <RecordSheet
      title={row ? `Dòng nhật ký căn ${row.unitCode}` : 'Ghi nhật ký công nợ'}
      description={kind}
      canSave={!!f.unit && !!f.on && !!f.text.trim() && !!f.amount && (!!f.debitAccount || !!f.creditAccount)}
      onSave={() => (row ? api(`/api/sale/journal/${row.entryId}`, { method: 'PATCH', body: payload }) : api('/api/sale/journal', { method: 'POST', body: { ...payload, projectCode: project, unitCode } }))}
      saved="Đã ghi nhật ký"
      onDelete={row ? () => api(`/api/sale/journal/${row.entryId}`, { method: 'DELETE' }) : undefined}
      deleteQuestion="Xoá dòng nhật ký này?"
      deleted="Đã xoá dòng nhật ký"
      onDone={onDone}
    >
      {row || fixed ? <p className="text-sm text-text-2">Căn {f.unitLabel} · dự án {project}</p> : (
        <Field label="Mã căn" htmlFor="u"><SearchSelect id="u" value={f.unit} label={f.unitLabel} load={loadUnits} onChange={(v, o) => setF((x) => ({ ...x, unit: v ?? '', unitLabel: o?.label ?? '' }))} placeholder="Tìm mã căn hoặc tên khách hàng" /></Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày" htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => set('on', v)} /></Field>
        <Field label="Khoản" htmlFor="part"><Select id="part" value={f.part} options={[{ value: 'HOUSE', label: 'Tiền nhà' }, { value: 'FURNITURE', label: 'Tiền nội thất' }]} onChange={(v) => set('part', v as 'HOUSE' | 'FURNITURE')} /></Field>
        <Field label="Tài khoản Nợ" htmlFor="dr"><Input id="dr" inputMode="numeric" value={f.debitAccount} onChange={(e) => set('debitAccount', e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Tài khoản Có" htmlFor="cr"><Input id="cr" inputMode="numeric" value={f.creditAccount} onChange={(e) => set('creditAccount', e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="ghost" onClick={() => setF((x) => ({ ...x, debitAccount: '131', creditAccount: '5111' }))}>Phải thu: Nợ 131 / Có 5111</Button>
        <Button size="sm" variant="ghost" onClick={() => setF((x) => ({ ...x, debitAccount: '112', creditAccount: '131' }))}>Đã thu: Nợ 112 / Có 131</Button>
      </div>
      <Field label="Số tiền" htmlFor="amt"><MoneyInput id="amt" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
      <Field label="Diễn giải" htmlFor="text"><Input id="text" value={f.text} onChange={(e) => set('text', e.target.value)} /></Field>
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

export function EntrySheet({ open, fixed, onClose }: { open: JournalRow | 'new' | null; fixed?: { project: string; unit: string }; onClose: (changed: boolean) => void }) {
  return (
    <Sheet open={!!open} onOpenChange={(v) => !v && onClose(false)}>
      {open && <EntryForm row={open === 'new' ? null : open} fixed={fixed} onDone={() => onClose(true)} />}
    </Sheet>
  );
}

export const CALL_CHANNELS = [{ value: 'CALL', label: 'Gọi điện' }, { value: 'ZALO', label: 'Zalo' }, { value: 'SMS', label: 'SMS' }, { value: 'MEET', label: 'Gặp trực tiếp' }];
export const PROMISE_STATUSES = [{ value: 'PENDING', label: 'Chờ đến hẹn' }, { value: 'KEPT', label: 'Đã trả đúng hẹn' }, { value: 'PARTIAL', label: 'Trả một phần' }, { value: 'BROKEN', label: 'Không giữ cam kết' }];
export interface CallDraft { channel: string; answeredBy: string; response: string; promisedOn: string; promisedAmount: number | null }
export const emptyCall = (): CallDraft => ({ channel: 'CALL', answeredBy: '', response: '', promisedOn: '', promisedAmount: null });
export const callBody = (c: CallDraft) => ({ channel: c.channel, answeredBy: c.answeredBy, response: c.response, promisedOn: c.promisedOn || undefined, promisedAmount: c.promisedAmount || undefined });

/** Their «Nhật ký nhắc nợ – cam kết» fields, shared by the unit statement and the payment schedule. */
export function CallFields({ value: c, onChange }: { value: CallDraft; onChange: (c: CallDraft) => void }) {
  return (
    <>
      <Field label="Hình thức" htmlFor="ch"><Select id="ch" value={c.channel} onChange={(v) => onChange({ ...c, channel: v })} options={CALL_CHANNELS} /></Field>
      <Field label="Người nghe máy" htmlFor="ab"><Select id="ab" value={c.answeredBy || undefined} options={LISTENERS} onChange={(v) => onChange({ ...c, answeredBy: v })} placeholder="Chọn người nghe máy" /></Field>
      <Field label="Phản hồi của khách" htmlFor="rs"><Input id="rs" value={c.response} onChange={(e) => onChange({ ...c, response: e.target.value })} /></Field>
      <Field label="Số tiền cam kết" htmlFor="pa"><MoneyInput id="pa" value={c.promisedAmount} onChange={(v) => onChange({ ...c, promisedAmount: v })} /></Field>
      <Field label="Ngày cam kết trả" htmlFor="po"><DatePicker id="po" value={c.promisedOn} onChange={(v) => onChange({ ...c, promisedOn: v })} clearable /></Field>
    </>
  );
}
