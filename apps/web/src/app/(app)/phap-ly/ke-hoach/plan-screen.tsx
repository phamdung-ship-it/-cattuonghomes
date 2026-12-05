'use client';

import { api, Badge, Button, Card, Checkbox, cn, confirm, DatePicker, Dialog, DialogContent, Field, fold, Input, PageHeader, Sheet, Skeleton, StatCard, Tabs, toast, useData } from '@home/ui';
import { CalendarCheck, CalendarDays, ChevronLeft, ChevronRight, Clock, Lock, Plus, RefreshCw, Search, TriangleAlert, CircleCheck } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { anyLate, byMonth, bySection, calendarEvents, dm, isLate, lateText, leadBlanks, monthCells, planStats, sheetTitle, shiftMonth, shortTitle, slipped, STEP_STATUS, weekday, type CalEvent, type Plan, type Step } from '@/lib/legal-plan';
import { useProject, vnDate } from '@/lib/schedule';
import { DecideDialog, StepForm, StepSheet } from '../step-sheet';
import { ScreenTabs } from '@/components/screen-tabs';

type Filter = 'done' | 'active' | 'late' | 'last' | 'todo' | null;
type View = 'phase' | 'month' | 'flow';
const VIEWS: { value: View; label: string }[] = [{ value: 'phase', label: 'Theo giai đoạn' }, { value: 'month', label: 'Theo tháng' }, { value: 'flow', label: 'Trình tự' }];

/** Opens a step in the drawer through the address, so a link to `?buoc=` lands on it. */
export function useStepParam() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('buoc', id); else next.delete('buoc');
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  return [params.get('buoc'), open] as const;
}

/** SCR-T5-23 «Kế hoạch pháp lý»: the month calendar of due dates beside the steps, by stage, by month or in sequence. */
export function PlanScreen() {
  const project = useProject();
  const base = project.code ? `/api/projects/${project.code}/legal-plan` : null;
  const { data, reload } = useData<Plan>(base);
  const [step, open] = useStepParam();
  const [mode, setMode] = useState<'PLAN' | 'ACTUAL' | 'BASELINE' | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader title="Kế hoạch pháp lý" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={data && (
        <>
          {data.canEdit && <Button size="sm" onClick={() => setAdding(true)}><Plus />Thêm công việc</Button>}
          {data.canEdit && <Button size="sm" onClick={() => setMode('ACTUAL')}><RefreshCw />Cập nhật theo thực tế</Button>}
          {data.canEdit && <Button size="sm" onClick={() => setMode('PLAN')}><CalendarDays />Lập kế hoạch</Button>}
          {data.canApprove && <Button size="sm" variant="primary" onClick={() => setMode('BASELINE')}><Lock />Chốt kế hoạch gốc</Button>}
        </>
      )} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-[32rem]" /> : !data.steps.length ? (
        <Card className="p-6 text-sm text-muted">Dự án chưa có bước pháp lý.{data.canEdit && <Button className="ml-3" size="sm" onClick={() => setAdding(true)}><Plus />Thêm công việc</Button>}</Card>
      ) : <Board plan={data} onOpen={open} base={base!} onChanged={reload} />}
      {base && <StepSheet project={project.code!} stepId={step} onClose={() => open(null)} onOpen={open} onChanged={reload} />}
      {base && <ScheduleDialog base={base} mode={mode} today={data?.today ?? ''} onClose={() => setMode(null)} onDone={() => { setMode(null); reload(); }} />}
      <Sheet open={adding} onOpenChange={setAdding}>{adding && base && <StepForm base={base} step={null} steps={data?.steps} onDone={() => { setAdding(false); reload(); }} />}</Sheet>
    </>
  );
}

function Board({ plan, base, onOpen, onChanged }: { plan: Plan; base: string; onOpen: (id: string) => void; onChanged: () => void }) {
  const [filter, setFilter] = useState<Filter>(null);
  const [view, setView] = useState<View>('phase');
  const [skipped, setSkipped] = useState(false);
  const [q, setQ] = useState('');
  const K = planStats(plan.steps);
  const steps = useMemo(() => { const t = fold(q.trim()); return t ? plan.steps.filter((s) => fold(`${s.seq ?? ''} ${s.name} ${s.section ?? ''} ${s.agency}`).includes(t)) : plan.steps; }, [plan.steps, q]);
  const pick = (f: Exclude<Filter, null>) => () => setFilter((x) => (x === f ? null : f));
  return (
    <div className="grid gap-5 xl:grid-cols-[22rem_minmax(0,1fr)]">
      <aside className="flex flex-col gap-4"><Calendar plan={plan} onOpen={onOpen} /></aside>
      <section className="flex min-w-0 flex-col gap-4">
        <div className="grid grid-cols-2 gap-3 2xl:grid-cols-4">
          <StatCard label="Hoàn thành" value={`${K.done.length}/${K.total}`} hint={`${K.pct}% công việc`} icon={CircleCheck} tone="success" onClick={pick('done')} active={filter === 'done'} />
          <StatCard label="Đang làm" value={String(K.active.length)} hint={K.active[0]?.name ?? '—'} icon={Clock} tone="info" onClick={pick('active')} active={filter === 'active'} />
          <StatCard label="Quá hạn" value={String(K.late.length)} hint={K.late.length ? 'việc quá hạn hoặc còn hồ sơ quá hạn' : 'không có việc quá hạn'} icon={TriangleAlert} tone={K.late.length ? 'danger' : 'success'} onClick={pick('late')} active={filter === 'late'} />
          <StatCard label="Dự kiến xong" value={K.finish ? vnDate(K.finish) : '—'} hint="công việc cuối cùng" icon={CalendarCheck} tone="info" onClick={pick('last')} active={filter === 'last'} />
        </div>
        <PendingExtensions plan={plan} base={base} onOpen={onOpen} onChanged={onChanged} />
        <div className="flex flex-wrap items-center gap-3">
          <Tabs tabs={VIEWS} value={view} onChange={(v) => { setView(v); setFilter(null); }} />
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Lọc theo trạng thái">
            {([['done', 'Hoàn thành'], ['active', 'Đang làm'], ['late', 'Quá hạn'], ['todo', 'Chưa làm']] as const).map(([k, label]) => (
              <Button key={k} size="sm" variant={filter === k ? 'primary' : 'secondary'} aria-pressed={filter === k} onClick={pick(k)}>{label}</Button>
            ))}
          </div>
          <div className="relative ml-auto w-64"><Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-faint" /><Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm công việc, cơ quan…" aria-label="Tìm công việc" /></div>
          <Checkbox checked={skipped} onChange={setSkipped}>Hiện việc không thực hiện</Checkbox>
        </div>
        <List steps={steps} K={K} filter={filter} view={view} skipped={skipped} today={plan.today} onOpen={onOpen} onClear={() => setFilter(null)} />
      </section>
    </div>
  );
}

function PendingExtensions({ plan, base, onOpen, onChanged }: { plan: Plan; base: string; onOpen: (id: string) => void; onChanged: () => void }) {
  const [decide, setDecide] = useState<Plan['extensions'][number] | null>(null);
  const L = plan.extensions.filter((e) => e.status === 'PENDING');
  if (!L.length) return null;
  return (
    <Card className="border-warning/40 bg-warning-soft p-4 text-sm">
      <b className="text-warning">{L.length} đề xuất gia hạn {plan.canApprove ? 'chờ bạn duyệt' : 'đang chờ người duyệt'}</b>
      <ul className="mt-2 flex flex-col gap-1.5">
        {L.map((e) => (
          <li key={e.id} className="flex flex-wrap items-center gap-2">
            <button type="button" className="text-left font-medium text-navy hover:underline" onClick={() => onOpen(e.stepId)}>{e.item ?? `Cả công việc: ${e.step}`}</button>
            <span className="text-text-2">{e.item ? `${e.step} · ` : ''}{vnDate(e.oldDue)} → <b>{vnDate(e.newDue)}</b>{e.requester ? ` · ${e.requester}` : ''}</span>
            {e.canDecide && <Button size="sm" variant="primary" onClick={() => setDecide(e)}>Duyệt / từ chối</Button>}
          </li>
        ))}
      </ul>
      <DecideDialog e={decide} base={base} onClose={() => setDecide(null)} onDone={() => { setDecide(null); onChanged(); }} />
    </Card>
  );
}

const MARK = { done: 'bg-success', na: 'bg-surface-2', bad: 'bg-danger', act: 'bg-info', wait: 'bg-border-strong' } as const;
const markOf = (s: Step) => (s.status === 'DONE' ? 'done' : s.status === 'SKIPPED' ? 'na' : anyLate(s) ? 'bad' : s.status === 'PREPARING' || s.status === 'FILED' ? 'act' : 'wait');

function StepRow({ s, onOpen }: { s: Step; onOpen: (id: string) => void }) {
  const range = s.planStart || s.planEnd ? `${vnDate(s.planStart)} → ${vnDate(s.planEnd)}` : 'chưa có ngày';
  return (
    <button type="button" onClick={() => onOpen(s.id)} className="flex w-full items-center gap-3 border-b border-border px-4 py-2.5 text-left last:border-0 hover:bg-surface-2">
      <span className={cn('size-2.5 shrink-0 rounded-full', MARK[markOf(s)])} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-navy">{s.seq ? `${s.seq}. ` : ''}{s.name}</span>
        <span className="block truncate text-xs text-muted">{range}{s.reqN ? ` · hồ sơ ${s.reqOk}/${s.reqN}` : ''}{s.owner ? ` · ${s.owner}` : ''}{s.note && s.open ? ` · ${s.note}` : ''}</span>
      </span>
      <span className="flex shrink-0 flex-wrap justify-end gap-1">
        {s.ext?.status === 'PENDING' ? <Badge tone="warning">Chờ duyệt gia hạn → {dm(s.ext.newDue)}</Badge> : s.extWait > 0 ? <Badge tone="warning">{s.extWait} đề xuất chờ duyệt</Badge> : s.ext?.status === 'APPROVED' ? <Badge tone="success">Đã gia hạn đến {vnDate(s.ext.newDue)}</Badge> : null}
        {isLate(s) ? <Badge tone="danger">{lateText(s)}</Badge> : s.open && s.overdueN > 0 ? <Badge tone="danger">{s.overdueN} hồ sơ quá hạn</Badge> : slipped(s) ? <Badge tone="warning">{lateText(s)}</Badge> : <Badge tone={STEP_STATUS[s.status].tone}>{STEP_STATUS[s.status].label}</Badge>}
      </span>
    </button>
  );
}

function Group({ title, sub, late, children, right }: { title: string; sub?: string; late?: boolean; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Card className={cn('overflow-hidden', late && 'border-danger/40')}>
      <div className="flex items-center gap-3 border-b border-border px-4 py-2.5">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-navy">{title}</h3>
        {sub && <span className="text-xs text-muted">{sub}</span>}{right}
      </div>
      {children}
    </Card>
  );
}

function List({ steps, K, filter, view, skipped, today, onOpen, onClear }: { steps: Step[]; K: ReturnType<typeof planStats>; filter: Filter; view: View; skipped: boolean; today: string; onOpen: (id: string) => void; onClear: () => void }) {
  const ids = new Set(steps.map((s) => s.id));
  const groups = bySection(steps, skipped);
  // One tab per stage, like a sheet of their Excel plan, so a stage is read without scrolling past the others.
  const sheets = [...new Set(groups.map((g) => g.sheet ?? ''))].map((sheet) => {
    const G = groups.filter((g) => (g.sheet ?? '') === sheet);
    return { sheet, total: G.reduce((n, g) => n + g.total, 0), late: G.reduce((n, g) => n + g.late, 0), busy: G.some((g) => g.late || g.active) };
  });
  const [picked, setPicked] = useState<string | null>(null);
  const sheet = sheets.find((x) => x.sheet === picked)?.sheet ?? (sheets.find((x) => x.busy) ?? sheets[0])?.sheet ?? '';
  if (filter) {
    const map = { done: ['Hoàn thành', K.done], active: ['Đang làm', K.active], late: ['Quá hạn', K.late], last: [`Dự kiến xong ${vnDate(K.finish)} — công việc cuối cùng`, K.last], todo: ['Chưa làm', K.todo] } as const;
    const [title, L0] = map[filter];
    const L = L0.filter((s) => ids.has(s.id)).sort((a, b) => (filter === 'done' ? (b.actualEnd || b.planEnd || '').localeCompare(a.actualEnd || a.planEnd || '') : (a.planEnd || '9').localeCompare(b.planEnd || '9')));
    return (
      <Group title={title} sub={`${L.length} việc`} late={filter === 'late'} right={<Button size="sm" variant="ghost" onClick={onClear}>Bỏ lọc</Button>}>
        {L.length ? L.map((s) => <StepRow key={s.id} s={s} onOpen={onOpen} />) : <p className="px-4 py-3 text-sm text-muted">Không có việc nào.</p>}
      </Group>
    );
  }
  if (view === 'month') {
    const G = byMonth(steps, skipped, today);
    if (!G.length) return <Card className="p-4 text-sm text-muted">Tất cả công việc đã hoàn thành.</Card>;
    return <>{G.map((g) => <Group key={g.label} title={g.label} sub={`${g.steps.length} việc`} late={g.late}>{g.steps.map((s) => <StepRow key={s.id} s={s} onOpen={onOpen} />)}</Group>)}</>;
  }
  if (view === 'flow') return <Flow steps={steps.filter((s) => skipped || s.status !== 'SKIPPED')} onOpen={onOpen} />;
  return (
    <>
      {sheets.length > 1 && <Tabs tabs={sheets.map((x) => ({ value: x.sheet, label: x.late ? `${sheetTitle(x.sheet || null)} · ${x.late} quá hạn` : sheetTitle(x.sheet || null), count: x.total }))} value={sheet} onChange={setPicked} />}
      {sheets.length === 1 && <h2 className="mt-2 text-base font-semibold text-navy">{sheetTitle(sheet || null)}</h2>}
      {groups.filter((g) => (g.sheet ?? '') === sheet).map((g) => {
        return (
          <div key={g.key} className="flex flex-col gap-2">
            <details className={cn('overflow-hidden rounded-lg border bg-card shadow-card', g.late ? 'border-danger/40' : 'border-border')} open={!g.allDone}>
              <summary className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-2.5">
                <b className="min-w-0 flex-1 truncate text-sm text-navy">{g.section}</b>
                {g.late > 0 && <Badge tone="danger">{g.late} quá hạn</Badge>}
                {g.active > 0 && <Badge tone="info">{g.active} đang làm</Badge>}
                {g.allDone && <Badge tone="success">Hoàn thành</Badge>}
                <span className="flex w-full items-center gap-3 text-xs text-muted">
                  <span className="h-1.5 w-40 overflow-hidden rounded-full bg-surface-2"><span className="block h-full bg-success" style={{ width: `${g.pct}%` }} /></span>
                  <b className="text-foreground">{g.done}/{g.total}</b> việc xong{g.from || g.to ? ` · ${vnDate(g.from)} → ${vnDate(g.to)}` : ''}
                </span>
              </summary>
              <div className="border-t border-border">{g.steps.map((s) => <StepRow key={s.id} s={s} onOpen={onOpen} />)}</div>
            </details>
          </div>
        );
      })}
    </>
  );
}

/** «Trình tự»: steps laid out by how many steps must finish before them, so the chain reads left to right. */
function Flow({ steps, onOpen }: { steps: Step[]; onOpen: (id: string) => void }) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const level = new Map<string, number>();
  const depth = (s: Step, seen = new Set<string>()): number => {
    if (level.has(s.id)) return level.get(s.id)!;
    if (seen.has(s.id)) return 0;
    seen.add(s.id);
    const v = s.deps.map((d) => byId.get(d)).filter(Boolean).reduce((m, p) => Math.max(m, depth(p!, seen) + 1), 0);
    level.set(s.id, v);
    return v;
  };
  steps.forEach((s) => depth(s));
  const cols = [...new Set(level.values())].sort((a, b) => a - b).map((l) => steps.filter((s) => level.get(s.id) === l));
  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {cols.map((L, i) => (
        <div key={i} className="flex w-72 shrink-0 flex-col gap-2">
          <h3 className="text-xs font-semibold uppercase text-muted">{i === 0 ? 'Làm được ngay' : `Sau ${i} lớp việc`} · {L.length}</h3>
          {L.map((s) => (
            <button key={s.id} type="button" onClick={() => onOpen(s.id)} className={cn('rounded-lg border bg-card p-3 text-left shadow-card hover:bg-surface-2', anyLate(s) ? 'border-danger/40' : 'border-border')}>
              <span className="flex items-center gap-2"><span className={cn('size-2 shrink-0 rounded-full', MARK[markOf(s)])} /><span className="line-clamp-2 text-sm font-medium text-navy">{s.seq ? `${s.seq}. ` : ''}{s.name}</span></span>
              <span className="mt-1 block text-xs text-muted">{vnDate(s.planStart)} → {vnDate(s.planEnd)}</span>
              {s.deps.length > 0 && <span className="mt-1 block truncate text-xs text-text-2">Sau: {s.deps.map((d) => byId.get(d)?.name).filter(Boolean).join('; ')}</span>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

const DOT: Record<CalEvent['k'], string> = { r: 'bg-danger', a: 'bg-warning', b: 'bg-info', n: 'bg-border-strong', g: 'bg-success' };
const CHIP: Record<CalEvent['k'], string> = { r: 'bg-danger-soft text-danger', a: 'bg-warning-soft text-warning', b: 'bg-info-soft text-info', n: 'bg-surface-2 text-muted', g: 'bg-success-soft text-success' };

/** «Lịch hạn pháp lý»: each step's result date and each paper's own due date on a month grid, then overdue and upcoming. */
function Calendar({ plan, onOpen }: { plan: Plan; onOpen: (id: string) => void }) {
  const today = plan.today;
  const [ym, setYm] = useState(today.slice(0, 7));
  const [pick, setPick] = useState<string | null>(null);
  const E = useMemo(() => calendarEvents(plan.steps, plan.items, today), [plan, today]);
  const cells = monthCells(E, ym, today);
  const overdue = E.filter((e) => e.k === 'r' && e.d < today);
  const soon = E.filter((e) => e.d >= today && e.k !== 'g').slice(0, 16);
  const chosen = pick?.startsWith(ym) ? cells.find((c) => c.day === pick) : null;
  const go = (n: number) => { setYm((x) => (n === 0 ? today.slice(0, 7) : shiftMonth(x, n))); setPick(null); };
  const row = (e: CalEvent & { again?: boolean }, i: number, noDate?: boolean) => (
    <li key={i}>
      <button type="button" onClick={() => onOpen(e.step)} className="flex w-full items-start gap-2 rounded-md px-1.5 py-1 text-left hover:bg-surface-2">
        {!noDate && <span className="w-10 shrink-0 text-xs tabular-nums text-muted">{dm(e.d)}</span>}
        <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', DOT[e.k])} />
        <span className="min-w-0"><span className="block truncate text-sm text-navy">{e.t}</span><span className="block truncate text-xs text-muted">{e.sub}</span></span>
      </button>
    </li>
  );
  return (
    <>
      <Card className="p-4">
        <div className="mb-3 flex items-center gap-1">
          <h3 className="flex-1 text-sm font-semibold text-navy">Tháng {+ym.slice(5)}/{ym.slice(0, 4)}</h3>
          <Button size="sm" variant="ghost" onClick={() => go(0)} disabled={ym === today.slice(0, 7) && !pick}>Hôm nay</Button>
          <Button size="icon" variant="ghost" aria-label="Tháng trước" onClick={() => go(-1)}><ChevronLeft /></Button>
          <Button size="icon" variant="ghost" aria-label="Tháng sau" onClick={() => go(1)}><ChevronRight /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center" role="grid" aria-label={`Lịch hạn tháng ${ym}`}>
          {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((x) => <div key={x} className="text-xs font-semibold text-muted">{x}</div>)}
          {Array.from({ length: leadBlanks(ym) }, (_, i) => <div key={`b${i}`} />)}
          {cells.map((c) => (
            <button key={c.day} type="button" title={c.list.map((e) => e.t).join('\n')} aria-pressed={c.day === pick} onClick={() => setPick((x) => (x === c.day ? null : c.day))}
              className={cn('flex min-h-14 flex-col items-stretch gap-0.5 rounded-md border p-0.5 text-left', c.day === today ? 'border-primary' : 'border-transparent', c.day === pick && 'bg-surface-2', c.list.length && 'hover:bg-surface-2')}>
              <span className="text-center text-xs font-semibold">{+c.day.slice(8)}</span>
              {c.list.slice(0, 2).map((e, i) => <span key={i} className={cn('truncate rounded px-0.5 text-xs', CHIP[e.k])}>{shortTitle(e.t)}</span>)}
              {c.list.length > 2 && <span className="text-center text-xs text-muted">+{c.list.length - 2}</span>}
            </button>
          ))}
        </div>
      </Card>
      <Card className="p-4">
        {chosen ? (
          <>
            <div className="mb-2 flex items-center"><h3 className="flex-1 text-sm font-semibold text-navy">{weekday(chosen.day)}, {vnDate(chosen.day)}</h3><Button size="sm" variant="ghost" onClick={() => setPick(null)}>Bỏ chọn</Button></div>
            {chosen.list.length ? <ul>{chosen.list.map((e, i) => row(e, i, true))}</ul> : <p className="text-sm text-muted">Không có hạn nào trong ngày.</p>}
          </>
        ) : (
          <>
            {overdue.length > 0 && <><h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-navy">Quá hạn <Badge tone="danger">{overdue.length}</Badge></h3><ul className="mb-4">{overdue.slice(-8).reverse().map((e, i) => row(e, i))}</ul></>}
            <h3 className="mb-1 text-sm font-semibold text-navy">Sắp tới</h3>
            {soon.length ? <ul>{soon.map((e, i) => row(e, i))}</ul> : <p className="text-sm text-muted">Không có gì sắp tới.</p>}
          </>
        )}
      </Card>
    </>
  );
}

const MODE = {
  PLAN: { title: 'Lập kế hoạch', ok: 'Lập kế hoạch' },
  ACTUAL: { title: 'Cập nhật theo thực tế', ok: 'Cập nhật' },
  BASELINE: { title: 'Chốt kế hoạch gốc', ok: 'Chốt kế hoạch gốc' },
};

function ScheduleDialog({ base, mode, today, onClose, onDone }: { base: string; mode: 'PLAN' | 'ACTUAL' | 'BASELINE' | null; today: string; onClose: () => void; onDone: () => void }) {
  const [start, setStart] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (mode === 'BASELINE' && !(await confirm('Kế hoạch hiện hành sẽ thành kế hoạch gốc để so chậm, sớm.', { confirmLabel: 'Chốt kế hoạch gốc' }))) return;
    setBusy(true);
    try { const r = await api<{ message: string }>(`${base}/schedule`, { method: 'POST', body: { mode, start: mode === 'PLAN' ? start || today : undefined } }); toast.success(r.message); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!mode} onOpenChange={(v) => !v && onClose()}>
      {mode && (
        <DialogContent title={MODE[mode].title} footer={<Button variant="primary" disabled={busy} onClick={run}>{MODE[mode].ok}</Button>}>
          {mode === 'PLAN' && <Field label="Bắt đầu các bước chưa làm từ ngày" htmlFor="plan-start"><DatePicker id="plan-start" value={start || today} onChange={setStart} /></Field>}
          {mode === 'ACTUAL' && <p className="text-sm text-text-2">Các bước chưa làm dời về từ hôm nay {vnDate(today)}; bước đang làm giữ ngày bắt đầu. Bước hoàn thành, không thực hiện và giữ cố định ngày không đổi.</p>}
          {mode === 'BASELINE' && <p className="text-sm text-text-2">Ngày bắt đầu và có kết quả hiện hành của mọi bước được lưu làm kế hoạch gốc.</p>}
        </DialogContent>
      )}
    </Dialog>
  );
}
