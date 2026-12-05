'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { DataTable, PageHeader, Skeleton, StatCard, useData, type Column } from '@home/ui';
import { Gauge, ListChecks, Scale } from 'lucide-react';
import { useProject } from '@/lib/schedule';

interface Step { code: string; label: string; kind: string; packages: number; of: number }
interface Measure { m: number; t: number; agreement: number | null; steps: Step[]; packages: { code: string; name: string; done: number; of: number }[] }

/** SCR-T4-07 «Đo mức tự động hóa»: from the records only, never from figures typed in. */
export function AutomationScreen() {
  const project = useProject();
  const { data } = useData<Measure>(project.code ? `/api/procurement/automation?project=${project.code}` : null);
  if (!data) return <><PageHeader title="Đo mức tự động hóa" /><Skeleton className="h-64" /></>;
  const stepColumns: Column<Step>[] = [
    { id: 'label', header: 'Bước', value: (s) => s.label },
    { id: 'kind', header: 'Loại', value: (s) => s.kind },
    { id: 'packages', header: 'Gói làm trên hệ thống', kind: 'number', value: (s) => `${s.packages} / ${s.of}` },
    { id: 'rate', header: 'Tỷ lệ', kind: 'number', value: (s) => (s.of ? `${Math.round((s.packages * 100) / s.of)}%` : '—') },
  ];
  return (
    <>
      <PageHeader title="Đo mức tự động hóa" />
      <ScreenTabs />
      <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Mẫu số M (bước phải làm)" value={String(data.m)} icon={ListChecks} tone="info" />
        <StatCard label="Tử số T (bước làm trên hệ thống)" value={String(data.t)} hint={data.m ? `${Math.round((data.t * 100) / data.m)}%` : undefined} icon={Gauge} tone="success" />
        <StatCard label="Tỷ lệ trùng kết luận tổ chấm" value={data.agreement === null ? '—' : `${data.agreement}%`} icon={Scale} tone="neutral" />
      </div>
      {/* short list: seven steps; read only: counted from the records */}
      <DataTable columns={stepColumns} rows={data.steps} rowKey={(s) => s.code} />
      <h3 className="mb-2 mt-5 text-sm font-semibold text-navy">Theo gói</h3>
      {/* read only: counted from the records */}
      <DataTable rows={data.packages} rowKey={(p) => p.code} paging="local" emptyText="Chưa có gói đang lựa chọn nhà thầu" columns={[
        { id: 'code', header: 'Gói', value: (p) => `${p.code} · ${p.name}` }, { id: 'done', header: 'Bước đã làm trên hệ thống', kind: 'number', value: (p) => `${p.done} / ${p.of}` },
      ]} />
    </>
  );
}
