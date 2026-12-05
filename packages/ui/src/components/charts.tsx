'use client';

import type { ReactNode } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { cn } from '../lib/cn';

/** Series colours in a fixed order: a series keeps its colour whatever else is shown beside it. */
export const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'] as const;

export interface Series { key: string; label: string; color?: string; /** A guide that moves, such as a monthly floor: dashed, never filled. */ dashed?: boolean }
type Row = Record<string, string | number | null | undefined>;
type Format = (v: number) => string;

const plain = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
export const formatNumber: Format = (v) => plain.format(v);
/** Axis ticks and tight spots: 1,2 tỷ · 350 tr · 12 N. */
export const formatCompact: Format = (v) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${plain.format(v / 1e9)} tỷ`;
  if (a >= 1e6) return `${plain.format(v / 1e6)} tr`;
  if (a >= 1e4) return `${plain.format(v / 1e3)} N`;
  return plain.format(v);
};

const color = (s: Series, i: number) => s.color ?? CHART_COLORS[i % CHART_COLORS.length];
const AXIS = { fontSize: 12, fill: 'var(--muted)' };
// A limit not to cross (cash floor) is red; a target to reach is neutral.
const refColor = (r: { tone?: 'danger' | 'neutral' }) => (r.tone === 'neutral' ? 'var(--muted)' : 'var(--danger)');

export function ChartLegend({ items, className }: { items: { label: string; color: string; value?: string }[]; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted', className)}>
      {items.map((it) => (
        <li key={it.label} className="flex items-center gap-1.5">
          <span className="size-2.5 shrink-0 rounded-sm" style={{ background: it.color }} />
          <span>{it.label}</span>
          {it.value && <span className="font-semibold tabular-nums text-navy">{it.value}</span>}
        </li>
      ))}
    </ul>
  );
}

function Tip({ active, label, payload, format }: { active?: boolean; label?: ReactNode; payload?: { name?: string; value?: number; color?: string; payload?: Row }[]; format: Format }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="min-w-40 rounded-lg border border-border bg-card px-3 py-2 text-sm shadow-pop">
      {label !== undefined && label !== '' && <div className="mb-1 font-semibold text-navy">{label}</div>}
      {payload.map((p) => (
        <div key={p.name} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted"><span className="size-2 rounded-sm" style={{ background: p.color }} />{p.name}</span>
          <span className="font-semibold tabular-nums text-navy">{typeof p.value === 'number' ? format(p.value) : '—'}</span>
        </div>
      ))}
    </div>
  );
}

interface XYProps {
  data: Row[]; x: string; series: Series[]; format?: Format; axisFormat?: Format; height?: number;
  /** A horizontal guide such as a plan or a cash floor. */
  reference?: { value: number; label: string; tone?: 'danger' | 'neutral' };
}

/** Change over time for one to five series in the same unit. `area` fills a single series. */
export function TrendChart({ data, x, series, format = formatNumber, axisFormat = formatCompact, height = 240, area, reference }: XYProps & { area?: boolean }) {
  const legend = series.length > 1 && <ChartLegend className="mb-2" items={series.map((s, i) => ({ label: s.label, color: color(s, i) }))} />;
  const common = (
    <>
      <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
      <XAxis dataKey={x} tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--border)' }} interval="preserveStartEnd" />
      <YAxis tick={AXIS} tickLine={false} axisLine={false} tickFormatter={axisFormat} width={68} allowDecimals={false} />
      <Tooltip content={<Tip format={format} />} cursor={{ stroke: 'var(--border-strong)' }} />
      {reference && <ReferenceLine y={reference.value} stroke={refColor(reference)} strokeDasharray="4 4" label={{ value: reference.label, position: 'insideTopRight', fontSize: 12, fill: refColor(reference) }} />}
    </>
  );
  return (
    <div>
      {legend}
      <ResponsiveContainer width="100%" height={height}>
        {area ? (
          <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            {common}
            {series.map((s, i) => <Area key={s.key} dataKey={s.key} name={s.label} type={s.dashed ? 'stepAfter' : 'monotone'} stroke={color(s, i)} strokeWidth={2} strokeDasharray={s.dashed ? '4 4' : undefined} fill={color(s, i)} fillOpacity={s.dashed ? 0 : 0.14} activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--card)' }} />)}
          </AreaChart>
        ) : (
          <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            {common}
            {series.map((s, i) => <Line key={s.key} dataKey={s.key} name={s.label} type={s.dashed ? 'stepAfter' : 'monotone'} stroke={color(s, i)} strokeWidth={2} strokeDasharray={s.dashed ? '4 4' : undefined} dot={data.length <= 12 ? { r: 3, strokeWidth: 0, fill: color(s, i) } : false} activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--card)' }} />)}
          </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

/** Magnitudes side by side: grouped, or stacked into a whole; `horizontal` for long category names. */
export function BarsChart({ data, x, series, format = formatNumber, axisFormat = formatCompact, height = 240, stacked, horizontal, reference, onSelect }: XYProps & { stacked?: boolean; horizontal?: boolean; onSelect?: (row: Row) => void }) {
  const last = series.length - 1;
  const radius = (i: number): [number, number, number, number] => (stacked && i !== last ? [0, 0, 0, 0] : horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]);
  const cat = { dataKey: x, tick: AXIS, tickLine: false, axisLine: { stroke: 'var(--border)' } } as const;
  const val = { tick: AXIS, tickLine: false, axisLine: false, tickFormatter: axisFormat, allowDecimals: false } as const;
  return (
    <div>
      {series.length > 1 && <ChartLegend className="mb-2" items={series.map((s, i) => ({ label: s.label, color: color(s, i) }))} />}
      <ResponsiveContainer width="100%" height={height}>
        <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} barGap={2} barCategoryGap="24%" margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid horizontal={!horizontal} vertical={!!horizontal} stroke="var(--chart-grid)" />
          {/* Every row of a horizontal chart is named, and a few columns all fit; only a long run (months) thins its labels. */}
          {horizontal ? <><XAxis type="number" {...val} /><YAxis type="category" {...cat} width={128} interval={0} /></> : <><XAxis {...cat} interval={data.length <= 8 ? 0 : 'preserveStartEnd'} /><YAxis {...val} width={68} /></>}
          <Tooltip content={<Tip format={format} />} cursor={{ fill: 'var(--surface-2)', opacity: 0.6 }} />
          {reference && <ReferenceLine {...(horizontal ? { x: reference.value } : { y: reference.value })} stroke={refColor(reference)} strokeDasharray="4 4" label={{ value: reference.label, position: 'insideTopRight', fontSize: 12, fill: refColor(reference) }} />}
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={color(s, i)} stackId={stacked ? 'a' : undefined} radius={radius(i)} maxBarSize={horizontal ? 18 : 32}
              stroke="var(--card)" strokeWidth={stacked ? 1 : 0} className={onSelect ? 'cursor-pointer' : undefined}
              onClick={onSelect ? (d: { payload?: Row }) => d.payload && onSelect(d.payload) : undefined} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Parts of one whole, at most five slices plus «Khác»; the legend carries the values so colour is never the only key. */
export function DonutChart({ data, format = formatNumber, height = 200, total, onSelect }: {
  data: { label: string; value: number; color?: string }[]; format?: Format; height?: number; total?: { value: string; label: string }; onSelect?: (label: string) => void;
}) {
  const sum = data.reduce((s, d) => s + d.value, 0);
  const rows = data.map((d, i) => ({ ...d, color: d.color ?? CHART_COLORS[i % CHART_COLORS.length] }));
  return (
    // Full width of its box, so a narrow column truncates the legend instead of the legend spilling out.
    <div className="flex w-full min-w-0 flex-col items-center gap-4 sm:flex-row">
      <div className="relative shrink-0" style={{ width: height, height }}>
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={sum ? rows : [{ label: '', value: 1, color: 'var(--surface-2)' }]} dataKey="value" nameKey="label" innerRadius="64%" outerRadius="96%" paddingAngle={sum ? 1 : 0} stroke="var(--card)" strokeWidth={2} isAnimationActive={false}
              onClick={onSelect ? (_d: unknown, i: number) => { const r = rows[i]; if (sum && r) onSelect(r.label); } : undefined}>
              {(sum ? rows : [{ color: 'var(--surface-2)' }]).map((d, i) => <Cell key={i} fill={d.color} className={onSelect ? 'cursor-pointer' : undefined} />)}
            </Pie>
            {sum > 0 && <Tooltip content={<Tip format={format} />} />}
          </PieChart>
        </ResponsiveContainer>
        {total && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xl font-bold tabular-nums text-navy">{total.value}</span>
            <span className="text-xs text-muted">{total.label}</span>
          </div>
        )}
      </div>
      <ul className="flex w-full min-w-0 flex-col gap-1.5 text-sm">
        {rows.map((d) => (
          <li key={d.label}>
            <button type="button" disabled={!onSelect} onClick={() => onSelect?.(d.label)} className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left enabled:hover:bg-surface-2">
              <span className="size-2.5 shrink-0 rounded-sm" style={{ background: d.color }} />
              <span className="min-w-0 flex-1 truncate text-muted">{d.label}</span>
              <span className="font-semibold tabular-nums text-navy">{format(d.value)}</span>
              <span className="w-11 text-right text-xs tabular-nums text-muted">{sum ? `${Math.round((d.value / sum) * 100)}%` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A trend at a glance inside a stat card: no axes, the last point marked. */
export function Sparkline({ values, width = 88, height = 30, className }: { values: number[]; width?: number; height?: number; className?: string }) {
  if (values.length < 2) return null;
  const min = Math.min(...values), max = Math.max(...values), span = max - min || 1, pad = 3;
  const pts = values.map((v, i) => [pad + (i / (values.length - 1)) * (width - 2 * pad), height - pad - ((v - min) / span) * (height - 2 * pad)] as const);
  const line = pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
  const [lx, ly] = pts[pts.length - 1]!;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className={cn('shrink-0 overflow-visible', className)} aria-hidden>
      <polygon points={`${pad},${height} ${line} ${width - pad},${height}`} fill="var(--chart-1)" opacity={0.12} />
      <polyline points={line} fill="none" stroke="var(--chart-1)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={lx} cy={ly} r={3} fill="var(--chart-1)" stroke="var(--kpi-a)" strokeWidth={1.5} />
    </svg>
  );
}

/** «▲ 12% so với tháng trước», green when the move is good, red when bad; colour is backed by the arrow and the words. */
export function Delta({ now, before, upIsGood = true, vs, points, unit, className }: { now: number; before: number; upIsGood?: boolean; vs?: string; className?: string;
  /** For figures that already are percentages: «▲ 10 điểm» rather than a percentage of a percentage. */
  points?: boolean;
  /** For small counts, where a percentage swings wildly: «▲ 31 việc xong». */
  unit?: string;
}) {
  if (!Number.isFinite(now) || !Number.isFinite(before)) return null;
  const diff = now - before;
  const flat = diff === 0;
  const good = flat ? null : (diff > 0) === upIsGood;
  const arrow = diff > 0 ? '▲' : '▼';
  const text = flat ? 'Không đổi' : points || unit ? `${arrow} ${plain.format(Math.abs(diff))} ${unit ?? 'điểm'}` : before === 0 ? (diff > 0 ? 'Mới phát sinh' : `${arrow} từ 0`) : `${arrow} ${plain.format(Math.abs((diff / Math.abs(before)) * 100))}%`;
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1 text-xs', className)}>
      <span className={cn('shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-semibold tabular-nums', good === null ? 'bg-surface-2 text-muted' : good ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>{text}</span>
      {vs && <span className="line-clamp-2 text-muted">{vs}</span>}
    </span>
  );
}
