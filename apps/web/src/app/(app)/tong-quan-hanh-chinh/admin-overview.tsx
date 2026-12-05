'use client';

import { Badge, BarsChart, Card, CardContent, CardHeader, DataTable, formatMoneyShort, PageHeader, Select, Skeleton, StatCard, useData, type Column } from '@home/ui';
import { Boxes, CalendarDays, PenLine, UtensilsCrossed } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { monthLabel, monthOptions, thisMonth } from '@/lib/finance';

interface Overview {
  month: string;
  todo: { label: string; count: number; href: string }[];
  kpis: { label: string; value: number; unit: string; href: string }[];
  today: { at: string; end: string; kind: string; what: string; where: string; who: string; status: string }[];
  costs: { month: string; meals: number; mail: number; vehicles: number; events: number }[];
}
type Slot = Overview['today'][number];
const ICONS = [Boxes, PenLine, UtensilsCrossed, CalendarDays];
const time = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

/** d:HC «Tổng quan Hành chính» of the Khối's HCNS app: work waiting, the month's figures, today's rooms and cars, spend. */
export function AdminOverview() {
  const router = useRouter();
  const [month, setMonth] = useState(thisMonth());
  const { data } = useData<Overview>(`/api/ops-reports/admin?month=${month}`);
  const cols: Column<Slot>[] = [
    { id: 'at', header: 'Giờ', kind: 'code', value: (s) => `${time(s.at)}–${time(s.end)}` },
    { id: 'kind', header: 'Loại', cell: (s) => <Badge tone={s.kind === 'Xe' ? 'info' : 'violet'}>{s.kind}</Badge> },
    { id: 'what', header: 'Nội dung', value: (s) => s.what },
    { id: 'where', header: 'Phòng / xe', value: (s) => s.where },
    { id: 'who', header: 'Người đăng ký', value: (s) => s.who },
  ];
  return (
    <>
      <PageHeader title="Tổng quan Hành chính" description={`Kỳ ${monthLabel(month)}`} actions={<div className="w-44"><Select value={month} options={monthOptions()} onChange={setMonth} /></div>} />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {data.kpis.map((k, i) => <StatCard key={k.label} label={k.label} value={String(k.value)} hint={k.unit} icon={ICONS[i]} tone={i === 1 && k.value ? 'warning' : 'info'} onClick={() => router.push(k.href)} />)}
          </div>
          <div className="mb-4 grid gap-4 xl:grid-cols-3">
            <Card>
              <CardHeader title="Việc cần xử lý" />
              <CardContent className="grid gap-1 py-2">
                {data.todo.map((t) => (
                  <button key={t.label} type="button" onClick={() => router.push(t.href)} className="flex items-center justify-between rounded-md px-2 py-2 text-left text-sm hover:bg-surface-2">
                    <span>{t.label}</span><b className={t.count ? 'text-warning' : 'text-muted'}>{t.count}</b>
                  </button>
                ))}
              </CardContent>
            </Card>
            <Card className="xl:col-span-2">
              <CardHeader title="Chi phí hành chính 6 tháng" />
              <CardContent>
                <BarsChart data={data.costs.map((c) => ({ ...c, m: `T${Number(c.month.slice(5))}` }))} x="m" stacked height={220} format={formatMoneyShort}
                  series={[{ key: 'meals', label: 'Suất ăn' }, { key: 'mail', label: 'Chuyển phát' }, { key: 'vehicles', label: 'Xe' }, { key: 'events', label: 'Sự kiện' }]} />
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader title="Lịch hôm nay" />
            {/* short list: today's rooms and cars, a handful at most. read only: the rows open nothing. */}
            <CardContent><DataTable columns={cols} rows={data.today} rowKey={(s) => `${s.kind}${s.at}${s.where}`} emptyText="Hôm nay không có lịch phòng họp hay xe" /></CardContent>
          </Card>
        </>
      )}
    </>
  );
}
