'use client';

import { Badge, Button, DataTable, fold, PageHeader, RowAction, Skeleton, Tabs, useData, type Tone } from '@home/ui';
import { BookMarked, ScanSearch } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';

interface Row { id: string; code: string; subject: string; source: string; groupLabel: string; entity: string; partner: string; value: string | null; round: number; status: string; statusLabel: string; dueOn: string | null }
export const SOURCE_TONE: Record<string, Tone> = { WAITING: 'info', REVIEWING: 'warning', IN_APPROVAL: 'violet', NEEDS_MORE: 'danger', CLEARED: 'success', REREVIEW: 'warning', CANCELLED: 'neutral' };

/** SCR-P03-08 «Thẩm định hợp đồng tích hợp»: every contract sent to Pháp chế, from other modules or from a template, by status. */
export function IntegratedListScreen() {
  const router = useRouter();
  const { data } = useData<{ statuses: Record<string, string>; items: Row[] }>('/api/legal/integrated-reviews');
  const [tab, setTab] = useState('');
  const [q, setQ] = useState('');
  const rows = useMemo(() => (data?.items ?? []).filter((r) => (!tab || r.status === tab) && (!q || fold(`${r.code} ${r.subject} ${r.partner} ${r.entity}`).includes(fold(q)))), [data, tab, q]);
  if (!data) return <><PageHeader title="Thẩm định hợp đồng tích hợp" /><Skeleton className="h-96" /></>;
  const open = (r: Row) => router.push(`/tham-dinh-hop-dong/${r.id}`);
  return (
    <>
      <PageHeader title="Thẩm định hợp đồng tích hợp" actions={<Button size="sm" onClick={() => router.push('/thu-vien-mau')}><BookMarked />Kho mẫu hợp đồng</Button>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: '', label: 'Tất cả', count: data.items.length }, ...Object.entries(data.statuses).map(([value, label]) => ({ value, label, count: data.items.filter((r) => r.status === value).length }))]} />
      <DataTable
        search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, hợp đồng, đối tác…' }}
        rows={rows}
        rowKey={(r) => r.id}
        paging="local"
        onRowClick={open}
        emptyText="Chưa có hợp đồng nào gửi Pháp chế"
        columns={[
          { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
          { id: 'subject', header: 'Hợp đồng', value: (r) => r.subject },
          { id: 'source', header: 'Nguồn', value: (r) => r.source, filter: true },
          { id: 'group', header: 'Loại', value: (r) => r.groupLabel, filter: true },
          { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity, optional: true },
          { id: 'partner', header: 'Đối tác', value: (r) => r.partner, optional: true },
          { id: 'value', header: 'Giá trị', kind: 'money', value: (r) => (r.value ? Number(r.value) : null) },
          { id: 'round', header: 'Vòng', kind: 'number', value: (r) => r.round },
          { id: 'status', header: 'Trạng thái', kind: 'status', value: (r) => r.statusLabel, cell: (r) => <Badge tone={SOURCE_TONE[r.status]}>{r.statusLabel}</Badge> },
          { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Thẩm định" icon={<ScanSearch />} onClick={() => open(r)} /></span> },
        ]}
      />
    </>
  );
}
