'use client';

import { Badge, DataTable, PageHeader, Select, StatCard, useData, type Column } from '@home/ui';
import { CalendarX, ShieldCheck, Users } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { monthLabel, monthOptions, thisMonth } from '@/lib/finance';

interface Row { userId: string; code: string; name: string; worked: number; missing: number; unpaid: number; present: number; absent: number; breach: number; lateDays: number; lateMinutes: number; earlyDays: number; earlyMinutes: number; ok: boolean }

/** CC14 «Báo cáo tuân thủ tháng» of the Khối's HCNS app: days without a punch or a request, unpaid leave, the culture roll. */
export function ComplianceScreen() {
  const router = useRouter();
  const [month, setMonth] = useState(thisMonth());
  const { data, loading } = useData<{ rows: Row[] }>(`/api/ops-reports/compliance?month=${month}`);
  const rows = data?.rows;
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã NV', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Họ và tên', value: (r) => r.name },
    { id: 'worked', header: 'Công thực tế', kind: 'number', value: (r) => r.worked },
    { id: 'missing', header: 'Nghỉ không đơn (ngày)', kind: 'number', value: (r) => r.missing },
    { id: 'unpaid', header: 'Nghỉ không lương', kind: 'number', value: (r) => r.unpaid },
    { id: 'present', header: 'Văn hóa: có mặt', kind: 'number', value: (r) => r.present },
    { id: 'late', header: 'Đi muộn (ngày · phút)', value: (r) => (r.lateDays ? `${r.lateDays} · ${r.lateMinutes}` : '—') },
    { id: 'early', header: 'Về sớm (ngày · phút)', value: (r) => (r.earlyDays ? `${r.earlyDays} · ${r.earlyMinutes}` : '—') },
    { id: 'absent', header: 'Văn hóa: vắng', kind: 'number', value: (r) => r.absent },
    { id: 'breach', header: 'Vi phạm 5S', kind: 'number', value: (r) => r.breach },
    { id: 'ok', header: 'Đánh giá', kind: 'status', value: (r) => (r.ok ? 'Tuân thủ' : 'Cần nhắc nhở'), cell: (r) => <Badge tone={r.ok ? 'success' : 'warning'}>{r.ok ? 'Tuân thủ' : 'Cần nhắc nhở'}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Báo cáo tuân thủ tháng" description={`Tháng ${monthLabel(month)}`} actions={<div className="w-44"><Select value={month} options={monthOptions()} onChange={setMonth} /></div>} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Người trong kỳ" value={String(rows?.length ?? 0)} icon={Users} />
        <StatCard label="Tuân thủ đủ" value={String(rows?.filter((r) => r.ok).length ?? 0)} icon={ShieldCheck} tone="success" />
        <StatCard label="Ngày nghỉ không đơn" value={String(rows?.reduce((s, r) => s + r.missing, 0) ?? 0)} icon={CalendarX} tone="danger" />
      </div>
      {/* read only: a row opens the month's timesheet, where a missing day is explained. */}
      <DataTable columns={cols} rows={rows} loading={loading} paging="local" rowKey={(r) => r.userId} onRowClick={() => router.push(`/bang-cong?month=${month}`)} emptyText="Chưa có bảng công hay điểm danh trong tháng" />
    </>
  );
}
