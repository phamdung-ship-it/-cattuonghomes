'use client';

import { api, Badge, BarsChart, Button, Card, CardContent, CardHeader, confirm, DataTable, downloadXlsx, formatMoneyShort, PageHeader, RowAction, Skeleton, StatCard, toast, TrendChart, useData, type Column } from '@home/ui';
import { AlertTriangle, Building2, Download, KeyRound, Store, Tags } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ALL, LoadButton, ProjectPicker } from '@/lib/ledger';
import { UNIT_STATUS, type UnitStatus } from '@/lib/sales';

export interface StockUnit { id: string; project: string; code: string; house: string; kind: string; status: UnitStatus; leasedTo: string; inLease: boolean; price: number | null; basis: string; alsoOwing: boolean }
export interface StockData {
  months: string[];
  projects: { code: string; name: string; available: number; leased: number; value: number; leasedValue: number; avgPrice: number; monthly: number[]; pace: number }[];
  houses: { project: string; house: string; available: number; leased: number; value: number }[];
  units: StockUnit[];
}
interface Loaded { units: number; created: number; updated: number; leased: number; kept: { code: string; status: string }[] }


export function StockScreen({ canLoad }: { canLoad: boolean }) {
  const [project, setProject] = useState(ALL);
  const { data, reload } = useData<StockData>(`/api/sale/stock-report?project=${project}`);
  const [status, setStatus] = useState<string[]>([]);
  const [house, setHouse] = useState<string[]>([]);
  const [q, setQ] = useState('');

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data?.units ?? []).filter((u) => (!status.length || status.includes(u.status)) && (!house.length || house.includes(`${u.project}|${u.house}`)) && (!term || `${u.code} ${u.leasedTo}`.toLowerCase().includes(term)));
  }, [data, status, house, q]);

  const load = canLoad && (
    <LoadButton<Loaded> label="Nạp tệp hàng tồn" path="/api/sale/stock" onDone={reload}
      describe={(r, f) => `${f}: ${r.units} căn, thêm mới ${r.created}, cập nhật ${r.updated}${r.leased ? `, ${r.leased} căn đang cho thuê` : ''}${r.kept.length ? `, ${r.kept.length} căn đã có giao dịch nên giữ nguyên` : ''}`} />
  );
  const header = <><PageHeader title="Hàng tồn kho" actions={<div className="flex items-center gap-2"><ProjectPicker value={project} onChange={(v) => { setProject(v); setHouse([]); }} />{load}</div>} /></>;
  if (!data) return <>{header}<Skeleton className="h-96" /></>;
  if (!data.units.length) return <>{header}<Card><CardContent className="py-10 text-center text-muted">Chưa có căn tồn. Nạp tệp «Danh sách hàng tồn kho» để bắt đầu.</CardContent></Card></>;

  const release = async (u: StockUnit) => {
    if (!(await confirm(u.leasedTo ? `Căn đang cho ${u.leasedTo} thuê. Khi bán, phần tiền thuê chưa thu sẽ không còn.` : 'Căn sẽ chuyển sang còn trống để bán.', { title: `Chuyển ${u.code} sang bán?`, confirmLabel: 'Chuyển sang bán' }))) return;
    try { await api(`/api/sale/units/${u.id}/release`, { method: 'POST' }); toast.success(`${u.code} đã chuyển sang còn trống`); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const free = data.units.filter((u) => u.status !== 'LEASED');
  const leased = data.units.filter((u) => u.status === 'LEASED');
  const owing = data.units.filter((u) => u.alsoOwing);
  const value = data.projects.reduce((s, p) => s + p.value, 0);
  const top = data.houses.slice(0, 15);
  const tall = Math.max(260, top.length * 26);
  const selling = [...data.projects].sort((a, b) => b.monthly.reduce((s, x) => s + x, 0) - a.monthly.reduce((s, x) => s + x, 0)).slice(0, 5);
  const pick = (k: string) => { setHouse([k]); };

  const cols: Column<StockUnit>[] = [
    { id: 'p', header: 'Dự án', kind: 'code', value: (u) => u.project },
    { id: 'c', header: 'Mã căn', kind: 'code', value: (u) => u.code },
    { id: 'h', header: 'Nhà', kind: 'code', value: (u) => u.house },
    { id: 'k', header: 'Loại', value: (u) => u.kind },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (u) => <Badge tone={UNIT_STATUS[u.status].tone}>{UNIT_STATUS[u.status].label}</Badge> },
    { id: 't', header: 'Người thuê', value: (u) => u.leasedTo },
    { id: 'pr', header: 'Giá ước tính', kind: 'money', value: (u) => u.price },
    { id: 'b', header: 'Cơ sở giá', value: (u) => u.basis },
    { id: 'w', header: 'Cảnh báo', optional: true, kind: 'status', cell: (u) => (u.alsoOwing ? <Badge tone="warning">Đang có trong tệp công nợ</Badge> : null) },
    { id: 'a', header: '', kind: 'actions', cell: (u) => (canLoad && u.status === 'LEASED' && !u.inLease ? <RowAction label="Chuyển sang bán" icon={<Store />} onClick={() => release(u)} /> : null) },
  ];

  return (
    <>
      {header}
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Căn trống, sẵn bán" value={free.length.toLocaleString('vi-VN')} icon={Building2} tone="success" onClick={() => { setStatus(['AVAILABLE', 'NOT_LAUNCHED']); }} />
        <StatCard label="Đang cho thuê" value={leased.length.toLocaleString('vi-VN')} hint="Có thể chuyển sang bán" icon={KeyRound} tone="violet" onClick={() => { setStatus(['LEASED']); }} />
        <StatCard label="Giá trị tồn ước tính" value={formatMoneyShort(value)} hint="Căn trống, theo giá ước tính" icon={Tags} tone="info" />
        <StatCard label="Vừa tồn vừa có công nợ" value={String(owing.length)} hint="Cần đối chiếu lại" icon={AlertTriangle} tone={owing.length ? 'warning' : 'success'} />
      </div>
      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Tồn kho theo nhà" description="Bấm một cột để lọc bảng bên dưới" />
          <CardContent>
            <BarsChart data={top.map((h) => ({ h: `${data.projects.find((p) => p.code === h.project)?.name ?? h.project} · ${h.house}`, key: `${h.project}|${h.house}`, available: h.available, leased: h.leased }))} x="h" horizontal stacked
              series={[{ key: 'available', label: 'Trống, sẵn bán', color: 'var(--chart-1)' }, { key: 'leased', label: 'Đang cho thuê', color: 'var(--chart-5)' }]} height={tall} onSelect={(r) => pick(String(r.key))} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Số căn bán được theo tháng" description="Theo ngày ký đầu tiên (văn bản thỏa thuận hoặc hợp đồng)" />
          <CardContent>
            <TrendChart data={data.months.map((m, i) => ({ m: `${m.slice(5)}/${m.slice(2, 4)}`, ...Object.fromEntries(selling.map((p) => [p.code, p.monthly[i]])) }))} x="m" series={selling.map((p) => ({ key: p.code, label: p.name || p.code }))} height={tall} />
          </CardContent>
        </Card>
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols}
        rows={shown}
        rowKey={(u) => u.id}
        search={{ value: q, onChange: (v) => { setQ(v); }, placeholder: 'Tìm mã căn, người thuê…' }}
        filters={[
          { id: 'st', label: 'Trạng thái', options: (['AVAILABLE', 'NOT_LAUNCHED', 'LEASED'] as const).map((s) => ({ value: s, label: UNIT_STATUS[s].label })), value: status, onChange: (v) => { setStatus(v); } },
          { id: 'h', label: 'Nhà', options: data.houses.map((h) => ({ value: `${h.project}|${h.house}`, label: `${h.project} · ${h.house}` })), value: house, onChange: (v) => { setHouse(v); } },
        ]}
        paging="local"
        actions={<Button size="sm" disabled={!shown.length} onClick={() => downloadXlsx('Hang-ton-kho', ['Dự án', 'Mã căn', 'Nhà', 'Loại', 'Trạng thái', 'Người thuê', 'Giá ước tính', 'Cơ sở giá'], shown.map((u) => [u.project, u.code, u.house, u.kind, UNIT_STATUS[u.status].label, u.leasedTo, u.price, u.basis]))}><Download />Xuất Excel</Button>}
        emptyText="Không có căn nào khớp bộ lọc"
      />
    </>
  );
}
