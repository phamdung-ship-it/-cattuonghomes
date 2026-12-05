'use client';

import { api, Badge, BarsChart, Card, CardContent, CardHeader, DataTable, DonutChart, PageHeader, Skeleton, StatCard, useData, type Column, type Tone } from '@home/ui';
import { Boxes, Diamond, ListTodo, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LotChart } from '@/components/lot-chart';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Board {
  project: { code: string; name: string; t1On: string | null; months: number | null; totalInvestment: string | null; monthNow: number | null };
  today: string;
  lots: { code: string; name: string; scope: string; startMonth: number; endMonth: number; marks: { month: number; label: string }[]; contractor: string | null; budget: string | null }[];
  milestones: Milestone[];
  soon: Milestone[];
  counts: { tasks: number; done: number; overdue: number; early: number; earlyOpen: number; milestonesDone: number; milestonesLate: number };
  workload: { seat: string; title: string; open: number }[];
  trend: { month: string; due: number; done: number }[];
  missing: { table: string; ownerTitle: string; gap: string; href: string }[];
}
interface Milestone { id: string; code: string | null; name: string; lotCode: string | null; plannedOn: string | null; forecastOn: string | null; doneOn: string | null; slip: number; blocked: boolean }

const billions = (v: string | null) => (v ? `${(Number(v) / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 0 })} tỷ` : undefined);

function verdict(m: Milestone): { label: string; tone: Tone } {
  if (m.doneOn) return { label: 'Đã đạt', tone: 'success' };
  if (m.blocked) return { label: 'Bị cổng khởi công chặn', tone: 'danger' };
  if (!m.forecastOn) return { label: 'Chưa có ngày', tone: 'neutral' };
  if (m.slip > 30) return { label: `Trượt ${m.slip} ngày`, tone: 'danger' };
  if (m.slip > 0) return { label: `Trượt ${m.slip} ngày`, tone: 'warning' };
  return { label: 'Đúng hạn', tone: 'success' };
}

const MILESTONE_COLUMNS: Column<Milestone>[] = [
  { id: 'name', header: 'Mốc', cell: (m) => <span><b className="text-navy">{m.code}</b> {m.name}</span> },
  { id: 'on', header: 'Ngày', kind: 'date', value: (m) => vnDate(m.plannedOn) },
  { id: 'verdict', header: 'Dự báo', kind: 'status', cell: (m) => <Badge tone={verdict(m).tone}>{verdict(m).label}</Badge> },
];
const MISSING_COLUMNS: Column<Board['missing'][number]>[] = [
  { id: 'table', header: 'Dữ liệu', value: (m) => m.table },
  { id: 'owner', header: 'Chủ dữ liệu', value: (m) => m.ownerTitle },
  { id: 'gap', header: 'Còn thiếu', value: (m) => m.gap },
];

/** DH-01: milestones, the nine lots over plan months, workload and missing data on one screen. */
export function BoardScreen({ bare = false }: { bare?: boolean }) {
  const project = useProject();
  const router = useRouter();
  const { data: b } = useData<Board>(project.code ? `/api/schedule/${project.code}/board` : null);
  const plan = (filter: string) => `/ke-hoach?project=${project.code}&${filter}`;
  const go = (href: string) => router.push(href.includes('?') ? href : `${href}?project=${project.code}`);
  return (
    <>
      {!bare && <><PageHeader title="Tổng quan dự án" description={b ? `${b.project.name}${b.project.t1On ? ` · bắt đầu ${vnDate(b.project.t1On.slice(0, 10))}` : ''}` : undefined} /><ScreenTabs /></>}
      {!b ? <Skeleton className="h-64" /> : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Gói thầu" value={String(b.lots.length)} hint={b.lots.length ? `${b.lots[0]!.code}–${b.lots.at(-1)!.code}${b.project.months ? ` · ${b.project.months} tháng` : ''}` : undefined} icon={Boxes} tone="info" onClick={() => go('/so-hop-dong')} />
            <StatCard label="Mốc đã đạt" value={`${b.counts.milestonesDone}/${b.milestones.length}`} hint={b.counts.milestonesLate ? `${b.counts.milestonesLate} mốc trượt quá 30 ngày` : 'Chưa mốc nào trượt'} icon={Diamond} tone={b.counts.milestonesLate ? 'danger' : 'violet'} onClick={() => go('/moc')} />
            <StatCard label="Công việc dự án" value={String(b.counts.tasks)} hint={b.counts.overdue ? `${b.counts.overdue} việc quá hạn` : `${b.counts.earlyOpen} việc làm trước đang mở`} change={b.trend.length > 1 ? { now: b.trend.at(-1)!.done, before: b.trend.at(-2)!.done, unit: 'việc xong', vs: 'so với tháng trước' } : undefined} trend={b.trend.map((t) => t.done)} icon={ListTodo} tone={b.counts.overdue ? 'danger' : 'warning'} onClick={() => go(plan(b.counts.overdue ? 'due=overdue' : 'view=list'))} />
            <StatCard label="Tổng mức đầu tư" value={billions(b.project.totalInvestment)} hint={b.lots.some((l) => l.budget === null) ? 'Chưa chia theo gói' : undefined} icon={Wallet} tone="success" onClick={() => go(`/du-an?edit=${project.code}`)} />
          </div>
          <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_26rem]">
            <Card>
              <CardHeader title="Tiến độ tổng thể các gói" />
              <CardContent>{b.project.months ? <LotChart board={b} href={(lot) => plan(`lot=${lot}`)} /> : <p className="text-sm text-muted">Chưa có ngày bắt đầu và số tháng của dự án.</p>}</CardContent>
            </Card>
            <Card>
              <CardHeader title="Mốc sắp tới" />
              {/* short list: the next six milestones */}
              {/* read only: dashboard tile; a milestone opens in the plan, where it is reached */}
              <CardContent><DataTable columns={MILESTONE_COLUMNS} rows={b.soon} rowKey={(m) => m.id} onRowClick={(m) => go(m.lotCode ? plan(`lot=${m.lotCode}&task=${m.id}`) : '/moc')} emptyText="Không còn mốc nào" /></CardContent>
            </Card>
          </div>
          <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
            <Card>
              <CardHeader title="Công việc đến hạn và hoàn thành 6 tháng" />
              <CardContent>
                <BarsChart data={b.trend.map((t) => ({ ...t, m: `${t.month.slice(5, 7)}/${t.month.slice(0, 4)}` }))} x="m" series={[{ key: 'due', label: 'Đến hạn' }, { key: 'done', label: 'Hoàn thành' }]} height={240} onSelect={() => go(plan('view=list'))} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader title="Công việc theo tình trạng" />
              <CardContent>
                <DonutChart
                  data={[{ label: 'Hoàn thành', value: b.counts.done }, { label: 'Quá hạn', value: b.counts.overdue, color: 'var(--danger)' }, { label: 'Chưa xong, còn hạn', value: Math.max(0, b.counts.tasks - b.counts.done - b.counts.overdue) }]}
                  total={{ value: String(b.counts.tasks), label: 'công việc' }}
                  onSelect={(l) => go(plan(l === 'Quá hạn' ? 'due=overdue' : 'view=list'))}
                />
              </CardContent>
            </Card>
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader title="Dữ liệu cần bổ sung" />
              {/* short list: one row per master table still missing data */}
              {/* read only: dashboard tile; a row opens the screen where the missing data is entered */}
              <CardContent><DataTable columns={MISSING_COLUMNS} rows={b.missing} rowKey={(m) => m.table} onRowClick={(m) => go(m.href)} emptyText="Đủ dữ liệu" /></CardContent>
            </Card>
            <Card>
              <CardHeader title="Việc đang mở theo vị trí" />
              <CardContent><Workload rows={b.workload} href={(seat) => plan(`owner=${seat}&due=open`)} /></CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

/** The lots on plan months T1..Tn: one bar each, its own stages as diamonds, today as a line. */
function Workload({ rows, href }: { rows: Board['workload']; href: (seat: string) => string }) {
  if (!rows.length) return <p className="text-sm text-muted">Chưa có việc nào đang mở.</p>;
  const top = Math.max(...rows.map((r) => r.open));
  return (
    <ul className="flex flex-col gap-2">
      {rows.map((r) => (
        <li key={r.seat}>
          <Link href={href(r.seat)} className="grid grid-cols-[minmax(0,14rem)_1fr_2.5rem] items-center gap-3 rounded-md text-sm hover:bg-surface-hover">
            <span className="truncate text-foreground" title={r.title}>{r.title}</span>
            <span className="h-2 rounded-full bg-surface"><span className="block h-2 rounded-full bg-primary" style={{ width: `${(r.open / top) * 100}%` }} /></span>
            <b className="text-right tabular-nums text-navy">{r.open}</b>
          </Link>
        </li>
      ))}
    </ul>
  );
}
