'use client';

import { BarsChart, Button, Card, CardContent, CardHeader, Checkbox, DataTable, formatMoneyShort, PageHeader, Skeleton, StatCard, useData } from '@home/ui';
import { Building2, RotateCcw, ShoppingBag, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { dong } from '@/lib/sales';
import type { StockData } from '../hang-ton-kho/stock-screen';

const year = new Date().getFullYear() + 1;
// The API averages this year's sales over the months gone so far.
const paceSpan = `01–${String(new Date().getMonth() + 1).padStart(2, '0')}/${year - 1}`;

/** Next year's sales if each project keeps selling at a chosen rate: units sold × the estimated price of its stock. */
export function ScenarioScreen() {
  const { data } = useData<StockData>('/api/sale/stock-report');
  const [rate, setRate] = useState<Record<string, number>>({});
  const [pct, setPct] = useState(0);
  const [withLeased, setWithLeased] = useState(true);
  const defaults = () => Object.fromEntries((data?.projects ?? []).map((p) => [p.code, p.pace]));
  useEffect(() => { if (data) setRate(defaults()); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <><PageHeader title={`Kế hoạch dòng thu năm ${year}`} /><Skeleton className="h-96" /></>;
  const rows = data.projects.filter((p) => p.available + p.leased > 0).map((p) => {
    const stock = p.available + (withLeased ? p.leased : 0);
    const units = Math.min(stock, Math.round((rate[p.code] ?? p.pace) * 12));
    return { ...p, stock, units, revenue: Math.round(units * p.avgPrice * (1 + pct / 100)), left: stock - units };
  });
  const sum = (k: 'units' | 'revenue' | 'left') => rows.reduce((s, r) => s + r[k], 0);

  return (
    <>
      <PageHeader title={`Kế hoạch dòng thu năm ${year}`} actions={<Button size="sm" onClick={() => { setRate(defaults()); setPct(0); setWithLeased(true); }}><RotateCcw />Về mặc định</Button>} />
      <div className="mb-5 grid grid-cols-1 gap-3 md:grid-cols-3">
        <StatCard label={`Căn bán trong ${year}`} value={sum('units').toLocaleString('vi-VN')} icon={ShoppingBag} tone="info" />
        <StatCard label="Doanh số dự kiến" value={formatMoneyShort(sum('revenue'))} icon={Wallet} tone="success" />
        <StatCard label={`Còn tồn cuối ${year}`} value={sum('left').toLocaleString('vi-VN')} icon={Building2} tone={sum('left') ? 'warning' : 'success'} />
      </div>
      <div className="mb-4 grid gap-4 xl:grid-cols-[1fr_1.2fr]">
        <Card>
          <CardHeader title="Giả định" description={`Mặc định: tốc độ bán bình quân ${paceSpan} của từng dự án`} />
          <CardContent className="space-y-4">
            {rows.map((r) => (
              <label key={r.code} className="block">
                <div className="mb-1 flex items-baseline justify-between text-sm"><span>{r.code} · {r.name}</span><span className="tabular-nums font-medium text-navy">{(rate[r.code] ?? r.pace).toLocaleString('vi-VN')} căn/tháng</span></div>
                <input type="range" className="w-full accent-[var(--color-primary)]" min={0} max={Math.max(10, Math.ceil(r.stock / 12), Math.ceil(r.pace * 2))} step={0.5} value={rate[r.code] ?? r.pace} onChange={(e) => setRate({ ...rate, [r.code]: Number(e.target.value) })} />
              </label>
            ))}
            <label className="block">
              <div className="mb-1 flex items-baseline justify-between text-sm"><span>Giá bán so với giá ước tính</span><span className="tabular-nums font-medium text-navy">{pct > 0 ? '+' : ''}{pct}%</span></div>
              <input type="range" className="w-full accent-[var(--color-primary)]" min={-20} max={20} step={1} value={pct} onChange={(e) => setPct(Number(e.target.value))} />
            </label>
            <Checkbox checked={withLeased} onChange={setWithLeased}>Tính cả căn đang cho thuê (tiền thuê chưa thu sẽ mất khi bán)</Checkbox>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={`Doanh số ${year} theo dự án`} />
          <CardContent>
            <BarsChart data={rows.map((r) => ({ p: r.code, revenue: r.revenue }))} x="p" format={dong} series={[{ key: 'revenue', label: 'Doanh số dự kiến' }]} height={280} />
          </CardContent>
        </Card>
      </div>
      {/* short list: one row per project of the block. */}
      <DataTable rows={rows} rowKey={(r) => r.code} columns={[
        { id: 'n', header: 'Dự án', value: (r) => `${r.code} · ${r.name}` },
        { id: 's', header: 'Căn tồn', kind: 'number', value: (r) => r.stock },
        { id: 'pace', header: `Tốc độ bình quân ${paceSpan} (căn/tháng)`, kind: 'number', value: (r) => r.pace },
        { id: 'u', header: 'Căn bán', kind: 'number', value: (r) => r.units },
        { id: 'pr', header: 'Giá ước tính bình quân', kind: 'money', value: (r) => r.avgPrice },
        { id: 'rv', header: 'Doanh số', kind: 'money', value: (r) => r.revenue },
        { id: 'l', header: 'Còn tồn', kind: 'number', value: (r) => r.left },
      ]} />
    </>
  );
}
