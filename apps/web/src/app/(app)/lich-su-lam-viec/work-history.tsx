'use client';

import { Badge, DataTable, PageHeader, useData, type Column, type Tone } from '@home/ui';
import { useRouter } from 'next/navigation';
import { vnDate } from '@/lib/schedule';

interface Row { userId: string; code: string; name: string; on: string; until: string | null; kind: string; detail: string; ref: string }
const TONE: Record<string, Tone> = { 'Vào làm': 'success', 'Nghỉ việc': 'neutral', 'Vị trí': 'info', 'Hợp đồng': 'violet', 'Bậc lương': 'warning', 'Quyết định': 'danger' };

/** HD13 «Lịch sử làm việc của NLĐ» of the Khối's HCNS app: every step of each person's time here, by date. */
export function WorkHistory() {
  const router = useRouter();
  const { data, loading } = useData<Row[]>('/api/ops-reports/work-history');
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã NV', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Người lao động', value: (r) => r.name, filter: true },
    { id: 'on', header: 'Từ ngày', kind: 'date', value: (r) => vnDate(r.on) },
    { id: 'until', header: 'Đến ngày', kind: 'date', value: (r) => (r.until ? vnDate(r.until) : null) },
    { id: 'kind', header: 'Sự kiện', kind: 'status', value: (r) => r.kind, cell: (r) => <Badge tone={TONE[r.kind] ?? 'neutral'}>{r.kind}</Badge> },
    { id: 'detail', header: 'Nội dung', value: (r) => r.detail },
    { id: 'ref', header: 'Số QĐ / HĐ', value: (r) => r.ref, optional: true },
  ];
  return (
    <>
      <PageHeader title="Lịch sử làm việc của NLĐ" description={data && `${new Set(data.map((r) => r.userId)).size} người`} />
      {/* read only: a row opens the person's staff file. */}
      <DataTable columns={cols} rows={data} loading={loading} paging="local" rowKey={(r) => `${r.userId}${r.kind}${r.on}${r.ref}`} onRowClick={(r) => router.push(`/ho-so-nhan-su/${r.userId}`)} emptyText="Chưa có lịch sử" />
    </>
  );
}
