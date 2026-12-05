'use client';

import { Badge, DataTable, PageHeader, RowAction, Sheet, Skeleton, StatCard, useData } from '@home/ui';
import { FileCheck2, FileUp, Inbox, ListChecks, ShieldAlert } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { numbered } from '@/lib/legal-table';
import { vnDate } from '@/lib/schedule';
import { PeriodSheet, type Period } from '../ky-tuan-thu/periods-screen';

type Filter = 'open' | 'waiting' | 'withLegal' | 'lateInternal';
const FINAL = ['ACCEPTED', 'FAILED', 'EXEMPT'];
const MATCH: Record<Filter, (p: Period) => boolean> = {
  open: (p) => !FINAL.includes(p.status),
  waiting: (p) => p.status === 'OPEN' || p.status === 'NEEDS_INFO',
  withLegal: (p) => p.status === 'SUBMITTED' || p.status === 'CHECKING',
  lateInternal: (p) => p.lateInternal,
};

/** CTG One SCR-P05-05 «Nộp hồ sơ tuân thủ»: the open periods of the caller's own duties, filed component by component. */
export function FilingScreen() {
  const { data, reload } = useData<{ items: Period[] }>('/api/legal/periods?mine=true');
  const params = useSearchParams();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('open');
  if (!data) return <><PageHeader title="Nộp hồ sơ tuân thủ" /><Skeleton className="h-96" /></>;
  const n = (f: Filter) => data.items.filter(MATCH[f]).length;
  const pick = (f: Filter) => () => setFilter(filter === f ? 'open' : f);
  const go = (p: Period) => router.push(`/nop-ho-so-tuan-thu?id=${p.id}`);
  const openId = params.get('id');
  const rows = data.items.filter(MATCH[filter]);
  return (
    <>
      <PageHeader title="Nộp hồ sơ tuân thủ" />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Kỳ đang mở của đơn vị" value={String(n('open'))} icon={ListChecks} tone="neutral" onClick={pick('open')} active={filter === 'open'} />
        <StatCard label="Chờ đơn vị nộp" value={String(n('waiting'))} icon={Inbox} tone="warning" onClick={pick('waiting')} active={filter === 'waiting'} />
        <StatCard label="Đã nộp — Pháp chế đang xem" value={String(n('withLegal'))} icon={FileCheck2} tone="info" onClick={pick('withLegal')} active={filter === 'withLegal'} />
        <StatCard label="Quá hạn nội bộ chưa nộp" value={String(n('lateInternal'))} icon={ShieldAlert} tone="danger" onClick={pick('lateInternal')} active={filter === 'lateInternal'} />
      </div>
      <DataTable
        columns={numbered(rows, [
          { id: 'task', header: 'Nghĩa vụ', cell: (p) => <div className="font-medium text-navy">{[p.task.code, p.task.title].filter(Boolean).join(' — ')}</div>, value: (p) => p.task.title },
          { id: 'key', header: 'Kỳ', value: (p) => p.periodLabel },
          { id: 'due', header: 'Hạn nộp (nội bộ)', cell: (p) => <span className={p.lateInternal ? 'font-medium text-danger' : ''}>{vnDate(p.internalDueOn ?? p.dueOn)}</span>, value: (p) => p.internalDueOn ?? p.dueOn },
          { id: 'receipt', header: 'Tiếp nhận', kind: 'status', cell: (p) => <Badge tone={p.receipt.tone}>{p.receipt.label}</Badge>, value: (p) => p.receipt.label },
          { id: 'verdict', header: 'Kết luận', kind: 'status', cell: (p) => <Badge tone={p.verdict.tone}>{p.verdict.label}</Badge>, value: (p) => p.verdict.label },
          { id: 'act', header: 'Thao tác', kind: 'actions', cell: (p) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Nộp" icon={<FileUp />} onClick={() => go(p)} /></span> },
        ])}
        rows={rows} paging="local" rowKey={(p) => p.id} onRowClick={go} emptyText="Không có kỳ nào phải nộp" />
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/nop-ho-so-tuan-thu')}>
        {openId && <PeriodSheet id={openId} onChanged={reload} />}
      </Sheet>
    </>
  );
}
