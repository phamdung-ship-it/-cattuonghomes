'use client';

import { Badge, Button, DataTable, downloadXlsx, PageHeader, Select, StatCard, useData, type Column } from '@home/ui';
import { AlertTriangle, Boxes, Download, PackageCheck } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

interface Row { id: string; code: string; name: string; unit: string; norm: number | null; price: number; minQty: number | null; ordered: number; issued: number; waiting: number; left: number | null; amount: number; over: boolean }
const thisYear = new Date(Date.now() + 7 * 3_600_000).getUTCFullYear();
const YEARS = [thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map((y) => ({ value: String(y), label: `Năm ${y}` }));

/** VPP06 «Sổ kho & định mức VPP» of the Khối's HCNS app: each item's year norm against what was ordered and issued. */
export function StationeryBook() {
  const router = useRouter();
  const [year, setYear] = useState(String(thisYear));
  const { data, loading } = useData<{ rows: Row[] }>(`/api/ops-reports/stationery?year=${year}`);
  const rows = data?.rows;
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã VPP', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên VPP', value: (r) => r.name },
    { id: 'unit', header: 'ĐVT', value: (r) => r.unit },
    { id: 'norm', header: 'Định mức / năm', kind: 'number', value: (r) => r.norm },
    { id: 'ordered', header: 'Đã đặt', kind: 'number', value: (r) => r.ordered },
    { id: 'issued', header: 'Đã cấp phát', kind: 'number', value: (r) => r.issued },
    { id: 'waiting', header: 'Chờ cấp', kind: 'number', value: (r) => r.waiting },
    { id: 'left', header: 'Còn trong định mức', kind: 'number', value: (r) => r.left },
    { id: 'price', header: 'Đơn giá', kind: 'money', value: (r) => r.price },
    { id: 'amount', header: 'Thành tiền đã cấp', kind: 'money', value: (r) => r.amount },
    { id: 'state', header: 'Cảnh báo', kind: 'status', value: (r) => (r.over ? 'Vượt định mức' : 'Trong định mức'), cell: (r) => <Badge tone={r.over ? 'danger' : 'success'}>{r.over ? 'Vượt định mức' : 'Trong định mức'}</Badge> },
  ];
  const exportXlsx = () => rows && downloadXlsx(`so-kho-vpp-${year}`, cols.map((c) => c.header), rows.map((r) => [r.code, r.name, r.unit, r.norm, r.ordered, r.issued, r.waiting, r.left, r.price, r.amount, r.over ? 'Vượt định mức' : '']));
  return (
    <>
      <PageHeader title="Sổ kho & định mức VPP" description={`Năm ${year}`} actions={<><div className="w-36"><Select value={year} options={YEARS} onChange={setYear} /></div><Button size="sm" onClick={exportXlsx}><Download />Xuất Excel</Button></>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Mặt hàng" value={String(rows?.length ?? 0)} icon={Boxes} />
        <StatCard label="Đã cấp phát (số lượng)" value={String(rows?.reduce((s, r) => s + r.issued, 0) ?? 0)} icon={PackageCheck} tone="success" />
        <StatCard label="Vượt định mức" value={String(rows?.filter((r) => r.over).length ?? 0)} icon={AlertTriangle} tone="danger" />
      </div>
      {/* read only: a row opens the item in the catalogue, where the norm and price are kept. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={rows} loading={loading} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/hcns/van-phong-pham?q=${encodeURIComponent(r.code)}`)} emptyText="Chưa có mặt hàng trong danh mục" />
    </>
  );
}
