'use client';

import { Badge, Button, Checkbox, DataTable, PageHeader, RowAction, Skeleton, Tabs, useData, type Column } from '@home/ui';
import { FilePen, FileText, RefreshCw } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { REVIEW_LABEL, REVIEW_TONE } from '@/lib/legal-office';
import { numbered, useQuickFind } from '@/lib/legal-table';
import { vnDate } from '@/lib/schedule';

interface Template { id: string; code: string; name: string; version: number; group: string; groupLabel: string; kindLabel: string; fields: number; formLabel: string; ready: boolean; reason: string | null }
interface Draft { id: string; code: string; title: string; template: string; updatedAt: string; by: string; mine: boolean; review: { id: string; code: string; status: string } | null }
interface Data { all: boolean; templates: Template[]; items: Draft[] }
type Tab = 'templates' | 'drafts';

/** Legal spec v3 §3 «Soạn hợp đồng từ mẫu»: pick a template in force, or reopen a contract already drafted. */
export function DraftsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'drafts' ? 'drafts' : 'templates');
  const { data, reload } = useData<Data>('/api/legal/contract-drafts');
  const [form, setForm] = useState<string[]>([]);
  const [block, setBlock] = useState<string[]>([]);
  const [unready, setUnready] = useState(false);
  const templates = (data?.templates ?? []).filter((t) => (unready || t.ready) && (!form.length || form.includes(t.formLabel)));
  const find = useQuickFind(templates);
  if (!data) return <><PageHeader title="Soạn hợp đồng từ mẫu" /><Skeleton className="h-96" /></>;
  const go = (t: Tab) => { setTab(t); router.replace(`/soan-hop-dong${t === 'drafts' ? '?tab=drafts' : ''}`); };
  return (
    <>
      <PageHeader title="Soạn hợp đồng từ mẫu" />
      <Tabs className="mb-4" value={tab} onChange={go} tabs={[
        { value: 'templates', label: 'Chọn mẫu', count: data.templates.filter((t) => t.ready).length },
        { value: 'drafts', label: data.all ? 'Hợp đồng đã soạn' : 'Hợp đồng tôi đã soạn', count: data.items.length },
      ]} />
      {tab === 'templates' ? (
        <DataTable rows={find.rows} rowKey={(t) => t.id} paging="local" search={find.search} emptyText="Chưa có mẫu đang hiệu lực mà vị trí của bạn được dùng."
          onRowClick={(t) => t.ready && router.push(`/soan-hop-dong/moi?mau=${t.id}`)}
          filters={[
            // Home draws only its own templates; the filter is kept so the toolbar reads as the Khối's.
            { id: 'block', label: 'Khối', options: [{ value: 'Home', label: 'Home' }], value: block, onChange: setBlock },
            { id: 'form', label: 'Dạng', options: [...new Set(data.templates.map((t) => t.formLabel))].map((v) => ({ value: v, label: v })), value: form, onChange: setForm },
          ]}
          actions={data.all && (
            <span className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center"><Checkbox checked={unready} onChange={setUnready}>Cả mẫu chưa soạn được</Checkbox></label>
              <Button size="sm" onClick={reload}><RefreshCw />Đọc lại thẻ</Button>
            </span>
          )}
          columns={numbered<Template>(find.rows ?? [], [
            { id: 'code', header: 'Mã', kind: 'code', value: (t) => t.code },
            { id: 'name', header: 'Tên mẫu', value: (t) => t.name, cell: (t) => <span className="inline-flex items-center gap-1.5 font-medium text-navy"><FileText className="size-4 shrink-0 text-primary" />{t.name}</span> },
            { id: 'block', header: 'Khối', value: () => 'Home' },
            { id: 'form', header: 'Dạng', value: (t) => t.formLabel },
            { id: 'kind', header: 'Loại', value: (t) => t.kindLabel },
            { id: 'fields', header: 'Số trường', kind: 'number', value: (t) => t.fields },
            ...(unready ? [{ id: 'state', header: 'Tình trạng', kind: 'status' as const, value: (t: Template) => t.reason ?? 'Soạn được', cell: (t: Template) => <Badge tone={t.ready ? 'success' : 'warning'}>{t.reason ?? 'Soạn được'}</Badge> }] : []),
            { id: 'act', header: 'Thao tác', kind: 'actions', cell: (t) => t.ready && <Button size="sm" variant="primary" onClick={(e) => { e.stopPropagation(); router.push(`/soan-hop-dong/moi?mau=${t.id}`); }}><FilePen />Soạn</Button> },
          ] satisfies Column<Template>[])}
        />
      ) : (
        <DataTable rows={data.items} rowKey={(r) => r.id} paging="local" emptyText="Chưa soạn hợp đồng nào" onRowClick={(r) => router.push(`/soan-hop-dong/${r.id}`)}
          emptyAction={<Button size="sm" variant="primary" onClick={() => go('templates')}><FilePen />Chọn mẫu để soạn</Button>}
          columns={[
            { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
            { id: 'title', header: 'Hợp đồng', cell: (r) => <div><div className="font-medium text-navy">{r.title}</div><div className="text-xs text-muted">{r.template}</div></div> },
            ...(data.all ? [{ id: 'by', header: 'Người soạn', value: (r: Draft) => r.by }] : []),
            { id: 'updatedAt', header: 'Sửa lần cuối', value: (r) => vnDate(r.updatedAt.slice(0, 10)) },
            { id: 'review', header: 'Thẩm định', kind: 'status', value: (r) => (r.review ? REVIEW_LABEL[r.review.status] ?? r.review.status : 'Chưa gửi'), cell: (r) => (r.review ? <Badge tone={REVIEW_TONE[r.review.status]}>{r.review.code} · {REVIEW_LABEL[r.review.status] ?? r.review.status}</Badge> : <Badge tone="neutral">Chưa gửi</Badge>) },
            { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction icon={<FilePen />} label={r.mine && !r.review ? 'Sửa' : 'Xem'} onClick={() => router.push(`/soan-hop-dong/${r.id}`)} /> },
          ]}
        />
      )}
    </>
  );
}
