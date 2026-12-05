'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { Badge, Button, DataTable, downloadXlsx, formatMoneyShort, PageHeader, Skeleton, StatCard, Tabs, toast, useData, type Column } from '@home/ui';
import { CircleAlert, ClipboardCheck, Download, Gauge, Hourglass, PiggyBank } from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { LEVEL, PARTS, pct } from '@/lib/procurement';
import { useProject, vnDate } from '@/lib/schedule';

interface Row { code: string; name: string; depth: number; tmdt: string | null; packagePrice: string; packages: number; packagesWithoutPrice: number; committed: string; committedPct: number | null; left: string | null; accepted: string; approvedSpend: string; forecast: string; level: 'RED' | 'YELLOW' | null }
interface Control { items: string[]; version: { code: string; decisionRef: string; decidedOn: string | null } | null; thresholds: { yellow: number; red: number }; rows: Row[]; totals: Record<string, string> }
interface Forecast {
  cards: { period: string; version: string | null; contingency: string | null; used: string | null; usedPct: number | null; progress: number | null; early: boolean; earlyPct: number; progressPct: number };
  rows: { code: string; name: string; tmdt: string | null; committed: string; unsignedPackages: string; remaining: string; forecast: string; diff: string | null; note: string }[];
  uses: { id: string; code: string; source: string; target: string; amount: string; reason: string; contract: string | null; signedOn: string | null }[];
}
const n = (v: string | null) => (v === null ? null : Number(v));

/** MN-51 «Tổng hợp chi phí» (SCR-T3-02) and «Dự báo, dự phòng» (SCR-T3-12) at /du-bao, both tabs of the T3 frame. Read only. */
export function CostControlScreen() {
  const project = useProject();
  const params = useSearchParams();
  const pathname = usePathname();
  const tab = pathname.endsWith('/du-bao') || params.get('tab') === 'du-bao' ? 'du-bao' : 'kiem-soat';
  return (
    <>
      <PageHeader title="Tổng hợp chi phí" />
      <ScreenTabs />
      {project.code && (tab === 'kiem-soat' ? <ControlTab project={project.code} /> : <ForecastTab project={project.code} />)}
    </>
  );
}

function ControlTab({ project }: { project: string }) {
  const [part, setPart] = useState<string[]>([]);
  const [item, setItem] = useState<string[]>([]);
  const [items, setItems] = useState<string[]>([]);
  const q = new URLSearchParams({ project, part: part.join(','), item: item.join(',') });
  const { data } = useData<Control>(`/api/cost/control?${q}`);
  // The hạng mục list comes from the unfiltered answer, so picking one does not empty the menu.
  if (data && !item.length && data.items.join() !== items.join()) setItems(data.items);
  const [only, setOnly] = useState<'all' | 'alerts' | 'level2'>('all');
  if (!data) return <Skeleton className="h-96" />;
  const rows = data.rows.filter((r) => (only === 'alerts' ? !!r.level : only === 'level2' ? true : r.depth === 1));
  const columns: Column<Row>[] = [
    { id: 'code', header: 'Khoản mục', cell: (r) => <span className={r.depth === 1 ? 'font-semibold text-navy' : 'pl-4'}>{r.code} · {r.name}</span> },
    { id: 'tmdt', header: 'TMĐT kiểm soát', kind: 'money', value: (r) => n(r.tmdt) },
    { id: 'packagePrice', header: 'Σ giá gói KS', kind: 'money', value: (r) => Number(r.packagePrice) },
    { id: 'committed', header: 'Cam kết', kind: 'money', value: (r) => Number(r.committed) },
    { id: 'pct', header: '% cam kết / TMĐT', kind: 'number', value: (r) => pct(r.committedPct) },
    { id: 'left', header: 'Còn lại so TMĐT', kind: 'money', cell: (r) => (r.left === null ? '—' : Number(r.left) < 0 ? <span className="text-danger">Vượt {formatMoneyShort(-Number(r.left))}</span> : formatMoneyShort(Number(r.left))) },
    { id: 'accepted', header: 'NT lũy kế', kind: 'money', value: (r) => Number(r.accepted) },
    { id: 'approvedSpend', header: 'Đã duyệt chi', kind: 'money', value: (r) => Number(r.approvedSpend) },
    { id: 'forecast', header: 'Dự báo', kind: 'money', value: (r) => Number(r.forecast) },
    { id: 'level', header: 'Mức', kind: 'status', cell: (r) => (r.level ? <Badge tone={LEVEL[r.level].tone}>{LEVEL[r.level].label}</Badge> : null), filter: false },
  ];
  const t = data.totals;
  const exportXlsx = () => downloadXlsx('Kiem-soat-chi-phi', ['Mã', 'Khoản mục', 'TMĐT kiểm soát', 'Σ giá gói KS', 'Cam kết', '% cam kết', 'Còn lại', 'NT lũy kế', 'Đã duyệt chi', 'Dự báo', 'Mức'],
    data.rows.map((r) => [r.code, r.name, n(r.tmdt), Number(r.packagePrice), Number(r.committed), r.committedPct, n(r.left), Number(r.accepted), Number(r.approvedSpend), Number(r.forecast), r.level ? LEVEL[r.level].label : null])).catch((e: Error) => toast.error(e.message));
  return (
    <>
      <h3 className="mb-2 text-sm font-semibold text-navy">Chuỗi chi phí (toàn dự án)</h3>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="TMĐT kiểm soát" value={formatMoneyShort(Number(t.tmdt))} hint={data.version ? `${data.version.code} · QĐ ${data.version.decisionRef} ${vnDate(data.version.decidedOn)}` : 'Chưa có phiên bản đã duyệt'} icon={Gauge} tone="info" />
        <StatCard label="Cam kết" value={formatMoneyShort(Number(t.committed))} hint={`${Number(t.tmdt) ? `${pct(Math.round((Number(t.committed) / Number(t.tmdt)) * 10000) / 100)} TMĐT · ` : ''}giá gói kiểm soát ${formatMoneyShort(Number(t.packagePrice))} (${data.rows.filter((r) => r.depth === 1).reduce((s, r) => s + r.packages, 0)} gói)`} icon={PiggyBank} tone="success" />
        <StatCard label="Nghiệm thu lũy kế" value={formatMoneyShort(Number(t.accepted))} hint={`Đã duyệt chi ${formatMoneyShort(Number(t.approvedSpend))}`} icon={ClipboardCheck} tone="success" />
        <StatCard label="Dự báo" value={formatMoneyShort(Number(t.forecast))} hint={`Ngưỡng vàng ${data.thresholds.yellow}% · đỏ ${data.thresholds.red}%`} icon={CircleAlert} tone={Number(t.forecast) > Number(t.tmdt) ? 'danger' : 'success'} />
      </div>
      {/* short list: seven groups and their lines; read only: worked out from TMĐT, packages and contracts */}
      <h3 className="mb-2 text-sm font-semibold text-navy">Kiểm soát chi phí theo khoản mục</h3>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={rows} rowKey={(r) => r.code}
        filters={[
          { id: 'part', label: 'Phần chi phí', options: Object.entries(PARTS).map(([value, label]) => ({ value, label })), value: part, onChange: setPart },
          { id: 'item', label: 'Hạng mục', options: items.map((x) => ({ value: x, label: x })), value: item, onChange: setItem },
        ]}
        actions={<span className="flex items-center gap-2"><Button size="sm" onClick={exportXlsx}><Download />Xuất Excel</Button><Tabs value={only} onChange={setOnly} tabs={[{ value: 'all', label: 'Khoản mục' }, { value: 'level2', label: 'Cấp 2' }, { value: 'alerts', label: 'Chỉ dòng có cảnh báo' }]} /></span>}
        emptyText="Không có dòng nào" />
    </>
  );
}

function ForecastTab({ project }: { project: string }) {
  const { data } = useData<Forecast>(`/api/cost/forecast?project=${project}`);
  if (!data) return <Skeleton className="h-96" />;
  const c = data.cards;
  const columns: Column<Forecast['rows'][number]>[] = [
    { id: 'code', header: 'Khoản mục', cell: (r) => <b className="text-navy">{r.code} · {r.name}</b> },
    { id: 'tmdt', header: 'TMĐT kiểm soát', kind: 'money', value: (r) => n(r.tmdt) },
    { id: 'committed', header: 'Cam kết', kind: 'money', value: (r) => Number(r.committed) },
    { id: 'unsigned', header: 'Giá gói chưa ký', kind: 'money', value: (r) => Number(r.unsignedPackages) },
    { id: 'remaining', header: 'Ước tính còn lại', kind: 'money', value: (r) => Number(r.remaining) },
    { id: 'forecast', header: 'Dự báo', kind: 'money', value: (r) => Number(r.forecast) },
    { id: 'diff', header: 'Chênh so TMĐT', kind: 'money', cell: (r) => (r.diff === null ? '—' : <span className={Number(r.diff) > 0 ? 'text-danger' : ''}>{formatMoneyShort(Number(r.diff))}</span>) },
    { id: 'note', header: 'Ghi chú', value: (r) => r.note, optional: true },
  ];
  const useColumns: Column<Forecast['uses'][number]>[] = [
    { id: 'code', header: 'Mã phiếu', kind: 'code', value: (u) => `PL ${u.code}` },
    { id: 'source', header: 'Nguồn', value: (u) => u.source },
    { id: 'target', header: 'Đích', value: (u) => u.target || '—' },
    { id: 'amount', header: 'Số tiền', kind: 'money', value: (u) => Number(u.amount) },
    { id: 'reason', header: 'Lý do', value: (u) => `${u.contract ?? ''}: ${u.reason}` },
    { id: 'signedOn', header: 'Ngày ký', kind: 'date', value: (u) => vnDate(u.signedOn) },
  ];
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Kỳ dự báo mới nhất" value={c.period} hint={c.version ? `TMĐT ${c.version}` : undefined} icon={Gauge} tone="info" />
        <StatCard label="Dự phòng đã dùng" value={c.used ? formatMoneyShort(Number(c.used)) : '—'} hint={`${pct(c.usedPct)} của ${c.contingency ? formatMoneyShort(Number(c.contingency)) : '—'}`} icon={PiggyBank} tone="warning" />
        <StatCard label="Tiến độ giá trị" value={pct(c.progress)} hint="Nghiệm thu lũy kế / cam kết" icon={Hourglass} tone="info" />
        <StatCard label="Quy tắc dùng dự phòng sớm" value={c.early ? 'Vi phạm' : 'Đạt'} hint={`Dùng > ${c.earlyPct}% khi tiến độ < ${c.progressPct}%`} icon={CircleAlert} tone={c.early ? 'warning' : 'success'} />
      </div>
      {/* short list: six groups; read only: forecast is worked out */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={data.rows} rowKey={(r) => r.code} />
      <h3 className="mb-2 mt-5 text-sm font-semibold text-navy">Dùng dự phòng</h3>
      {/* read only: each signed appendix that changed a contract value */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={useColumns} rows={data.uses} rowKey={(u) => u.id} paging="local" emptyText="Chưa dùng dự phòng" />
    </>
  );
}
