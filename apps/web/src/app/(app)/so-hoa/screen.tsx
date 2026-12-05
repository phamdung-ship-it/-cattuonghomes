'use client';

import { Badge, DataTable, PageHeader, RowAction, useList, type Column, type Page, type Tone } from '@home/ui';
import { Eye } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useProject } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Item { id: string; code: string; projectCode: string | null; file: string; status: string; docType: string | null; confidence: number | null; reasons: string[]; waitingDays: number; priority: number; updatedAt: string }
const STATUS: Record<string, { label: string; tone: Tone }> = {
  QUEUED: { label: 'Chờ đọc', tone: 'neutral' }, READING: { label: 'Đang đọc', tone: 'info' }, WAITING: { label: 'Cần kiểm', tone: 'warning' }, FAILED: { label: 'Lỗi đọc', tone: 'danger' },
  UNCLASSIFIED: { label: 'Chưa rõ dự án', tone: 'warning' }, DRAFT: { label: 'Nháp', tone: 'neutral' }, DUPLICATE: { label: 'Trùng tệp', tone: 'neutral' }, FILED: { label: 'Đã vào sổ', tone: 'success' },
};

/** SCR-T5-02 «Hàng đợi số hóa»: the papers waiting to become register entries, oldest first; each opens in «Hộp nạp tài liệu». */
export function QueueScreen() {
  const router = useRouter();
  const project = useProject();
  const list = useList<Item, Page<Item> & { counts: Record<string, number> }>('/api/digitization-queue', { id: 'createdAt', dir: 'asc' });
  const columns: Column<Item>[] = [
    { id: 'code', header: 'Mã phiếu', kind: 'code', value: (i) => i.code },
    { id: 'file', header: 'Tệp', value: (i) => i.file || null },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (i) => <Badge tone={STATUS[i.status]?.tone ?? 'neutral'}>{STATUS[i.status]?.label ?? i.status}</Badge> },
    { id: 'confidence', header: 'Tin cậy thấp nhất', kind: 'number', sortable: true, value: (i) => (i.confidence === null ? null : `${Math.round(i.confidence * 100)}%`) },
    { id: 'docType', header: 'Văn bản đích', value: (i) => i.docType },
    { id: 'project', header: 'Dự án', value: (i) => i.projectCode },
    { id: 'waiting', header: 'Tồn', kind: 'number', cell: (i) => (i.waitingDays ? <Badge tone={i.waitingDays > 3 ? 'danger' : 'neutral'}>{i.waitingDays} ngày</Badge> : null) },
    { id: 'priority', header: 'Ưu tiên', kind: 'number', value: (i) => i.priority },
    { id: 'updatedAt', header: 'Đổi trạng thái lúc', kind: 'datetime', sortable: true, value: (i) => i.updatedAt },
    { id: 'act', header: '', kind: 'actions', cell: (i) => <RowAction label="Mở phiếu" icon={<Eye />} onClick={() => router.push(`/hop-nap/${i.id}`)} /> },
  ];
  return (
    <>
      <PageHeader title="Hàng đợi số hóa" />
      <ScreenTabs />
      <DataTable columns={columns} rows={list.rows} rowKey={(i) => i.id} loading={list.loading} onRowClick={(i) => router.push(`/hop-nap/${i.id}`)}
        // no search: the queue is read by status and project; a paper is found by name in «Hộp nạp tài liệu».
        filters={[
          { id: 'status', label: 'Trạng thái', options: Object.entries(STATUS).map(([value, s]) => ({ value, label: `${s.label}${list.data?.counts[value] ? ` (${list.data.counts[value]})` : ''}` })), ...list.filter('status') },
          { id: 'project', label: 'Dự án', options: project.options, ...list.filter('project') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Không có phiếu chờ số hóa" />
    </>
  );
}
