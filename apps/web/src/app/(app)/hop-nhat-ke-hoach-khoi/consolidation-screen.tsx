'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, downloadXlsx, Field, PageHeader, RowAction, Select, Skeleton, StatCard, toast, type Column } from '@home/ui';
import { Building2, Download, Eye, Stamp, TrendingUp, Wallet } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { amount, FISCAL_MONTHS, fiscalYearOf, fiscalYearOptions, PLAN_STATUS, thisMonth } from '@/lib/finance';
import type { AnnualRow } from '../ke-hoach-nam/annual-plans-screen';

interface Entity { code: string; name: string; plan: AnnualRow | null }
interface Data {
  year: number; basis: 'OFFICIAL' | 'LATEST'; ready: boolean; missing: { code: string; name: string }[]; entities: Entity[];
  monthly: { cashIn: string[]; cashOut: string[]; opening: string[]; closing: string[] }; totals: { cashIn: string; cashOut: string; net: string; closing: string };
  groups: { IN: { group: string; amount: string }[]; OUT: { group: string; amount: string }[] };
}
type Line = { label: string; cells: string[] };

/**
 * FIN-AN02 «Hợp nhất KH năm theo khối» (scope BLOCK) and FIN-AN03 «Hợp nhất KH năm Tập đoàn» (scope GROUP): every legal
 * entity of the Khối with its plan, rolled up month by month. The Tập đoàn view is the same data under the Khối's heading.
 */
export function ConsolidationScreen({ scope }: { scope: 'BLOCK' | 'GROUP' }) {
  const router = useRouter();
  const [year, setYear] = useState(String(fiscalYearOf(thisMonth())));
  const [basis, setBasis] = useState<'OFFICIAL' | 'LATEST'>('OFFICIAL');
  const [data, setData] = useState<Data>();
  useEffect(() => { setData(undefined); api<Data>(`/api/finance/annual-plans/consolidation?year=${year}&basis=${basis}`).then(setData, (e: Error) => toast.error(e.message)); }, [year, basis]);
  const shown = !!data && (data.ready || data.basis === 'LATEST');
  const v = (x: string | undefined) => (shown ? amount(x) : '—');
  const lines: Line[] = data ? [
    { label: 'Dòng thu', cells: data.monthly.cashIn }, { label: 'Dòng chi', cells: data.monthly.cashOut },
    { label: 'Dòng tiền ròng', cells: data.monthly.cashIn.map((x, i) => String(Number(x) - Number(data.monthly.cashOut[i]))) }, { label: 'Tồn cuối kỳ', cells: data.monthly.closing },
  ] : [];
  const monthCols: Column<Line>[] = [{ id: 'l', header: 'Chỉ tiêu', value: (l) => l.label }, ...FISCAL_MONTHS.map((m, i) => ({ id: m, header: m, kind: 'number' as const, value: (l: Line) => v(l.cells[i]) }))];
  const entityCols: Column<Entity>[] = [
    ...(scope === 'GROUP' ? [{ id: 'block', header: 'Khối', value: () => 'Khối Home' }] : []),
    { id: 'name', header: 'Pháp nhân', value: (e) => e.name },
    { id: 'in', header: 'Tổng thu', kind: 'number', value: (e) => (e.plan ? amount(e.plan.totals.cashIn) : '—') },
    { id: 'out', header: 'Tổng chi', kind: 'number', value: (e) => (e.plan ? amount(e.plan.totals.cashOut) : '—') },
    { id: 'net', header: 'Dòng tiền ròng', kind: 'number', value: (e) => (e.plan ? amount(e.plan.totals.net) : '—') },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (e) => (e.plan ? <Badge tone={PLAN_STATUS[e.plan.status].tone}>{`${PLAN_STATUS[e.plan.status].label} · v${e.plan.version}`}</Badge> : <Badge tone="danger">Chưa có kế hoạch</Badge>) },
    { id: 'open', header: '', kind: 'actions', cell: (e) => e.plan && <RowAction label="Xem đơn vị" icon={<Eye />} onClick={() => router.push(`/ke-hoach-nam/${e.plan!.id}`)} /> },
  ];
  const groupCols: Column<{ group: string; amount: string }>[] = [{ id: 'g', header: 'Nhóm dòng tiền', value: (r) => r.group }, { id: 'a', header: 'Giá trị', kind: 'number', value: (r) => amount(r.amount) }];
  const planned = data?.entities.filter((e) => e.plan).length ?? 0, approved = data?.entities.filter((e) => e.plan?.status === 'APPROVED').length ?? 0;
  return (
    <>
      <PageHeader title={scope === 'BLOCK' ? 'Hợp nhất kế hoạch năm theo khối' : 'Hợp nhất kế hoạch năm Tập đoàn'} actions={<Button size="sm" disabled={!shown} onClick={() => data && downloadXlsx(`Hop-nhat-ke-hoach-nam-${data.year}`, ['Chỉ tiêu', ...FISCAL_MONTHS], lines.map((l) => [l.label, ...l.cells.map(Number)]))}><Download />Xuất Excel</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Năm tài chính" htmlFor="year"><div className="w-48"><Select id="year" value={year} options={fiscalYearOptions()} onChange={setYear} /></div></Field>
        <Field label="Nguồn hợp nhất" htmlFor="basis"><div className="w-72"><Select id="basis" value={basis} options={[{ value: 'OFFICIAL', label: 'Chính thức · chỉ kế hoạch đã duyệt' }, { value: 'LATEST', label: 'Bản làm việc · phiên bản mới nhất' }]} onChange={(x) => setBasis(x as 'OFFICIAL' | 'LATEST')} /></div></Field>
      </div>
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          {!shown && <p className="rounded-md border border-danger bg-danger-soft px-4 py-3 text-sm text-danger">Thiếu kế hoạch đã duyệt của {data.missing.length} pháp nhân: {data.missing.map((x) => x.name).join(', ')}. Hợp nhất chính thức chưa cộng số liệu một phần.</p>}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Đơn vị đã lập" value={`${planned}/${data.entities.length}`} icon={Building2} tone="info" />
            <StatCard label="Đã duyệt" value={`${approved}/${data.entities.length}`} icon={Stamp} tone="success" />
            <StatCard label="Tổng dòng thu" value={v(data.totals.cashIn)} icon={TrendingUp} tone="info" />
            <StatCard label="Dòng tiền ròng" value={v(data.totals.net)} icon={Wallet} tone="violet" />
          </div>
          {/* short list: four rows, the months are columns */}
          <Card><CardHeader title="Dòng tiền hợp nhất theo tháng" /><CardContent><DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={monthCols} rows={lines} rowKey={(l) => l.label} /></CardContent></Card>
          {/* read only: the plan of each entity is opened from its row */}
          <Card><CardHeader title={scope === 'BLOCK' ? 'Pháp nhân trong khối' : 'Khối và pháp nhân'} /><CardContent><DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={entityCols} rows={data.entities} paging="local" rowKey={(e) => e.code} emptyText="Chưa có pháp nhân đang hoạt động" /></CardContent></Card>
          {shown && <div className="grid gap-5 xl:grid-cols-2">
            {/* short list: the cash-flow groups of one direction */}
            <Card><CardHeader title="Dòng thu theo nhóm" /><CardContent><DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={groupCols} rows={data.groups.IN} rowKey={(r) => r.group} emptyText="Không có dòng thu" /></CardContent></Card>
            {/* short list: the cash-flow groups of one direction */}
            <Card><CardHeader title="Dòng chi theo nhóm" /><CardContent><DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={groupCols} rows={data.groups.OUT} rowKey={(r) => r.group} emptyText="Không có dòng chi" /></CardContent></Card>
          </div>}
        </div>
      )}
    </>
  );
}
