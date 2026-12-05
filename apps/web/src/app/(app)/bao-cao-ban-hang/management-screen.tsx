'use client';

import { Button, DataTable, downloadXlsx, PageHeader, Select, Skeleton, useData, type Column } from '@home/ui';
import { ArrowUpRight, FileDown, Printer } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useSaleProject } from '@/lib/sales';
import { SalesReportScreen } from './report-screen';
import { SummaryReport } from './summary-report';

interface Project { code: string; name: string; units: number; sold: number; contractValue: number; paid: number; remaining: number; overdue: number; late: number }
interface Board { project: string; block: string; available: number; holding: number; sold: number; leased: number; other: number }
type Key = 'by-project' | 'week-month' | 'revenue' | 'cashflow' | 'docs' | 'handover' | 'tickets' | 'kpi' | 'funnel' | 'overdue_trend' | 'late_interest' | 'commission' | 'lead_time';
// The report list of the Khối's «Báo cáo quản trị», in its groups; a report Home keeps on its own screen opens that screen.
const GROUPS: { title: string; items: { key?: Key; label: string; href?: string }[] }[] = [
  { title: 'Bán hàng & dòng tiền', items: [{ key: 'by-project', label: 'Bán hàng theo dự án' }, { key: 'revenue', label: 'Doanh thu – công nợ' }, { key: 'cashflow', label: 'Dự kiến dòng tiền' }, { key: 'week-month', label: 'Bán hàng tuần – tháng' }, { key: 'overdue_trend', label: 'Xu hướng nợ quá hạn theo tháng' }, { key: 'late_interest', label: 'Lãi chậm trả phải thu' }] },
  { title: 'Khách hàng & hồ sơ', items: [{ key: 'funnel', label: 'Phễu chuyển đổi khách hàng' }, { key: 'docs', label: 'Hồ sơ – hợp đồng' }, { key: 'lead_time', label: 'Thời gian xử lý từng chặng' }] },
  { title: 'Bàn giao & chăm sóc', items: [{ key: 'handover', label: 'Bàn giao – cấp sổ' }, { key: 'tickets', label: 'Khiếu nại – tồn đọng' }] },
  { title: 'Nhân sự & đối tác', items: [{ key: 'kpi', label: 'KPI nhân viên' }, { key: 'commission', label: 'Hoa hồng phải trả' }] },
];
const n = (v: number) => v.toLocaleString('vi-VN');

/** «Báo cáo quản trị» of the Khối's app: the report list on the left, the report picked on the right. */
export function ManagementReportsScreen() {
  const [key, setKey] = useState<Key>('by-project');
  return (
    <div className="grid gap-4 lg:grid-cols-[15rem_1fr]">
      <nav className="self-start rounded-lg border border-border bg-card p-3 shadow-card print:hidden">
        {GROUPS.map((g) => (
          <div key={g.title} className="mb-3">
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-muted">{g.title}</p>
            {g.items.map((i) => i.href
              ? <Link key={i.label} href={i.href} className="flex items-center justify-between rounded-md px-2 py-1.5 text-sm text-text-2 hover:bg-surface-2">{i.label}<ArrowUpRight className="size-3.5" /></Link>
              : <button key={i.label} type="button" onClick={() => setKey(i.key!)} className={`block w-full rounded-md px-2 py-1.5 text-left text-sm ${key === i.key ? 'bg-primary-soft font-medium text-primary' : 'text-text-2 hover:bg-surface-2'}`}>{i.label}</button>)}
          </div>
        ))}
      </nav>
      <div className="min-w-0">{key === 'by-project' ? <ByProject /> : key === 'week-month' ? <SalesReportScreen title="Bán hàng tuần – tháng" /> : <SummaryReport kind={key} key={key} />}</div>
    </div>
  );
}

function ByProject() {
  const { projects } = useSaleProject();
  const [project, setProject] = useState('');
  const [block, setBlock] = useState('');
  const [by, setBy] = useState<'project' | 'block'>('project');
  const { data } = useData<{ at: string; projects: Project[]; board: Board[]; blocks: string[] }>(`/api/sale/overview?project=${project}&block=${encodeURIComponent(block)}`);
  const P = data?.projects ?? [];
  const B = data?.board ?? [];
  const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((t, x) => t + f(x), 0);
  const units = (b: Board) => b.available + b.holding + b.sold + b.leased + b.other;
  const rate = (sold: number, all: number) => (all ? `${((sold / all) * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%` : '0%');
  const at = (path: string, code: string, blk = '') => `${path}?project=${encodeURIComponent(code)}${blk ? `&block=${encodeURIComponent(blk)}` : ''}`;
  const drill = (href: string, v: number) => <Link className="text-link tabular-nums hover:underline" href={href}>{n(v)}</Link>;
  const projectCols: Column<Project>[] = [
    { id: 'name', header: 'Dự án', value: (p) => `${p.code} · ${p.name}`, footer: 'Tổng' },
    { id: 'units', header: 'Tổng sản phẩm', kind: 'number', value: (p) => p.units, footer: n(sum(P, (p) => p.units)) },
    { id: 'sold', header: 'Đã bán lũy kế', kind: 'number', value: (p) => p.sold, cell: (p) => drill(at('/hop-dong-ban', p.code), p.sold), footer: n(sum(P, (p) => p.sold)) },
    { id: 'stock', header: 'Tồn', kind: 'number', value: (p) => p.units - p.sold, footer: n(sum(P, (p) => p.units - p.sold)) },
    { id: 'rate', header: 'Tỷ lệ tiêu thụ', kind: 'number', value: (p) => rate(p.sold, p.units), footer: rate(sum(P, (p) => p.sold), sum(P, (p) => p.units)) },
    { id: 'value', header: 'Doanh số hợp đồng', kind: 'money', value: (p) => p.contractValue, cell: (p) => drill(at('/hop-dong-ban', p.code), p.contractValue), footer: n(sum(P, (p) => p.contractValue)) },
    { id: 'paid', header: 'Đã thu', kind: 'money', value: (p) => p.paid, cell: (p) => drill(at('/thu-tien', p.code), p.paid), footer: n(sum(P, (p) => p.paid)) },
    { id: 'left', header: 'Còn phải thu', kind: 'money', value: (p) => p.remaining, cell: (p) => drill(at('/tien-do-thanh-toan', p.code), p.remaining), footer: n(sum(P, (p) => p.remaining)) },
    { id: 'overdue', header: 'Quá hạn', kind: 'money', value: (p) => p.overdue, footer: n(sum(P, (p) => p.overdue)) },
    { id: 'late', header: 'Khách chậm TT', kind: 'number', value: (p) => p.late, footer: n(sum(P, (p) => p.late)) },
  ];
  const blockCols: Column<Board>[] = [
    { id: 'b', header: 'Dự án · tòa', value: (b) => `${P.find((p) => p.code === b.project)?.name ?? b.project} · ${b.block ? `Tòa ${b.block}` : 'Chưa xếp tòa'}`, footer: 'Tổng' },
    { id: 'total', header: 'Tổng sản phẩm', kind: 'number', value: units, footer: n(sum(B, units)) },
    { id: 'sold', header: 'Đã bán lũy kế', kind: 'number', value: (b) => b.sold, cell: (b) => drill(at('/hop-dong-ban', b.project, b.block), b.sold), footer: n(sum(B, (b) => b.sold)) },
    { id: 'holding', header: 'Giữ chỗ, đặt cọc', kind: 'number', value: (b) => b.holding, cell: (b) => drill(at('/booking', b.project, b.block), b.holding), footer: n(sum(B, (b) => b.holding)) },
    { id: 'available', header: 'Tồn', kind: 'number', value: (b) => b.available, footer: n(sum(B, (b) => b.available)) },
    { id: 'leased', header: 'Cho thuê', kind: 'number', value: (b) => b.leased, footer: n(sum(B, (b) => b.leased)) },
    { id: 'rate', header: 'Tỷ lệ tiêu thụ', kind: 'number', value: (b) => rate(b.sold, units(b)), footer: rate(sum(B, (b) => b.sold), sum(B, units)) },
  ];
  return (
    <>
      <PageHeader title="Báo cáo bán hàng theo dự án" description={data ? `Tổng hợp ${new Date(data.at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })}` : undefined} actions={<>
        <div className="w-56"><Select aria-label="Dự án" value={project} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} onChange={(v) => { setProject(v); setBlock(''); }} /></div>
        <div className="w-44"><Select aria-label="Tòa" value={block} placeholder={project ? 'Tất cả tòa' : 'Tòa — chọn dự án trước'} options={project ? [{ value: '', label: 'Tất cả tòa' }, ...(data?.blocks ?? []).map((b) => ({ value: b, label: `Tòa ${b}` }))] : []} onChange={setBlock} /></div>
        <div className="w-44"><Select value={by} options={[{ value: 'project', label: 'Nhóm theo dự án' }, { value: 'block', label: 'Nhóm theo dự án · tòa' }]} onChange={(v) => setBy(v as 'project' | 'block')} /></div>
        <Button size="sm" disabled={!data} onClick={() => data && downloadXlsx('Ban-hang-theo-du-an', ['Dự án', 'Tổng sản phẩm', 'Đã bán lũy kế', 'Tồn', 'Doanh số hợp đồng', 'Đã thu', 'Còn phải thu', 'Quá hạn'], data.projects.map((p) => [`${p.code} · ${p.name}`, p.units, p.sold, p.units - p.sold, p.contractValue, p.paid, p.remaining, p.overdue]))}><FileDown />Xuất Excel</Button>
        <Button size="sm" className="print:hidden" onClick={() => window.print()}><Printer />In / PDF</Button>
      </>} />
      {!data ? <Skeleton className="h-64" /> : by === 'project'
        // short list: one row per project or building
        ? <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={projectCols} rows={data.projects} rowKey={(p) => p.code} wide emptyText="Chưa có dữ liệu bán hàng" />
        : <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={blockCols} rows={data.board} rowKey={(b) => `${b.project}|${b.block}`} paging="local" wide emptyText="Chưa có sản phẩm" />}
    </>
  );
}

