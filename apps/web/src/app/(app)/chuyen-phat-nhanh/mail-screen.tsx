'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, Textarea, toast, useList, type Column, type Tone } from '@home/ui';
import { AlertTriangle, PackageCheck, Pencil, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface Mail {
  id: string; code: string; sentOn: string; sender: string; content: string; recipient: string; destination: string; phone: string; carrier: string; billNo: string;
  fee: number | null; status: 'WAITING' | 'SENT' | 'DELIVERED' | 'FAILED'; deliveredOn: string | null; note: string; canEdit: boolean;
}
const STATUS: Record<Mail['status'], { label: string; tone: Tone }> = {
  WAITING: { label: 'Chờ gửi', tone: 'warning' }, SENT: { label: 'Đã gửi đi', tone: 'info' }, DELIVERED: { label: 'Đã giao', tone: 'success' }, FAILED: { label: 'Thất lạc / giao trễ', tone: 'danger' },
};
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const fail = (e: Error) => toast.error(e.message);

/** GT01 «Chuyển phát nhanh» of the Khối's HCNS app: a staff member asks, Hành chính sends, records the bill and the delivery. */
export function MailScreen() {
  const list = useList<Mail, { items: Mail[]; total: number; canSend: boolean }>('/api/mail', { id: 'sentOn', dir: 'desc' });
  const [form, setForm] = useState<Mail | 'new' | null>(null);
  const [sending, setSending] = useState<Mail | null>(null);
  const status = (m: Mail, s: Mail['status'], ok: string) => api(`/api/mail/${m.id}/status`, { method: 'POST', body: { status: s } }).then(() => { toast.success(ok); list.reload(); }, fail);
  const office = !!list.data?.canSend;
  const cols: Column<Mail>[] = [
    { id: 'code', header: 'Mã yêu cầu', kind: 'code', value: (m) => m.code },
    { id: 'sentOn', header: 'Ngày gửi', kind: 'date', value: (m) => vnDate(m.sentOn) },
    { id: 'sender', header: 'Người gửi', value: (m) => m.sender },
    { id: 'recipient', header: 'Người nhận', value: (m) => m.recipient },
    { id: 'destination', header: 'Nơi đến', value: (m) => m.destination },
    { id: 'carrier', header: 'Nhà vận chuyển', value: (m) => m.carrier },
    { id: 'bill', header: 'Số bill', value: (m) => m.billNo },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (m) => <Badge tone={STATUS[m.status].tone}>{STATUS[m.status].label}</Badge> },
    { id: 'delivered', header: 'Ngày giao', kind: 'date', value: (m) => (m.deliveredOn ? vnDate(m.deliveredOn) : null) },
    {
      id: 'act', header: '', kind: 'actions', cell: (m) => (
        <>
          {office && m.status === 'WAITING' && <RowAction label="Đã gửi đi" icon={<Send />} onClick={() => setSending(m)} />}
          {office && m.status === 'SENT' && <RowAction label="Đã giao" icon={<PackageCheck />} onClick={() => status(m, 'DELIVERED', 'Đã ghi giao')} />}
          {office && m.status === 'SENT' && <RowAction label="Thất lạc / giao trễ" icon={<AlertTriangle />} danger onClick={() => status(m, 'FAILED', 'Đã ghi thất lạc')} />}
          {office && m.status !== 'WAITING' && <RowAction label="Về chờ gửi" icon={<Undo2 />} onClick={() => status(m, 'WAITING', 'Đã đưa về chờ gửi')} />}
          {m.canEdit && m.status === 'WAITING' && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setForm(m)} />}
          {m.canEdit && m.status === 'WAITING' && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm(`Xoá yêu cầu ${m.code}?`)) await api(`/api/mail/${m.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); list.reload(); }, fail); }} />}
        </>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="Chuyển phát nhanh" description={list.data && `${list.data.total} bưu kiện`} actions={<Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Tạo mới</Button>} />
      <DataTable columns={cols} rows={list.rows} rowKey={(m) => m.id} loading={list.loading} onRowClick={(m) => m.canEdit && m.status === 'WAITING' && setForm(m)}
        search={{ ...list.search, placeholder: 'Tìm mã, người nhận, nơi đến…' }}
        filters={[{ id: 'status', label: 'Trạng thái', options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') }]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có bưu kiện" />
      {form && <MailForm row={form === 'new' ? null : form} onClose={() => setForm(null)} onSaved={() => { setForm(null); list.reload(); }} />}
      {sending && <SendForm row={sending} onClose={() => setSending(null)} onSaved={() => { setSending(null); list.reload(); }} />}
    </>
  );
}

function MailForm({ row, onClose, onSaved }: { row: Mail | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ sentOn: row?.sentOn ?? today(), content: row?.content ?? '', recipient: row?.recipient ?? '', destination: row?.destination ?? '', phone: row?.phone ?? '', note: row?.note ?? '' });
  const [busy, setBusy] = useState(false);
  const ok = !!f.sentOn && f.content.trim().length >= 2 && f.recipient.trim().length >= 2 && f.destination.trim().length >= 2;
  const save = () => { setBusy(true); api(row ? `/api/mail/${row.id}` : '/api/mail', { method: row ? 'PATCH' : 'POST', body: f }).then(() => { toast.success('Đã lưu'); onSaved(); }, fail).finally(() => setBusy(false)); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={row ? `Bưu kiện ${row.code}` : 'Đề xuất gửi thư'} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ngày gửi" htmlFor="on"><DatePicker id="on" value={f.sentOn} onChange={(v) => setF({ ...f, sentOn: v })} /></Field>
          <Field label="Người nhận" htmlFor="to"><Input id="to" value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} /></Field>
          <Field label="Nơi đến" htmlFor="dest"><Input id="dest" value={f.destination} onChange={(e) => setF({ ...f, destination: e.target.value })} /></Field>
          <Field label="SĐT" htmlFor="phone"><Input id="phone" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
        </div>
        <Field label="Nội dung" htmlFor="content"><Textarea id="content" rows={2} value={f.content} onChange={(e) => setF({ ...f, content: e.target.value })} /></Field>
        <Field label="Ghi chú hồ sơ khác" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </DialogContent>
    </Dialog>
  );
}

function SendForm({ row, onClose, onSaved }: { row: Mail; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ carrier: row.carrier, billNo: row.billNo, fee: row.fee });
  const [busy, setBusy] = useState(false);
  const save = () => { setBusy(true); api(`/api/mail/${row.id}/status`, { method: 'POST', body: { status: 'SENT', ...f } }).then(() => { toast.success('Đã ghi gửi đi'); onSaved(); }, fail).finally(() => setBusy(false)); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Gửi ${row.code} · ${row.recipient}`} footer={<Button variant="primary" disabled={busy || !f.carrier.trim()} onClick={save}>Đã gửi đi</Button>}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Nhà vận chuyển" htmlFor="carrier"><Input id="carrier" value={f.carrier} onChange={(e) => setF({ ...f, carrier: e.target.value })} /></Field>
          <Field label="Số bill" htmlFor="bill"><Input id="bill" value={f.billNo} onChange={(e) => setF({ ...f, billNo: e.target.value })} /></Field>
          <Field label="Cước phí (đ)" htmlFor="fee"><MoneyInput id="fee" value={f.fee} onChange={(v) => setF({ ...f, fee: v })} /></Field>
        </div>
        {row.fee !== null && <p className="text-sm text-muted">Cước đã ghi: {formatMoney(row.fee)}</p>}
      </DialogContent>
    </Dialog>
  );
}
