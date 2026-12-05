'use client';

import { api, cn, toast } from '@home/ui';
import { CalendarOff } from 'lucide-react';
import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { percent, TRACK_LABEL, vnDate, type PlanRow, type Track } from '@/lib/schedule';

const DAY = 86_400_000;
const time = (d: string) => Date.parse(`${d}T00:00:00Z`);
const shift = (d: string, n: number) => new Date(time(d) + n * DAY).toISOString().slice(0, 10);
/** Wide enough that a one-week task is still a visible bar on a multi-year plan. */
const PX_PER_DAY = 2.4;
const MIN_WIDTH = 720;

function months(from: number, to: number) {
  const out: { t: number; label: string }[] = [];
  const d = new Date(from);
  d.setUTCDate(1);
  while (d.getTime() <= to) {
    out.push({ t: d.getTime(), label: `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${String(d.getUTCFullYear()).slice(2)}` });
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  return out;
}

/** PM-05's Gantt: bars by planned dates, the done share filled in, the critical path and today marked. */
export function Gantt({ tasks, today, canEdit, onOpen, onChanged }: { tasks: PlanRow[]; today: string; canEdit: boolean; onOpen: (t: PlanRow) => void; onChanged: () => void }) {
  const rows = tasks.filter((t) => t.startsOn && t.endsOn);
  const undated = tasks.length - rows.length;
  if (!rows.length) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card px-6 py-14 text-center text-muted shadow-card">
        <CalendarOff className="size-6" />
        Chưa có công việc nào có ngày.
      </div>
    );
  }
  const from = Math.min(...rows.map((t) => time(t.startsOn!)), time(today)) - 7 * DAY;
  const to = Math.max(...rows.map((t) => time(t.endsOn!)), time(today)) + 14 * DAY;
  const width = Math.max(MIN_WIDTH, Math.round(((to - from) / DAY) * PX_PER_DAY));
  const x = (t: number) => ((t - from) / (to - from)) * width;
  const ticks = months(from, to);
  // Label every month on a short plan, every quarter on a long one, so labels never overlap.
  const every = ticks.length > 36 ? 6 : ticks.length > 12 ? 3 : 1;
  let lastTrack: Track | null = null;

  return (
    <div className="flex flex-col gap-3">
      <Legend undated={undated} />
      <div className="overflow-hidden rounded-lg border border-border bg-card shadow-card">
        <div className="flex">
          <div className="w-56 shrink-0 border-r border-border sm:w-72">
            <div className="flex h-9 items-center border-b border-border bg-table-head px-3 text-xs font-semibold uppercase tracking-wider text-table-head-foreground">Công việc</div>
            {rows.map((t) => {
              const head = t.track !== lastTrack ? (lastTrack = t.track) : null;
              return (
                <div key={t.id}>
                  {head && <div className="flex h-7 items-center bg-surface px-3 text-xs font-bold uppercase tracking-wider text-muted">{TRACK_LABEL[head]}</div>}
                  <div className={cn('flex h-8 items-center gap-2 truncate border-b border-border/60 px-3 text-sm', t.summary ? 'font-semibold text-navy' : 'text-text-2')} style={{ paddingLeft: `${0.75 + t.depth}rem` }} title={t.name}>
                    <span className="shrink-0 font-mono text-xs text-faint">{t.wbs}</span>
                    <span className="truncate">{t.name}</span>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="min-w-0 flex-1 overflow-x-auto">
            <div className="relative" style={{ width }}>
              <div className="relative h-9 border-b border-border bg-table-head">
                {ticks.map((m, i) => (
                  <span key={m.t} className="absolute top-0 h-full border-l border-table-head-foreground/15" style={{ left: x(m.t) }}>
                    {i % every === 0 && <span className="absolute left-1 top-2.5 whitespace-nowrap text-xs font-semibold tabular-nums text-table-head-foreground">{m.label}</span>}
                  </span>
                ))}
              </div>
              <GanttRows rows={rows} x={x} pxPerDay={width / ((to - from) / DAY)} canEdit={canEdit} onOpen={onOpen} onChanged={onChanged} />
              <div className="pointer-events-none absolute bottom-0 top-9 w-0.5 bg-primary" style={{ left: x(time(today)) }} title={`Hôm nay ${vnDate(today)}`} />
              {ticks.map((m) => <span key={m.t} className="pointer-events-none absolute bottom-0 top-9 border-l border-border/50" style={{ left: x(m.t) }} />)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const HEAD = 28;
const ROW = 32;

type Mode = 'move' | 'end' | 'link';
interface Drag { id: string; mode: Mode; x0: number; dx: number; px: number; py: number; far: boolean }

/** The house rule of MS Project: dragging a bar sets «bắt đầu không sớm hơn», dragging its end sets the length, dragging its dot to another bar makes it that bar's predecessor (FS). */
function GanttRows({ rows, x, pxPerDay, canEdit, onOpen, onChanged }: { rows: PlanRow[]; x: (t: number) => number; pxPerDay: number; canEdit: boolean; onOpen: (t: PlanRow) => void; onChanged: () => void }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  let lastTrack: Track | null = null;
  let y = 0;
  const mid = new Map<string, number>();
  const placed = rows.map((t) => {
    const head = t.track !== lastTrack ? (lastTrack = t.track) : null;
    if (head) y += HEAD;
    mid.set(t.id, y + ROW / 2);
    y += ROW;
    return { t, head };
  });
  const byId = new Map(rows.map((t) => [t.id, t]));
  const moved = (t: PlanRow) => (drag?.id === t.id && drag.mode !== 'link' ? Math.round(drag.dx / pxPerDay) : 0);
  const startX = (t: PlanRow) => x(time(t.startsOn!)) + (drag?.mode === 'move' ? moved(t) : 0) * pxPerDay;
  const endX = (t: PlanRow) => (t.milestone ? startX(t) : x(time(t.endsOn!) + DAY) + moved(t) * pxPerDay);
  const arrows = rows.flatMap((s) =>
    s.links.flatMap((k) => {
      const p = byId.get(k.id);
      if (!p) return [];
      const x1 = k.type === 'FS' || k.type === 'FF' ? endX(p) : startX(p);
      const x2 = k.type === 'FS' || k.type === 'SS' ? startX(s) : endX(s);
      const y1 = mid.get(p.id)!;
      const y2 = mid.get(s.id)!;
      const into = k.type === 'FS' || k.type === 'SS' ? 1 : -1;
      const bend = into > 0 ? Math.min(x1 + 8, x2 - 6) : Math.max(x1 + 8, x2 + 6);
      const critical = !!p.timing?.critical && !!s.timing?.critical;
      return [{ key: `${p.id}-${s.id}`, d: `M${x1} ${y1} H${bend} V${y2} H${x2}`, x2, y2, into, critical }];
    }),
  );

  const point = (e: ReactPointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { px: e.clientX - r.left, py: e.clientY - r.top };
  };
  function begin(e: ReactPointerEvent, t: PlanRow, mode: Mode) {
    if (busy || e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: t.id, mode, x0: e.clientX, dx: 0, far: false, ...point(e) });
  }
  const follow = (e: ReactPointerEvent) => drag && setDrag({ ...drag, dx: e.clientX - drag.x0, far: drag.far || Math.abs(e.clientX - drag.x0) > 4, ...point(e) });

  async function finish(e: ReactPointerEvent, t: PlanRow) {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    const n = Math.round(d.dx / pxPerDay);
    let body: Record<string, unknown> | null = null;
    let target = t;
    if (d.mode === 'link') {
      const id = (document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-row]') as HTMLElement | null)?.dataset.row;
      const to = id && id !== t.id ? byId.get(id) : undefined;
      if (!to || to.summary || to.links.some((k) => k.id === t.id)) return;
      target = to;
      body = { links: [...to.links.map(({ id, type, lag }) => ({ id, type, lag })), { id: t.id, type: 'FS', lag: 0 }] };
    } else if (!d.far) {
      return onOpen(t);
    } else if (n) {
      body = d.mode === 'move' ? { constraintOn: shift(t.startsOn!, n) } : { finishOn: shift(t.endsOn!, n) };
    }
    if (!body) return;
    setBusy(true);
    try {
      const r = await api<{ startsOn: string | null; held: boolean }>(`/api/schedule/tasks/${target.id}`, { method: 'PATCH', body });
      if (r.held && r.startsOn) toast.warning(`Việc trước chưa xong nên sớm nhất là ${vnDate(r.startsOn)}`);
      else toast.success(d.mode === 'link' ? `«${target.name}» chờ «${t.name}» xong` : 'Đã dời lịch');
      onChanged();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const handlers = (t: PlanRow, mode: Mode) => ({
    onPointerDown: (e: ReactPointerEvent) => begin(e, t, mode),
    onPointerMove: follow,
    onPointerUp: (e: ReactPointerEvent) => void finish(e, t),
    onPointerCancel: () => setDrag(null),
  });
  const draggedTo = (t: PlanRow) => {
    const n = moved(t);
    if (!n) return null;
    return drag!.mode === 'move' ? `${vnDate(shift(t.startsOn!, n))} → ${vnDate(shift(t.endsOn!, n))}` : `→ ${vnDate(shift(t.endsOn!, n))}`;
  };

  return (
    <div ref={box} className={cn('relative', busy && 'pointer-events-none opacity-70')}>
      {placed.map(({ t, head }) => {
        const start = startX(t);
        const end = endX(t);
        const critical = !!t.timing?.critical && t.state !== 'done';
        // An actual start pins the bar, as in MS Project; only its length can still change.
        const movable = canEdit && !t.summary && !t.actualStart;
        const stretchable = canEdit && !t.summary && !t.milestone;
        const tip = `${t.wbs} · ${t.name}\n${vnDate(t.startsOn)} → ${vnDate(t.endsOn)}${t.duration !== null && !t.milestone ? ` · ${t.duration} ngày làm việc` : ''}\nKế hoạch đến nay ${percent(t.plannedNow)} · thực tế ${percent(t.progress)}${critical ? '\nNằm trên đường găng' : ''}`;
        const label = draggedTo(t);
        return (
          <div key={t.id}>
            {head && <div className="h-7 bg-surface/60" />}
            <div data-row={t.id} className={cn('group relative h-8 border-b border-border/60', drag?.mode === 'link' && drag.id !== t.id && !t.summary && 'hover:bg-info-soft/60')}>
              {t.milestone ? (
                <span
                  title={tip}
                  {...(movable && handlers(t, 'move'))}
                  onClick={movable ? undefined : () => onOpen(t)}
                  className={cn('absolute top-1/2 z-10 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 touch-none rounded-xs ring-2 ring-card', critical ? 'bg-danger' : 'bg-violet', movable ? 'cursor-grab' : 'cursor-pointer')}
                  style={{ left: start }}
                />
              ) : t.summary ? (
                <span title={tip} onClick={() => onOpen(t)} className="absolute top-1/2 z-10 h-1.5 -translate-y-1/2 cursor-pointer rounded-xs bg-navy" style={{ left: start, width: Math.max(3, end - start) }} />
              ) : (
                <span
                  title={tip}
                  {...(movable && handlers(t, 'move'))}
                  onClick={movable ? undefined : () => onOpen(t)}
                  className={cn('absolute top-1/2 z-10 h-3.5 -translate-y-1/2 touch-none overflow-hidden rounded-sm bg-info-soft ring-1', critical ? 'ring-danger' : 'ring-info/50', movable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer', drag?.id === t.id && drag.mode !== 'link' && 'ring-2 ring-primary')}
                  style={{ left: start, width: Math.max(3, end - start) }}
                >
                  <span className={cn('block h-full', critical ? 'bg-danger' : 'bg-info')} style={{ width: `${t.progress}%` }} />
                </span>
              )}
              {stretchable && (
                <span aria-label="Kéo để đổi thời lượng" title="Kéo để đổi thời lượng" {...handlers(t, 'end')} className="absolute top-1/2 z-20 h-5 w-2 -translate-y-1/2 cursor-ew-resize touch-none" style={{ left: end - 4 }} />
              )}
              {canEdit && !t.summary && (
                <span
                  aria-label="Kéo sang việc khác để nối việc trước" title="Kéo sang việc khác để nối việc trước"
                  {...handlers(t, 'link')}
                  className="absolute top-1/2 z-20 size-2.5 -translate-y-1/2 cursor-crosshair touch-none rounded-full border border-card bg-navy opacity-0 group-hover:opacity-100"
                  style={{ left: end + 4 }}
                />
              )}
              {label && <span className="absolute -top-2 z-30 whitespace-nowrap rounded-sm bg-card px-1.5 text-xs font-semibold tabular-nums text-navy shadow-pop ring-1 ring-primary" style={{ left: start }}>{label}</span>}
            </div>
          </div>
        );
      })}
      <svg className="pointer-events-none absolute left-0 top-0" width="100%" height={y} aria-hidden>
        {arrows.map((a) => (
          <g key={a.key} className={a.critical ? 'text-danger' : 'text-faint'}>
            <path d={a.d} fill="none" stroke="currentColor" strokeWidth={1.25} />
            <path d={`M${a.x2} ${a.y2} l${-5 * a.into} -3.5 v7 z`} fill="currentColor" />
          </g>
        ))}
        {drag?.mode === 'link' && (() => {
          const from = byId.get(drag.id)!;
          return <path d={`M${endX(from) + 9} ${mid.get(from.id)} L${drag.px} ${drag.py}`} className="text-primary" stroke="currentColor" strokeWidth={1.5} strokeDasharray="4 3" fill="none" />;
        })()}
      </svg>
    </div>
  );
}

function Legend({ undated }: { undated: number }) {
  const item = 'flex items-center gap-1.5';
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-2">
      <span className={item}><span className="h-3 w-6 rounded-sm bg-info-soft ring-1 ring-info/50" />Kế hoạch</span>
      <span className={item}><span className="h-3 w-6 rounded-sm bg-info" />Đã làm</span>
      <span className={item}><span className="h-3 w-6 rounded-sm bg-info-soft ring-1 ring-danger" />Đường găng</span>
      <span className={item}><span className="h-1.5 w-6 rounded-xs bg-navy" />Dòng tổng hợp</span>
      <span className={item}><span className="size-2.5 rotate-45 rounded-xs bg-violet" />Mốc</span>
      <span className={item}><span className="h-px w-6 bg-faint" />Việc trước</span>
      <span className={item}><span className="h-3 w-0.5 bg-primary" />Hôm nay</span>
      {undated > 0 && <span className="ml-auto text-muted">{undated} công việc chưa có ngày không hiện ở đây</span>}
    </div>
  );
}
