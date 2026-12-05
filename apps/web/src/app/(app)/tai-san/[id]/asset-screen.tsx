'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, MoneyInput, PageHeader, SearchSelect, Select, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { CheckCheck, Flame, Pencil, Undo2, UserCheck, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Attachments } from '@/components/attachments';
import { ASSET_KIND, ASSET_STATE, EVENT, TRIP_STATE, vnTime, type AssetRow, type TripState } from '@/lib/assets';
import { loadPeople } from '@/lib/office';
import { vnDate } from '@/lib/schedule';
import { AssetForm } from '../assets-screen';

interface Event { id: string; kind: string; on: string; to: string | null; cost: number | null; note: string; by: string; confirmedAt: string | null; mine: boolean }
interface Trip { id: string; code: string; destination: string; startsAt: string; state: TripState; requester: string; driver: string; startKm: number | null; endKm: number | null; fuelLiters: number | null }
interface Detail extends AssetRow {
  holder: { id: string; name: string } | null; events: Event[]; trips: Trip[];
  can: Record<'edit' | 'handover' | 'return' | 'service' | 'dispose' | 'attach', boolean>;
}
type Open = 'edit' | 'handover' | 'return' | 'service' | 'dispose' | null;
const today = () => new Date().toISOString().slice(0, 10);

/** One asset: who holds it, its history, and for a car its trips. */
export function AssetScreen({ id }: { id: string }) {
  const { data: a, reload } = useData<Detail>(`/api/assets/${id}`);
  const [open, setOpen] = useState<Open>(null);
  if (!a) return <><PageHeader title="Tài sản, xe" /><Skeleton className="h-96" /></>;
  const done = () => { setOpen(null); reload(); };
  const confirm = async (e: Event) => { try { await api(`/api/assets/events/${e.id}/confirm`, { method: 'POST' }); toast.success('Đã xác nhận nhận tài sản'); reload(); } catch (err) { toast.error((err as Error).message); } };
  const mine = a.events.find((e) => e.mine);
  const cols: Column<Event>[] = [
    { id: 'on', header: 'Ngày', kind: 'date', value: (e) => vnDate(e.on) },
    { id: 'kind', header: 'Việc', value: (e) => EVENT[e.kind] ?? e.kind },
    { id: 'to', header: 'Người nhận, người trả', cell: (e) => (e.to ? <span>{e.to}{e.kind === 'HANDOVER' && <> {e.confirmedAt ? <Badge tone="success">Đã xác nhận</Badge> : <Badge tone="warning">Chưa xác nhận</Badge>}</>}</span> : null) },
    { id: 'cost', header: 'Chi phí', kind: 'money', value: (e) => e.cost },
    { id: 'note', header: 'Ghi chú', value: (e) => e.note },
    { id: 'by', header: 'Người ghi', value: (e) => e.by },
  ];
  const tripCols: Column<Trip>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (t) => t.code },
    { id: 'at', header: 'Giờ đi', value: (t) => vnTime(t.startsAt) },
    { id: 'to', header: 'Nơi đến', value: (t) => t.destination },
    { id: 'who', header: 'Người đặt, lái xe', value: (t) => `${t.requester} · ${t.driver}` },
    { id: 'km', header: 'Km', kind: 'number', value: (t) => (t.endKm !== null ? (t.endKm - (t.startKm ?? 0)).toLocaleString('vi-VN') : '') },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (t) => <Badge tone={TRIP_STATE[t.state].tone}>{TRIP_STATE[t.state].label}</Badge> },
  ];
  return (
    <>
      <PageHeader
        title={`${a.code} · ${a.name}`}
        description={[ASSET_KIND[a.kind], a.plate, a.serial, a.spec].filter(Boolean).join(' · ')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={ASSET_STATE[a.state].tone}>{ASSET_STATE[a.state].label}</Badge>
            {mine && <Button size="sm" variant="primary" onClick={() => confirm(mine)}><CheckCheck />Xác nhận đã nhận</Button>}
            {a.can.edit && <Button size="sm" onClick={() => setOpen('edit')}><Pencil />Sửa</Button>}
            {a.can.service && <Button size="sm" onClick={() => setOpen('service')}><Wrench />Bảo dưỡng, sửa chữa</Button>}
            {a.can.return && <Button size="sm" onClick={() => setOpen('return')}><Undo2 />Thu hồi</Button>}
            {a.can.dispose && <Button size="sm" onClick={() => setOpen('dispose')}><Flame />Trình thanh lý</Button>}
            {a.can.handover && <Button size="sm" variant="primary" onClick={() => setOpen('handover')}><UserCheck />{a.holder ? 'Giao người khác' : 'Bàn giao'}</Button>}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          <section><h3 className="mb-2 text-sm font-semibold text-navy">Lịch sử</h3><DataTable columns={cols} rows={a.events} paging="local" rowKey={(e) => e.id} /></section>
          {a.kind === 'VEHICLE' && <section><h3 className="mb-2 text-sm font-semibold text-navy">Lệnh điều xe</h3><DataTable columns={tripCols} rows={a.trips} paging="local" rowKey={(t) => t.id} emptyText="Chưa có chuyến nào" /></section>}
          <section className="rounded-lg border border-border bg-card p-4">
            <h3 className="mb-2 text-sm font-semibold text-navy">Biên bản giao nhận, hoá đơn, biên bản thanh lý</h3>
            <Attachments ownerType="asset" ownerId={id} canEdit={a.can.attach} />
          </section>
        </div>
        <aside className="flex flex-col gap-2 self-start rounded-lg border border-border bg-card p-4 text-sm">
          <Info label="Người giữ">{a.holder?.name ?? 'Kho'}</Info>
          {a.location && <Info label="Vị trí">{a.location}</Info>}
          {a.purchasedOn && <Info label="Ngày mua">{vnDate(a.purchasedOn)}</Info>}
          {a.cost !== null && <Info label="Nguyên giá">{formatMoney(a.cost)}</Info>}
          {a.misaCode && <Info label="Mã MISA">{a.misaCode}</Info>}
          {a.fuelNorm !== null && <Info label="Định mức nhiên liệu">{String(a.fuelNorm).replace('.', ',')} lít/100 km</Info>}
          {a.nextServiceOn && <Info label="Bảo dưỡng tới">{vnDate(a.nextServiceOn)}</Info>}
          {a.purchaseId && <Info label="Mua qua"><Link className="text-primary underline" href={`/mua-sam/${a.purchaseId}`}>Đề nghị mua</Link></Info>}
          {a.disposeRequestId && <Info label="Thanh lý"><Link className="text-primary underline" href={`/phe-duyet/${a.disposeRequestId}`}>Xem các bước duyệt</Link></Info>}
          {a.note && <Info label="Ghi chú"><span className="whitespace-pre-line">{a.note}</span></Info>}
        </aside>
      </div>
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open === 'edit' && <AssetForm asset={a} onDone={done} />}
        {open === 'handover' && <Handover id={id} onDone={done} />}
        {open === 'return' && <Return id={id} onDone={done} />}
        {open === 'service' && <Service id={id} onDone={done} />}
        {open === 'dispose' && <Dispose a={a} onDone={done} />}
      </Dialog>
    </>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return <div><div className="text-xs text-muted">{label}</div><div className="text-navy">{children}</div></div>;
}

function Handover({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ toUserId: '', to: '', on: today(), note: '' });
  const save = async () => { try { await api(`/api/assets/${id}/handover`, { method: 'POST', body: { toUserId: f.toUserId, on: f.on, note: f.note } }); toast.success('Đã giao, người nhận sẽ xác nhận'); onDone(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <DialogContent title="Bàn giao tài sản" footer={<Button variant="primary" disabled={!f.toUserId} onClick={save}>Giao</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Người nhận" htmlFor="to"><SearchSelect id="to" value={f.toUserId} label={f.to} load={loadPeople} onChange={(v, o) => setF((x) => ({ ...x, toUserId: v ?? '', to: o?.label ?? '' }))} /></Field>
        <Field label="Ngày giao" htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => setF((x) => ({ ...x, on: v }))} /></Field>
        <Field label="Tình trạng khi giao" htmlFor="nt"><Textarea id="nt" rows={2} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}

function Return({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ on: today(), broken: 'no', note: '' });
  const save = async () => { try { await api(`/api/assets/${id}/return`, { method: 'POST', body: { on: f.on, broken: f.broken === 'yes', note: f.note } }); toast.success('Đã thu hồi về kho'); onDone(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <DialogContent title="Thu hồi tài sản" footer={<Button variant="primary" onClick={save}>Thu hồi</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ngày thu hồi" htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => setF((x) => ({ ...x, on: v }))} /></Field>
        <Field label="Tình trạng" htmlFor="br"><Select id="br" value={f.broken} options={[{ value: 'no', label: 'Dùng tốt' }, { value: 'yes', label: 'Hỏng, cần sửa' }]} onChange={(v) => setF((x) => ({ ...x, broken: v }))} /></Field>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="nt"><Textarea id="nt" rows={2} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field></div>
      </div>
    </DialogContent>
  );
}

function Service({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ kind: 'SERVICE', on: today(), cost: null as number | null, nextServiceOn: '', note: '' });
  const save = async () => { try { await api(`/api/assets/${id}/service`, { method: 'POST', body: { ...f, nextServiceOn: f.nextServiceOn || null } }); toast.success('Đã ghi'); onDone(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <DialogContent title="Bảo dưỡng, sửa chữa" footer={<Button variant="primary" disabled={f.note.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Việc" htmlFor="kd"><Select id="kd" value={f.kind} options={[{ value: 'SERVICE', label: 'Bảo dưỡng định kỳ' }, { value: 'REPAIR', label: 'Sửa chữa' }, { value: 'LOST', label: 'Báo mất' }]} onChange={(v) => setF((x) => ({ ...x, kind: v }))} /></Field>
        <Field label="Ngày" htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => setF((x) => ({ ...x, on: v }))} /></Field>
        {f.kind !== 'LOST' && <Field label="Chi phí" htmlFor="ct"><MoneyInput id="ct" value={f.cost} onChange={(v) => setF((x) => ({ ...x, cost: v }))} /></Field>}
        {f.kind === 'SERVICE' && <Field label="Lần bảo dưỡng tới" htmlFor="nx"><DatePicker id="nx" value={f.nextServiceOn} onChange={(v) => setF((x) => ({ ...x, nextServiceOn: v }))} /></Field>}
        <div className="sm:col-span-2"><Field label="Nội dung" htmlFor="nt"><Textarea id="nt" rows={2} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field></div>
      </div>
    </DialogContent>
  );
}

function Dispose({ a, onDone }: { a: Detail; onDone: () => void }) {
  const [f, setF] = useState({ value: a.cost as number | null, reason: '' });
  const save = async () => { try { await api(`/api/assets/${a.id}/dispose`, { method: 'POST', body: { value: f.value ?? 0, reason: f.reason } }); toast.success('Đã trình duyệt thanh lý'); onDone(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <DialogContent title={`Trình thanh lý ${a.code}`} footer={<Button variant="primary" disabled={f.reason.trim().length < 5 || f.value === null} onClick={save}>Trình duyệt</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Giá trị đánh giá của hội đồng" htmlFor="vl"><MoneyInput id="vl" value={f.value} onChange={(v) => setF((x) => ({ ...x, value: v }))} /></Field>
        <Field label="Lý do thanh lý" htmlFor="rs"><Textarea id="rs" rows={3} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}
