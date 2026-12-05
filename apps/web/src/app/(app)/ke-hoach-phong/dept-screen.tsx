'use client';

import { api, Badge, Button, cn, confirm, Dialog, DialogContent, Field, PageHeader, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, useData } from '@home/ui';
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, FileText, Plus, Target, Trash2, UserPlus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { fiscalQuarterOf, fiscalYearOf, ITEM_STATE, quarterMonths, vnMonth, type DeptAction, type DeptPlan, type DeptRow } from '@/lib/workplan';
import { ItemDialog } from '../ke-hoach-thang/item-dialog';

const NONE = 'none';
const ALL = 'all';
type Filter = typeof ALL | '1' | '2' | '3' | '4' | 'monthly';
const initials = (name: string) => name.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();
const when = (q: number | null) => (q ? `Quý ${q} · ${quarterMonths(q)}` : 'Hằng tháng');
const yearLabel = (y: number) => `${y}–${y + 1}`;
const QUARTERS = [1, 2, 3, 4].map((q) => ({ value: String(q), label: when(q) }));

/**
 * Phụ lục L tầng 2 read the way the cascade goes: each department KPI, the actions that move it, and how far the work
 * handed down for each has got. Opens on the running quarter so a head sees what is on now, not the whole year.
 */
export function DeptScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const [year, setYear] = useState(Number(params.get('year') ?? fiscalYearOf(today)));
  const { data: rows } = useData<DeptRow[]>(`/api/dept-plans/${year}`);
  const [dept, setDept] = useState<string | null>(params.get('dept'));
  useEffect(() => {
    if (rows && !dept) setDept(rows.find((r) => r.own)?.code ?? rows[0]?.code ?? null);
  }, [rows, dept]);
  const { data: plan, reload } = useData<DeptPlan>(dept ? `/api/dept-plans/${dept}/${year}` : null);
  const running = year === fiscalYearOf(today) ? String(fiscalQuarterOf(today)) as Filter : ALL;
  const [filter, setFilter] = useState<Filter>(running);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null | false>(false);
  const [info, setInfo] = useState(false);
  const current = plan?.actions.find((a) => a.id === open) ?? null;

  const go = (d: string | null, y: number) => router.replace(`/ke-hoach-phong?dept=${d ?? ''}&year=${y}`);
  const shown = (plan?.actions ?? []).filter((a) => filter === ALL || (filter === 'monthly' ? a.quarter === null : a.quarter === Number(filter) || a.quarter === null));
  const groups = plan ? [
    ...plan.kpis.map((k) => ({ key: k.id, kpi: k as DeptPlan['kpis'][number] | null, actions: shown.filter((a) => a.kpiId === k.id) })),
    { key: NONE, kpi: null, actions: shown.filter((a) => !a.kpiId || !plan.kpis.some((k) => k.id === a.kpiId)) },
  ] : [];

  return (
    <>
      <PageHeader
        title={plan ? `Kế hoạch năm ${yearLabel(year)} · ${plan.department.name}` : 'Kế hoạch năm của phòng'}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {rows && <div className="w-56"><Select id="dept" value={dept ?? undefined} options={rows.map((r) => ({ value: r.code, label: r.name }))} onChange={(v) => { setDept(v); go(v, year); }} /></div>}
            <div className="flex items-center gap-1">
              <Button size="sm" aria-label="Năm trước" onClick={() => { setYear(year - 1); go(dept, year - 1); }}><ChevronLeft /></Button>
              <span className="min-w-24 text-center font-semibold text-navy">{yearLabel(year)}</span>
              <Button size="sm" aria-label="Năm sau" onClick={() => { setYear(year + 1); go(dept, year + 1); }}><ChevronRight /></Button>
            </div>
          </div>
        )}
      />
      {!plan ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Tabs<Filter>
              value={filter}
              onChange={setFilter}
              tabs={[
                { value: ALL, label: 'Cả năm' },
                ...(['1', '2', '3', '4'] as const).map((q) => ({ value: q, label: `Quý ${q} · ${quarterMonths(Number(q), year)}${q === running ? ' (đang chạy)' : ''}` })),
                { value: 'monthly', label: 'Hằng tháng' },
              ]}
            />
            <div className="flex gap-2 sm:ml-auto">
              <Button size="sm" onClick={() => setInfo(true)}><FileText />Sứ mệnh, đầu ra</Button>
              {plan.canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(null)}><Plus />Thêm hành động</Button>}
            </div>
          </div>
          {plan.actions.length === 0 && (
            <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted">Phòng chưa có kế hoạch năm {yearLabel(year)}.{plan.canEdit ? ' Bấm «Thêm hành động» để bắt đầu.' : ''}</p>
          )}
          <div className="flex flex-col gap-4">
            {groups.filter((g) => g.kpi || g.actions.length).map((g) => (
              <section key={g.key} className="overflow-hidden rounded-lg border border-border bg-card">
                <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-foreground/[0.03] px-4 py-2.5">
                  <Target className="size-4 shrink-0 text-muted" />
                  <h2 className="font-semibold text-foreground">{g.kpi ? g.kpi.name : 'Chưa gắn mục tiêu'}</h2>
                  {g.kpi && <span className="text-sm text-muted">Chỉ tiêu {g.kpi.target}</span>}
                  <span className="text-sm text-muted sm:ml-auto">{g.actions.length ? `${g.actions.filter((a) => a.done).length}/${g.actions.length} hành động xong` : 'Chưa có hành động'}</span>
                  {plan.canEdit && g.kpi && <Button size="sm" onClick={() => setAdding(g.key)}><Plus />Thêm</Button>}
                </header>
                {g.actions.length > 0 && (
                  <ul className="divide-y divide-border">
                    {g.actions.map((a) => <ActionRow key={a.id} a={a} onOpen={() => setOpen(a.id)} />)}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </>
      )}
      <Sheet open={!!current} onOpenChange={(v) => !v && setOpen(null)}>
        {current && plan && <ActionSheet key={current.id} a={current} plan={plan} onChanged={reload} onClose={() => setOpen(null)} />}
      </Sheet>
      <Dialog open={adding !== false} onOpenChange={(v) => !v && setAdding(false)}>
        {adding !== false && plan && <AddAction plan={plan} kpiId={adding} quarter={filter === ALL || filter === 'monthly' ? null : Number(filter)} onDone={() => { setAdding(false); reload(); }} />}
      </Dialog>
      <Dialog open={info} onOpenChange={setInfo}>
        {info && plan && <InfoDialog plan={plan} onDone={() => { setInfo(false); reload(); }} />}
      </Dialog>
    </>
  );
}

/** One action as a row: when, the people working on it, how far the work handed down has got. */
function ActionRow({ a, onOpen }: { a: DeptAction; onOpen: () => void }) {
  const pct = a.items ? Math.round((a.itemsDone / a.items) * 100) : 0;
  return (
    <li>
      <button type="button" onClick={onOpen} className="grid w-full grid-cols-1 items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left hover:bg-foreground/[0.03] md:grid-cols-[1fr_6.5rem_7rem_9rem_1rem]">
        <span className={cn('flex items-start gap-2 text-sm text-foreground', a.done && 'text-muted line-through')}>
          {a.done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-muted" /> : <Circle className="mt-0.5 size-4 shrink-0 text-faint" />}
          {a.title}
        </span>
        <span className="text-sm text-muted">{when(a.quarter)}</span>
        <span className="flex -space-x-1.5">
          {a.people.length ? a.people.slice(0, 4).map((p) => <span key={p} title={p} className="grid size-7 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground ring-2 ring-card">{initials(p)}</span>) : <span className="text-xs text-faint">Chưa giao</span>}
        </span>
        <span className="flex items-center gap-2">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2"><span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} /></span>
          <span className="w-10 text-right text-xs text-muted">{a.items ? `${a.itemsDone}/${a.items}` : '—'}</span>
        </span>
        <ChevronRight className="hidden size-4 text-faint md:block" />
      </button>
    </li>
  );
}

/** A new action: what, when, which KPI it moves. */
function AddAction({ plan, kpiId, quarter, onDone }: { plan: DeptPlan; kpiId: string | null; quarter: number | null; onDone: () => void }) {
  const [f, setF] = useState({ title: '', quarter: quarter ? String(quarter) : NONE, kpiId: kpiId ?? NONE });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/dept-plans/${plan.department.code}/${plan.year}/actions`, { method: 'POST', body: { title: f.title.trim(), quarter: f.quarter === NONE ? null : Number(f.quarter), kpiId: f.kpiId === NONE ? null : f.kpiId } });
      toast.success('Đã thêm hành động');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Thêm hành động" footer={<Button variant="primary" disabled={busy || f.title.trim().length < 2} onClick={save}>Thêm</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Hành động" htmlFor="t"><Textarea id="t" rows={3} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ví dụ: Quyết toán 100% hợp đồng dự án CTS" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Thời gian" htmlFor="q"><Select id="q" value={f.quarter} onChange={(v) => setF({ ...f, quarter: v })} options={[...QUARTERS, { value: NONE, label: 'Hằng tháng' }]} /></Field>
          <Field label="Thuộc mục tiêu (KPI phòng)" htmlFor="k"><Select id="k" value={f.kpiId} onChange={(v) => setF({ ...f, kpiId: v })} options={[{ value: NONE, label: 'Chưa gắn mục tiêu' }, ...plan.kpis.map((k) => ({ value: k.id, label: k.name }))]} /></Field>
        </div>
      </div>
    </DialogContent>
  );
}

/** One action: what it is and which KPI it moves, the work handed down to carry it out, and handing more down. */
function ActionSheet({ a, plan, onChanged, onClose }: { a: DeptAction; plan: DeptPlan; onChanged: () => void; onClose: () => void }) {
  const [f, setF] = useState({ title: a.title, quarter: a.quarter === null ? NONE : String(a.quarter), kpiId: a.kpiId ?? NONE });
  const [assign, setAssign] = useState(false);
  const month = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
  const { data: team } = useData<{ rows: { userId: string; name: string; seat: string }[] }>(plan.canEdit ? `/api/work-plans/team?month=${month}` : null);
  const dirty = f.title !== a.title || f.quarter !== (a.quarter === null ? NONE : String(a.quarter)) || f.kpiId !== (a.kpiId ?? NONE);

  async function run(path: string, method: 'POST' | 'PUT' | 'DELETE', body: object, ok: string) {
    try {
      await api(path, { method, body });
      toast.success(ok);
      onChanged();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }
  const save = () => run(`/api/dept-plans/actions/${a.id}`, 'PUT', { title: f.title, quarter: f.quarter === NONE ? null : Number(f.quarter), kpiId: f.kpiId === NONE ? null : f.kpiId }, 'Đã lưu hành động');
  // Work of this action can only be handed into a month of its own quarter (or any month for a monthly action).
  const fits = fiscalYearOf(month) === plan.year && (a.quarter === null || fiscalQuarterOf(month) === a.quarter);

  return (
    <SheetContent title={`${when(a.quarter)} · ${plan.department.name}`} size="lg">
      <div className="flex flex-col gap-5">
        {plan.canEdit ? (
          <section className="flex flex-col gap-3">
            <Field label="Hành động" htmlFor="title"><Textarea id="title" rows={3} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Thời gian" htmlFor="q"><Select id="q" value={f.quarter} onChange={(v) => setF({ ...f, quarter: v })} options={[...QUARTERS, { value: NONE, label: 'Hằng tháng' }]} /></Field>
              <Field label="Thuộc KPI phòng" htmlFor="kpi"><Select id="kpi" value={f.kpiId} onChange={(v) => setF({ ...f, kpiId: v })} options={[{ value: NONE, label: 'Chưa gắn KPI' }, ...plan.kpis.map((k) => ({ value: k.id, label: k.name }))]} /></Field>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              {a.items === 0 && <Button onClick={async () => { if (await confirm('Xoá hành động này?', { danger: true }) && await run(`/api/dept-plans/actions/${a.id}`, 'DELETE', {}, 'Đã xoá')) onClose(); }}><Trash2 />Xoá</Button>}
              <Button onClick={() => run(`/api/dept-plans/actions/${a.id}/done`, 'POST', { done: !a.done }, a.done ? 'Đã mở lại' : 'Đã đánh dấu xong')}>{a.done ? <Circle /> : <CheckCircle2 />}{a.done ? 'Mở lại' : 'Đánh dấu xong'}</Button>
              <Button variant="primary" disabled={!dirty || f.title.trim().length < 2} onClick={save}>Lưu</Button>
            </div>
          </section>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-muted">Hành động</dt><dd>{a.title}</dd>
            <dt className="text-muted">Thuộc KPI</dt><dd>{plan.kpis.find((k) => k.id === a.kpiId)?.name ?? 'Chưa gắn KPI'}</dd>
          </dl>
        )}

        <section className="border-t border-border pt-4">
          <div className="mb-2 flex items-center gap-2">
            <h3 className="text-sm font-semibold text-navy">Việc đã giao xuống</h3>
            <span className="text-xs text-muted">{a.itemsDone}/{a.items} xong</span>
            {plan.canEdit && !a.done && fits && <Button size="sm" className="ml-auto" disabled={!team?.rows.length} onClick={() => setAssign(true)}><UserPlus />Giao việc tháng {vnMonth(month)}</Button>}
          </div>
          {a.work.length === 0 ? <p className="text-sm text-faint">Chưa giao cho ai</p> : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {a.work.map((w) => (
                <li key={w.id} className="flex flex-wrap items-center gap-2 rounded-md bg-surface-2 px-3 py-2">
                  <span className="min-w-0 flex-1">{w.title}</span>
                  <span className="text-xs text-muted">{w.owner} · T{Number(w.month.slice(5))}</span>
                  <Badge tone={ITEM_STATE[w.state].tone}>{ITEM_STATE[w.state].label}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      <Dialog open={assign} onOpenChange={setAssign}>
        {assign && team && (
          <ItemDialog
            month={month}
            goals={[]}
            team={team.rows.map((r) => ({ value: r.userId, label: `${r.name} · ${r.seat}` }))}
            draft={{ title: a.title.slice(0, 300), result: '', dueOn: `${month}-${String(Math.min(28, new Date().getDate() + 7)).padStart(2, '0')}`, week: null, goal: null, collaboratorIds: [], actionId: a.id }}
            onDone={() => { setAssign(false); onChanged(); }}
          />
        )}
      </Dialog>
    </SheetContent>
  );
}

function InfoDialog({ plan, onDone }: { plan: DeptPlan; onDone: () => void }) {
  const [f, setF] = useState({ mission: plan.mission, resources: plan.resources, coordination: plan.coordination, risks: plan.risks, outputs: plan.outputs, targets: plan.targets.join('\n') });
  const [busy, setBusy] = useState(false);
  const fields: [keyof typeof f, string][] = [['mission', 'Sứ mệnh năm'], ['targets', 'Chỉ tiêu theo BSC (mỗi dòng một chỉ tiêu)'], ['outputs', 'Đầu ra của năm'], ['resources', 'Nguồn lực'], ['coordination', 'Phối hợp'], ['risks', 'Rủi ro và cách xử lý']];
  async function save() {
    setBusy(true);
    try {
      await api(`/api/dept-plans/${plan.department.code}/${plan.year}`, { method: 'PUT', body: { ...f, targets: f.targets.split('\n').map((t) => t.trim()).filter(Boolean) } });
      toast.success('Đã lưu');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={`Kế hoạch năm ${yearLabel(plan.year)} · ${plan.department.name}`} size="lg" footer={plan.canEdit ? <Button variant="primary" disabled={busy} onClick={save}>Lưu</Button> : undefined}>
      <div className="flex flex-col gap-3">
        {fields.map(([k, label]) => plan.canEdit
          ? <Field key={k} label={label} htmlFor={k}><Textarea id={k} rows={k === 'targets' ? 6 : 3} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
          : (
            <div key={k} className="text-sm">
              <p className="mb-0.5 text-xs font-semibold uppercase tracking-wide text-muted">{label.replace(/ \(.*\)/, '')}</p>
              <p className="whitespace-pre-line">{k === 'targets' ? plan.targets.join('\n') : f[k] || '—'}</p>
            </div>
          ))}
      </div>
    </DialogContent>
  );
}

