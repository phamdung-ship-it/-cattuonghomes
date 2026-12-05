'use client';

import { api, Badge, Button, confirm, DataTable, PageHeader, Skeleton, StatCard, toast, useData, type Column, type Tone } from '@home/ui';
import { CheckCheck, Hourglass, Send, UserCheck, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { REVIEW_STATE, ROUND_STATE, type ReviewState } from '@/lib/competency';
import { vnDate } from '@/lib/schedule';

interface Row { id: string; name: string; seat: string; state: ReviewState; score: number | null; verdict: { label: string; tone: Tone } | null; gaps: number }
interface Round { year: number; state: keyof typeof ROUND_STATE; canEdit: boolean; selfDue: string; managerDue: string; rows: Row[] }

/** Step 3: HR follows the round, calibrates each finished review, then sends the round to BOD-01. */
export function RoundScreen({ year }: { year: string }) {
  const router = useRouter();
  const { data, reload } = useData<Round>(`/api/competency/rounds/${year}`);
  const [view, setView] = useState<ReviewState | 'all'>('all');
  if (!data) return <><PageHeader title={`Đánh giá năng lực năm ${year}`} /><Skeleton className="h-96" /></>;
  const n = (s: ReviewState) => data.rows.filter((r) => r.state === s).length;
  const submit = async () => {
    if (!(await confirm(`Trình Giám đốc Khối duyệt kết quả đánh giá năng lực năm ${year}?`))) return;
    try { await api(`/api/competency/rounds/${year}/submit`, { method: 'POST' }); toast.success('Đã trình duyệt'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Row>[] = [
    { id: 'name', header: 'Họ tên', cell: (r) => <div><div className="font-medium text-navy">{r.name}</div><div className="text-xs text-muted">{r.seat}</div></div> },
    { id: 'score', header: 'Điểm năng lực', kind: 'number', value: (r) => (r.score === null ? '' : `${r.score.toLocaleString('vi-VN')}%`) },
    { id: 'verdict', header: 'Kết luận', cell: (r) => r.verdict && <Badge tone={r.verdict.tone}>{r.verdict.label}</Badge> },
    { id: 'gaps', header: 'Năng lực còn thiếu', kind: 'number', value: (r) => (r.gaps ? String(r.gaps) : '') },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={REVIEW_STATE[r.state].tone}>{REVIEW_STATE[r.state].label}</Badge> },
  ];
  return (
    <>
      <PageHeader
        title={`Đánh giá năng lực năm ${year}`}
        description={`Tự đánh giá đến ${vnDate(data.selfDue)} · trưởng bộ phận đến ${vnDate(data.managerDue)}`}
        actions={<div className="flex flex-wrap items-center gap-2"><Badge tone={ROUND_STATE[data.state].tone}>{ROUND_STATE[data.state].label}</Badge>{data.state === 'OPEN' && n('DONE') < data.rows.length && <span className="text-sm text-muted">Còn {data.rows.length - n('DONE')} phiếu chưa xong mới trình Giám đốc Khối được</span>}{data.canEdit && data.state === 'OPEN' && <Button size="sm" variant="primary" disabled={n('DONE') < data.rows.length} onClick={submit}><Send />Trình Giám đốc Khối</Button>}</div>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng số phiếu" value={String(data.rows.length)} icon={Users} tone="info" onClick={() => setView('all')} active={view === 'all'} />
        <StatCard label="Chờ tự đánh giá" value={String(n('SELF'))} icon={Hourglass} tone="warning" onClick={() => setView('SELF')} active={view === 'SELF'} />
        <StatCard label="Chờ trưởng bộ phận" value={String(n('MANAGER'))} icon={UserCheck} tone="info" onClick={() => setView('MANAGER')} active={view === 'MANAGER'} />
        <StatCard label="Đã đánh giá" value={String(n('DONE'))} icon={CheckCheck} tone="success" onClick={() => setView('DONE')} active={view === 'DONE'} />
      </div>
      {/* read only: calibrating means scoring the review form, and its one-click step (send back) depends on rights only the review page loads */}
      <DataTable columns={cols} rows={view === 'all' ? data.rows : data.rows.filter((r) => r.state === view)} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/danh-gia-nang-luc/${r.id}`)} emptyText="Không có phiếu" />
    </>
  );
}
