'use client';

import { Badge, BarsChart, Card, CardContent, CardHeader, DataTable, formatMoney, PageHeader, Skeleton, StatCard, useData } from '@home/ui';
import { AlarmClock, Banknote, Building2, ClipboardList, Hourglass, Landmark, Scale, ShieldCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { CashCharts } from '@/lib/cash-charts';
import { monthLabel, pct } from '@/lib/finance';
import { ScreenTabs } from '@/components/screen-tabs';

interface Sum { amount: string; committed: string; spent: string; warn: number }
interface Overview {
  project: Sum; operating: Sum;
  waiting: { count: number; amount: string }; payable: { count: number; amount: string; late: number }; advancesLate: number; debtsToCheck: number; loans: { count: number; amount: string; overdue: number }; guaranteesExpiring: number;
  cash: { opening: string; shortfall: { month: string; closing: string; floor: string; urgent: boolean } | null; rows: { month: string; inflow: string; outflow: string; closing: string; short: boolean }[] };
}
const share = (s: Sum) => (Number(s.amount) ? pct(Number(s.committed) / Number(s.amount)) : '—');

/** The landing page of «Tài chính dự án»: what needs a decision or a payment, and where cash runs short. */
export function FinanceOverview() {
  const router = useRouter();
  const { data } = useData<Overview>('/api/finance/overview');
  if (!data) return <><PageHeader title="Bảng điều khiển" /><Skeleton className="h-96" /></>;
  const s = data.cash.shortfall;
  return (
    <>
      <PageHeader title="Bảng điều khiển" />
      <ScreenTabs />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Ngân sách dự án đã cam kết" value={share(data.project)} hint={`${formatMoney(data.project.committed)} / ${formatMoney(data.project.amount)}${data.project.warn ? ` · ${data.project.warn} dòng từ 80%` : ''}`} icon={Building2} tone={data.project.warn ? 'warning' : 'info'} onClick={() => router.push('/ngan-sach')} />
        <StatCard label="Ngân sách hoạt động năm nay" value={share(data.operating)} hint={`${formatMoney(data.operating.committed)} / ${formatMoney(data.operating.amount)}`} icon={ClipboardList} tone={data.operating.warn ? 'warning' : 'info'} onClick={() => router.push('/ngan-sach?tab=operating')} />
        <StatCard label="Đề nghị đang duyệt" value={String(data.waiting.count)} hint={formatMoney(data.waiting.amount)} icon={Hourglass} tone="warning" onClick={() => router.push('/de-nghi-chi')} />
        <StatCard label="Còn phải chi (đã duyệt)" value={String(data.payable.count)} hint={`${formatMoney(data.payable.amount)}${data.payable.late ? ` · ${data.payable.late} quá ngày cần chi` : ''}`} icon={Banknote} tone={data.payable.late ? 'danger' : 'violet'} onClick={() => router.push('/chi-tien')} />
        <StatCard label="Tạm ứng quá hạn hoàn ứng" value={String(data.advancesLate)} icon={AlarmClock} tone={data.advancesLate ? 'danger' : 'success'} onClick={() => router.push('/de-nghi-chi')} />
        <StatCard label="Nợ vay đến hạn 30 ngày" value={String(data.loans.count)} hint={`${formatMoney(data.loans.amount)}${data.loans.overdue ? ` · ${data.loans.overdue} món quá hạn` : ''}`} icon={Landmark} tone={data.loans.overdue ? 'danger' : data.loans.count ? 'warning' : 'success'} onClick={() => router.push('/lich-tra-no')} />
        <StatCard label="Bảo lãnh sắp hết hạn" value={String(data.guaranteesExpiring)} hint="Trong 30 ngày tới hoặc đã hết hạn" icon={ShieldCheck} tone={data.guaranteesExpiring ? 'warning' : 'success'} onClick={() => router.push('/bao-lanh')} />
        <StatCard label="Công nợ chờ xác nhận" value={String(data.debtsToCheck)} icon={Scale} tone={data.debtsToCheck ? 'warning' : 'success'} onClick={() => router.push('/cong-no?tab=misa')} />
      </div>
      <Card className="mb-4">
        <CardHeader title="Ngân sách đã dùng" description="Đã chi, đã cam kết chưa chi và còn lại" />
        <CardContent>
          <BarsChart
            data={[{ k: 'Ngân sách dự án', s: data.project }, { k: 'Ngân sách hoạt động', s: data.operating }].map(({ k, s: b }) => {
              // Shares of each budget, so the small operating budget is as readable as the project one.
              const all = Number(b.amount) || 1, spent = Number(b.spent), committed = Number(b.committed);
              return { k, spent: (spent / all) * 100, committed: (Math.max(0, committed - spent) / all) * 100, left: (Math.max(0, all - committed) / all) * 100 };
            })}
            x="k" horizontal stacked format={(v) => `${v.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`} axisFormat={(v) => `${v}%`} height={150}
            series={[{ key: 'spent', label: 'Đã chi' }, { key: 'committed', label: 'Cam kết chưa chi', color: 'var(--chart-4)' }, { key: 'left', label: 'Còn lại', color: 'var(--surface-2)' }]}
            onSelect={() => router.push('/ngan-sach')}
          />
        </CardContent>
      </Card>
      <CashCharts rows={data.cash.rows} />
      <Card>
        <CardHeader title="Dòng tiền 12 tháng" description={s ? `Thiếu hụt từ ${monthLabel(s.month)}${s.urgent ? ', trong 60 ngày tới' : ''}` : `Số dư hiện có ${formatMoney(data.cash.opening)}`} />
        <CardContent>
          {/* short list: twelve months */}
          {/* read only: computed monthly cash figures; a row only drills into the cash flow screen */}
          <DataTable
            columns={[
              { id: 'm', header: 'Tháng', kind: 'code', value: (r) => monthLabel(r.month) },
              { id: 'in', header: 'Thu', kind: 'number', value: (r) => formatMoney(r.inflow) },
              { id: 'out', header: 'Chi', kind: 'number', value: (r) => formatMoney(r.outflow) },
              { id: 'close', header: 'Cuối kỳ', kind: 'number', cell: (r) => <span className={r.short ? 'font-semibold text-danger' : 'font-semibold'}>{formatMoney(r.closing)}</span> },
              { id: 's', header: '', kind: 'status', cell: (r) => (r.short ? <Badge tone="danger">Thiếu hụt</Badge> : null) },
            ]}
            rows={data.cash.rows}
            rowKey={(r) => r.month}
            onRowClick={() => router.push('/dong-tien')}
          />
        </CardContent>
      </Card>
    </>
  );
}
