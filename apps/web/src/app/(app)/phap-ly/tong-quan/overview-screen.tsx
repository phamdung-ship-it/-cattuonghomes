'use client';

import { Badge, BarsChart, Button, Card, CardContent, CardHeader, cn, DataTable, DonutChart, PageHeader, RowAction, Skeleton, StatCard, useData, type Column, type Tone } from '@home/ui';
import { CalendarDays, ExternalLink, Send, TriangleAlert } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { dm, plusDays, weekday, type StepStatus } from '@/lib/legal-plan';
import { useProject, vnDate } from '@/lib/schedule';
import { useStepParam } from '../ke-hoach/plan-screen';
import { StepSheet } from '../step-sheet';
import { ScreenTabs } from '@/components/screen-tabs';

interface Brief { id: string; name: string; phase: string; status: StepStatus; planStart: string | null; planSubmit: string | null; planEnd: string | null; baselineEnd: string | null; slip: number; late: number; lateKind: 'OVERDUE' | 'SLIPPED' | null; reqN: number; reqOk: number; owner: string | null }
interface Problem { kind: string; label: string; manual: boolean; stepId: string; step: string; itemId: string | null; text: string; since: string | null; late: number; slip: number; owner: string | null }
interface Overview {
  today: string; allSteps: number; skipped: number; total: number; counts: { done: number; active: number; late: number; todo: number }; pct: number; noBaseline: number;
  start: string | null; finish: string | null; baseline: string | null; slip: number; status: 'UNPLANNED' | 'LATE' | 'WATCH' | 'ON_TRACK';
  phases: { code: string; name: string; total: number; done: number; active: number; late: number }[]; currentPhase: string | null;
  activeSteps: Brief[]; nextSteps: Brief[]; lateSteps: Brief[]; problems: Problem[]; causes: { kind: string; label: string; n: number; none: boolean }[]; pendingExtensions: number;
  week: { date: string; kind: 'OVERDUE' | 'DUE' | 'START' | 'DRAFT'; stepId: string; title: string; sub: string; owner: string | null }[];
  agencies: { agency: string; steps: Brief[] }[];
  blocked: { slip: number; finish: string | null; steps: (Brief & { down: number; reason: { label: string; text: string; none: boolean } })[] };
}

const STATUS: Record<Overview['status'], { label: string; tone: Tone }> = {
  ON_TRACK: { label: 'Đúng tiến độ', tone: 'success' }, WATCH: { label: 'Cần theo dõi', tone: 'warning' }, LATE: { label: 'Chậm tiến độ', tone: 'danger' }, UNPLANNED: { label: 'Chưa lập kế hoạch', tone: 'neutral' },
};
const WEEK: Record<Overview['week'][number]['kind'], { label: string; tone: Tone }> = {
  OVERDUE: { label: 'Quá hạn', tone: 'danger' }, DUE: { label: 'Hạn xong', tone: 'info' }, START: { label: 'Bắt đầu', tone: 'success' }, DRAFT: { label: 'Dự thảo', tone: 'violet' },
};
const lateText = (b: Pick<Brief, 'lateKind' | 'late' | 'slip'>) => (b.lateKind === 'OVERDUE' ? `Quá hạn ${b.late} ngày` : `Chậm ${Math.max(b.late, b.slip)} ngày so với gốc`);

/** SCR-T5-22 «Tổng quan pháp lý»: which step the project is on, slip against the baseline, alerts and what blocks it. */
export function OverviewScreen() {
  const project = useProject();
  const { data, reload } = useData<Overview>(project.code ? `/api/projects/${project.code}/legal-plan/overview` : null);
  const [step, open] = useStepParam();
  return (
    <>
      <PageHeader title="Tổng quan pháp lý" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={<Link href="/phap-ly/ke-hoach" className="text-sm text-primary hover:underline">Kế hoạch pháp lý</Link>} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-[36rem]" /> : !data.total ? (
        <Card className="p-6 text-sm text-muted">Dự án chưa có các bước pháp lý. <Link className="text-primary hover:underline" href="/phap-ly/ke-hoach">Mở Kế hoạch pháp lý</Link></Card>
      ) : <Body o={data} onOpen={open} />}
      {project.code && <StepSheet project={project.code} stepId={step} onClose={() => open(null)} onOpen={open} onChanged={reload} />}
    </>
  );
}

function Body({ o, onOpen }: { o: Overview; onOpen: (id: string) => void }) {
  const [card, setCard] = useState<'week' | 'agency' | 'blocked' | null>(null);
  const [cause, setCause] = useState<string | null>(null);
  const work = o.week.filter((w) => w.kind !== 'DRAFT');
  const drafts = o.week.filter((w) => w.kind === 'DRAFT');
  const filed = o.agencies.reduce((n, a) => n + a.steps.length, 0);
  const toggle = (k: NonNullable<typeof card>) => () => setCard((x) => (x === k ? null : k));
  const dayName = (x: string) => (x === o.today ? 'Hôm nay' : x === plusDays(o.today, 1) ? 'Ngày mai' : `${weekday(x)} ${dm(x)}`);
  const st = STATUS[o.status];
  const problems = cause ? o.problems.filter((p) => p.label === cause) : o.problems;
  const late4 = o.lateSteps.slice(0, 4);
  const alerts = o.problems.filter((p) => !late4.some((l) => l.id === p.stepId) || p.manual).slice(0, 5);
  return (
    <div className="flex flex-col gap-5">
      {o.noBaseline > 0 && <Card className="border-warning/40 bg-warning-soft p-3 text-sm text-warning">{o.noBaseline}/{o.total} bước chưa có kế hoạch gốc nên chưa so được chậm, sớm.</Card>}
      <div className="grid gap-3 md:grid-cols-3">
        <StatCard label="Tuần này cần làm" value={String(work.length + drafts.length)} hint={[work.filter((w) => w.kind === 'OVERDUE').length && `${work.filter((w) => w.kind === 'OVERDUE').length} quá hạn`, drafts.length && `${drafts.length} dự thảo chờ chốt`].filter(Boolean).join(' · ') || 'không có việc tới hạn'} icon={CalendarDays} tone={work.some((w) => w.kind === 'OVERDUE') ? 'danger' : 'info'} onClick={toggle('week')} active={card === 'week'} />
        <StatCard label="Hồ sơ đang ở cơ quan" value={String(filed)} hint={filed ? `${o.agencies.length} cơ quan đang giải quyết` : 'chưa có hồ sơ chờ kết quả'} icon={Send} tone="success" onClick={toggle('agency')} active={card === 'agency'} />
        <StatCard label="Nghẽn tiến độ" value={String(o.blocked.steps.length)} hint={o.blocked.slip ? `dự án chậm ${o.blocked.slip} ngày` : 'không có việc chậm'} icon={TriangleAlert} tone={o.blocked.steps.length ? 'danger' : 'success'} onClick={toggle('blocked')} active={card === 'blocked'} />
      </div>
      {card === 'week' && (
        <Card><CardHeader title="Tuần này cần làm" description={`${vnDate(o.today)} → ${vnDate(plusDays(o.today, 7))}`} />
          <CardContent>
            {[...new Set(work.map((w) => w.date))].sort().map((x) => (
              <div key={x} className="mb-3"><h4 className="mb-1 text-xs font-semibold uppercase text-muted">{dayName(x)}</h4>
                {work.filter((w) => w.date === x).map((w, i) => <Line key={i} onClick={() => onOpen(w.stepId)} badge={<Badge tone={WEEK[w.kind].tone}>{WEEK[w.kind].label}</Badge>} title={w.title} sub={[w.sub, w.owner].filter(Boolean).join(' · ')} />)}
              </div>
            ))}
            {drafts.length > 0 && <Link href="/phap-ly/du-thao" className="text-sm text-primary hover:underline">{drafts.length} dự thảo văn bản chờ kiểm tra và chốt</Link>}
            {!work.length && !drafts.length && <p className="text-sm text-muted">Tuần này không có việc tới hạn.</p>}
          </CardContent>
        </Card>
      )}
      {card === 'agency' && (
        <Card><CardHeader title="Hồ sơ đang ở cơ quan" description={`${filed} hồ sơ chờ kết quả`} />
          <CardContent>
            {o.agencies.length ? o.agencies.map((g) => (
              <div key={g.agency} className="mb-3"><h4 className="mb-1 text-sm font-semibold text-navy">{g.agency} ({g.steps.length})</h4>
                {g.steps.map((b) => <Line key={b.id} onClick={() => onOpen(b.id)} title={b.name} sub={b.planEnd ? `hạn kết quả ${vnDate(b.planEnd)}` : ''} badge={<Badge tone="warning">Đã nộp, chờ kết quả</Badge>} />)}
              </div>
            )) : <p className="text-sm text-muted">Chưa có hồ sơ nào đang chờ cơ quan trả kết quả.</p>}
          </CardContent>
        </Card>
      )}
      {card === 'blocked' && (
        <Card><CardHeader title="Nghẽn tiến độ" description={o.blocked.slip ? `dự án chậm ${o.blocked.slip} ngày · dự kiến xong ${vnDate(o.blocked.finish)}` : undefined} />
          <CardContent>
            {o.blocked.steps.length ? o.blocked.steps.map((x) => (
              <Line key={x.id} onClick={() => onOpen(x.id)} title={x.name} badge={<Badge tone={x.lateKind === 'SLIPPED' ? 'warning' : 'danger'}>{lateText(x)}</Badge>}
                sub={[`${x.reason.label}${x.reason.text ? ` — ${x.reason.text}` : ''}`, x.owner, x.down ? `${x.down} việc phía sau đang chờ` : ''].filter(Boolean).join(' · ')} danger={x.reason.none} />
            )) : <p className="text-sm text-muted">Không có việc nào đang chậm.</p>}
          </CardContent>
        </Card>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          <b className="flex-1 text-navy">Tiến độ pháp lý dự án</b>
          <Badge tone={st.tone}>{st.label}{o.slip > 0 ? ` ${o.slip} ngày` : ''}</Badge>
        </div>
        <CardContent className="grid gap-6 lg:grid-cols-[21rem_minmax(0,1fr)]">
          <div className="flex flex-col items-center gap-2">
            <DonutChart height={160} total={{ value: `${o.pct}%`, label: 'hoàn thành' }} data={[
              { label: 'Hoàn thành', value: o.counts.done, color: 'var(--color-success)' }, { label: 'Đang thực hiện', value: o.counts.active, color: 'var(--color-info)' },
              { label: 'Chậm tiến độ', value: o.counts.late, color: 'var(--color-danger)' }, { label: 'Chưa bắt đầu', value: o.counts.todo, color: 'var(--color-border-strong)' },
            ]} />
            <p className="text-sm"><b>{o.counts.done}/{o.total}</b> bước (tính %)</p>
            <p className="text-xs text-muted">Tổng {o.allSteps} bước{o.skipped ? ` · ${o.skipped} bước không thực hiện` : ''}</p>
          </div>
          <div className="min-w-0">
            <h4 className="mb-2 text-xs font-semibold uppercase text-muted">Tiến trình theo giai đoạn</h4>
            <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${o.phases.length}, minmax(0, 1fr))` }}>
              {o.phases.map((p, i) => {
                const done = p.total > 0 && p.done === p.total;
                const cur = p.code === o.currentPhase;
                return (
                  <div key={p.code} className={cn('rounded-md border p-2 text-center', cur ? 'border-primary bg-primary-soft' : 'border-border')} title={`${p.name}: ${p.done}/${p.total} bước xong`}>
                    <span className={cn('mx-auto mb-1 flex size-7 items-center justify-center rounded-full text-xs font-bold', p.late ? 'bg-danger-soft text-danger' : done ? 'bg-success-soft text-success' : cur ? 'bg-info-soft text-info' : 'bg-surface-2 text-muted')}>{done ? '✓' : i + 1}</span>
                    <b className="block truncate text-xs text-navy">{p.name}</b>
                    <span className="text-xs text-muted">{p.done}/{p.total}{p.late ? <span className="text-danger"> · {p.late} chậm</span> : p.active ? ` · ${p.active} đang làm` : ''}</span>
                    {cur && <span className="block text-xs font-semibold text-primary">▲ đang ở đây</span>}
                  </div>
                );
              })}
            </div>
            <h4 className="mb-2 mt-5 text-xs font-semibold uppercase text-muted">Thời gian</h4>
            <Timeline o={o} />
          </div>
        </CardContent>
        <CardContent className="grid gap-6 border-t border-border md:grid-cols-2">
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase text-muted">Đang ở bước</h4>
            {!o.activeSteps.length && <p className="text-sm text-muted">Không có bước đang làm.{o.nextSteps.length ? ' Bước kế tiếp:' : ''}</p>}
            {o.activeSteps.map((a) => <Line key={a.id} onClick={() => onOpen(a.id)} title={a.name} sub={`nộp ${vnDate(a.planSubmit)} · kết quả ${vnDate(a.planEnd)} · hồ sơ ${a.reqOk}/${a.reqN}${a.slip > 0 ? ` · chậm ${a.slip} ngày` : ''}${a.owner ? ` · ${a.owner}` : ''}`} />)}
            {o.nextSteps.map((a) => <Line key={a.id} onClick={() => onOpen(a.id)} title={a.name} sub={`Sắp tới · bắt đầu ${vnDate(a.planStart)} · kết quả ${vnDate(a.planEnd)}`} />)}
          </div>
          <div>
            <h4 className="mb-1 text-xs font-semibold uppercase text-muted">Cảnh báo & vướng mắc</h4>
            {late4.map((a) => <Line key={a.id} onClick={() => onOpen(a.id)} title={a.name} sub={`${lateText(a)} · dự kiến ${vnDate(a.planEnd)} (gốc ${vnDate(a.baselineEnd)})`} danger />)}
            {alerts.map((x, i) => <Line key={`${x.stepId}-${i}`} onClick={() => onOpen(x.stepId)} title={x.label} sub={`${x.step}${x.text ? ` — ${x.text}` : ''}`} />)}
            {!late4.length && !alerts.length && <p className="text-sm text-muted">Không có cảnh báo.</p>}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card><CardHeader title="Các bước chậm so với kế hoạch gốc" />
          <CardContent>
            {o.lateSteps.length ? <BarsChart horizontal height={Math.max(160, Math.min(10, o.lateSteps.length) * 32)} x="name" data={o.lateSteps.slice(0, 10).map((a) => ({ id: a.id, name: a.name, days: Math.max(a.slip, a.late) }))} series={[{ key: 'days', label: 'Số ngày chậm', color: 'var(--color-danger)' }]} onSelect={(r) => onOpen(String(r.id))} />
              : <p className="text-sm text-muted">Không có bước nào chậm so với kế hoạch gốc.</p>}
          </CardContent>
        </Card>
        <Card><CardHeader title="Nguyên nhân vướng mắc" />
          <CardContent>
            {o.causes.length ? <BarsChart horizontal height={Math.max(140, o.causes.length * 36)} x="label" data={o.causes.map((c) => ({ label: c.label, n: c.n }))} series={[{ key: 'n', label: 'Số mục', color: 'var(--color-warning)' }]} onSelect={(r) => setCause((x) => (x === r.label ? null : String(r.label)))} />
              : <p className="text-sm text-muted">Không có vướng mắc nào đang mở.</p>}
          </CardContent>
        </Card>
      </div>
      {o.problems.length > 0 && <Problems rows={problems} title={cause ?? 'Tình trạng và nguyên nhân vướng mắc'} onClear={cause ? () => setCause(null) : undefined} onOpen={onOpen} />}
    </div>
  );
}

function Problems({ rows, title, onClear, onOpen }: { rows: Problem[]; title: string; onClear?: () => void; onOpen: (id: string) => void }) {
  const columns: Column<Problem>[] = [
    { id: 'step', header: 'Công việc', value: (x) => x.step },
    { id: 'label', header: 'Nguyên nhân', kind: 'status', cell: (x) => <Badge tone={x.manual ? 'warning' : 'danger'}>{x.label}</Badge> },
    { id: 'text', header: 'Vướng ở đâu / tình trạng', value: (x) => x.text },
    { id: 'since', header: 'Từ ngày', kind: 'date', value: (x) => (x.since ? vnDate(x.since) : null) },
    { id: 'impact', header: 'Ảnh hưởng', cell: (x) => (x.late > 0 ? <Badge tone="danger">quá hạn {x.late} ngày</Badge> : x.slip > 0 ? <Badge tone="danger">chậm {x.slip} ngày</Badge> : '—') },
    { id: 'owner', header: 'Phụ trách', value: (x) => x.owner },
    { id: 'open', header: '', kind: 'actions', cell: (x) => <RowAction label="Mở công việc" icon={<ExternalLink />} onClick={() => onOpen(x.stepId)} /> },
  ];
  return (
    <Card>
      <CardHeader title={title} description={`${rows.length} mục`} actions={onClear && <Button size="sm" variant="ghost" onClick={onClear}>Bỏ lọc</Button>} />
      <DataTable columns={columns} rows={rows} rowKey={(x) => `${x.stepId}-${x.itemId ?? ''}`} onRowClick={(x) => onOpen(x.stepId)} paging="local" />
    </Card>
  );
}

function Line({ title, sub, badge, onClick, danger }: { title: string; sub?: string; badge?: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-surface-2">
      {badge}
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-navy">{title}</span>{sub && <span className={cn('block truncate text-xs', danger ? 'text-danger' : 'text-muted')}>{sub}</span>}</span>
    </button>
  );
}

function Timeline({ o }: { o: Overview }) {
  if (!o.start || !o.finish) return <p className="text-sm text-muted">Chưa có ngày bắt đầu, dự kiến hoàn thành.</p>;
  const t = o.today;
  const a = o.start < t ? o.start : t;
  const b = [o.finish, o.baseline, t].filter((x): x is string => !!x).sort().at(-1)!;
  const span = Math.max(1, (Date.parse(b) - Date.parse(a)) / 864e5);
  const x = (d: string) => `${(((Date.parse(d) - Date.parse(a)) / 864e5 / span) * 100).toFixed(2)}%`;
  const slip = o.baseline ? Math.round((Date.parse(o.finish) - Date.parse(o.baseline)) / 864e5) : 0;
  return (
    <>
      <div className="relative h-3 rounded-full bg-surface-2" role="img" aria-label={`Bắt đầu ${vnDate(a)}, hôm nay ${vnDate(t)}, dự kiến ${vnDate(o.finish)}`}>
        <span className="absolute inset-y-0 left-0 rounded-full bg-info-soft" style={{ width: x(t) }} />
        <i className="absolute -top-1 h-5 w-0.5 bg-navy" style={{ left: x(t) }} title={`Hôm nay ${vnDate(t)}`} />
        {o.baseline && <i className="absolute -top-1 h-5 w-0.5 bg-muted" style={{ left: x(o.baseline) }} title={`Kế hoạch gốc ${vnDate(o.baseline)}`} />}
        <i className={cn('absolute -top-1 h-5 w-1 rounded', slip > 0 ? 'bg-danger' : 'bg-success')} style={{ left: x(o.finish) }} title={`Dự kiến ${vnDate(o.finish)}`} />
      </div>
      <div className="mt-1 flex justify-between text-xs text-muted"><span>{vnDate(a)}</span><span>{vnDate(b)}</span></div>
      <p className="mt-1 text-sm">Hôm nay {vnDate(t)}{o.baseline ? ` · Kế hoạch gốc ${vnDate(o.baseline)}` : ''} · Dự kiến {vnDate(o.finish)}{slip !== 0 && <span className={slip > 0 ? 'text-danger' : 'text-success'}> ({slip > 0 ? 'chậm' : 'sớm'} {Math.abs(slip)} ngày)</span>}</p>
    </>
  );
}
