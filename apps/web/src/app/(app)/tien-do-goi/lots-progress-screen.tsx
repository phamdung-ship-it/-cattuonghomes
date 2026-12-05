'use client';

import { api, Badge, buttonVariants, Card, cn, CardContent, CardHeader, DataTable, formatMoney, PageHeader, Skeleton, StatCard, toast, useData, type Column, type Tone } from '@home/ui';
import { Boxes, CalendarRange, ChevronDown, ChevronRight, Clock, Hammer, TrendingDown } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LotChart, type ChartBoard } from '@/components/lot-chart';
import { projectMonths, useProject } from '@/lib/schedule';

type State = 'undated' | 'notStarted' | 'onTrack' | 'late' | 'done';
interface Lot { code: string; name: string; startMonth: number; endMonth: number; lines: number; planned: number; actual: number; slip: number; state: State; contracted: boolean; startOrdered: boolean; dependency: string; before: { lot: string; name: string }[]; places: Place[] }
interface Share { name: string; value: number; percent: number }
interface Place extends Share { floors: Share[] }
/** One table, three levels: the lot, then the buildings and floors its signed acceptance falls on. */
type Row = { level: 0; lot: Lot } | { level: 1 | 2; key: string; share: Share; open?: boolean; lot: Lot; place?: string }

const STATE: Record<State, { label: string; tone: Tone }> = {
  late: { label: 'Chậm', tone: 'danger' }, onTrack: { label: 'Đúng tiến độ', tone: 'success' }, notStarted: { label: 'Chưa bắt đầu', tone: 'neutral' },
  done: { label: 'Hoàn thành', tone: 'success' }, undated: { label: 'Chưa có kế hoạch', tone: 'warning' },
};
const pct = (v: number) => `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;

/** Mock-up «Tiến độ gói thầu»: planned share of each lot's site work against its signed acceptance, and what it waits for in other lots. */
export function LotsProgressScreen() {
  const project = useProject();
  const router = useRouter();
  const [data, setData] = useState<{ today: string; lots: Lot[] }>();
  useEffect(() => { if (project.code) api<{ today: string; lots: Lot[] }>(`/api/control/${project.code}/lots`).then(setData, (e: Error) => toast.error(e.message)); }, [project.code]);
  const lots = data?.lots ?? [];
  const { data: board } = useData<ChartBoard>(project.code ? `/api/schedule/${project.code}/board` : null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (key: string) => setOpen((o) => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const [onlyLate, setOnlyLate] = useState(false);
  const plan = (lot: string) => `/ke-hoach?project=${project.code}&lot=${lot}`;
  const rows: Row[] = lots.filter((l) => !onlyLate || l.state === 'late').flatMap((lot) => [
    { level: 0 as const, lot },
    ...(open.has(lot.code) ? lot.places.flatMap((p) => [
      { level: 1 as const, key: `${lot.code}/${p.name}`, share: p, lot, open: open.has(`${lot.code}/${p.name}`) },
      ...(open.has(`${lot.code}/${p.name}`) ? p.floors.map((f) => ({ level: 2 as const, key: `${lot.code}/${p.name}/${f.name}`, share: f, lot, place: p.name })) : []),
    ]) : []),
  ]);
  const caret = (on: boolean, can: boolean) => (can ? (on ? <ChevronDown className="size-4 shrink-0 text-muted" /> : <ChevronRight className="size-4 shrink-0 text-muted" />) : <span className="size-4 shrink-0" />);
  const columns: Column<Row>[] = [
    { id: 'lot', header: 'Gói', cell: (r) => (r.level === 0
      ? <span className="flex items-center gap-1.5">{caret(open.has(r.lot.code), r.lot.places.length > 0)}<span><Link href={plan(r.lot.code)} onClick={(e) => e.stopPropagation()} className="font-bold text-link">{r.lot.code}</Link> {r.lot.name}</span></span>
      : <span className={cn('flex items-center gap-1.5', r.level === 1 ? 'pl-6' : 'pl-12')}>{r.level === 1 && caret(!!r.open, (r.share as Place).floors.length > 0)}<span className="min-w-0"><span className={r.level === 1 ? 'font-medium text-foreground' : undefined}>{r.share.name}</span><span className="block text-xs text-muted">Đã nghiệm thu {formatMoney(r.share.value)} · {pct(r.share.percent)} giá trị hợp đồng gói</span></span></span>) },
    { id: 'months', header: 'Tháng', kind: 'code', value: (r) => (r.level === 0 ? projectMonths(project.current?.t1On, r.lot.startMonth, r.lot.endMonth) : null) },
    { id: 'planned', header: 'Kế hoạch đến nay', kind: 'number', value: (r) => (r.level === 0 ? pct(r.lot.planned) : null) },
    { id: 'actual', header: 'Thực tế (tự tính từ nghiệm thu)', kind: 'number', value: (r) => (r.level !== 0 ? null : r.lot.contracted ? pct(r.lot.actual) : 'Chưa có hợp đồng') },
    { id: 'slip', header: 'Độ trượt', kind: 'number', cell: (r) => (r.level === 0 ? <span className={r.lot.slip < 0 ? 'text-danger' : undefined}>{r.lot.slip > 0 ? '+' : ''}{pct(r.lot.slip)}</span> : null) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => (r.level === 0 ? <Badge tone={STATE[r.lot.state].tone}>{STATE[r.lot.state].label}</Badge> : null) },
    { id: 'before', header: 'Ràng buộc liên gói', cell: (r) => (r.level === 0 && (r.lot.dependency || r.lot.before.length) ? <span className="flex flex-col gap-0.5 text-sm">{r.lot.dependency && <span>{r.lot.dependency}</span>}{r.lot.before.slice(0, 3).map((b) => <span key={b.lot}>Cần <Link href={plan(b.lot)} onClick={(e) => e.stopPropagation()} className="text-link">{b.lot}</Link>: {b.name}</span>)}</span> : null) },
  ];
  const click = (r: Row) => {
    if (r.level === 0) { if (r.lot.places.length) toggle(r.lot.code); else router.push(`/ke-hoach?project=${project.code}&lot=${r.lot.code}`); }
    else if (r.level === 1 && (r.share as Place).floors.length) toggle(r.key);
  };
  return (
    <>
      <PageHeader
        title="Tiến độ gói thầu"
        description={project.current ? project.current.displayName ?? project.current.name : undefined}
        actions={project.code && <Link href={`/ke-hoach?project=${project.code}`} className={buttonVariants({ variant: 'secondary', size: 'sm' })}><CalendarRange />Kế hoạch chi tiết</Link>}
      />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Gói thầu" value={String(lots.length)} hint={`${lots.filter((l) => l.lines).length} gói có kế hoạch`} icon={Boxes} tone="info" />
            <StatCard label="Đã khởi công" value={String(lots.filter((l) => l.startOrdered).length)} icon={Hammer} tone="success" />
            <StatCard label="Gói chậm" value={String(lots.filter((l) => l.state === 'late').length)} hint={lots.filter((l) => l.state === 'late').map((l) => l.code).join(', ') || 'Không gói nào chậm'} icon={TrendingDown} tone={lots.some((l) => l.state === 'late') ? 'danger' : 'success'} onClick={lots.some((l) => l.state === 'late') ? () => setOnlyLate((v) => !v) : undefined} active={onlyLate} />
            <StatCard label="Chưa bắt đầu" value={String(lots.filter((l) => l.state === 'notStarted').length)} icon={Clock} tone="neutral" />
          </div>
          <Card className="mb-5">
            <CardHeader title="Tiến độ tổng thể" />
            <CardContent>{!board ? <Skeleton className="h-64" /> : board.project.months ? <LotChart board={board} href={(lot) => `/ke-hoach?project=${project.code}&lot=${lot}`} /> : <p className="text-sm text-muted">Chưa có ngày bắt đầu và số tháng của dự án.</p>}</CardContent>
          </Card>
          <Card>
            <CardHeader title="Chi tiết gói" description="3 cấp: gói, công trình, tầng" />
            <CardContent>
              {/* short list: one row per lot, nine for Đại Hưng Phát, opened a level at a time */}
              {/* read only: computed progress figures; a row expands its breakdown or opens the lot's plan */}
              <DataTable columns={columns} rows={rows} rowKey={(r) => (r.level === 0 ? r.lot.code : r.key)} onRowClick={click} emptyText="Dự án chưa có gói thầu" />
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
