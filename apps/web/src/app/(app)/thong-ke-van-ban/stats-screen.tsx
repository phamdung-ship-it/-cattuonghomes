'use client';

import { BarsChart, Card, CardContent, CardHeader, DataTable, PageHeader, Select, Skeleton, StatCard, useData } from '@home/ui';
import { CheckCircle2, ClipboardCheck, Hourglass, Megaphone, Send, Timer } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { numbered } from '@/lib/legal-table';
import { statusOf, type LetterStatus } from '@/lib/office';

interface Data {
  year: number; years: number[];
  cards: { waiting: number; late: number; slowSigning: number; toIssue: number; issued: number; reviewDays: number | null; bulletins: number; seenRate: number | null };
  byMonth: { month: string; out: number; in: number }[];
  byUnit: { entity: string; unit: string; kind: string; kindLabel: string; written: number; issued: number }[];
  numbers: { entity: string; kind: string; kindLabel: string; code: string; numbered: number; last: string; voided: number }[];
  byStatus: { direction: 'IN' | 'OUT'; status: LetterStatus; count: number }[];
}

/** Legal spec v3 §2 «Thống kê văn bản»: the year's internal documents by month, unit and kind, the number register and the backlog. */
export function StatsScreen() {
  const router = useRouter();
  const [year, setYear] = useState('');
  const { data } = useData<Data>(`/api/legal/letter-stats${year ? `?year=${year}` : ''}`);
  if (!data) return <><PageHeader title="Thống kê văn bản" /><Skeleton className="h-96" /></>;
  const c = data.cards;
  return (
    <>
      <PageHeader title="Thống kê văn bản" actions={<div className="w-32"><Select value={String(data.year)} options={data.years.map((y) => ({ value: String(y), label: `Năm ${y}` }))} onChange={setYear} /></div>} />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Chờ Pháp chế duyệt" value={String(c.waiting)} hint={c.late ? `${c.late} quá hạn` : undefined} icon={ClipboardCheck} tone={c.late ? 'danger' : 'violet'} onClick={() => router.push('/kiem-duyet-van-ban')} />
        <StatCard label="Đã duyệt, chờ ký quá 5 ngày" value={String(c.slowSigning)} icon={Hourglass} tone="warning" onClick={() => router.push('/kiem-duyet-van-ban')} />
        <StatCard label="Chờ xác nhận phát hành" value={String(c.toIssue)} icon={Send} tone="warning" onClick={() => router.push('/van-thu')} />
        <StatCard label={`Đã phát hành ${data.year}`} value={String(c.issued)} icon={CheckCircle2} tone="success" onClick={() => router.push('/ho-so-luu-tru')} />
        <StatCard label="Thời gian duyệt TB (ngày)" value={c.reviewDays === null ? undefined : String(c.reviewDays)} icon={Timer} tone="info" />
        <StatCard label="Bản tin, tỷ lệ đã xem" value={c.seenRate === null ? undefined : `${c.seenRate}%`} hint={`${c.bulletins} bản tin`} icon={Megaphone} tone="neutral" onClick={() => router.push('/ban-tin-phap-luat/quan-ly')} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Phát hành theo tháng" />
          <CardContent><BarsChart data={data.byMonth} x="month" series={[{ key: 'out', label: 'Đã phát hành' }, { key: 'in', label: 'Văn bản đến' }]} height={240} /></CardContent>
        </Card>
        <Card>
          <CardHeader title="Theo trạng thái" />
          <CardContent>
            {/* short list: a handful of statuses per direction */}
            <DataTable rows={data.byStatus} rowKey={(r) => `${r.direction}-${r.status}`} emptyText="Chưa có văn bản"
              columns={numbered(data.byStatus, [
                { id: 'dir', header: 'Sổ', value: (r) => (r.direction === 'OUT' ? 'Văn bản đi' : 'Văn bản đến') },
                { id: 'status', header: 'Trạng thái', value: (r) => statusOf({ direction: r.direction, status: r.status }).label },
                { id: 'count', header: 'Số văn bản', kind: 'number', value: (r) => r.count },
              ])} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Theo pháp nhân & loại" />
          <CardContent>
            <DataTable rows={data.byUnit} rowKey={(r) => `${r.entity}-${r.unit}-${r.kind}`} paging="local" emptyText="Chưa có văn bản đi"
              columns={numbered(data.byUnit, [
                { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity, filter: true },
                { id: 'unit', header: 'Đơn vị soạn', value: (r) => r.unit, filter: true },
                { id: 'kind', header: 'Loại văn bản', value: (r) => r.kindLabel, filter: true },
                { id: 'w', header: 'Đã soạn', kind: 'number', value: (r) => r.written },
                { id: 'i', header: 'Đã phát hành', kind: 'number', value: (r) => r.issued },
              ])} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title={`Sổ cấp số ${data.year}`} />
          <CardContent>
            {/* short list: one row per entity and document kind numbered this year */}
            <DataTable rows={data.numbers} rowKey={(r) => `${r.entity}-${r.kind}`} emptyText="Chưa cấp số nào"
              columns={numbered(data.numbers, [
                { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity },
                { id: 'kind', header: 'Loại', value: (r) => `${r.kindLabel} (${r.code})` },
                { id: 'numbered', header: 'Đã cấp', kind: 'number', value: (r) => r.numbered },
                { id: 'last', header: 'Số đã cấp tới', value: (r) => r.last },
                { id: 'v', header: 'Số đã huỷ (không cấp lại)', kind: 'number', value: (r) => r.voided },
              ])} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
