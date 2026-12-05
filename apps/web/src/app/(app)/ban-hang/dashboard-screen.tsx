'use client';

import { BarsChart, Card, CardContent, CardHeader, DataTable, DonutChart, formatMoneyShort, PageHeader, Skeleton, StatCard, Tabs, useData } from '@home/ui';
import { AlarmClock, Building2, CalendarClock, FileSignature, HandCoins, UserCheck, UserPlus, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { OverviewScreen } from './overview-screen';
import { dong, LEAD_SOURCE, left, money, useSaleProject } from '@/lib/sales';
import type { SalesFigures } from './figures';

interface Trend { month: string; leads: number; qualified: number; deposits: number; contracts: number; signed: string; received: string; planned: string; overdue: string }
interface Data {
  today: SalesFigures; month: SalesFigures; yesterday: SalesFigures; trend: Trend[];
  lights: { planYellow: number; planRed: number; stockMonthsRed: number; cancelYellow: number; ratingYellow: number };
  expiring: { id: string; code: string; unit: string; customer: string; expiresAt: string }[];
  slow: { id: string; code: string; unit: string; customer: string; days: number }[];
  overdue: { contractId: string; contract: string; customer: string; phone: string; unit: string; no: number; owed: string; late: number }[];
}

/** BC-D-02 «Dashboard bán hàng – thu tiền», live: the day's flow, the month's indicators against Phụ lục F, and what needs a call today. */
export function SalesDashboard({ tabs }: { tabs?: ReactNode }) {
  const { project, picker } = useSaleProject();
  const { data } = useData<Data>(project ? `/api/sale/dashboard?project=${project}` : null);
  const router = useRouter();
  if (!data) return <><PageHeader title="Tổng quan điều hành" actions={picker} />{tabs}<Skeleton className="h-96" /></>;
  const t = data.today, m = data.month, l = data.lights, y = data.yesterday;
  const tr = data.trend, prev = tr[tr.length - 2];
  const vsDay = (now: number, before: number, upIsGood = true) => ({ now, before, upIsGood, vs: 'so với hôm qua' });
  const vsMonth = (key: keyof Trend, upIsGood = true) => prev && { now: Number(tr[tr.length - 1]![key]), before: Number(prev[key]), upIsGood, vs: 'so với tháng trước' };
  const series = (key: keyof Trend) => tr.map((r) => Number(r[key]));
  const monthRows = tr.map((r) => ({ m: `T${Number(r.month.slice(5))}`, signed: Number(r.signed), received: Number(r.received), planned: Number(r.planned) }));
  const sources = [...m.leads.bySource].sort((a, b) => b.leads - a.leads).map((r) => ({ source: LEAD_SOURCE[r.source] ?? r.source, leads: r.leads, qualified: r.qualified }));
  const bands = ['1-10', '11-30', '31-90', '>90'].map((b) => ({ band: `${b} ngày`, amount: Number(m.debt.bands[b]?.amount ?? 0) }));
  const over30 = Number(m.debt.bands['31-90']?.amount ?? 0) + Number(m.debt.bands['>90']?.amount ?? 0);
  const ind = (label: string, value: string, bad: 'red' | 'yellow' | null, hint?: string) => (
    <div className="rounded-lg border border-border p-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={`text-lg font-semibold ${bad === 'red' ? 'text-danger' : bad === 'yellow' ? 'text-warning' : 'text-navy'}`}>{value}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
  const rate = (v: number | null, yellow: number, red: number) => (v === null ? null : v < red ? 'red' : v < yellow ? 'yellow' : null);
  return (
    <>
      <PageHeader title="Tổng quan điều hành" actions={picker} />
      {tabs}
      <div className="mb-2 text-sm font-medium text-navy">Hôm nay</div>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Khách tiềm năng mới" value={String(t.leads.total)} change={vsDay(t.leads.total, y.leads.total)} icon={UserPlus} tone="info" onClick={() => router.push('/lead')} />
        <StatCard label="Khách tiềm năng đủ điều kiện" value={String(t.leads.qualified)} change={vsDay(t.leads.qualified, y.leads.qualified)} icon={UserCheck} tone="violet" onClick={() => router.push('/lead')} />
        <StatCard label="Giữ chỗ" value={String(t.deals.holds)} change={vsDay(t.deals.holds, y.deals.holds)} icon={CalendarClock} tone="warning" onClick={() => router.push('/booking')} />
        <StatCard label="Đặt cọc" value={String(t.deals.deposits)} change={vsDay(t.deals.deposits, y.deals.deposits)} icon={HandCoins} tone="success" onClick={() => router.push('/booking')} />
        <StatCard label="Hợp đồng mua bán đã ký" value={String(t.deals.contracts)} change={vsDay(t.deals.contracts, y.deals.contracts)} icon={FileSignature} tone="info" onClick={() => router.push('/hop-dong-ban')} />
        <StatCard label="Tiền thu" value={money(t.receipts.actual) || '0'} change={vsDay(Number(t.receipts.actual), Number(y.receipts.actual))} icon={Wallet} tone="success" onClick={() => router.push('/thu-tien')} />
        <StatCard label="Sản phẩm còn" value={String(t.stock.available)} hint={Number(t.stock.availableValue) ? `${money(t.stock.availableValue)} giá trị` : undefined} icon={Building2} tone="info" onClick={() => router.push('/bang-hang')} />
        <StatCard label="Khách quá hạn" value={String(t.debt.customers)} change={vsDay(t.debt.customers, y.debt.customers, false)} hint={Number(t.debt.overdue) ? `${money(t.debt.overdue)} quá hạn` : undefined} icon={AlarmClock} tone={t.debt.customers ? 'danger' : 'success'} onClick={() => router.push('/tien-do-thanh-toan')} />
      </div>
      <div className="mb-2 text-sm font-medium text-navy">Tháng này</div>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Doanh số ký" value={formatMoneyShort(Number(m.deals.contractValue))} change={vsMonth('signed')} trend={series('signed')} icon={FileSignature} tone="info" onClick={() => router.push('/hop-dong-ban')} />
        <StatCard label="Tiền thu" value={formatMoneyShort(Number(m.receipts.actual))} change={vsMonth('received')} trend={series('received')} icon={Wallet} tone="success" onClick={() => router.push('/thu-tien')} />
        <StatCard label="Khách tiềm năng mới" value={String(m.leads.total)} change={vsMonth('leads')} trend={series('leads')} icon={UserPlus} tone="violet" onClick={() => router.push('/lead')} />
        <StatCard label="Đặt cọc" value={String(m.deals.deposits)} change={vsMonth('deposits')} trend={series('deposits')} icon={HandCoins} tone="warning" onClick={() => router.push('/booking')} />
      </div>
      <div className="mb-5 grid gap-4 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader title="Doanh số ký và tiền thu 6 tháng" description="Tiền thu so với số đến hạn trong tháng" />
          <CardContent>
            <BarsChart data={monthRows} x="m" series={[{ key: 'signed', label: 'Doanh số ký' }, { key: 'planned', label: 'Đến hạn thu' }, { key: 'received', label: 'Đã thu' }]} format={dong} height={260} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Giỏ hàng" description="Theo trạng thái sản phẩm hôm nay" />
          <CardContent>
            <DonutChart
              data={[{ label: 'Còn bán', value: t.stock.available }, { label: 'Đang giữ chỗ, cọc', value: t.stock.reserved }, { label: 'Đã bán', value: t.stock.sold }, { label: 'Chưa mở bán', value: t.stock.notLaunched }]}
              total={{ value: String(t.stock.available + t.stock.reserved + t.stock.sold + t.stock.notLaunched), label: 'sản phẩm' }}
              onSelect={() => router.push('/bang-hang')}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Khách tiềm năng tháng này theo kênh" />
          <CardContent>
            {sources.length ? <BarsChart data={sources} x="source" horizontal series={[{ key: 'leads', label: 'Khách tiềm năng' }, { key: 'qualified', label: 'Đủ điều kiện' }]} height={Math.max(160, sources.length * 40)} /> : <p className="py-10 text-center text-sm text-muted">Chưa có khách tiềm năng trong tháng</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Công nợ quá hạn theo tuổi nợ" description={`${m.debt.customers} khách · ${money(m.debt.overdue) || '0'}`} />
          <CardContent>
            <BarsChart data={bands} x="band" series={[{ key: 'amount', label: 'Quá hạn', color: 'var(--chart-2)' }]} format={dong} height={200} onSelect={() => router.push('/tien-do-thanh-toan')} />
          </CardContent>
        </Card>
      </div>
      <div className="mb-2 text-sm font-medium text-navy">Chỉ tiêu tháng</div>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {ind('Doanh số / kế hoạch', m.plan.rate === null ? 'Chưa có kế hoạch' : `${m.plan.rate.toLocaleString('vi-VN')}%`, rate(m.plan.rate, l.planYellow, l.planRed), `${money(m.plan.signed)} / ${money(m.plan.revenue) || '0'}`)}
        {ind('Thu đúng hạn', m.receipts.onTimeRate === null ? '—' : `${m.receipts.onTimeRate.toLocaleString('vi-VN')}%`, rate(m.receipts.onTimeRate, l.planYellow, l.planRed), `thu tháng ${money(m.receipts.actual) || '0'} / đến hạn ${money(m.receipts.planned) || '0'}`)}
        {ind('Tồn kho', m.stock.months === null ? `${m.stock.available} sản phẩm` : `${m.stock.months.toLocaleString('vi-VN')} tháng`, m.stock.months !== null && m.stock.months > l.stockMonthsRed ? 'red' : null, `bán ${m.stock.perMonth.toLocaleString('vi-VN')} sản phẩm/tháng`)}
        {ind('Công nợ quá 30 ngày', money(over30) || '0', over30 > 0 ? 'red' : null, `${m.debt.customers} khách quá hạn`)}
        {ind('Chi phí / khách tiềm năng', Number(m.marketing.perLead ?? 0) > 0 ? dong(m.marketing.perLead) : '—', null, `chuyển đổi ${m.marketing.conversion ?? 0}%`)}
        {ind('Tỷ lệ hủy cọc', m.deals.cancelRate === null ? '—' : `${m.deals.cancelRate.toLocaleString('vi-VN')}%`, m.deals.cancelRate !== null && m.deals.cancelRate > l.cancelYellow ? 'yellow' : null, `${m.deals.cancelledDeposits}/${m.deals.deposits} cọc`)}
        {ind('Hài lòng khách hàng', m.care.rating === null ? '—' : `${m.care.rating.toLocaleString('vi-VN')}/5`, m.care.rating !== null && m.care.rating < l.ratingYellow ? 'yellow' : null)}
        {ind('Khiếu nại tồn quá 7 ngày', String(m.care.complaintsOver7), m.care.complaintsOver7 > 0 ? 'red' : null)}
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Card>
          <CardHeader title="Giữ chỗ sắp hết hạn" />
          <CardContent>
            <DataTable columns={[
              { id: 'u', header: 'Căn', cell: (r) => <Link className="text-link" href={`/booking?id=${r.id}`}>{r.unit}</Link> },
              { id: 'c', header: 'Khách', value: (r) => r.customer },
              { id: 'l', header: 'Còn', cell: (r) => <span className="text-danger">{left(r.expiresAt)}</span> },
            ]} rows={data.expiring} rowKey={(r) => r.id} emptyText="Không có" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Đã cọc quá 3 ngày chưa ký" />
          <CardContent>
            <DataTable columns={[
              { id: 'u', header: 'Căn', cell: (r) => <Link className="text-link" href={`/hop-dong-ban/${r.id}`}>{r.unit}</Link> },
              { id: 'c', header: 'Khách', value: (r) => r.customer },
              { id: 'd', header: 'Từ khi cọc', cell: (r) => <span className="text-danger">{r.days} ngày</span> },
            ]} rows={data.slow} rowKey={(r) => r.id} emptyText="Không có" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Khách quá hạn cần gọi" />
          <CardContent>
            <DataTable columns={[
              { id: 'c', header: 'Khách', cell: (r) => <div><Link className="text-link" href={`/hop-dong-ban/${r.contractId}`}>{r.customer}</Link><div className="text-xs text-muted">{r.phone} · {r.unit}</div></div> },
              { id: 'o', header: 'Còn nợ', kind: 'money', value: (r) => Number(r.owed) },
              { id: 'l', header: 'Quá hạn', cell: (r) => <span className="text-danger">{r.late} ngày</span> },
            ]} rows={data.overdue} paging="local" rowKey={(r) => `${r.contractId}-${r.no}`} emptyText="Không có" />
          </CardContent>
        </Card>
      </div>
    </>
  );
}

/** The Khối's «Tổng quan điều hành» first; the live BC-D-02 day view (Phụ lục F thresholds) is the second tab. */
export function DashboardScreen() {
  const [tab, setTab] = useState<'overview' | 'day'>('overview');
  const tabs = <Tabs className="mb-4" tabs={[{ value: 'overview', label: 'Tổng quan' }, { value: 'day', label: 'Bán hàng – thu tiền hôm nay' }]} value={tab} onChange={setTab} />;
  return tab === 'overview' ? <><PageHeader title="Tổng quan điều hành" />{tabs}<OverviewScreen /></> : <SalesDashboard tabs={tabs} />;
}
