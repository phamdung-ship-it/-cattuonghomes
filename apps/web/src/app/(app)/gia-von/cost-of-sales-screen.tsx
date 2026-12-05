'use client';

import { api, Button, buttonVariants, DataTable, Dialog, DialogContent, downloadXlsx, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, RowAction, Select, Sheet, Skeleton, StatCard, Tabs, toast, type Column } from '@home/ui';
import { Calculator, Coins, Download, Pencil, Percent, TrendingUp } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { monthLabel } from '@/lib/finance';
import { useProject } from '@/lib/schedule';

interface WorkRow { code: string; name: string; area: number | null; revenue: string | null; direct: string; shared: string; total: string; perM2: number | null; margin: string | null; marginRate: number | null; byGroup: Record<string, string> }
interface GroupRow { code: string; name: string; budget: string; committed: string; misa: string; paid: string; interest: string; actual: string }
interface CashRow { month: string; inflow: string; outflow: string; net: string }
interface Data {
  project: { code: string; name: string; appraisalIrr: string | null };
  works: WorkRow[]; groups: GroupRow[]; cash: CashRow[];
  totals: { cost: string; unallocated: string; revenue: string; margin: string; area: number };
  irr: number | null; canEdit: boolean;
}
type Tab = 'works' | 'groups' | 'cash';

const m2 = (v: number | null) => (v === null ? null : v.toLocaleString('vi-VN'));
const percent = (v: number | null | string) => (v === null ? null : `${Number(v).toLocaleString('vi-VN')}%`);
const negative = (v: string | null) => !!v && v.startsWith('-');

/** FI-06 «Bảng giá vốn; IRR thực tế»: actual cost by work and cost group, per m² and against revenue, and the project's actual IRR against its appraisal. */
export function CostOfSalesScreen() {
  const project = useProject();
  const [data, setData] = useState<Data>();
  const [tab, setTab] = useState<Tab>('works');
  const [work, setWork] = useState<WorkRow | null>(null);
  const [irrOpen, setIrrOpen] = useState(false);
  const load = useCallback(() => { if (project.code) api<Data>(`/api/finance/cost-of-sales/${project.code}`).then(setData, (e: Error) => toast.error(e.message)); }, [project.code]);
  useEffect(load, [load]);
  const groupName = new Map(data?.groups.map((g) => [g.code, g.name]));

  const workColumns: Column<WorkRow>[] = [
    { id: 'work', header: 'Công trình', cell: (w) => <span><b className="text-navy">{w.code}</b> {w.name}</span>, footer: <b>Tổng cộng</b> },
    { id: 'area', header: 'Diện tích bán (m²)', kind: 'number', value: (w) => m2(w.area), footer: <b>{m2(data?.totals.area ?? 0)}</b> },
    { id: 'direct', header: 'Chi phí trực tiếp', kind: 'number', value: (w) => formatMoney(w.direct) },
    { id: 'shared', header: 'Phân bổ', kind: 'number', value: (w) => (w.area ? formatMoney(w.shared) : null) },
    { id: 'total', header: 'Giá vốn', kind: 'number', value: (w) => (w.area ? formatMoney(w.total) : null), footer: <b>{formatMoney(data?.totals.cost ?? 0)}</b> },
    { id: 'perM2', header: 'Giá vốn/m²', kind: 'number', value: (w) => (w.perM2 === null ? null : formatMoney(w.perM2)) },
    { id: 'revenue', header: 'Doanh thu kế hoạch', kind: 'number', value: (w) => (w.revenue ? formatMoney(w.revenue) : null), footer: <b>{formatMoney(data?.totals.revenue ?? 0)}</b> },
    { id: 'margin', header: 'Biên lợi nhuận', kind: 'number', cell: (w) => (w.margin === null ? null : <span className={negative(w.margin) ? 'text-danger' : ''}>{formatMoney(w.margin)}<span className="block text-xs text-muted">{percent(w.marginRate)}</span></span>) },
    { id: 'act', header: '', kind: 'actions', cell: (w) => (data?.canEdit ? <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Sửa" icon={<Pencil />} onClick={() => setWork(w)} /></span> : null) },
  ];
  const groupColumns: Column<GroupRow>[] = [
    { id: 'group', header: 'Nhóm chi phí', cell: (g) => <span>{g.code && <b className="text-navy">{g.code}</b>} {g.name}</span> },
    { id: 'budget', header: 'Ngân sách', kind: 'number', value: (g) => formatMoney(g.budget) },
    { id: 'committed', header: 'Đã cam kết', kind: 'number', value: (g) => formatMoney(g.committed) },
    { id: 'misa', header: 'Kế toán (MISA)', kind: 'number', value: (g) => formatMoney(g.misa) },
    { id: 'paid', header: 'Đã chi chưa vào MISA', kind: 'number', value: (g) => formatMoney(g.paid) },
    { id: 'interest', header: 'Lãi vay phân bổ', kind: 'number', value: (g) => formatMoney(g.interest) },
    { id: 'actual', header: 'Thực tế', kind: 'number', cell: (g) => <b className={Number(g.budget) > 0 && Number(g.actual) > Number(g.budget) ? 'text-danger' : ''}>{formatMoney(g.actual)}</b> },
  ];
  const cashColumns: Column<CashRow>[] = [
    { id: 'month', header: 'Tháng', kind: 'date', value: (c) => monthLabel(c.month) },
    { id: 'in', header: 'Thu', kind: 'number', value: (c) => formatMoney(c.inflow) },
    { id: 'out', header: 'Chi', kind: 'number', value: (c) => formatMoney(c.outflow) },
    { id: 'net', header: 'Dòng tiền ròng', kind: 'number', value: (c) => formatMoney(c.net) },
  ];

  const appraisal = data?.project.appraisalIrr === null || !data ? null : Number(data.project.appraisalIrr);
  const behind = data?.irr != null && appraisal !== null && data.irr < appraisal;
  function exportSheet() {
    if (!data) return;
    downloadXlsx(`Gia-von-${data.project.code}`, ['Mã công trình', 'Công trình', 'Diện tích bán (m²)', 'Chi phí trực tiếp', 'Phân bổ', 'Giá vốn', 'Giá vốn/m²', 'Doanh thu kế hoạch', 'Biên lợi nhuận', 'Tỷ lệ biên (%)'],
      data.works.map((w) => [w.code, w.name, w.area, w.direct, w.shared, w.total, w.perM2, w.revenue, w.margin, w.marginRate]));
  }

  return (
    <>
      <PageHeader title="Hiệu quả dự án" description={project.current?.displayName ?? project.current?.name} actions={<div className="flex gap-2">
        <div className="w-full sm:w-72"><Select value={project.code ?? undefined} options={project.options} onChange={project.select} placeholder="Chọn dự án…" /></div>
        <Button size="sm" disabled={!data?.works.length} onClick={exportSheet}><Download />Xuất Excel</Button>
      </div>} />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Giá vốn" value={formatMoney(data.totals.cost)} hint={data.totals.unallocated !== '0' ? `Chưa phân bổ ${formatMoney(data.totals.unallocated)}` : undefined} icon={Calculator} tone="info" />
            <StatCard label="Doanh thu kế hoạch" value={formatMoney(data.totals.revenue)} icon={Coins} tone="info" />
            <StatCard label="Biên lợi nhuận" value={formatMoney(data.totals.margin)} icon={TrendingUp} tone={negative(data.totals.margin) ? 'danger' : 'success'} />
            <StatCard label="IRR thực tế" value={data.irr === null ? '—' : percent(data.irr)!} hint={`Thẩm định ${appraisal === null ? '—' : percent(appraisal)}${data.canEdit ? ' · bấm để sửa' : ''}`} icon={Percent} tone={behind ? 'danger' : 'success'} onClick={data.canEdit ? () => setIrrOpen(true) : undefined} />
          </div>
          <Tabs className="mb-4" tabs={[{ value: 'works', label: 'Theo công trình' }, { value: 'groups', label: 'Theo nhóm chi phí' }, { value: 'cash', label: 'Dòng tiền dự án' }]} value={tab} onChange={setTab} />
          {/* short list: one row per work, cost group or month of one project */}
          {tab === 'works' && <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={workColumns} rows={data.works} rowKey={(w) => w.code} onRowClick={setWork} emptyText="Dự án chưa có công trình" emptyAction={<Link href="/cong-trinh" className={buttonVariants({ size: 'sm' })}>Khai báo công trình</Link>} />}
          {tab === 'groups' && <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={groupColumns} rows={data.groups} rowKey={(g) => g.code} emptyText="Chưa có chi phí" />}
          {tab === 'cash' && <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cashColumns} rows={data.cash} rowKey={(c) => c.month} emptyText="Chưa có dòng tiền" />}
        </>
      )}
      <Sheet open={!!work} onOpenChange={(v) => !v && setWork(null)}>
        {work && data && <WorkForm row={work} canEdit={data.canEdit} groupName={groupName} onDone={() => { setWork(null); load(); }} />}
      </Sheet>
      <Dialog open={irrOpen} onOpenChange={setIrrOpen}>
        {irrOpen && data && <IrrForm project={data.project.code} value={data.project.appraisalIrr} onDone={() => { setIrrOpen(false); load(); }} />}
      </Dialog>
    </>
  );
}

function WorkForm({ row, canEdit, groupName, onDone }: { row: WorkRow; canEdit: boolean; groupName: Map<string, string>; onDone: () => void }) {
  const [area, setArea] = useState(row.area === null ? '' : String(row.area));
  const [revenue, setRevenue] = useState<number | null>(row.revenue === null ? null : Number(row.revenue));
  return (
    <RecordSheet title={`${row.code} · ${row.name}`} readOnly={!canEdit} canSave={!area || /^\d+(\.\d{1,2})?$/.test(area)}
      onSave={() => api(`/api/finance/cost-of-sales/works/${row.code}`, { method: 'PATCH', body: { saleableArea: area || null, plannedRevenue: revenue === null ? null : String(revenue) } })} saved="Đã lưu công trình" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Diện tích bán (m²)" htmlFor="area"><Input id="area" inputMode="decimal" value={area} disabled={!canEdit} onChange={(e) => setArea(e.target.value.replace(',', '.'))} /></Field>
        <Field label="Doanh thu kế hoạch" htmlFor="revenue"><MoneyInput id="revenue" value={revenue} disabled={!canEdit} onChange={setRevenue} /></Field>
      </div>
      {Object.keys(row.byGroup).length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <b className="text-navy">Chi phí trực tiếp theo nhóm</b>
          {Object.entries(row.byGroup).map(([k, v]) => <div key={k} className="flex justify-between border-b border-border py-1"><span>{groupName.get(k) ?? (k || 'Chưa gắn nhóm')}</span><span>{formatMoney(v)}</span></div>)}
        </div>
      )}
    </RecordSheet>
  );
}

function IrrForm({ project, value, onDone }: { project: string; value: string | null; onDone: () => void }) {
  const [irr, setIrr] = useState(value ?? '');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await api(`/api/finance/cost-of-sales/${project}`, { method: 'PATCH', body: { appraisalIrr: irr || null } }); toast.success('Đã lưu IRR thẩm định'); onDone(); } catch (e) { toast.error((e as Error).message); setBusy(false); }
  }
  return (
    <DialogContent title="IRR thẩm định" footer={<Button variant="primary" disabled={busy || (!!irr && !/^-?\d{1,3}(\.\d{1,2})?$/.test(irr))} onClick={save}>Lưu</Button>}>
      <Field label="IRR thẩm định (%/năm)" htmlFor="irr"><Input id="irr" inputMode="decimal" value={irr} onChange={(e) => setIrr(e.target.value.replace(',', '.'))} /></Field>
    </DialogContent>
  );
}
