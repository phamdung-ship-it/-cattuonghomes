'use client';

import { Badge, BarsChart, Card, CardContent, CardHeader, DataTable, PageHeader, StatCard, useData, type Column } from '@home/ui';
import { FileCheck, FileWarning, Gauge } from 'lucide-react';
import { useRouter } from 'next/navigation';

interface Row { userId: string; code: string; name: string; department: string; missing: string[]; score: number }
interface Quality { fields: { label: string; missing: number }[]; rows: Row[] }

/** «Chất lượng dữ liệu» of the Khối's HCNS app: each person's file against what the labour book, payroll and insurance need. */
export function DataQuality() {
  const router = useRouter();
  const { data, loading } = useData<Quality>('/api/ops-reports/data-quality');
  const rows = data?.rows;
  const avg = rows?.length ? Math.round(rows.reduce((s, r) => s + r.score, 0) / rows.length) : 0;
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã NV', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Họ và tên', value: (r) => r.name },
    { id: 'dept', header: 'Bộ phận', value: (r) => r.department, filter: true },
    { id: 'score', header: 'Đầy đủ', kind: 'status', value: (r) => `${r.score}%`, cell: (r) => <Badge tone={r.score === 100 ? 'success' : r.score >= 70 ? 'warning' : 'danger'}>{r.score}%</Badge> },
    { id: 'missing', header: 'Còn thiếu', value: (r) => r.missing.join(', ') },
  ];
  return (
    <>
      <PageHeader title="Chất lượng dữ liệu" description="Hồ sơ nhân sự đang làm việc" />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Mức đầy đủ trung bình" value={`${avg}%`} icon={Gauge} />
        <StatCard label="Hồ sơ đủ" value={String(rows?.filter((r) => !r.missing.length).length ?? 0)} icon={FileCheck} tone="success" />
        <StatCard label="Hồ sơ còn thiếu" value={String(rows?.filter((r) => r.missing.length).length ?? 0)} icon={FileWarning} tone="warning" />
      </div>
      {data && (
        <Card className="mb-4">
          <CardHeader title="Số hồ sơ thiếu theo trường" />
          <CardContent><BarsChart data={data.fields.filter((f) => f.missing)} x="label" horizontal height={Math.max(160, data.fields.filter((f) => f.missing).length * 28)} series={[{ key: 'missing', label: 'Số hồ sơ thiếu' }]} /></CardContent>
        </Card>
      )}
      {/* read only: a row opens the person's staff file, where the missing details are filled in. */}
      <DataTable columns={cols} rows={rows} loading={loading} paging="local" rowKey={(r) => r.userId} onRowClick={(r) => router.push(`/ho-so-nhan-su/${r.userId}`)} emptyText="Chưa có hồ sơ nào" />
    </>
  );
}
