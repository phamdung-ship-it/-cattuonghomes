'use client';

import { api, Card, CardContent, CardHeader, DataTable, Skeleton, toast, type Column } from '@home/ui';
import { LineChart } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { percent, vnDate } from '@/lib/schedule';

interface Point { week: string; planned: number; actual: number | null }
interface Curve { basedOn: { version: number; reason: string } | null; points: Point[] }

const H = 280;
const PAD = { top: 16, right: 16, bottom: 28, left: 40 };

/** PM-05 output «S-curve»: planned against actual cumulative %, one axis 0–100%, by week. */
export function SCurve({ project, today }: { project: string; today: string }) {
  const [curve, setCurve] = useState<Curve>();
  const [asTable, setAsTable] = useState(false);
  useEffect(() => { api<Curve>(`/api/schedule/${project}/curve`).then(setCurve, (e: Error) => toast.error(e.message)); }, [project]);
  if (!curve) return <Skeleton className="h-80" />;
  if (!curve.points.length) {
    return <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card px-6 py-14 text-center text-muted shadow-card"><LineChart className="size-6" />Chưa có công việc nào có ngày để vẽ đường cong S.</div>;
  }
  return (
    <Card>
      <CardHeader
        title="Đường cong S"
        description={curve.basedOn ? `Theo kế hoạch gốc lần ${curve.basedOn.version}` : 'Theo bản đang lập (chưa chốt kế hoạch gốc)'}
        actions={<button type="button" className="text-sm font-semibold text-link hover:underline" onClick={() => setAsTable(!asTable)}>{asTable ? 'Xem biểu đồ' : 'Xem bảng số'}</button>}
      />
      <CardContent>{asTable ? <CurveTable points={curve.points} /> : <Chart points={curve.points} today={today} />}</CardContent>
    </Card>
  );
}

function Chart({ points, today }: { points: Point[]; today: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const w = width - PAD.left - PAD.right;
  const h = H - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length === 1 ? w / 2 : (i / (points.length - 1)) * w);
  const y = (v: number) => PAD.top + h - (v / 100) * h;
  const line = (pick: (p: Point) => number | null) => points.map((p, i) => (pick(p) === null ? null : `${x(i)},${y(pick(p)!)}`)).filter(Boolean).join(' ');
  const todayIndex = points.findIndex((p) => p.week > today) - 1;
  const step = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(w / 90))));
  const last = [...points].reverse().find((p) => p.actual !== null);
  const at = hover === null ? null : points[hover]!;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-4 text-sm text-text-2">
        <span className="flex items-center gap-1.5"><svg width="24" height="8" aria-hidden><line x1="0" y1="4" x2="24" y2="4" className="stroke-info" strokeWidth="2" strokeDasharray="5 3" /></svg>Kế hoạch</span>
        <span className="flex items-center gap-1.5"><svg width="24" height="8" aria-hidden><line x1="0" y1="4" x2="24" y2="4" className="stroke-primary" strokeWidth="2" /></svg>Thực tế</span>
      </div>
      <div ref={box} className="relative" onMouseLeave={() => setHover(null)}>
        <svg width={width} height={H} role="img" aria-label="Đường cong S kế hoạch và thực tế">
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="stroke-border" strokeWidth="1" />
              <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end" className="fill-muted text-xs tabular-nums">{v}%</text>
            </g>
          ))}
          {points.map((p, i) => i % step === 0 && <text key={p.week} x={x(i)} y={H - 8} textAnchor="middle" className="fill-muted text-xs tabular-nums">{vnDate(p.week).slice(0, 5)}/{p.week.slice(2, 4)}</text>)}
          {todayIndex >= 0 && <line x1={x(todayIndex)} x2={x(todayIndex)} y1={PAD.top} y2={PAD.top + h} className="stroke-muted" strokeWidth="1" strokeDasharray="2 3" />}
          <polyline points={line((p) => p.planned)} fill="none" className="stroke-info" strokeWidth="2" strokeDasharray="5 3" strokeLinejoin="round" />
          <polyline points={line((p) => p.actual)} fill="none" className="stroke-primary" strokeWidth="2" strokeLinejoin="round" />
          {last && <circle cx={x(points.indexOf(last))} cy={y(last.actual!)} r="4" className="fill-primary stroke-card" strokeWidth="2" />}
          {at && (
            <g>
              <line x1={x(hover!)} x2={x(hover!)} y1={PAD.top} y2={PAD.top + h} className="stroke-border-strong" strokeWidth="1" />
              <circle cx={x(hover!)} cy={y(at.planned)} r="4" className="fill-info stroke-card" strokeWidth="2" />
              {at.actual !== null && <circle cx={x(hover!)} cy={y(at.actual)} r="4" className="fill-primary stroke-card" strokeWidth="2" />}
            </g>
          )}
          {points.map((p, i) => (
            <rect key={p.week} x={x(i) - w / points.length / 2} y={PAD.top} width={Math.max(8, w / points.length)} height={h} fill="transparent" onMouseEnter={() => setHover(i)} />
          ))}
        </svg>
        {at && (
          <div className="pointer-events-none absolute top-2 rounded-md border border-border bg-card px-3 py-2 text-sm shadow-pop" style={{ left: Math.min(Math.max(x(hover!) + 12, 0), width - 190) }}>
            <p className="font-semibold text-navy">Tuần {vnDate(at.week)}</p>
            <p className="tabular-nums text-text-2">Kế hoạch: {percent(at.planned)}</p>
            <p className="tabular-nums text-text-2">Thực tế: {at.actual === null ? 'chưa tới' : percent(at.actual)}</p>
          </div>
        )}
      </div>
    </div>
  );
}

function CurveTable({ points }: { points: Point[] }) {
  const columns: Column<Point>[] = [
    { id: 'week', header: 'Tuần bắt đầu', kind: 'date', value: (p) => p.week },
    { id: 'planned', header: 'Kế hoạch lũy kế', kind: 'number', cell: (p) => percent(p.planned) },
    { id: 'actual', header: 'Thực tế lũy kế', kind: 'number', cell: (p) => percent(p.actual) },
  ];
  // The figures are already here for the chart, so this list pages in the browser.
  return (
    <DataTable
      columns={columns}
      rows={points}
      rowKey={(p) => p.week}
      paging="local"
    />
  );
}
