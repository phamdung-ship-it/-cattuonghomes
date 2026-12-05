'use client';

import { api, Badge, Button, DataTable, downloadXlsx, formatDateTime as dateTime, PageHeader, RowAction, StatCard, toast, useList, type Column, type Page } from '@home/ui';
import { CalendarClock, Check, CircleAlert, FileDown, FilePlus2, FileSpreadsheet, Timer, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { projectLabel } from '@/lib/catalog';
import { currentMonday, useProject, vnDate } from '@/lib/schedule';
import { REPORT_STATUS, REPORT_STATUS_OPTIONS, type ReportStatus } from './report-status';
import { ScreenTabs } from '@/components/screen-tabs';

interface Row {
  id: string;
  projectCode: string;
  project: { code: string; name: string; displayName: string | null };
  weekOf: string;
  status: ReportStatus;
  code: string | null;
  version: number;
  cutoffAt: string | null;
  onTime: boolean | null;
  submittedAt: string | null;
  decidedAt: string | null;
  submittedById: string | null;
}
interface Kpi { period: string; cutoffAt: string; deadline: string; current: ReportStatus | 'NONE' | null; onTime: number; late: number; gaps: number | null }

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const isoWeek = (monday: string) => {
  const d = new Date(`${addDays(monday, 3)}T00:00:00Z`);
  const y = d.getUTCFullYear();
  const w = Math.ceil(((d.getTime() - Date.UTC(y, 0, 1)) / 86_400_000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
};
const time = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const xlsx = (r: Row) => `/api/weekly-reports/${r.projectCode}/${r.weekOf.slice(0, 10)}/xlsx`;

const COLUMNS: Column<Row>[] = [
  { id: 'period', header: 'Kỳ', kind: 'code', value: (r) => isoWeek(r.weekOf.slice(0, 10)) },
  { id: 'weekOf', header: 'Từ – đến', kind: 'date', sortable: true, value: (r) => `${vnDate(r.weekOf.slice(0, 10))} – ${vnDate(addDays(r.weekOf.slice(0, 10), 6))}` },
  { id: 'project', header: 'Dự án', value: (r) => projectLabel(r.project) },
  { id: 'code', header: 'Mã báo cáo', kind: 'code', value: (r) => r.code },
  { id: 'version', header: 'Phiên bản', kind: 'number', value: (r) => r.version },
  { id: 'cutoffAt', header: 'Thời điểm chốt', kind: 'datetime', sortable: true, value: (r) => r.cutoffAt },
  { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={REPORT_STATUS[r.status].tone}>{REPORT_STATUS[r.status].label}</Badge> },
  { id: 'decidedAt', header: 'Phát hành', sortable: true, cell: (r) => (r.status === 'APPROVED' && r.decidedAt ? dateTime(r.decidedAt) : null) },
  { id: 'onTime', header: 'Đúng hạn', kind: 'status', cell: (r) => (r.onTime === null ? null : <Badge tone={r.onTime ? 'success' : 'danger'}>{r.onTime ? 'Đúng hạn' : 'Phát hành trễ'}</Badge>) },
];

/** SCR-T1-08 list: one report per project and ISO week, cut off Friday noon, published by 17:00. */
export function ReportsScreen({ selfId, canApprove }: { selfId: string; canApprove: boolean }) {
  const router = useRouter();
  const project = useProject();
  const list = useList<Row, Page<Row> & { kpi: Kpi }>('/api/weekly-reports', { id: 'weekOf', dir: 'desc' });
  const kpi = list.data?.kpi;
  const post = (r: Row, path: string, ok: string) => api(`/api/weekly-reports/${r.projectCode}/${r.weekOf.slice(0, 10)}/${path}`, { method: 'POST', body: {} }).then(() => { toast.success(ok); list.reload(); }, (e: Error) => toast.error(e.message));
  const exists = kpi?.current && kpi.current !== 'NONE';
  const columns: Column<Row>[] = [...COLUMNS, { id: 'act', header: '', kind: 'actions', cell: (r) => (
    <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
      {r.status === 'SUBMITTED' && canApprove && r.submittedById !== selfId && <RowAction label="Xác nhận và phát hành" icon={<Check />} onClick={() => post(r, 'approve', 'Đã phát hành báo cáo')} />}
      {r.status === 'SUBMITTED' && r.submittedById === selfId && <RowAction label="Rút lại để sửa" icon={<Undo2 />} onClick={() => post(r, 'recall', 'Đã rút lại báo cáo')} />}
      {r.status === 'APPROVED' && <RowAction label="Tải XLSX" icon={<FileSpreadsheet />} onClick={() => { window.location.href = xlsx(r); }} />}
    </span>
  ) }];
  return (
    <>
      <PageHeader title="Báo cáo tuần" description={kpi ? `Kỳ hiện tại ${kpi.period} · chốt số liệu thứ Sáu ${time(kpi.cutoffAt)} · hạn phát hành ${time(kpi.deadline)}` : undefined} />
      <ScreenTabs />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Kỳ này" value={!kpi?.current ? 'Chọn dự án' : kpi.current === 'NONE' ? 'Chưa lập' : REPORT_STATUS[kpi.current].label} icon={CalendarClock} tone={kpi?.current === 'APPROVED' ? 'success' : kpi?.current === 'NONE' ? 'warning' : 'info'} />
        <StatCard label="Đã phát hành đúng hạn" value={String(kpi?.onTime ?? '—')} icon={Check} tone="success" />
        <StatCard label="Phát hành trễ" value={String(kpi?.late ?? '—')} icon={Timer} tone={kpi?.late ? 'danger' : 'success'} />
        <StatCard label="Kỳ chưa có báo cáo" value={kpi?.gaps === null || kpi?.gaps === undefined ? '—' : String(kpi.gaps)} icon={CircleAlert} tone={kpi?.gaps ? 'warning' : 'success'} />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.id}
        loading={list.loading}
        onRowClick={(r) => router.push(`/bao-cao-tuan/${r.projectCode}/${r.weekOf.slice(0, 10)}`)}
        filters={[
          { id: 'project', label: 'Dự án', options: project.options, ...list.filter('project') },
          { id: 'status', label: 'Trạng thái', options: REPORT_STATUS_OPTIONS, ...list.filter('status') },
          { id: 'timing', label: 'Đúng hạn', options: [{ value: 'on-time', label: 'Đúng hạn' }, { value: 'late', label: 'Phát hành trễ' }], ...list.filter('timing') },
        ]}
        actions={<span className="flex gap-2">
          <Button size="sm" disabled={!list.data?.total} onClick={async () => { try { const rows = await list.all(); downloadXlsx('Bao-cao-tuan', ['Kỳ', 'Từ', 'Đến', 'Dự án', 'Mã báo cáo', 'Phiên bản', 'Thời điểm chốt', 'Trạng thái', 'Phát hành', 'Đúng hạn'], rows.map((r) => [isoWeek(r.weekOf.slice(0, 10)), vnDate(r.weekOf.slice(0, 10)), vnDate(addDays(r.weekOf.slice(0, 10), 6)), projectLabel(r.project), r.code, r.version, r.cutoffAt ? dateTime(r.cutoffAt) : null, REPORT_STATUS[r.status].label, r.status === 'APPROVED' && r.decidedAt ? dateTime(r.decidedAt) : null, r.onTime === null ? null : r.onTime ? 'Đúng hạn' : 'Phát hành trễ'])); } catch (e) { toast.error((e as Error).message); } }}><FileDown />Xuất Excel</Button>
          {project.code && (exists
          ? <Button size="sm" asChild><Link href={`/bao-cao-tuan/${project.code}/${currentMonday()}`}><FilePlus2 />Mở báo cáo kỳ này</Link></Button>
          : <Button variant="primary" size="sm" asChild><Link href={`/bao-cao-tuan/${project.code}/${currentMonday()}`}><FilePlus2 />Lập báo cáo kỳ này</Link></Button>)}
        </span>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging} search={{ ...list.search, placeholder: 'Tìm mã báo cáo, dự án, vướng mắc…' }}
        emptyText="Chưa có báo cáo tuần nào"
      />
    </>
  );
}
