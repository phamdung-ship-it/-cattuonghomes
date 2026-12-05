'use client';

import { Badge, DataTable, PageHeader, RowAction, Select, StatCard, Tabs, useData, useList, type Column, type Page, type Tone } from '@home/ui';
import { BadgeCheck, Bot, CircleSlash, Eye, FilePen, MessageSquareText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Item { id: string; code: string; projectCode: string | null; title: string; task: string; state: string; docType: string | null; minConfidence: number; requester: string | null; dueOn: string; createdAt: string }
interface Quality {
  month: string; proposals: number; acceptRate: number | null; correctedRate: number | null; asks: number; noBasisRate: number | null; runs: number;
  tasks: { task: string; runs: number; errors: number }[];
  benchmark: { code: string; set: string; correct: number; total: number; sourced: number; expired: number; passed: boolean | null; at: string } | null;
}
const STATE: Record<string, { label: string; tone: Tone }> = { PENDING: { label: 'Chờ xem xét', tone: 'warning' }, ACCEPTED: { label: 'Đã chấp nhận', tone: 'success' }, REJECTED: { label: 'Từ chối', tone: 'neutral' }, EXPIRED: { label: 'Hết hạn', tone: 'danger' } };
const TASKS: Record<string, string> = { ASK: 'Trợ lý AI', READ: 'Đọc tài liệu', PROJECT: 'Nhận dự án', SCREEN: 'Đọc hồ sơ ứng viên', LETTER: 'Đọc công văn', INVOICE: 'Đọc hóa đơn', MINUTES: 'Tóm tắt biên bản', CERTIFICATE: 'Đọc giấy chứng nhận', BRIEF: 'Soạn tóm tắt', BENCHMARK: 'Kiểm thử hồi quy' };
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

/** SCR-CM-14 «Hàng chờ đề xuất AI»: AI output is a proposal until a person accepts it in Hộp nạp tài liệu. */
export function AiQueueScreen() {
  const [tab, setTab] = useState<'queue' | 'quality'>('queue');
  return (
    <>
      <PageHeader title="Hàng chờ đề xuất AI" />
      <ScreenTabs />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'queue', label: 'Hàng chờ' }, { value: 'quality', label: 'Chất lượng AI' }]} />
      {tab === 'queue' ? <Queue /> : <QualityView />}
    </>
  );
}

function Queue() {
  const router = useRouter();
  const project = useProject();
  const list = useList<Item, Page<Item> & { days: number; soon: number }>('/api/ai-queue', { id: 'createdAt', dir: 'asc' });
  const open = (i: Item) => router.push(`/hop-nap/${i.id}`);
  const columns: Column<Item>[] = [
    { id: 'code', header: 'Đề xuất', cell: (i) => <span className="flex flex-col"><span className="font-medium">{i.title}</span><span className="font-mono text-xs text-muted">{i.code}{i.projectCode ? ` · dự án ${i.projectCode}` : ''}</span></span> },
    { id: 'task', header: 'Tác vụ AI', value: (i) => i.task },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (i) => <Badge tone={STATE[i.state]?.tone ?? 'neutral'}>{STATE[i.state]?.label ?? i.state}</Badge> },
    { id: 'confidence', header: 'Tin cậy thấp nhất', kind: 'number', sortable: true, cell: (i) => <Badge tone={i.minConfidence < 0.95 ? 'warning' : 'success'}>{Math.round(i.minConfidence * 100)}%</Badge> },
    { id: 'requester', header: 'Người yêu cầu', value: (i) => i.requester },
    { id: 'dueOn', header: 'Hạn xem xét', kind: 'date', value: (i) => (['PENDING', 'EXPIRED'].includes(i.state) ? i.dueOn : null) },
    { id: 'createdAt', header: 'Lập lúc', kind: 'datetime', sortable: true, value: (i) => i.createdAt },
    { id: 'act', header: '', kind: 'actions', cell: (i) => <span onClick={(e) => e.stopPropagation()}>{['PENDING', 'EXPIRED'].includes(i.state) ? <RowAction label="Xem xét, chấp nhận thành bản nháp" icon={<FilePen />} onClick={() => open(i)} /> : <RowAction label="Mở" icon={<Eye />} onClick={() => open(i)} />}</span> },
  ];
  return (
    // no search: proposals are found by state, project and due date; a paper by name in «Hộp nạp tài liệu».
    <DataTable columns={columns} rows={list.rows} rowKey={(i) => i.id} loading={list.loading} onRowClick={open}
      filters={[
        { id: 'status', label: 'Trạng thái', options: Object.entries(STATE).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') },
        { id: 'soon', label: 'Hạn xem xét', options: [{ value: 'true', label: `Sắp hết hạn ≤ ${list.data?.soon ?? 1} ngày` }], ...list.filter('soon') },
        { id: 'project', label: 'Dự án', options: project.options, ...list.filter('project') },
      ]}
      sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Không có đề xuất AI chờ xem xét" />
  );
}

const months = () => {
  const now = new Date();
  return Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); const v = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; return { value: v, label: `Tháng ${v.slice(5)}/${v.slice(0, 4)}` }; });
};

function QualityView() {
  const options = months();
  const [month, setMonth] = useState(options[0].value);
  const { data: q } = useData<Quality>(`/api/ai-queue/quality?month=${month}`);
  return (
    <>
      <div className="mb-4 w-56"><Select value={month} onChange={setMonth} options={options} /></div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Tỷ lệ chấp nhận" icon={BadgeCheck} value={q ? pct(q.acceptRate) : undefined} hint={q ? `${q.proposals} đề xuất trong tháng · ${pct(q.correctedRate)} phải sửa sau chấp nhận` : undefined} tone={(q?.correctedRate ?? 0) > 20 ? 'warning' : 'info'} />
        <StatCard label="Lượt trả lời" icon={MessageSquareText} value={q ? String(q.asks) : undefined} hint={q ? `${q.runs} lần chạy` : undefined} />
        <StatCard label="Tỷ lệ từ chối do thiếu căn cứ" icon={CircleSlash} value={q ? pct(q.noBasisRate) : undefined} />
        <StatCard label="Bộ câu hỏi chuẩn" icon={Bot} tone={q?.benchmark ? (q.benchmark.passed ? 'success' : 'danger') : 'neutral'}
          value={q ? (q.benchmark ? `${q.benchmark.correct}/${q.benchmark.total} đúng` : 'Chưa chạy') : undefined}
          hint={q?.benchmark ? `${q.benchmark.code} · ${q.benchmark.set} · ${vnDate(q.benchmark.at.slice(0, 10))}` : undefined} />
      </div>
      {/* short list: one row per AI task. */}
      <DataTable rows={q?.tasks} loading={!q} rowKey={(t) => t.task} emptyText="Không có lượt AI nào trong tháng"
        columns={[{ id: 'task', header: 'Tác vụ AI', value: (t) => TASKS[t.task] ?? t.task }, { id: 'runs', header: 'Số lần chạy', kind: 'number', value: (t) => t.runs }, { id: 'errors', header: 'Lỗi', kind: 'number', value: (t) => t.errors }]} />
    </>
  );
}
