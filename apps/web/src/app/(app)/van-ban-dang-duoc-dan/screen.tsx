'use client';

import { Badge, DataTable, PageHeader, RowAction, StatCard, useList, type Column, type Page, type Tone } from '@home/ui';
import { AlertTriangle, ExternalLink, HelpCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { ScreenTabs } from '@/components/screen-tabs';

interface Row { number: string; article: string; where: string; place: string; href: string; exception: boolean; lawId: string | null; title: string | null; state: string; stateLabel: string }
const TONE: Record<string, Tone> = { IN_FORCE: 'success', NOT_YET: 'warning', ENDED: 'danger', UNKNOWN: 'neutral' };

/** SCR-T5-19 tab «Đang được dẫn»: each law our records cite, where it is cited, and whether it still applies. */
export function CitationsScreen() {
  const router = useRouter();
  const list = useList<Row, Page<Row> & { ended: number; missing: number }>('/api/law-citations', { id: 'number', dir: 'asc' });
  const columns: Column<Row>[] = [
    { id: 'number', header: 'Văn bản', cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.number}</b>{r.title && <span className="text-xs text-muted">{r.title}</span>}</span> },
    { id: 'article', header: 'Điều, khoản, mẫu được dẫn', value: (r) => r.article || null },
    { id: 'where', header: 'Nơi dẫn', value: (r) => r.where },
    { id: 'place', header: 'Vị trí', value: (r) => r.place },
    { id: 'state', header: 'Tình trạng hôm nay', kind: 'status', cell: (r) => <span className="flex flex-wrap gap-1"><Badge tone={TONE[r.state] ?? 'neutral'}>{r.stateLabel}</Badge>{r.exception && <Badge tone="info">Ngoại lệ chuyển tiếp</Badge>}</span> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở nơi dẫn" icon={<ExternalLink />} onClick={() => router.push(r.href)} /> },
  ];
  return (
    <>
      <PageHeader title="Văn bản pháp luật và hiệu lực" />
      <ScreenTabs />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Lượt dẫn" value={String(list.data?.total ?? '—')} icon={ExternalLink} tone="info" />
        <StatCard label="Dẫn văn bản hết hiệu lực" value={String(list.data?.ended ?? '—')} icon={AlertTriangle} tone={list.data?.ended ? 'danger' : 'success'} />
        <StatCard label="Số hiệu chưa có trong danh mục" value={String(list.data?.missing ?? '—')} icon={HelpCircle} tone={list.data?.missing ? 'warning' : 'success'} />
      </div>
      <DataTable columns={columns} rows={list.rows} rowKey={(r) => `${r.number}|${r.where}|${r.place}`} loading={list.loading} onRowClick={(r) => router.push(r.href)}
        search={{ ...list.search, placeholder: 'Tìm số hiệu, nơi dẫn…' }}
        filters={[{ id: 'state', label: 'Tình trạng', options: [{ value: 'ENDED', label: 'Hết hiệu lực' }, { value: 'IN_FORCE', label: 'Còn hiệu lực' }, { value: 'NOT_YET', label: 'Chưa có hiệu lực' }, { value: 'UNKNOWN', label: 'Chưa có trong danh mục' }], ...list.filter('state') }]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có văn bản nào được dẫn" />
    </>
  );
}
