'use client';

import { Badge, DataTable, PageHeader, RowAction, Skeleton, StatCard, Tabs, useData, type Column } from '@home/ui';
import { CircleAlert, CircleCheck, ExternalLink, FileText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useProject } from '@/lib/schedule';

interface Indicator { code: string; label: string; numerator: number; denominator: number; percent: number | null; lowerIsBetter: boolean }
interface Ref { kind: string; id: string; label: string; link: string }
interface Quality {
  indicators: Indicator[];
  failing: { indicator: string; record: Ref; missing: string }[];
  history: { record: Ref; flags: string[]; batch: string }[];
  originals: { step: string; label: string; checked: number; match: number; percent: number | null }[];
  testRuns: { id: string; number: string; issuedOn: string | null; summary: string; link: string }[];
}
type Tab = 'do-du' | 'lich-su' | 'doi-chieu' | 'bien-ban';

/** SCR-T3-11 «Chất lượng dữ liệu hợp đồng». Read only: every row opens the record to fix it there. */
export function QualityScreen() {
  const project = useProject();
  const router = useRouter();
  const { data } = useData<Quality>(project.code ? `/api/contract-quality?project=${project.code}` : null);
  const [tab, setTab] = useState<Tab>('do-du');
  const [only, setOnly] = useState<string | null>(null);
  if (!data) return <><PageHeader title="Chất lượng dữ liệu hợp đồng" /><Skeleton className="h-96" /></>;
  const good = (i: Indicator) => i.percent !== null && (i.lowerIsBetter ? i.numerator === 0 : i.percent >= 100);
  const open = (r: Ref) => router.push(r.link);
  const failing = only ? data.failing.filter((f) => f.indicator === only) : data.failing;
  const failingColumns: Column<Quality['failing'][number]>[] = [
    { id: 'indicator', header: 'Chỉ tiêu', value: (f) => f.indicator },
    { id: 'record', header: 'Bản ghi', value: (f) => f.record.label },
    { id: 'kind', header: 'Loại', value: (f) => f.record.kind },
    { id: 'missing', header: 'Thiếu gì', value: (f) => f.missing },
    { id: 'actions', header: '', kind: 'actions', cell: (f) => <RowAction label="Mở" icon={<ExternalLink />} onClick={() => open(f.record)} /> },
  ];
  const historyColumns: Column<Quality['history'][number]>[] = [
    { id: 'record', header: 'Bản ghi', value: (h) => h.record.label },
    { id: 'flags', header: 'Cờ vi phạm', cell: (h) => <span className="flex flex-wrap gap-1">{h.flags.map((f) => <Badge key={f} tone="warning">{f}</Badge>)}</span> },
    { id: 'batch', header: 'Lô nạp', value: (h) => h.batch },
    { id: 'actions', header: '', kind: 'actions', cell: (h) => <RowAction label="Mở" icon={<ExternalLink />} onClick={() => open(h.record)} /> },
  ];
  const originalColumns: Column<Quality['originals'][number]>[] = [
    { id: 'label', header: 'Bước', value: (o) => o.label },
    { id: 'checked', header: 'Bản ghi đã đối chiếu', kind: 'number', value: (o) => o.checked },
    { id: 'match', header: 'Khớp', kind: 'number', value: (o) => o.match },
    { id: 'percent', header: 'Tỷ lệ khớp', kind: 'number', value: (o) => (o.percent === null ? null : `${o.percent}%`) },
    { id: 'actions', header: '', kind: 'actions', cell: () => <RowAction label="Mở phiếu" icon={<ExternalLink />} onClick={() => router.push('/chung-tu-hop-dong')} /> },
  ];
  return (
    <>
      <PageHeader title="Chất lượng dữ liệu hợp đồng" />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'do-du', label: 'Độ đủ dữ liệu', count: data.failing.length }, { value: 'lich-su', label: 'Dữ liệu lịch sử cần làm sạch', count: data.history.length }, { value: 'doi-chieu', label: 'Đối chiếu hồ sơ gốc', count: data.originals.length }, { value: 'bien-ban', label: 'Biên bản kiểm thử cảnh báo', count: data.testRuns.length }]} />
      {tab === 'do-du' && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            {data.indicators.map((i) => (
              <StatCard key={i.code} label={i.label} value={i.denominator ? `${i.numerator}/${i.denominator}` : '—'} hint={i.percent === null ? 'Chưa có bản ghi' : `${i.percent}%`}
                icon={good(i) ? CircleCheck : CircleAlert} tone={i.percent === null ? 'neutral' : good(i) ? 'success' : 'warning'} active={only === i.label} onClick={() => setOnly(only === i.label ? null : i.label)} />
            ))}
          </div>
          <DataTable columns={failingColumns} rows={failing} rowKey={(f) => `${f.indicator}-${f.record.id}`} onRowClick={(f) => open(f.record)} paging="local" emptyText="Mọi chỉ tiêu đều đạt" />
        </>
      )}
      {tab === 'lich-su' && <DataTable columns={historyColumns} rows={data.history} rowKey={(h) => h.record.id} onRowClick={(h) => open(h.record)} paging="local" emptyText="Không còn dữ liệu lịch sử cần làm sạch" />}
      {/* short list: one row per step */}
      {tab === 'bien-ban' && (
        // short list: at most 50 minutes of alert test runs.
        <DataTable rows={data.testRuns} rowKey={(t) => t.id} onRowClick={(t) => router.push(t.link)} emptyText="Chưa có biên bản kiểm thử cảnh báo"
          columns={[
            { id: 'number', header: 'Số hiệu', kind: 'code', value: (t) => t.number || '—' },
            { id: 'issuedOn', header: 'Ngày', kind: 'date', value: (t) => t.issuedOn },
            { id: 'type', header: 'Loại', value: () => 'Biên bản' },
            { id: 'summary', header: 'Trích yếu', value: (t) => t.summary },
            { id: 'act', header: '', kind: 'actions', cell: (t) => <RowAction label="Mở văn bản" icon={<FileText />} onClick={() => router.push(t.link)} /> },
          ]} />
      )}
      {tab === 'doi-chieu' && <DataTable columns={originalColumns} rows={data.originals} rowKey={(o) => o.step} emptyText="Chưa có chứng từ nào được đối chiếu bản gốc" />}
    </>
  );
}
