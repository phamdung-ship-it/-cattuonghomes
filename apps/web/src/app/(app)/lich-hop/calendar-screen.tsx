'use client';

import { api, Badge, Button, cn, DataTable, Dialog, DialogContent, Field, Input, PageHeader, RowAction, Select, Skeleton, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { CalendarCog, ChevronLeft, ChevronRight, Pencil, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CADENCE_OPTIONS, KIND, KIND_OPTIONS, WEEKDAY_OPTIONS, type MeetingKind } from '@/lib/meetings';
import { vnDate } from '@/lib/schedule';

interface Series { id: string; kind: MeetingKind; title: string; cadence: string; weekday: number; startsAt: string; durationMin: number; chairSeat: string | null; chair: string | null; attendees: string; agenda: string; active: boolean }
interface Planned { seriesId: string; date: string; kind: MeetingKind; title: string; startsAt: string; durationMin: number }
interface Held { id: string; kind: MeetingKind; number: number; heldOn: string; startsAt: string; title: string; status: 'DRAFT' | 'ISSUED'; tasks: number; done: number; decisions: number; late: boolean }
interface Data { month: string; canWrite: boolean; seats: Option[]; series: Series[]; planned: Planned[]; meetings: Held[] }
type Item = { key: string; date: string; startsAt: string; kind: MeetingKind; title: string; held: Held | null; planned: Planned | null };

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const iso = (d: Date) => d.toISOString().slice(0, 10);
const today = () => iso(new Date(Date.now() + 7 * 3_600_000));

/** OP-07: the Khối's meeting calendar of QC-02 with the minutes written so far. */
export function CalendarScreen() {
  const router = useRouter();
  const [month, setMonth] = useState(today().slice(0, 7));
  const [editing, setEditing] = useState<Series | 'new' | null>(null);
  const [showSeries, setShowSeries] = useState(false);
  const { data, reload } = useData<Data>(`/api/ops-meetings?month=${month}`);

  const items: Item[] = data ? [
    ...data.meetings.map((m) => ({ key: m.id, date: m.heldOn, startsAt: m.startsAt, kind: m.kind, title: m.title, held: m, planned: null })),
    ...data.planned.map((p) => ({ key: `${p.seriesId}:${p.date}`, date: p.date, startsAt: p.startsAt, kind: p.kind, title: p.title, held: null, planned: p })),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.startsAt.localeCompare(b.startsAt)) : [];
  const open = (i: Item) => {
    if (i.held) router.push(`/lich-hop/bien-ban?id=${i.held.id}`);
    else if (data?.canWrite && i.planned) router.push(`/lich-hop/bien-ban?series=${i.planned.seriesId}&date=${i.planned.date}`);
  };
  const shift = (n: number) => { const d = new Date(`${month}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); setMonth(iso(d).slice(0, 7)); };

  const first = new Date(`${month}-01T00:00:00Z`);
  const start = new Date(first.getTime() - ((first.getUTCDay() + 6) % 7) * 86_400_000);
  const weeks = Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => iso(new Date(start.getTime() + (w * 7 + d) * 86_400_000)))).filter((w) => w.some((d) => d.startsWith(month)));
  const byDay = new Map<string, Item[]>();
  for (const i of items) byDay.set(i.date, [...(byDay.get(i.date) ?? []), i]);

  const state = (i: Item) => (i.held
    ? i.held.status === 'ISSUED' ? <Badge tone="success">Đã xác nhận</Badge> : i.held.late ? <Badge tone="danger">Quá 2 giờ chưa xác nhận</Badge> : <Badge tone="warning">Chờ xác nhận</Badge>
    : <Badge tone="neutral">Chưa có biên bản</Badge>);
  const cols: Column<Item>[] = [
    { id: 'date', header: 'Ngày', kind: 'date', value: (i) => vnDate(i.date) },
    { id: 'time', header: 'Giờ', value: (i) => i.startsAt },
    { id: 'kind', header: 'Loại họp', cell: (i) => <Badge tone={KIND[i.kind].tone}>{KIND[i.kind].label}</Badge> },
    { id: 'title', header: 'Cuộc họp', value: (i) => i.title },
    { id: 'tasks', header: 'Việc giao', value: (i) => (i.held ? `${i.held.done}/${i.held.tasks} xong` : '') },
    { id: 'decisions', header: 'Quyết định', kind: 'number', value: (i) => (i.held ? String(i.held.decisions) : '') },
    { id: 'status', header: 'Biên bản', kind: 'status', cell: state },
  ];
  const seriesCols: Column<Series>[] = [
    { id: 'title', header: 'Cuộc họp', value: (s) => s.title },
    { id: 'when', header: 'Lịch', value: (s) => `${CADENCE_OPTIONS.find((c) => c.value === s.cadence)?.label}, ${WEEKDAY_OPTIONS[s.weekday - 1]?.label}, ${s.startsAt}, ${s.durationMin} phút` },
    { id: 'chair', header: 'Chủ trì', value: (s) => s.chair ?? '' },
    { id: 'active', header: 'Trạng thái', kind: 'status', cell: (s) => (s.active ? <Badge tone="success">Đang dùng</Badge> : <Badge tone="neutral">Tạm dừng</Badge>) },
    { id: 'row', header: '', kind: 'actions', cell: (s) => data?.canWrite && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(s)} /> },
  ];

  return (
    <>
      <PageHeader
        title="Lịch họp"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setShowSeries(true)}><CalendarCog />Lịch họp định kỳ</Button>
            {data?.canWrite && <Button size="sm" variant="primary" onClick={() => router.push('/lich-hop/bien-ban?kind=OTHER')}><Plus />Họp đột xuất</Button>}
          </div>
        }
      />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 rounded-lg border border-border bg-card p-3">
            <div className="mb-2 flex items-center justify-between">
              <Button size="sm" onClick={() => shift(-1)} aria-label="Tháng trước"><ChevronLeft /></Button>
              <span className="font-semibold text-navy">Tháng {Number(month.slice(5))}/{month.slice(0, 4)}</span>
              <Button size="sm" onClick={() => shift(1)} aria-label="Tháng sau"><ChevronRight /></Button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-sm">
              {WEEKDAYS.map((d) => <div key={d} className="text-center text-xs text-muted">{d}</div>)}
              {weeks.flat().map((d) => (
                <div key={d} className={cn('flex min-h-20 flex-col gap-1 rounded-md border border-border p-1.5', !d.startsWith(month) && 'opacity-40', d === today() && 'border-primary')}>
                  <span className="text-xs text-muted">{Number(d.slice(8))}</span>
                  {(byDay.get(d) ?? []).map((i) => (
                    <button key={i.key} type="button" onClick={() => open(i)} title={i.title} className={cn('truncate rounded px-1 py-0.5 text-left text-xs hover:bg-muted/30', i.held ? 'bg-surface-2 font-medium' : 'border border-dashed border-border text-muted')}>
                      {i.startsAt} {i.title || KIND[i.kind].label}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
          <DataTable columns={cols} rows={items} paging="local" rowKey={(i) => i.key} onRowClick={open} emptyText="Tháng này không có cuộc họp" />
        </>
      )}
      <Dialog open={showSeries} onOpenChange={setShowSeries}>
        {data && (
          <DialogContent title="Lịch họp định kỳ" size="lg" footer={data.canWrite && <Button variant="primary" onClick={() => setEditing('new')}><Plus />Thêm cuộc họp định kỳ</Button>}>
            <DataTable columns={seriesCols} rows={data.series} rowKey={(s) => s.id} emptyText="Chưa có cuộc họp định kỳ" />
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && data && <SeriesForm series={editing === 'new' ? null : editing} seats={data.seats} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function SeriesForm({ series, seats, onDone }: { series: Series | null; seats: Option[]; onDone: () => void }) {
  const [f, setF] = useState({
    kind: series?.kind ?? 'OTHER', title: series?.title ?? '', cadence: series?.cadence ?? 'WEEKLY', weekday: String(series?.weekday ?? 1), startsAt: series?.startsAt ?? '08:30',
    durationMin: String(series?.durationMin ?? 60), chairSeat: series?.chairSeat ?? '', attendees: series?.attendees ?? '', agenda: series?.agenda ?? '', active: series?.active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const ok = f.title.trim().length >= 2 && /^\d{2}:\d{2}$/.test(f.startsAt) && Number(f.durationMin) >= 5;
  async function save() {
    setBusy(true);
    try {
      const body = { ...f, weekday: Number(f.weekday), durationMin: Number(f.durationMin), chairSeat: f.chairSeat || null };
      await api(series ? `/api/ops-meetings/series/${series.id}` : '/api/ops-meetings/series', { method: series ? 'PATCH' : 'POST', body });
      toast.success('Đã lưu lịch họp');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={series ? series.title : 'Cuộc họp định kỳ mới'} footer={<Button variant="primary" disabled={!ok || busy} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tên cuộc họp" htmlFor="s-title"><Input id="s-title" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Loại họp" htmlFor="s-kind"><Select id="s-kind" value={f.kind} options={KIND_OPTIONS} onChange={(v) => set({ kind: v as MeetingKind })} /></Field>
          <Field label="Chủ trì" htmlFor="s-chair"><Select id="s-chair" value={f.chairSeat} options={seats} onChange={(v) => set({ chairSeat: v })} /></Field>
          <Field label="Lặp lại" htmlFor="s-cad"><Select id="s-cad" value={f.cadence} options={CADENCE_OPTIONS} onChange={(v) => set({ cadence: v })} /></Field>
          <Field label="Thứ" htmlFor="s-wd"><Select id="s-wd" value={f.weekday} options={WEEKDAY_OPTIONS} onChange={(v) => set({ weekday: v })} /></Field>
          <Field label="Giờ bắt đầu" htmlFor="s-time"><Input id="s-time" type="time" value={f.startsAt} onChange={(e) => set({ startsAt: e.target.value })} /></Field>
          <Field label="Thời lượng (phút)" htmlFor="s-dur"><Input id="s-dur" type="number" min={5} value={f.durationMin} onChange={(e) => set({ durationMin: e.target.value })} /></Field>
        </div>
        <Field label="Thành phần" htmlFor="s-att"><Input id="s-att" value={f.attendees} onChange={(e) => set({ attendees: e.target.value })} /></Field>
        <Field label="Chương trình" htmlFor="s-agenda"><Textarea id="s-agenda" rows={4} value={f.agenda} onChange={(e) => set({ agenda: e.target.value })} /></Field>
        {series && <Field label="Trạng thái" htmlFor="s-active"><Select id="s-active" value={f.active ? '1' : '0'} options={[{ value: '1', label: 'Đang dùng' }, { value: '0', label: 'Tạm dừng' }]} onChange={(v) => set({ active: v === '1' })} /></Field>}
      </div>
    </DialogContent>
  );
}
