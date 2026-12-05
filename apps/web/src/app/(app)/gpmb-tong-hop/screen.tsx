'use client';

import { Badge, Card, CardContent, CardHeader, DataTable, formatMoney, PageHeader, Skeleton, StatCard, useData } from '@home/ui';
import { HandCoins, LandPlot, Users, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Batch {
  id: string; code: string; batch: string; decisionRef: string; decidedOn: string | null; area: number; households: number | null; organizations: number | null; parcels: number | null; householdList: boolean; payments: number;
  lands: { code: string; name: string; group: string; area: number }[]; lines: { costCode: string; description: string; approved: number; paid: number; difference: number }[]; approved: number; paid: number;
}
interface Summary { kpi: { area: number; households: number; organizations: number; approved: number; paid: number }; batches: Batch[]; milestones: { id: string; code: string; displayName: string; status: string; actualOn: string | null; forecastOn: string | null }[] }
const m2 = (n: number) => `${n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} m²`;
const diff = (n: number) => (n < 0 ? <Badge tone="danger">Chi vượt {formatMoney(-n)}</Badge> : formatMoney(n));

/** SCR-T5-08 «GPMB tổng hợp»: area recovered, approved budget against what was paid, per batch. Counts only, never households. */
export function ClearanceScreen() {
  const project = useProject();
  const { data } = useData<Summary>(project.code ? `/api/projects/${project.code}/clearance-summary` : null);
  return (
    <>
      <PageHeader title="GPMB tổng hợp" description={project.current ? project.current.displayName ?? project.current.name : 'Chọn dự án'} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Diện tích thu hồi" value={m2(data.kpi.area)} icon={LandPlot} tone="info" />
            <StatCard label="Lượt hộ · tổ chức" value={`${data.kpi.households} · ${data.kpi.organizations}`} icon={Users} tone="violet" />
            <StatCard label="Kinh phí duyệt" value={formatMoney(data.kpi.approved)} icon={Wallet} tone="success" />
            <StatCard label="Thực chi" value={formatMoney(data.kpi.paid)} hint={data.kpi.paid > data.kpi.approved ? 'Chi vượt kinh phí duyệt' : undefined} icon={HandCoins} tone={data.kpi.paid > data.kpi.approved ? 'danger' : 'success'} />
          </div>
          {!data.batches.length && <p className="text-sm text-muted">Dự án chưa có phương án bồi thường. <Link href="/btht" className="text-primary hover:underline">Mở Bồi thường, hỗ trợ</Link></p>}
          {data.batches.map((b) => (
            <Card key={b.id}>
              <CardHeader title={`Đợt ${b.batch || b.code} · ${b.decisionRef || 'chưa có quyết định'}${b.decidedOn ? ` ngày ${vnDate(b.decidedOn)}` : ''}`} />
              <CardContent className="grid gap-4 xl:grid-cols-[22rem_minmax(0,1fr)]">
                <div className="flex flex-col gap-2 text-sm">
                  <p>{m2(b.area)} · {b.households ?? 0} hộ · {b.organizations ?? 0} tổ chức · {b.parcels ?? 0} thửa · {b.payments} đợt chi</p>
                  <p>Danh sách hộ: <Badge tone={b.householdList ? 'success' : 'neutral'}>{b.householdList ? 'Có' : 'Chưa có'}</Badge></p>
                  {/* short list: the land kinds of one batch */}
                  <DataTable columns={[{ id: 'name', header: 'Loại đất', value: (l) => `${l.code} ${l.name}` }, { id: 'area', header: 'Diện tích', kind: 'number', value: (l) => m2(l.area) }]} rows={b.lands} rowKey={(l) => l.code} emptyText="Chưa nhập diện tích loại đất" />
                </div>
                {/* short list: the cost items of one plan */}
                <DataTable columns={[
                  { id: 'code', header: 'Khoản mục', cell: (l) => <span className="flex flex-col"><span>{l.description}</span><span className="text-xs text-muted">{l.costCode}</span></span>, footer: <b>Cộng</b> },
                  { id: 'approved', header: 'Kinh phí duyệt', kind: 'money', value: (l) => formatMoney(l.approved), footer: <b>{formatMoney(b.approved)}</b> },
                  { id: 'paid', header: 'Đã chi', kind: 'money', value: (l) => formatMoney(l.paid), footer: <b>{formatMoney(b.paid)}</b> },
                  { id: 'diff', header: 'Chênh lệch', kind: 'money', cell: (l) => diff(l.difference), footer: diff(b.approved - b.paid) },
                ]} rows={b.lines} rowKey={(l) => l.costCode} emptyText="Chưa có khoản mục" />
              </CardContent>
            </Card>
          ))}
          {data.milestones.length > 0 && (
            <Card><CardHeader title="Mốc GPMB" /><CardContent className="flex flex-wrap gap-3 text-sm">
              {data.milestones.map((m) => <Link key={m.id} href={`/moc/${m.id}`} className="rounded-md border border-border px-3 py-2 hover:bg-surface"><b>{m.code}</b> {m.displayName} · {m.actualOn ? `xong ${vnDate(m.actualOn)}` : m.forecastOn ? `dự báo ${vnDate(m.forecastOn)}` : 'chưa có ngày'}</Link>)}
            </CardContent></Card>
          )}
        </div>
      )}
    </>
  );
}
