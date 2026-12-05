'use client';

import { api, Badge, Button, Checkbox, DatePicker, DateTimePicker, Dialog, DialogContent, DataTable, downloadXlsx, Field, Input, MoneyInput, PageHeader, RowAction, Select, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { AlertTriangle, Ban, Boxes, Car, ClipboardCheck, FileDown, NotebookPen, Plus, Search, Wrench, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ASSET_KIND, ASSET_STATE, KIND_OPTIONS, TRIP_STATE, vnTime, type AssetKind, type AssetRow, type TripState } from '@/lib/assets';
import { vnDate } from '@/lib/schedule';

type Row = AssetRow & { holder: string | null; holderLeft: string | null; toConfirm: string | null; unconfirmed: boolean; serviceDue: boolean };
interface Trip {
  id: string; code: string; purpose: string; destination: string; projectCode: string | null; stateBody: boolean; startsAt: string; endsAt: string; passengers: number; state: TripState;
  driver: string; dispatchNote: string; requester: string; mine: boolean; vehicle: string | null; per100: number | null; overNorm: boolean; priority: boolean; startKm: number | null; endKm: number | null; fuelCost: number | null;
}
interface Cost { id: string; code: string; name: string; plate: string; service: number; repair: number; trips: number; km: number; litres: number; fuel: number; other: number; per100: number | null; norm: number | null }
type Tab = 'book' | 'trips' | 'costs' | 'count';

/** QT-HC-03: the asset book, vehicle orders, operating costs and the year-end count. */
export function AssetsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => { const t = setTimeout(() => setQuery(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const { data, reload } = useData<{ canEdit: boolean; all: boolean; rows: Row[] }>(`/api/assets${query ? `?q=${encodeURIComponent(query)}` : ''}`);
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'book');
  // ?loc=bao-duong and ?loai=xe are the «Nhắc lịch đăng kiểm bảo dưỡng» and «Danh mục xe» items of the menu.
  const [filter, setFilter] = useState<'all' | 'confirm' | 'service' | 'left'>(params.get('loc') === 'bao-duong' ? 'service' : 'all');
  const vehicles = params.get('loai') === 'xe';
  const [adding, setAdding] = useState(!!params.get('from'));
  const [asking, setAsking] = useState(false);
  if (!data) return <><PageHeader title="Sổ quản lý tài sản" /><Skeleton className="h-96" /></>;
  const rows = data.rows.filter((r) => !vehicles || r.kind === 'VEHICLE').filter((r) => (filter === 'confirm' ? r.unconfirmed : filter === 'service' ? r.serviceDue : filter === 'left' ? !!r.holderLeft : true));
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tài sản', cell: (r) => <div><div className="font-medium text-navy">{r.name}</div><div className="text-xs text-muted">{[ASSET_KIND[r.kind], r.plate, r.serial].filter(Boolean).join(' · ')}</div></div> },
    { id: 'holder', header: 'Người giữ', cell: (r) => <div>{r.holder && r.holderId ? <Link href={`/ho-so-nhan-su/${r.holderId}`} onClick={(e) => e.stopPropagation()} className="text-link">{r.holder}</Link> : r.holder ?? 'Kho'}{r.holderLeft && <div><Badge tone="danger">Đã nghỉ {vnDate(r.holderLeft)}</Badge></div>}{r.unconfirmed && <div><Badge tone="warning">Chưa xác nhận nhận</Badge></div>}</div> },
    { id: 'loc', header: 'Vị trí', value: (r) => r.location },
    { id: 'cost', header: 'Nguyên giá', kind: 'money', value: (r) => r.cost },
    { id: 'service', header: 'Bảo dưỡng tới', kind: 'date', cell: (r) => (r.nextServiceOn ? <span className={r.serviceDue ? 'font-medium text-danger' : ''}>{vnDate(r.nextServiceOn)}</span> : null) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={ASSET_STATE[r.state].tone}>{ASSET_STATE[r.state].label}</Badge> },
  ];
  const tabs: { value: Tab; label: string }[] = [
    { value: 'book', label: data.all ? 'Sổ tài sản' : 'Tài sản của tôi' }, { value: 'trips', label: 'Điều xe' },
    ...(data.all ? [{ value: 'costs' as const, label: 'Chi phí vận hành' }, { value: 'count' as const, label: 'Kiểm kê' }] : []),
  ];
  return (
    <>
      <PageHeader
        title={tab === 'trips' ? 'Quản lý sử dụng xe' : vehicles ? 'Danh mục xe' : 'Sổ quản lý tài sản'}
        actions={
          <div className="flex flex-wrap gap-2">
            {data.all && tab === 'book' && <Button size="sm" onClick={() => downloadXlsx('So-tai-san', ['Mã', 'Mã MISA', 'Loại', 'Tên', 'Quy cách', 'Số serial, biển số', 'Ngày mua', 'Nguyên giá', 'Bộ phận', 'Người giữ', 'Vị trí', 'Trạng thái'], data.rows.map((r) => [r.code, r.misaCode, ASSET_KIND[r.kind], r.name, r.spec, r.plate || r.serial, vnDate(r.purchasedOn), r.cost, r.departmentCode, r.holder, r.location, ASSET_STATE[r.state].label]))}><FileDown />Xuất sổ tài sản</Button>}
            <Button size="sm" onClick={() => setAsking(true)}><Car />Đặt xe</Button>
            {data.canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Ghi sổ tài sản</Button>}
          </div>
        }
      />
      {data.all && (
        <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Tài sản đang theo dõi" value={String(data.rows.filter((r) => !['DISPOSED', 'LOST'].includes(r.state)).length)} icon={Boxes} tone="info" onClick={() => { setTab('book'); setFilter('all'); }} />
          <StatCard label="Chưa xác nhận giao nhận" value={String(data.rows.filter((r) => r.unconfirmed).length)} icon={ClipboardCheck} tone="warning" onClick={() => { setTab('book'); setFilter('confirm'); }} active={filter === 'confirm'} />
          <StatCard label="Đến hạn bảo dưỡng" value={String(data.rows.filter((r) => r.serviceDue).length)} icon={Wrench} tone="violet" onClick={() => { setTab('book'); setFilter('service'); }} active={filter === 'service'} />
          <StatCard label="Người giữ đã nghỉ" value={String(data.rows.filter((r) => r.holderLeft).length)} icon={AlertTriangle} tone={data.rows.some((r) => r.holderLeft) ? 'danger' : 'success'} onClick={() => { setTab('book'); setFilter('left'); }} active={filter === 'left'} />
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <Tabs tabs={tabs} value={tab} onChange={(t) => { setTab(t); setFilter('all'); }} />
        {tab === 'book' && (
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
            <Input aria-label="Tìm tài sản" className="pl-9" placeholder="Tìm theo mã, tên, serial, biển số…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        )}
      </div>
      {tab === 'book' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/tai-san/${r.id}`)} emptyText={data.all ? 'Chưa có tài sản' : 'Bạn chưa giữ tài sản nào'} />}
      {tab === 'trips' && <Trips />}
      {tab === 'costs' && <Costs />}
      {tab === 'count' && <Count />}
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <AssetForm from={params.get('from')} onDone={(id) => { setAdding(false); if (id) router.push(`/tai-san/${id}`); else reload(); }} />}</Dialog>
      <Dialog open={asking} onOpenChange={setAsking}>{asking && <AskTrip onDone={() => { setAsking(false); setTab('trips'); }} />}</Dialog>
    </>
  );
}

export function AssetForm({ asset, from, onDone }: { asset?: AssetRow; from?: string | null; onDone: (id?: string) => void }) {
  const { data: source } = useData<{ id: string; lines: { item: string }[]; orderAmount: number | null; amount: number; receivedOn: string | null; orderedOn: string | null; departmentCode: string | null; supplier: string }>(from ? `/api/purchases/${from}` : null);
  const [f, setF] = useState({
    kind: (asset?.kind ?? 'TOOL') as AssetKind, name: asset?.name ?? '', spec: asset?.spec ?? '', serial: asset?.serial ?? '', purchasedOn: asset?.purchasedOn ?? '', cost: asset?.cost ?? null as number | null,
    misaCode: asset?.misaCode ?? '', location: asset?.location ?? '', plate: asset?.plate ?? '', fuelNorm: asset?.fuelNorm ? String(asset.fuelNorm) : '', serviceEveryDays: asset?.serviceEveryDays ? String(asset.serviceEveryDays) : '', note: asset?.note ?? '',
  });
  useEffect(() => {
    if (source) setF((x) => ({ ...x, name: source.lines[0]?.item ?? x.name, cost: source.orderAmount ?? source.amount, purchasedOn: source.receivedOn ?? source.orderedOn ?? '', note: `Mua qua đề nghị, nhà cung cấp ${source.supplier}` }));
  }, [source]);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, purchasedOn: f.purchasedOn || null, fuelNorm: f.fuelNorm ? Number(f.fuelNorm.replace(',', '.')) : null, serviceEveryDays: f.serviceEveryDays ? Number(f.serviceEveryDays) : null, purchaseId: asset?.purchaseId ?? from ?? null, departmentCode: asset?.departmentCode ?? source?.departmentCode ?? null, nextServiceOn: asset?.nextServiceOn ?? null };
      if (asset) { await api(`/api/assets/${asset.id}`, { method: 'PUT', body }); toast.success('Đã lưu'); onDone(); } else { const r = await api<{ id: string; code: string }>('/api/assets', { method: 'POST', body }); toast.success(`Đã ghi sổ ${r.code}`); onDone(r.id); }
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title={asset ? `Sửa ${asset.code}` : 'Ghi sổ tài sản'} size="lg" footer={<Button variant="primary" disabled={busy || f.name.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại" htmlFor="kd"><Select id="kd" value={f.kind} options={asset ? KIND_OPTIONS.filter((o) => o.value === asset.kind) : KIND_OPTIONS} onChange={(v) => set({ kind: v as AssetKind })} /></Field>
        <Field label="Tên tài sản" htmlFor="nm"><Input id="nm" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Quy cách" htmlFor="sp"><Input id="sp" value={f.spec} onChange={(e) => set({ spec: e.target.value })} /></Field>
        {f.kind === 'VEHICLE' ? <Field label="Biển số" htmlFor="pl"><Input id="pl" value={f.plate} onChange={(e) => set({ plate: e.target.value })} /></Field> : <Field label="Số serial" htmlFor="sr"><Input id="sr" value={f.serial} onChange={(e) => set({ serial: e.target.value })} /></Field>}
        <Field label="Ngày mua" htmlFor="pd"><DatePicker id="pd" value={f.purchasedOn} onChange={(v) => set({ purchasedOn: v })} /></Field>
        <Field label="Nguyên giá" htmlFor="ct"><MoneyInput id="ct" value={f.cost} onChange={(v) => set({ cost: v })} /></Field>
        <Field label="Mã tài sản trên MISA" htmlFor="ms"><Input id="ms" value={f.misaCode} onChange={(e) => set({ misaCode: e.target.value })} /></Field>
        <Field label="Vị trí" htmlFor="lc"><Input id="lc" value={f.location} onChange={(e) => set({ location: e.target.value })} /></Field>
        {f.kind === 'VEHICLE' && <Field label="Định mức nhiên liệu (lít/100 km)" htmlFor="fn"><Input id="fn" inputMode="decimal" value={f.fuelNorm} onChange={(e) => set({ fuelNorm: e.target.value })} /></Field>}
        <Field label="Bảo dưỡng định kỳ" htmlFor="se"><Select id="se" value={f.serviceEveryDays} options={[{ value: '', label: 'Không' }, { value: '30', label: 'Hằng tháng' }, { value: '90', label: '3 tháng' }, { value: '180', label: '6 tháng' }, { value: '365', label: 'Hằng năm' }]} onChange={(v) => set({ serviceEveryDays: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="nt"><Textarea id="nt" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
    </DialogContent>
  );
}

function AskTrip({ onDone }: { onDone: () => void }) {
  const { data: projects } = useData<{ code: string; name: string; displayName?: string | null }[]>('/api/schedule/projects?all=1');
  const [f, setF] = useState({ purpose: '', destination: '', projectCode: '', stateBody: false, startsAt: '', endsAt: '', passengers: '1' });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ code: string }>('/api/assets/trips', { method: 'POST', body: { ...f, projectCode: f.projectCode || null, passengers: Number(f.passengers), startsAt: `${f.startsAt}:00+07:00`, endsAt: `${f.endsAt}:00+07:00` } }); toast.success(`Đã đặt xe ${r.code}`); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Đặt xe" footer={<Button variant="primary" disabled={busy || f.purpose.trim().length < 2 || f.destination.trim().length < 2 || !f.startsAt || !f.endsAt} onClick={save}>Gửi</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Nơi đến" htmlFor="ds"><Input id="ds" value={f.destination} onChange={(e) => set({ destination: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Mục đích" htmlFor="pp"><Input id="pp" value={f.purpose} onChange={(e) => set({ purpose: e.target.value })} /></Field></div>
        <Field label="Giờ đi" htmlFor="sa"><DateTimePicker id="sa" value={f.startsAt} onChange={(v) => set({ startsAt: v })} /></Field>
        <Field label="Giờ về" htmlFor="ea"><DateTimePicker id="ea" value={f.endsAt} onChange={(v) => set({ endsAt: v })} /></Field>
        <Field label="Dự án" htmlFor="pj"><Select id="pj" value={f.projectCode} options={[{ value: '', label: 'Không thuộc dự án' }, ...(projects ?? []).map((p) => ({ value: p.code, label: p.displayName ?? p.name, hint: p.code }))]} onChange={(v) => set({ projectCode: v })} /></Field>
        <Field label="Số người đi" htmlFor="ps"><Select id="ps" value={f.passengers} options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: `${n} người` }))} onChange={(v) => set({ passengers: v })} /></Field>
        <div className="sm:col-span-2"><Checkbox checked={f.stateBody} onChange={(v) => set({ stateBody: v })}>Làm việc với cơ quan nhà nước</Checkbox></div>
      </div>
    </DialogContent>
  );
}

/** QC-12 Điều 3: vehicle orders; the office dispatches site and state-body trips first. */
function Trips() {
  const { data, reload } = useData<{ canDispatch: boolean; vehicles: Option[]; rows: Trip[] }>('/api/assets/trips');
  const [open, setOpen] = useState<{ t: Trip; what: 'dispatch' | 'log' | 'reject' } | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  const order = [...data.rows].sort((a, b) => (a.state === 'REQUESTED' && b.state === 'REQUESTED' ? Number(b.priority) - Number(a.priority) || a.startsAt.localeCompare(b.startsAt) : 0));
  const cancel = async (t: Trip) => { try { await api(`/api/assets/trips/${t.id}/cancel`, { method: 'POST' }); toast.success('Đã huỷ'); reload(); } catch (e) { toast.error((e as Error).message); } };
  const cols: Column<Trip>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (t) => t.code },
    { id: 'when', header: 'Thời gian', cell: (t) => <span>{vnTime(t.startsAt)} – {vnTime(t.endsAt)}</span> },
    { id: 'where', header: 'Nơi đến, mục đích', cell: (t) => <div><div>{t.destination}</div><div className="text-xs text-muted">{t.purpose}</div></div> },
    { id: 'who', header: 'Người đặt', cell: (t) => <div><div>{t.requester}</div><div className="text-xs text-muted">{t.passengers} người</div></div> },
    { id: 'car', header: 'Xe, lái xe', value: (t) => (t.vehicle ? `${t.vehicle} · ${t.driver}` : t.dispatchNote) },
    { id: 'fuel', header: 'Km, nhiên liệu', cell: (t) => (t.endKm !== null ? <span>{(t.endKm - (t.startKm ?? 0)).toLocaleString('vi-VN')} km{t.per100 !== null && <> · {String(t.per100).replace('.', ',')} l/100km {t.overNorm && <Badge tone="danger">Vượt định mức</Badge>}</>}</span> : null) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (t) => <div className="flex flex-wrap gap-1"><Badge tone={TRIP_STATE[t.state].tone}>{TRIP_STATE[t.state].label}</Badge>{t.priority && t.state === 'REQUESTED' && <Badge tone="danger">Ưu tiên</Badge>}</div> },
    {
      id: 'act', header: '', kind: 'actions', cell: (t) => (
        <div className="flex gap-1">
          {data.canDispatch && (t.state === 'REQUESTED' || t.state === 'ASSIGNED') && <RowAction label={t.state === 'REQUESTED' ? 'Điều xe' : 'Đổi xe'} icon={<Car />} onClick={() => setOpen({ t, what: 'dispatch' })} />}
          {data.canDispatch && t.state === 'REQUESTED' && <RowAction label="Không có xe" icon={<Ban />} onClick={() => setOpen({ t, what: 'reject' })} />}
          {(t.mine || data.canDispatch) && t.state === 'ASSIGNED' && <RowAction label="Ghi hành trình" icon={<NotebookPen />} onClick={() => setOpen({ t, what: 'log' })} />}
          {t.mine && (t.state === 'REQUESTED' || t.state === 'ASSIGNED') && <RowAction label="Huỷ đặt xe" icon={<XCircle />} danger onClick={() => cancel(t)} />}
        </div>
      ),
    },
  ];
  return (
    <>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={order} paging="local" rowKey={(t) => t.id} emptyText="Chưa có lệnh điều xe" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open?.what === 'dispatch' && <Dispatch t={open.t} vehicles={data.vehicles} onDone={() => { setOpen(null); reload(); }} />}
        {open?.what === 'reject' && <Reject t={open.t} onDone={() => { setOpen(null); reload(); }} />}
        {open?.what === 'log' && <Log t={open.t} onDone={() => { setOpen(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function Dispatch({ t, vehicles, onDone }: { t: Trip; vehicles: Option[]; onDone: () => void }) {
  const [f, setF] = useState({ assetId: '', driver: t.driver, note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/assets/trips/${t.id}/dispatch`, { method: 'POST', body: f }); toast.success('Đã điều xe, người đặt đã có thông báo'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title={`Điều xe ${t.code}`} description={`${t.destination} · ${vnTime(t.startsAt)} – ${vnTime(t.endsAt)}`} footer={<Button variant="primary" disabled={busy || !f.assetId || f.driver.trim().length < 2} onClick={save}>Điều xe</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Xe" htmlFor="vh"><Select id="vh" value={f.assetId || undefined} options={vehicles} onChange={(v) => setF((x) => ({ ...x, assetId: v }))} /></Field>
        <Field label="Lái xe" htmlFor="dr"><Input id="dr" value={f.driver} onChange={(e) => setF((x) => ({ ...x, driver: e.target.value }))} /></Field>
        <Field label="Ghi chú" htmlFor="dn"><Input id="dn" value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}

function Reject({ t, onDone }: { t: Trip; onDone: () => void }) {
  const [note, setNote] = useState('');
  const save = async () => { try { await api(`/api/assets/trips/${t.id}/reject`, { method: 'POST', body: { note } }); toast.success('Đã báo người đặt'); onDone(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <DialogContent title={`Không có xe cho ${t.code}`} footer={<Button variant="primary" disabled={note.trim().length < 2} onClick={save}>Gửi</Button>}>
      <Field label="Lý do" htmlFor="rj"><Textarea id="rj" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}

function Log({ t, onDone }: { t: Trip; onDone: () => void }) {
  const [f, setF] = useState({ startKm: '', endKm: '', fuelLiters: '', fuelCost: null as number | null, otherCost: null as number | null });
  const save = async () => {
    try {
      const r = await api<{ overNorm: boolean }>(`/api/assets/trips/${t.id}/log`, { method: 'POST', body: { startKm: Number(f.startKm), endKm: Number(f.endKm), fuelLiters: Number(f.fuelLiters.replace(',', '.')), fuelCost: f.fuelCost ?? 0, otherCost: f.otherCost ?? 0 } });
      if (r.overNorm) toast.error('Đã ghi; nhiên liệu vượt định mức hơn 10%'); else toast.success('Đã ghi hành trình');
      onDone();
    } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <DialogContent title={`Nhật ký hành trình ${t.code}`} footer={<Button variant="primary" disabled={!f.startKm || !f.endKm || !f.fuelLiters} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Km lúc đi" htmlFor="sk"><Input id="sk" inputMode="numeric" value={f.startKm} onChange={(e) => setF((x) => ({ ...x, startKm: e.target.value.replace(/\D/g, '') }))} /></Field>
        <Field label="Km lúc về" htmlFor="ek"><Input id="ek" inputMode="numeric" value={f.endKm} onChange={(e) => setF((x) => ({ ...x, endKm: e.target.value.replace(/\D/g, '') }))} /></Field>
        <Field label="Nhiên liệu (lít)" htmlFor="fl"><Input id="fl" inputMode="decimal" value={f.fuelLiters} onChange={(e) => setF((x) => ({ ...x, fuelLiters: e.target.value }))} /></Field>
        <Field label="Tiền nhiên liệu" htmlFor="fc"><MoneyInput id="fc" value={f.fuelCost} onChange={(v) => setF((x) => ({ ...x, fuelCost: v }))} /></Field>
        <Field label="Cầu đường, gửi xe" htmlFor="oc"><MoneyInput id="oc" value={f.otherCost} onChange={(v) => setF((x) => ({ ...x, otherCost: v }))} /></Field>
      </div>
    </DialogContent>
  );
}

function Costs() {
  const year = new Date().getFullYear();
  const [y, setY] = useState(String(year));
  const { data } = useData<Cost[]>(`/api/assets/costs?year=${y}`);
  const cols: Column<Cost>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (c) => c.code },
    { id: 'name', header: 'Tài sản', value: (c) => [c.plate, c.name].filter(Boolean).join(' · ') },
    { id: 'service', header: 'Bảo dưỡng', kind: 'money', value: (c) => c.service },
    { id: 'repair', header: 'Sửa chữa', kind: 'money', value: (c) => c.repair },
    { id: 'km', header: 'Km', kind: 'number', value: (c) => (c.km ? c.km.toLocaleString('vi-VN') : '') },
    { id: 'fuel', header: 'Nhiên liệu', kind: 'money', value: (c) => c.fuel },
    { id: 'other', header: 'Cầu đường', kind: 'money', value: (c) => c.other },
    { id: 'rate', header: 'Lít/100 km (định mức)', kind: 'number', cell: (c) => (c.per100 === null ? null : <span className={c.norm && c.per100 > c.norm * 1.1 ? 'font-medium text-danger' : ''}>{String(c.per100).replace('.', ',')}{c.norm ? ` (${String(c.norm).replace('.', ',')})` : ''}</span>) },
    { id: 'total', header: 'Tổng', kind: 'money', value: (c) => c.service + c.repair + c.fuel + c.other },
  ];
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="w-32"><Select id="cy" value={y} options={[year, year - 1, year - 2].map((v) => ({ value: String(v), label: `Năm ${v}` }))} onChange={setY} /></div>
        <Button size="sm" disabled={!data?.length} onClick={() => downloadXlsx(`Chi-phi-van-hanh-${y}`, ['Mã', 'Tài sản', 'Bảo dưỡng', 'Sửa chữa', 'Km', 'Lít', 'Nhiên liệu', 'Cầu đường', 'Lít/100 km', 'Định mức', 'Tổng'], (data ?? []).map((c) => [c.code, [c.plate, c.name].filter(Boolean).join(' · '), c.service, c.repair, c.km, c.litres, c.fuel, c.other, c.per100, c.norm, c.service + c.repair + c.fuel + c.other]))}><FileDown />Xuất Excel</Button>
      </div>
      {!data ? <Skeleton className="h-48" /> : <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data} paging="local" rowKey={(c) => c.id} emptyText="Chưa có chi phí trong năm" />}
    </div>
  );
}

interface CountLine { assetId: string; code: string; name: string; kind: AssetKind; holder: string | null; location: string; found: boolean | null; condition: string; note: string }
interface CountData { year: number; state: 'OPEN' | 'PENDING' | 'APPROVED' | null; requestId?: string | null; canEdit: boolean; canSubmit?: boolean; lines: CountLine[] }

/** QT-HC-03 step 4: the year-end count, asset by asset, then ADM-01 and BOD-01. */
function Count() {
  const params = useSearchParams();
  const year = new Date().getFullYear();
  const [y, setY] = useState(params.get('year') ?? String(year));
  const { data, reload } = useData<CountData>(`/api/assets/counts/${y}`);
  const mark = async (l: CountLine, found: boolean) => {
    try { await api(`/api/assets/counts/${y}/${l.assetId}`, { method: 'PUT', body: { found, condition: l.condition, note: l.note } }); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const run = async (path: string, ok: string, method = 'POST') => { try { await api(`/api/assets/counts/${y}${path}`, { method }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); } };
  const cols: Column<CountLine>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (l) => l.code },
    { id: 'name', header: 'Tài sản', value: (l) => l.name },
    { id: 'holder', header: 'Người giữ', value: (l) => l.holder ?? 'Kho' },
    { id: 'loc', header: 'Vị trí', value: (l) => l.location },
    {
      id: 'found', header: 'Kết quả', kind: 'actions', cell: (l) => (data?.canEdit
        ? <div className="flex gap-1"><Button size="sm" variant={l.found === true ? 'primary' : undefined} onClick={() => mark(l, true)}>Có</Button><Button size="sm" variant={l.found === false ? 'primary' : undefined} onClick={() => mark(l, false)}>Không thấy</Button></div>
        : l.found === null ? null : <Badge tone={l.found ? 'success' : 'danger'}>{l.found ? 'Có' : 'Không thấy'}</Badge>),
    },
  ];
  const left = data?.lines.filter((l) => l.found === null).length ?? 0;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-32"><Select id="ky" value={y} options={[year, year - 1].map((v) => ({ value: String(v), label: `Năm ${v}` }))} onChange={setY} /></div>
          {data?.state && <Badge tone={data.state === 'APPROVED' ? 'success' : data.state === 'PENDING' ? 'warning' : 'info'}>{data.state === 'APPROVED' ? 'Đã duyệt' : data.state === 'PENDING' ? 'Chờ duyệt' : `Đang kiểm, còn ${left}`}</Badge>}
        </div>
        <div className="flex gap-2">
          {data?.lines.length ? <Button size="sm" onClick={() => downloadXlsx(`Kiem-ke-tai-san-${y}`, ['Mã', 'Tài sản', 'Người giữ', 'Vị trí', 'Kết quả', 'Tình trạng', 'Ghi chú'], data.lines.map((l) => [l.code, l.name, l.holder ?? 'Kho', l.location, l.found === null ? '' : l.found ? 'Có' : 'Không thấy', l.condition, l.note]))}><FileDown />Xuất biên bản</Button> : null}
          {data && !data.state && data.canEdit && <Button size="sm" variant="primary" onClick={() => run('', `Đã mở kiểm kê năm ${y}`)}>Mở kiểm kê năm {y}</Button>}
          {data?.canSubmit && <Button size="sm" variant="primary" disabled={left > 0} onClick={() => run('/submit', 'Đã trình duyệt')}>Trình duyệt kết quả</Button>}
        </div>
      </div>
      {!data ? <Skeleton className="h-48" /> : <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data.lines} paging="local" rowKey={(l) => l.assetId} emptyText={data.state ? 'Không có tài sản' : `Chưa mở kiểm kê năm ${y}`} />}
    </div>
  );
}
