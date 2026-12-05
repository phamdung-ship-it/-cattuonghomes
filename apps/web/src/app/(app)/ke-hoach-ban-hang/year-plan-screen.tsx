'use client';

import { BarsChart, Card, CardContent, CardHeader, DataTable, formatMoneyShort, PageHeader, Select, Skeleton, StatCard, Tabs, useData, type Column } from '@home/ui';
import { CalendarRange, HandCoins, KeyRound, Store } from 'lucide-react';
import { useState } from 'react';
import { dong, useSaleProject } from '@/lib/sales';
import { ScenarioScreen } from './scenario-screen';

interface Month { month: string; debt: number; newSale: number; lease: number }
interface Plan { year: string; today: string; months: Month[]; totals: { debt: number; newSale: number; lease: number; ledgerDebt?: number } }
const THIS_YEAR = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 4);

/** Their «Kế hoạch dòng thu năm»: contract debt still to collect, new sales and rent, month by month; our sale scenario is its tab. */
export function YearPlanScreen() {
  const [tab, setTab] = useState<'plan' | 'scenario'>('plan');
  const { projects } = useSaleProject();
  const [year, setYear] = useState(THIS_YEAR);
  const [project, setProject] = useState('');
  const { data } = useData<Plan>(tab === 'plan' ? `/api/sale/year-plan?year=${year}${project ? `&project=${project}` : ''}` : null);
  if (tab === 'scenario') return <><Tabs className="mb-3" value={tab} onChange={setTab} tabs={TABS} /><ScenarioScreen /></>;
  const t = data?.totals;
  const sum = t ? t.debt + t.newSale + t.lease : 0;
  const rowTotal = (m: Month) => m.debt + m.newSale + m.lease;
  const cols: Column<Month>[] = [
    { id: 'm', header: 'Tháng', value: (m) => `T${Number(m.month.slice(5))}/${m.month.slice(0, 4)}`, footer: 'Cả năm' },
    { id: 'debt', header: 'Thu công nợ còn lại', kind: 'money', value: (m) => m.debt, footer: t?.debt.toLocaleString('vi-VN') },
    { id: 'new', header: 'Thu bán mới', kind: 'money', value: (m) => m.newSale, footer: t?.newSale.toLocaleString('vi-VN') },
    { id: 'lease', header: 'Thu cho thuê', kind: 'money', value: (m) => m.lease, footer: t?.lease.toLocaleString('vi-VN') },
    { id: 'all', header: 'Tổng kế hoạch', kind: 'money', value: rowTotal, footer: sum.toLocaleString('vi-VN') },
  ];
  return (
    <>
      <PageHeader title="Kế hoạch dòng thu năm" description="Công nợ còn lại · Bán mới · Cho thuê" actions={<div className="flex flex-wrap gap-2">
        <div className="w-32"><Select value={year} options={[-1, 0, 1, 2].map((d) => String(Number(THIS_YEAR) + d)).map((y) => ({ value: y, label: `Năm ${y}` }))} onChange={setYear} /></div>
        <div className="w-64"><Select value={project} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} onChange={setProject} /></div>
      </div>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={TABS} />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Tổng kế hoạch trong kỳ" value={formatMoneyShort(sum)} hint={`01/01/${year} đến 31/12/${year}`} icon={CalendarRange} tone="info" />
            <StatCard label="Thu công nợ còn lại" value={formatMoneyShort(t!.debt)} hint={t!.ledgerDebt ? `hợp đồng lập trên app · ngoài ra theo sổ công nợ trước khi có app ${formatMoneyShort(t!.ledgerDebt)}` : 'theo lịch thanh toán hợp đồng'} icon={HandCoins} tone="warning" />
            <StatCard label="Thu bán mới" value={formatMoneyShort(t!.newSale)} hint="dòng bán mới của kế hoạch tháng" icon={Store} tone="success" />
            <StatCard label="Thu cho thuê" value={formatMoneyShort(t!.lease)} hint="kỳ tiền thuê chưa thu" icon={KeyRound} tone="violet" />
          </div>
          <Card className="mb-4">
            <CardHeader title="Phân bổ dòng thu theo tháng" />
            <CardContent><BarsChart data={data.months.map((m) => ({ m: `T${Number(m.month.slice(5))}`, debt: m.debt, newSale: m.newSale, lease: m.lease }))} x="m" stacked format={dong} series={[{ key: 'debt', label: 'Thu công nợ còn lại' }, { key: 'newSale', label: 'Thu bán mới' }, { key: 'lease', label: 'Thu cho thuê' }]} height={280} /></CardContent>
          </Card>
          {/* short list: the twelve months of the year. */}
          <DataTable columns={cols} rows={data.months} rowKey={(m) => m.month} />
        </>
      )}
    </>
  );
}

const TABS = [{ value: 'plan' as const, label: 'Kế hoạch dòng thu năm' }, { value: 'scenario' as const, label: 'Kịch bản bán hàng năm sau' }];
