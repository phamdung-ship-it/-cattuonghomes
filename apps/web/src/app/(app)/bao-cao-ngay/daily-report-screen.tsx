'use client';

import { Button, DataTable, DatePicker, downloadXlsx, PageHeader, Skeleton, StatCard, useData, type Column } from '@home/ui';
import { AlertTriangle, ClipboardCheck, FileDown, HardHat, NotebookPen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface LotDay { lot: string; name: string; logs: number; labour: number; weather: string; machines: string; work: string[]; unconfirmed: number; photos: number; requested: number; passed: number; failed: number; missing: boolean }
interface Daily { day: string; lots: LotDay[]; totals: { logs: number; labour: number; missing: string[]; unconfirmed: number; requested: number; passed: number; failed: number } }

const COLUMNS: Column<LotDay>[] = [
  { id: 'lot', header: 'Gói', cell: (r) => <span><b>{r.lot}</b> {r.name}</span> },
  { id: 'work', header: 'Công việc trong ngày', cell: (r) => (r.missing ? <span className="text-danger">Chưa ghi nhật ký</span> : r.work.length ? <ul className="list-disc pl-4">{r.work.map((w, i) => <li key={i}>{w}</li>)}</ul> : '—') },
  { id: 'labour', header: 'Nhân công', kind: 'number', value: (r) => r.labour },
  { id: 'machines', header: 'Máy', value: (r) => r.machines || '—' },
  { id: 'weather', header: 'Thời tiết', value: (r) => r.weather || '—' },
  { id: 'unconfirmed', header: 'Chờ xác nhận', kind: 'number', value: (r) => r.unconfirmed },
  { id: 'checks', header: 'Nghiệm thu', value: (r) => (r.requested || r.passed || r.failed ? `${r.requested} yêu cầu · ${r.passed} đạt · ${r.failed} không đạt` : '—') },
  { id: 'photos', header: 'Ảnh', kind: 'number', value: (r) => r.photos },
];

/** NK-04: the day on site for one project, lot by lot; sent to the site supervisor and the head of PMO at 21:00. */
export function DailyReportScreen() {
  const project = useProject();
  const [day, setDay] = useState('');
  useEffect(() => setDay(new URLSearchParams(window.location.search).get('day') ?? ''), []);
  const { data } = useData<Daily>(project.code ? `/api/reports/daily/${project.code}${day ? `?day=${day}` : ''}` : null);
  const shown = data?.day ?? day;
  return (
    <>
      <PageHeader
        title="Báo cáo ngày"
        description={project.current ? `${project.current.displayName ?? project.current.name} · ${vnDate(shown)}` : undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-44"><DatePicker value={shown} onChange={setDay} /></div>
            <Button size="sm" disabled={!data} onClick={() => data && downloadXlsx(`Bao-cao-ngay-${project.code}-${data.day}`, ['Gói', 'Tên gói', 'Công việc', 'Nhân công', 'Máy', 'Thời tiết', 'Chờ xác nhận', 'Yêu cầu nghiệm thu', 'Đạt', 'Không đạt', 'Ảnh'],
              data.lots.map((r) => [r.lot, r.name, r.missing ? 'Chưa ghi nhật ký' : r.work.join('; '), r.labour, r.machines, r.weather, r.unconfirmed, r.requested, r.passed, r.failed, r.photos]))}><FileDown />Xuất Excel</Button>
          </div>
        }
      />
      <ScreenTabs />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Nhật ký" value={String(data.totals.logs)} hint={`${data.totals.unconfirmed} chờ giám sát xác nhận`} icon={NotebookPen} tone="info" />
            <StatCard label="Nhân công" value={String(data.totals.labour)} icon={HardHat} tone="violet" />
            <StatCard label="Gói chưa ghi nhật ký" value={String(data.totals.missing.length)} hint={data.totals.missing.join(', ') || 'Đủ'} icon={AlertTriangle} tone={data.totals.missing.length ? 'danger' : 'success'} />
            <StatCard label="Nghiệm thu" value={String(data.totals.requested)} hint={`${data.totals.passed} đạt · ${data.totals.failed} không đạt`} icon={ClipboardCheck} tone="warning" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={COLUMNS} rows={data.lots} paging="local" rowKey={(r) => r.lot} emptyText="Chưa có gói nào khởi công hay ghi nhật ký trong ngày" />
        </>
      )}
    </>
  );
}
