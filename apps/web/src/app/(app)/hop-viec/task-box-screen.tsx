'use client';

import { DataTable, formatMoney, PageHeader, Tabs, useData, type Column } from '@home/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

type Tab = 'giao-toi' | 'cho-kiem-tra' | 'cho-duyet' | 'tra-lai' | 'canh-bao' | 'de-xuat-ai' | 'da-gui';
type Due = 'all' | 'overdue' | 'soon';
interface Row { id: string; title: string; kind: string; project: string | null; state: string; sender: string | null; sentAt: string | null; due: string | null; value: string | null; link: string }
interface Box { today: string; counts: Record<Tab, number>; tab: Tab; items: Row[] }

const TABS: { value: Tab; label: string }[] = [
  { value: 'giao-toi', label: 'Việc được giao' }, { value: 'cho-kiem-tra', label: 'Chờ kiểm tra' }, { value: 'cho-duyet', label: 'Chờ duyệt' },
  { value: 'tra-lai', label: 'Bị trả lại' }, { value: 'canh-bao', label: 'Cảnh báo' }, { value: 'de-xuat-ai', label: 'Đề xuất AI' }, { value: 'da-gui', label: 'Đã gửi' },
];
const EMPTY: Record<Tab, string> = {
  'giao-toi': 'Bạn chưa có việc nào được giao.', 'cho-kiem-tra': 'Không có hồ sơ chờ bạn kiểm tra.', 'cho-duyet': 'Không có hồ sơ chờ bạn duyệt.',
  'tra-lai': 'Không có hồ sơ bị trả lại cho bạn.', 'canh-bao': 'Không có cảnh báo được giao cho bạn.', 'de-xuat-ai': 'Không có đề xuất AI chờ bạn xem xét.', 'da-gui': 'Không có hồ sơ bạn đã gửi đang chờ người khác.',
};
const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

/** As their «Hộp việc của tôi»: my work by state, every project at once; a row opens where it is acted on. */
export function TaskBoxScreen() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = (TABS.find((t) => t.value === params.get('tab'))?.value ?? 'giao-toi') as Tab;
  const { data, loading } = useData<Box>(`/api/my-box?tab=${tab}`);
  const [q, setQ] = useState('');
  const [due, setDue] = useState<Due>('all');
  const [projects, setProjects] = useState<string[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const all = data?.tab === tab ? data.items : undefined;
  const needle = q.trim().toLowerCase();
  const late = (r: Row) => !!r.due && !!data && r.due < data.today;
  const soon = (r: Row) => !!r.due && !!data && r.due >= data.today && r.due <= addDays(data.today, 3);
  const rows = all?.filter((r) => (!needle || `${r.title} ${r.kind} ${r.sender ?? ''}`.toLowerCase().includes(needle))
    && (!projects.length || projects.includes(r.project ?? '')) && (!kinds.length || kinds.includes(r.kind))
    && (due === 'all' || (due === 'overdue' ? late(r) : soon(r))));
  const options = (pick: (r: Row) => string | null) => [...new Set((all ?? []).map(pick).filter((v): v is string => !!v))].sort().map((v) => ({ value: v, label: v }));
  const columns: Column<Row>[] = [
    { id: 'title', header: 'Tiêu đề', value: (r) => r.title },
    { id: 'kind', header: 'Loại hồ sơ', value: (r) => r.kind },
    { id: 'project', header: 'Dự án', optional: true, value: (r) => r.project },
    { id: 'state', header: 'Trạng thái, bước', value: (r) => r.state },
    { id: 'sender', header: 'Người gửi', optional: true, value: (r) => r.sender },
    { id: 'sentAt', header: 'Ngày gửi', kind: 'date', value: (r) => vnDate(r.sentAt) },
    { id: 'due', header: 'Hạn xử lý', kind: 'date', value: (r) => vnDate(r.due) },
    { id: 'value', header: 'Giá trị xét thẩm quyền', kind: 'money', optional: true, value: (r) => (r.value === null || r.value === '0' ? null : formatMoney(Number(r.value))) },
  ];
  const pick = (v: Tab) => { const next = new URLSearchParams(params); next.set('tab', v); router.replace(`${pathname}?${next}`, { scroll: false }); };
  return (
    <>
      <PageHeader title="Hộp việc của tôi" description="Việc được giao, hồ sơ chờ kiểm tra, chờ duyệt, bị trả lại và cảnh báo của bạn trên mọi dự án." />
      <Tabs className="mb-4" tabs={TABS.map((t) => ({ ...t, count: data?.counts[t.value] }))} value={tab} onChange={pick} />
      <Tabs className="mb-3" tabs={[{ value: 'all', label: 'Tất cả' }, { value: 'overdue', label: 'Quá hạn', count: all?.filter(late).length }, { value: 'soon', label: 'Sắp đến hạn', count: all?.filter(soon).length }]} value={due} onChange={(v) => setDue(v as Due)} />
      {/* read only: each row opens the screen where it is checked, approved or answered. */}
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading || !all}
        onRowClick={(r) => router.push(r.link)}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm kiếm…' }}
        filters={[{ id: 'project', label: 'Dự án', options: options((r) => r.project), value: projects, onChange: setProjects }, { id: 'kind', label: 'Loại hồ sơ', options: options((r) => r.kind), value: kinds, onChange: setKinds }]}
        paging="local"
        emptyText={EMPTY[tab]}
      />
    </>
  );
}
