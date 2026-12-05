'use client';

import { api, Badge, Button, confirm, DataTable, DateTimePicker, Dialog, DialogContent, Field, Input, PageHeader, RowAction, Select, Tabs, Textarea, toast, useData, useList, type Column, type Tone } from '@home/ui';
import { Ban, Check, DoorClosed, Pencil, Plus, Trash2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { toLocalInput } from '@/lib/people';

interface Room { id: string; code: string; name: string; location: string; capacity: number | null; active: boolean }
interface Booking {
  id: string; code: string; roomId: string; room: string; requester: string; chair: string; startsAt: string; endsAt: string; purpose: string; logistics: string;
  status: 'REQUESTED' | 'APPROVED' | 'DONE' | 'CANCELLED'; cleaned: boolean; canEdit: boolean;
}
const STATUS: Record<Booking['status'], { label: string; tone: Tone }> = {
  REQUESTED: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, DONE: { label: 'Đã họp xong', tone: 'neutral' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
};
const when = (iso: string) => new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fail = (e: Error) => toast.error(e.message);

/** PH01 «Phòng họp» of the Khối's HCNS app: book a room, Hành chính approves and closes it after the meeting; the rooms are its catalogue tab. */
export function RoomsScreen() {
  const params = useSearchParams();
  const [tab, setTab] = useState<'bookings' | 'rooms'>(params.get('tab') === 'rooms' ? 'rooms' : 'bookings');
  const rooms = useData<{ canEdit: boolean; rooms: Room[] }>('/api/rooms');
  const list = useList<Booking, { items: Booking[]; total: number; canApprove: boolean }>('/api/rooms/bookings', { id: 'startsAt', dir: 'desc' });
  const [form, setForm] = useState<Booking | 'new' | null>(null);
  const [roomForm, setRoomForm] = useState<Room | 'new' | null>(null);
  const step = (b: Booking, s: string, ok: string, body: object = {}) => api(`/api/rooms/bookings/${b.id}/${s}`, { method: 'POST', body }).then(() => { toast.success(ok); list.reload(); }, fail);
  const cols: Column<Booking>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (b) => b.code },
    { id: 'startsAt', header: 'Thời gian bắt đầu', kind: 'datetime', value: (b) => when(b.startsAt) },
    { id: 'endsAt', header: 'Thời gian kết thúc', kind: 'datetime', value: (b) => when(b.endsAt) },
    { id: 'room', header: 'Phòng họp', value: (b) => b.room },
    { id: 'requester', header: 'Người phụ trách (người đăng ký)', value: (b) => b.requester },
    { id: 'purpose', header: 'Diễn giải', value: (b) => b.purpose },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (b) => <Badge tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (b) => (
        <>
          {list.data?.canApprove && b.status === 'REQUESTED' && <RowAction label="Duyệt" icon={<Check />} onClick={() => step(b, 'approve', 'Đã duyệt lịch')} />}
          {list.data?.canApprove && b.status === 'APPROVED' && <RowAction label="Đóng lịch (đã họp xong)" icon={<DoorClosed />} onClick={async () => { if (await confirm('Đóng lịch: phòng đã dọn dẹp, tắt thiết bị?')) await step(b, 'close', 'Đã đóng lịch', { cleaned: true }); }} />}
          {b.canEdit && (b.status === 'REQUESTED' || b.status === 'APPROVED') && <RowAction label="Hủy lịch" icon={<Ban />} danger onClick={async () => { if (await confirm(`Hủy lịch ${b.code}?`)) await step(b, 'cancel', 'Đã hủy lịch'); }} />}
          {b.canEdit && b.status === 'REQUESTED' && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setForm(b)} />}
        </>
      ),
    },
  ];
  const roomCols: Column<Room>[] = [
    { id: 'code', header: 'Mã phòng', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên phòng', value: (r) => r.name },
    { id: 'location', header: 'Địa điểm', value: (r) => r.location },
    { id: 'capacity', header: 'Sức chứa', kind: 'number', value: (r) => r.capacity },
    { id: 'active', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Đang dùng' : 'Ngưng dùng'}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => rooms.data?.canEdit ? (
      <>
        <RowAction label="Sửa" icon={<Pencil />} onClick={() => setRoomForm(r)} />
        <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm(`Xoá phòng ${r.name}?`)) await api(`/api/rooms/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); rooms.reload(); }, fail); }} />
      </>
    ) : null },
  ];
  return (
    <>
      <PageHeader title="Phòng họp" description="Đề nghị sử dụng phòng họp và tình hình sử dụng" actions={tab === 'bookings' ? <Button size="sm" variant="primary" onClick={() => setForm('new')}><Plus />Tạo mới</Button> : rooms.data?.canEdit && <Button size="sm" variant="primary" onClick={() => setRoomForm('new')}><Plus />Thêm phòng</Button>} />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'bookings', label: 'Lịch đăng ký' }, { value: 'rooms', label: 'Danh mục phòng họp' }]} />
      {tab === 'bookings' ? (
        <DataTable columns={cols} rows={list.rows} rowKey={(b) => b.id} loading={list.loading} search={{ ...list.search, placeholder: 'Tìm số, phòng, nội dung…' }}
          filters={[{ id: 'status', label: 'Trạng thái', options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') }]}
          sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có lịch đăng ký" />
      ) : (
        // short list: an office has a handful of meeting rooms.
        <DataTable columns={roomCols} rows={rooms.data?.rooms} rowKey={(r) => r.id} emptyText="Chưa có phòng họp" />
      )}
      {form && <BookingForm row={form === 'new' ? null : form} rooms={(rooms.data?.rooms ?? []).filter((r) => r.active)} onClose={() => setForm(null)} onSaved={() => { setForm(null); list.reload(); }} />}
      {roomForm && <RoomForm row={roomForm === 'new' ? null : roomForm} onClose={() => setRoomForm(null)} onSaved={() => { setRoomForm(null); rooms.reload(); }} />}
    </>
  );
}

function BookingForm({ row, rooms, onClose, onSaved }: { row: Booking | null; rooms: Room[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ roomId: row?.roomId ?? '', startsAt: row ? toLocalInput(row.startsAt) : '', endsAt: row ? toLocalInput(row.endsAt) : '', purpose: row?.purpose ?? '', chair: row?.chair ?? '', logistics: row?.logistics ?? '' });
  const [busy, setBusy] = useState(false);
  const ok = !!f.roomId && !!f.startsAt && !!f.endsAt && f.endsAt > f.startsAt && f.purpose.trim().length >= 2;
  const save = () => {
    setBusy(true);
    api(row ? `/api/rooms/bookings/${row.id}` : '/api/rooms/bookings', { method: row ? 'PATCH' : 'POST', body: { ...f, startsAt: new Date(f.startsAt).toISOString(), endsAt: new Date(f.endsAt).toISOString() } })
      .then(() => { toast.success('Đã lưu lịch'); onSaved(); }, fail).finally(() => setBusy(false));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={row ? `Lịch ${row.code}` : 'Đề nghị sử dụng phòng họp'} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Phòng họp" htmlFor="room"><Select id="room" value={f.roomId} onChange={(v) => setF({ ...f, roomId: v })} options={rooms.map((r) => ({ value: r.id, label: `${r.name}${r.capacity ? ` · ${r.capacity} chỗ` : ''}` }))} /></Field>
          <Field label="Người chủ trì" htmlFor="chair"><Input id="chair" value={f.chair} onChange={(e) => setF({ ...f, chair: e.target.value })} /></Field>
          <Field label="Thời gian bắt đầu" htmlFor="from"><DateTimePicker id="from" value={f.startsAt} onChange={(v) => setF({ ...f, startsAt: v })} /></Field>
          <Field label="Thời gian kết thúc" htmlFor="to"><DateTimePicker id="to" value={f.endsAt} onChange={(v) => setF({ ...f, endsAt: v })} /></Field>
        </div>
        <Field label="Diễn giải" htmlFor="purpose"><Textarea id="purpose" rows={2} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></Field>
        <Field label="Phục vụ hậu cần" htmlFor="log"><Textarea id="log" rows={2} value={f.logistics} onChange={(e) => setF({ ...f, logistics: e.target.value })} /></Field>
      </DialogContent>
    </Dialog>
  );
}

function RoomForm({ row, onClose, onSaved }: { row: Room | null; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ code: row?.code ?? '', name: row?.name ?? '', location: row?.location ?? '', capacity: row?.capacity ? String(row.capacity) : '', active: row?.active ?? true });
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    api(row ? `/api/rooms/${row.id}` : '/api/rooms', { method: row ? 'PATCH' : 'POST', body: { ...f, capacity: f.capacity ? Number(f.capacity) : null } })
      .then(() => { toast.success('Đã lưu phòng'); onSaved(); }, fail).finally(() => setBusy(false));
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={row ? row.name : 'Phòng họp mới'} footer={<Button variant="primary" disabled={busy || !f.code.trim() || f.name.trim().length < 2} onClick={save}>Lưu</Button>}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mã phòng" htmlFor="code"><Input id="code" disabled={!!row} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
          <Field label="Tên phòng" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Địa điểm" htmlFor="loc"><Input id="loc" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
          <Field label="Sức chứa" htmlFor="cap"><Input id="cap" inputMode="numeric" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value.replace(/\D/g, '') })} /></Field>
          <Field label="Trạng thái" htmlFor="act"><Select id="act" value={f.active ? 'on' : 'off'} onChange={(v) => setF({ ...f, active: v === 'on' })} options={[{ value: 'on', label: 'Đang dùng' }, { value: 'off', label: 'Ngưng dùng' }]} /></Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
