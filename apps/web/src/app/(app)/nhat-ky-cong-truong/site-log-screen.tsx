'use client';

import { api, Badge, Button, buttonVariants, Card, CardContent, CardHeader, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, Input, QuantityInput, PageHeader, Select, RowAction, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, type Column } from '@home/ui';
import { flushLogs, queuedLogs, sendLog } from '@/lib/offline-logs';
import { Camera, Check, CheckCheck, ClipboardCheck, Plus, RotateCcw, Send, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EquipmentField, type EquipmentRow, PlaceField, Segmented, UnitField } from '@/components/site-fields';
import { Attachments } from '@/components/attachments';
import { useProject, vnDate } from '@/lib/schedule';
import { qty } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

interface Log {
  id: string; lotCode: string; on: string; weather: string; location: string; itemId: string | null; activity: string; quantity: string | null; unit: string; labour: number | null; machines: string; note: string;
  engineers: number | null; workers: number | null; progress: string; acceptedWork: string; samples: string; materialsAccepted: string; stageAccepted: string; ratings: Partial<Record<Criterion, Rating>>;
  reportedBy: string; mine: boolean; confirmedQuantity: string | null; confirmedBy: string | null; supervisorNote: string; status: 'SUBMITTED' | 'CONFIRMED';
}
interface LoggedDay { on: string; weather: string | null; engineers: number | null; workers: number | null; machines: string | null; work: string; issues: string | null; photos: number }
interface Day { on: string; today: string; logs: Log[]; missing: { code: string; name: string }[]; lots: { code: string; name: string; running: boolean }[] }

const WEATHER = ['Bình thường', 'Mưa', 'Nắng'].map((v) => ({ value: v, label: v }));
type Rating = 'GOOD' | 'FAIR' | 'POOR';
const RATINGS: { value: Rating; label: string }[] = [{ value: 'GOOD', label: 'Tốt' }, { value: 'FAIR', label: 'Bình thường' }, { value: 'POOR', label: 'Kém' }];
const CRITERIA = [
  ['method', 'Biện pháp thi công'], ['materials', 'Tình trạng vật liệu, cấu kiện sử dụng'], ['quality', 'Chất lượng thi công'],
  ['progress', 'Tiến độ thực hiện'], ['environment', 'Công tác vệ sinh môi trường'], ['safety', 'Công tác an toàn lao động'],
] as const;
type Criterion = (typeof CRITERIA)[number][0];
const workers = (l: Log) => l.workers ?? l.labour;
const people = (engineers: number | null, workers: number | null) => [engineers !== null ? `${engineers} kỹ sư` : '', workers !== null ? `${workers} công nhân` : ''].filter(Boolean).join(' · ');
const total = (xs: (number | null)[]) => (xs.some((x) => x !== null) ? xs.reduce<number>((n, x) => n + (x ?? 0), 0) : null);
const OTHER = 'other';
const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))].join(', ');
const DAY_COLUMNS: Column<LoggedDay>[] = [
  { id: 'on', header: 'Ngày', kind: 'date', value: (d) => d.on },
  { id: 'weather', header: 'Thời tiết', value: (d) => d.weather },
  { id: 'engineers', header: 'Kỹ sư', kind: 'number', value: (d) => d.engineers },
  { id: 'workers', header: 'Công nhân', kind: 'number', value: (d) => d.workers },
  { id: 'machines', header: 'Thiết bị chính', value: (d) => d.machines },
  { id: 'work', header: 'Công việc', value: (d) => d.work },
  { id: 'issues', header: 'Sự cố, vấn đề phát sinh', value: (d) => d.issues },
  { id: 'photos', header: 'Ảnh', kind: 'number', value: (d) => d.photos },
];
const differs = (l: Log) => l.status === 'CONFIRMED' && l.quantity !== null && l.confirmedQuantity !== null && Number(l.quantity) !== Number(l.confirmedQuantity);

/** NK-01 / NK-02 / mock-up «Nhật ký công trường»: a short form for the site, the day's lines for the supervisor to confirm. */
export function SiteLogScreen({ canLog, canConfirm }: { canLog: boolean; canConfirm: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  // A notification links to the day and the line it is about.
  const [on, setOn] = useState(params.get('on') ?? '');
  const [data, setData] = useState<Day>();
  const [open, setOpen] = useState<string | null>(params.get('log'));
  const [writing, setWriting] = useState(params.has('new'));
  const [lotPick, setLotPick] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const load = useCallback(() => {
    if (project.code) api<Day>(`/api/site-logs?project=${project.code}${on ? `&on=${on}` : ''}`).then(setData, (e: Error) => toast.error(e.message));
  }, [project.code, on]);
  useEffect(load, [load]);
  const [days, setDays] = useState<LoggedDay[]>();
  useEffect(() => {
    if (project.code) api<LoggedDay[]>(`/api/site-logs/days?project=${project.code}`).then(setDays, (e: Error) => toast.error(e.message));
  }, [project.code, data]);
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    const sync = () => {
      setWaiting(queuedLogs());
      if (!queuedLogs() || !navigator.onLine) return;
      void flushLogs().then(({ sent, failed }) => {
        if (sent) toast.success(`Đã gửi ${sent} nhật ký ghi lúc mất mạng`);
        if (failed.length) toast.error(`${failed.length} nhật ký ghi lúc mất mạng không gửi được: ${failed[0]}`);
        setWaiting(queuedLogs());
        load();
      });
    };
    sync();
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [load, writing]);
  const current = data?.logs.find((l) => l.id === open) ?? null;
  const columns: Column<Log>[] = [
    { id: 'lot', header: 'Gói', kind: 'code', value: (l) => l.lotCode },
    { id: 'activity', header: 'Công tác', value: (l) => l.activity },
    { id: 'location', header: 'Vị trí', value: (l) => l.location || null },
    { id: 'reported', header: 'Hiện trường báo', kind: 'number', value: (l) => (l.quantity ? `${qty(l.quantity)} ${l.unit}` : null) },
    { id: 'confirmed', header: 'Giám sát xác nhận', kind: 'number', cell: (l) => (l.status === 'CONFIRMED' ? <span>{l.confirmedQuantity ? `${qty(l.confirmedQuantity)} ${l.unit}` : '—'}{differs(l) && <Badge className="ml-1.5" tone="warning">Lệch</Badge>}</span> : null) },
    { id: 'people', header: 'Nhân lực · thiết bị', value: (l) => [people(l.engineers, workers(l)), l.machines].filter(Boolean).join(' · ') || null },
    { id: 'by', header: 'Người ghi', value: (l) => l.reportedBy },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => <Badge tone={l.status === 'CONFIRMED' ? 'success' : 'warning'}>{l.status === 'CONFIRMED' ? 'Đã xác nhận' : 'Chờ xác nhận'}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (l) => (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          {canConfirm && l.status === 'SUBMITTED' && !l.mine && <RowAction label="Xác nhận đúng khối lượng báo" icon={<Check />} onClick={() => post(`/api/site-logs/${l.id}/confirm`, {}, 'Đã xác nhận nhật ký')} />}
          {canConfirm && l.status === 'CONFIRMED' && <RowAction label="Bỏ xác nhận" icon={<RotateCcw />} onClick={async () => { if (await confirm(`Bỏ xác nhận nhật ký ${l.lotCode} · ${l.activity}?`)) await post(`/api/site-logs/${l.id}/unconfirm`, {}, 'Đã bỏ xác nhận'); }} />}
          {canLog && l.status === 'SUBMITTED' && <RowAction label="Xoá" danger icon={<Trash2 />} onClick={async () => { if (await confirm(`Xoá nhật ký ${l.lotCode} · ${l.activity}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/site-logs/${l.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); load(); }, (e: Error) => toast.error(e.message)); }} />}
        </span>
      ),
    },
  ];
  const post = (url: string, body: object, ok: string) => api(url, { method: 'POST', body }).then(() => { toast.success(ok); load(); }, (e: Error) => toast.error(e.message));
  async function confirmMany() {
    const ids = [...picked].filter((id) => { const l = data?.logs.find((x) => x.id === id); return l?.status === 'SUBMITTED' && !l.mine; });
    const failed: string[] = [];
    for (const id of ids) await api(`/api/site-logs/${id}/confirm`, { method: 'POST', body: {} }).catch((e: Error) => failed.push(e.message));
    if (failed.length) toast.error(`${failed.length}/${ids.length} dòng chưa xác nhận được: ${failed[0]}`);
    else toast.success(`Đã xác nhận ${ids.length} nhật ký`);
    setPicked(new Set());
    load();
  }
  return (
    <>
      <PageHeader
        title="Nhật ký công trường"
        description="Nhật ký theo ngày: thời tiết, nhân lực, thiết bị, công việc theo kế hoạch, sự cố, ảnh hiện trường"
        actions={<div className="flex items-center gap-2">{waiting > 0 && <Badge tone="warning">{waiting} nhật ký chờ gửi</Badge>}<div className="w-44"><DatePicker id="day" value={on || data?.today || ''} onChange={(v) => setOn(v)} /></div>{canLog && data && data.on <= data.today && <Button variant="primary" onClick={() => setWriting(true)}><Plus />Ghi nhật ký</Button>}</div>}
      />
      <ScreenTabs />
      {/* As their «Nhật ký công trường»: the days written, then the frame of one day. */}
      <h2 className="mb-2 text-lg font-semibold text-navy">Nhật ký đã ghi</h2>
      {/* read only: a day opens below, where its lines are confirmed or deleted. */}
      <DataTable
        columns={DAY_COLUMNS}
        rows={days}
        rowKey={(d) => d.on}
        loading={!days}
        paging="local"
        onRowClick={(d) => setOn(d.on)}
        emptyText="Chưa có nhật ký nào."
      />
      {!data ? <Skeleton className="mt-5 h-64" /> : (
        <Card className="mt-5">
          <CardHeader title={`Khung nhật ký một ngày — ${vnDate(data.on)}`} />
          <CardContent>
            <dl className="mb-4 grid gap-x-6 gap-y-3 text-base sm:grid-cols-[12rem_1fr]">
              <dt className="text-muted">Thời tiết</dt><dd>{uniq(data.logs.map((l) => l.weather)) || '—'}</dd>
              <dt className="text-muted">Nhân lực</dt><dd>{people(total(data.logs.map((l) => l.engineers)), total(data.logs.map(workers))) || '—'}</dd>
              <dt className="text-muted">Thiết bị chính</dt><dd>{uniq(data.logs.map((l) => l.machines)) || '—'}</dd>
              <dt className="text-muted">Sự cố, vấn đề phát sinh</dt><dd>{uniq(data.logs.map((l) => l.note)) || '—'}</dd>
              <dt className="text-muted">Ảnh hiện trường</dt><dd>{days?.find((d) => d.on === data.on)?.photos ?? 0} ảnh · mở từng dòng để xem, thêm ảnh</dd>
            </dl>
            <h3 className="mb-2 font-semibold text-navy">Công việc theo kế hoạch</h3>
            {data.missing.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted">Chưa nộp:</span>
                {data.missing.map((l) => (canLog && data.on <= data.today
                  ? <button key={l.code} type="button" title={`Ghi nhật ký ${l.name}`} onClick={() => { setLotPick(l.code); setWriting(true); }}><Badge tone="danger" className="cursor-pointer hover:underline">{l.code}</Badge></button>
                  : <Badge key={l.code} tone="danger" title={l.name}>{l.code}</Badge>))}
              </div>
            )}
            {/* short list: one day of one project, a few dozen lines */}
            <DataTable
              columns={columns}
              rows={data.logs}
              rowKey={(l) => l.id}
              onRowClick={(l) => setOpen(l.id)}
              selection={canConfirm ? { selected: picked, onChange: setPicked } : undefined}
              actions={canConfirm && picked.size > 0 && <Button size="sm" variant="primary" onClick={confirmMany}><CheckCheck />Xác nhận {picked.size} dòng đã chọn</Button>}
              emptyText="Chưa có nhật ký ngày này"
              emptyAction={canLog && data.on <= data.today && <Button size="sm" variant="primary" onClick={() => setWriting(true)}><Plus />Ghi nhật ký</Button>}
            />
          </CardContent>
        </Card>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && setOpen(null)}>
        {current && <LogPanel row={current} project={project.code!} canConfirm={canConfirm} canLog={canLog} onDone={() => { setOpen(null); load(); }} />}
      </Sheet>
      <Dialog open={writing} onOpenChange={(v) => { setWriting(v); if (!v) setLotPick(''); }}>
        {writing && data && <LogForm project={project.code!} on={data.on} lots={data.lots} lot={lotPick} onDone={() => { setWriting(false); setLotPick(''); load(); }} />}
      </Dialog>
    </>
  );
}

type FormTab = 'work' | 'people' | 'accept' | 'review';
const FORM_TABS: { value: FormTab; label: string }[] = [
  { value: 'work', label: 'Công việc' }, { value: 'people', label: 'Nhân lực, thiết bị' }, { value: 'accept', label: 'Nghiệm thu' }, { value: 'review', label: 'Sự cố, đánh giá' },
];

function LogForm({ project, on, lots, lot, onDone }: { project: string; on: string; lots: Day['lots']; lot?: string; onDone: () => void }) {
  const running = lots.filter((l) => l.running);
  const lotOptions = (running.length ? running : lots).map((l) => ({ value: l.code, label: l.name, hint: l.code }));
  const blank = { itemId: '', activity: '', location: '', quantity: '', unit: '', engineers: '', workers: '', progress: '', acceptedWork: '', samples: '', materialsAccepted: '', stageAccepted: '', note: '' };
  const [f, setF] = useState({ lotCode: lot || (lotOptions.length === 1 ? lotOptions[0]!.value : ''), weather: '', ...blank });
  const [equipment, setEquipment] = useState<EquipmentRow[]>([]);
  const [ratings, setRatings] = useState<Partial<Record<Criterion, string>>>({});
  const [tab, setTab] = useState<FormTab>('work');
  const [items, setItems] = useState<{ id: string; code: string; name: string; unit: string }[]>([]);
  const [round, setRound] = useState(0);
  const set = <K extends keyof typeof f>(k: K, v: string) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => {
    if (!f.lotCode) return setItems([]);
    void api<typeof items>(`/api/site-logs/activities?project=${project}&lot=${f.lotCode}`).then(setItems, () => setItems([]));
  }, [project, f.lotCode]);
  const item = items.find((i) => i.id === f.itemId);
  const free = !items.length || f.itemId === OTHER;
  const ready = !!f.lotCode && (free ? !!f.activity.trim() : !!f.itemId);
  const [photos, setPhotos] = useState<File[]>([]);
  const camera = useRef<HTMLInputElement>(null);
  const count = (v: string) => (v ? Number(v) : null);
  const text = (k: keyof typeof blank, label: string) => <Field label={label} htmlFor={k}><Textarea id={k} rows={2} value={f[k]} onChange={(e) => set(k, e.target.value)} /></Field>;
  async function send(more: boolean) {
    try {
      const sent = await sendLog({
        projectCode: project, lotCode: f.lotCode, on, weather: f.weather, location: f.location, itemId: free ? null : f.itemId, activity: free ? f.activity : undefined, quantity: f.quantity || null, unit: free ? f.unit : undefined,
        engineers: count(f.engineers), workers: count(f.workers),
        equipment: equipment.filter((r) => r.machineCode || r.name.trim()).map((r) => ({ ...(r.machineCode ? { machineCode: r.machineCode } : { name: r.name, unit: r.unit }), quantity: Number(r.quantity) || 1 })),
        progress: f.progress, acceptedWork: f.acceptedWork, samples: f.samples, materialsAccepted: f.materialsAccepted, stageAccepted: f.stageAccepted, ratings, note: f.note,
      });
      let failed = 0;
      if (sent !== 'queued') {
        for (const file of photos) {
          const form = new FormData();
          form.set('ownerType', 'sitelog');
          form.set('ownerId', sent.id);
          form.set('file', file);
          await api('/upload/files', { method: 'POST', body: form }).catch(() => failed++);
        }
      }
      if (sent === 'queued') toast.success(photos.length ? 'Mất kết nối: đã lưu nhật ký trên máy, sẽ tự gửi khi có mạng; ảnh cần đính lại sau' : 'Mất kết nối: đã lưu trên máy, sẽ tự gửi khi có mạng');
      else if (failed) toast.error(`Đã nộp nhật ký nhưng ${failed}/${photos.length} ảnh chưa tải lên; mở dòng nhật ký để đính lại`);
      else toast.success('Đã nộp nhật ký; giám sát nhận thông báo');
      setPhotos([]);
      // «Nộp và ghi tiếp» keeps the lot and the weather of the day; everything about the activity starts empty.
      if (more) {
        setF((x) => ({ ...x, ...blank }));
        setEquipment([]);
        setRatings({});
        setTab('work');
        setRound((n) => n + 1);
      } else onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <DialogContent
      title={`Ghi nhật ký ngày ${vnDate(on)}`}
      size="lg"
      footer={<>
        <Button disabled={!ready} onClick={() => send(true)}>Nộp và ghi tiếp</Button>
        <Button variant="primary" disabled={!ready} onClick={() => send(false)}><Send />Nộp nhật ký</Button>
      </>}
    >
      <Tabs className="mb-4" tabs={FORM_TABS} value={tab} onChange={setTab} />
      <div key={round} className="grid gap-4 md:grid-cols-2">
        {tab === 'work' && <>
          <Field label="Gói" htmlFor="lot">{lotOptions.length === 1 ? <Input id="lot" value={lotOptions[0]!.label} readOnly disabled /> : <Select id="lot" value={f.lotCode || undefined} options={lotOptions} onChange={(v) => setF((x) => ({ ...x, lotCode: v, itemId: '' }))} placeholder="Chọn gói" />}</Field>
          <Field label="Thời tiết" htmlFor="weather"><Segmented id="weather" label="Thời tiết" value={f.weather} options={WEATHER} onChange={(v) => set('weather', v)} /></Field>
          <div className="md:col-span-2"><PlaceField project={project} lot={f.lotCode} value={f.location} onChange={(v) => set('location', v)} /></div>
          {items.length > 0 && <div className="md:col-span-2"><Field label="Công tác" htmlFor="item"><Select id="item" value={f.itemId || undefined} options={[...items.map((i) => ({ value: i.id, label: i.name, hint: i.code })), { value: OTHER, label: 'Công tác khác' }]} onChange={(v) => set('itemId', v)} placeholder="Chọn công tác đang thi công" /></Field></div>}
          {free && <div className="md:col-span-2"><Field label={items.length ? 'Tên công tác' : 'Công tác'} htmlFor="activity"><Input id="activity" value={f.activity} onChange={(e) => set('activity', e.target.value)} /></Field></div>}
          <div className="grid grid-cols-[1fr_8rem] gap-3">
            <Field label="Khối lượng trong ngày" htmlFor="qty"><QuantityInput id="qty" value={f.quantity} onChange={(v) => set('quantity', v)} /></Field>
            <Field label="Đơn vị" htmlFor="unit"><UnitField id="unit" disabled={!!item} value={item ? item.unit : f.unit} onChange={(v) => set('unit', v)} /></Field>
          </div>
          <Field label="Ảnh hiện trường" htmlFor="photos">
            <span className="flex flex-wrap items-center gap-2">
              <input ref={camera} id="photos" type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { setPhotos((p) => [...p, ...Array.from(e.target.files ?? [])]); e.target.value = ''; }} />
              <Button size="sm" onClick={() => camera.current?.click()}><Camera />Chụp hoặc chọn ảnh</Button>
              {photos.length > 0 && <Badge tone="info">{photos.length} ảnh</Badge>}
              {photos.length > 0 && <Button size="sm" variant="ghost" onClick={() => setPhotos([])}>Bỏ ảnh</Button>}
            </span>
          </Field>
          <div className="md:col-span-2">{text('progress', 'Nội dung, khối lượng công việc và tiến độ thực hiện')}</div>
        </>}
        {tab === 'people' && <>
          <Field label="Kỹ sư (người)" htmlFor="engineers"><Input id="engineers" inputMode="numeric" value={f.engineers} onChange={(e) => set('engineers', e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="Công nhân (người)" htmlFor="workers"><Input id="workers" inputMode="numeric" value={f.workers} onChange={(e) => set('workers', e.target.value.replace(/\D/g, ''))} /></Field>
          <div className="md:col-span-2"><Field label="Máy móc, thiết bị" htmlFor="equipment"><EquipmentField rows={equipment} onChange={setEquipment} /></Field></div>
        </>}
        {tab === 'accept' && <>
          {text('acceptedWork', 'Nghiệm thu công việc xây dựng hằng ngày')}
          {text('samples', 'Lấy mẫu thí nghiệm')}
          {text('materialsAccepted', 'Nghiệm thu vật liệu đưa vào sử dụng')}
          {text('stageAccepted', 'Nghiệm thu hạng mục, giai đoạn')}
        </>}
        {tab === 'review' && <>
          <div className="md:col-span-2">{text('note', 'Sự cố, hư hỏng, vấn đề phát sinh')}</div>
          {CRITERIA.map(([k, label]) => <Field key={k} label={label} htmlFor={`rate-${k}`}><Segmented id={`rate-${k}`} label={label} value={ratings[k] ?? ''} options={RATINGS} onChange={(v) => setRatings((r) => ({ ...r, [k]: v || undefined }))} /></Field>)}
        </>}
      </div>
    </DialogContent>
  );
}

function LogPanel({ row, project, canConfirm, canLog, onDone }: { row: Log; project: string; canConfirm: boolean; canLog: boolean; onDone: () => void }) {
  const [quantity, setQuantity] = useState(row.quantity ?? '');
  const [note, setNote] = useState('');
  async function confirm() {
    try {
      await api(`/api/site-logs/${row.id}/confirm`, { method: 'POST', body: { confirmedQuantity: quantity || null, supervisorNote: note } });
      toast.success('Đã xác nhận nhật ký');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const ask = new URLSearchParams({ project, new: '1', lot: row.lotCode, location: row.location, ...(row.itemId && { item: row.itemId }), ...((row.confirmedQuantity ?? row.quantity) && { qty: (row.confirmedQuantity ?? row.quantity)! }) });
  const facts: [string, string][] = [
    ['Gói', row.lotCode], ['Ngày', vnDate(row.on)], ['Thời tiết', row.weather || '—'], ['Vị trí', row.location || '—'],
    ['Khối lượng báo', row.quantity ? `${qty(row.quantity)} ${row.unit}` : '—'],
    ['Nhân lực', people(row.engineers, workers(row)) || '—'], ['Máy móc, thiết bị', row.machines || '—'],
    ['Người ghi', row.reportedBy],
    ...([
      ['Tiến độ thực hiện', row.progress], ['Nghiệm thu hằng ngày', row.acceptedWork], ['Lấy mẫu thí nghiệm', row.samples], ['Nghiệm thu vật liệu', row.materialsAccepted],
      ['Nghiệm thu hạng mục, giai đoạn', row.stageAccepted], ['Sự cố, vấn đề phát sinh', row.note],
      ['Đánh giá', CRITERIA.filter(([k]) => row.ratings?.[k]).map(([k, label]) => `${label}: ${RATINGS.find((r) => r.value === row.ratings[k])?.label}`).join(' · ')],
    ] as [string, string][]).filter(([, v]) => v),
    ...(row.status === 'CONFIRMED' ? [['Giám sát xác nhận', `${row.confirmedQuantity ? `${qty(row.confirmedQuantity)} ${row.unit}` : '—'} · ${row.confirmedBy ?? ''}`] as [string, string]] : []),
    ...(row.supervisorNote ? [['Nhận xét giám sát', row.supervisorNote] as [string, string]] : []),
  ];
  return (
    <SheetContent title={row.activity} description={row.status === 'CONFIRMED' ? 'Đã xác nhận' : 'Chờ giám sát xác nhận'} size="lg">
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>)}
        </dl>
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Ảnh hiện trường</h3>
          <Attachments ownerType="sitelog" ownerId={row.id} canEdit={canLog && row.status === 'SUBMITTED'} />
        </section>
        {canConfirm && row.status === 'SUBMITTED' && row.mine && <p className="text-sm text-muted">Nhật ký do bạn ghi: người khác có quyền xác nhận sẽ xác nhận.</p>}
        {canConfirm && row.status === 'SUBMITTED' && !row.mine && (
          <section className="flex flex-col gap-3 border-t border-border pt-4">
            {row.quantity !== null && <Field label={`Khối lượng xác nhận (${row.unit})`} htmlFor="cq"><QuantityInput id="cq" value={quantity} onChange={(v) => setQuantity(v)} /></Field>}
            <Field label="Nhận xét" htmlFor="sn"><Textarea id="sn" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="flex justify-end"><Button variant="primary" onClick={confirm}><Check />Xác nhận</Button></div>
          </section>
        )}
        {row.status === 'CONFIRMED' && canLog && (
          <div className="flex justify-end border-t border-border pt-4">
            <Link href={`/nghiem-thu?${ask}`} className={buttonVariants({ variant: 'primary' })}><ClipboardCheck />Yêu cầu nghiệm thu phần này</Link>
          </div>
        )}
      </div>
    </SheetContent>
  );
}
