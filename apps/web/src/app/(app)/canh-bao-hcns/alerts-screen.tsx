'use client';

import { Badge, DataTable, PageHeader, StatCard, useData, type Column, type Tone } from '@home/ui';
import { AlarmClock, Bell, CircleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { vnDate } from '@/lib/schedule';

interface Person {
  userId: string; name: string; department: string; probationUntil: string | null; birthMonth: number | null; state: string;
  contract: { endsOn: string | null } | null; contractEnding: boolean; certificatesExpiring: number; missing: string[];
}
interface Alert { group: string; title: string; detail: string; due: string | null; href: string }

const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const level = (a: Alert, t: string): { label: string; tone: Tone } => (!a.due ? { label: 'Cần xử lý', tone: 'info' } : a.due < t ? { label: 'Quá hạn', tone: 'danger' } : { label: 'Sắp đến hạn', tone: 'warning' });

/** The staff file's own warnings, the same as «Tổng quan Nhân sự» counts. */
function staffAlerts(people: Person[], t: string): Alert[] {
  return people.filter((p) => p.state !== 'LEFT').flatMap((p) => {
    const href = `/ho-so-nhan-su/${p.userId}`;
    return [
      ...(p.contractEnding ? [{ group: 'HĐLĐ', title: `${p.name}: hợp đồng sắp hết hạn`, detail: p.department, due: p.contract?.endsOn ?? null, href }] : []),
      ...(p.state === 'PROBATION' && p.probationUntil && p.probationUntil <= addDays(t, 30) ? [{ group: 'HĐLĐ', title: `${p.name}: sắp hết thử việc`, detail: p.department, due: p.probationUntil, href }] : []),
      ...(p.certificatesExpiring ? [{ group: 'Nhân sự', title: `${p.name}: ${p.certificatesExpiring} chứng chỉ sắp hết hạn`, detail: p.department, due: null, href }] : []),
      ...(p.missing.length ? [{ group: 'Nhân sự', title: `${p.name}: hồ sơ thiếu`, detail: p.missing.join(', '), due: null, href }] : []),
      ...(p.birthMonth === Number(t.slice(5, 7)) ? [{ group: 'Nhân sự', title: `Sinh nhật ${p.name} trong tháng`, detail: p.department, due: null, href }] : []),
    ];
  });
}

/** DB06 «Cảnh báo & việc cần xử lý» of the Khối's HCNS app: every open warning with its source and a link to act. */
export function AlertsScreen({ staff }: { staff: boolean }) {
  const router = useRouter();
  const t = today();
  const office = useData<{ items: Alert[] }>('/api/ops-reports/alerts');
  const people = useData<Person[]>(staff ? '/api/staff' : null);
  const rows = [...staffAlerts(people.data ?? [], t), ...(office.data?.items ?? [])].sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9'));
  const cols: Column<Alert>[] = [
    { id: 'level', header: 'Mức', kind: 'status', value: (a) => level(a, t).label, cell: (a) => <Badge tone={level(a, t).tone}>{level(a, t).label}</Badge> },
    { id: 'group', header: 'Nhóm', kind: 'status', value: (a) => a.group },
    { id: 'title', header: 'Cảnh báo', value: (a) => a.title },
    { id: 'detail', header: 'Chi tiết', value: (a) => a.detail },
    { id: 'due', header: 'Hạn', kind: 'date', value: (a) => (a.due ? vnDate(a.due) : null) },
  ];
  return (
    <>
      <PageHeader title="Cảnh báo – công việc cần xử lý" description={`${rows.length} cảnh báo mở`} />
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Tổng cảnh báo mở" value={String(rows.length)} icon={Bell} />
        <StatCard label="Quá hạn" value={String(rows.filter((a) => a.due && a.due < t).length)} icon={CircleAlert} tone="danger" />
        <StatCard label="Sắp đến hạn" value={String(rows.filter((a) => a.due && a.due >= t).length)} icon={AlarmClock} tone="warning" />
      </div>
      {/* read only: a row opens the record it warns about, where the step is taken. */}
      <DataTable columns={cols} rows={office.loading && !office.data ? undefined : rows} loading={office.loading || people.loading && staff} paging="local" rowKey={(a) => `${a.href}${a.title}`} onRowClick={(a) => router.push(a.href)} emptyText="Không có cảnh báo nào" />
    </>
  );
}
