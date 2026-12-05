'use client';

import { Badge, DataTable, downloadXlsx, Button, PageHeader, Skeleton, useData, type Column, type Tone } from '@home/ui';
import { ScreenTabs } from '@/components/screen-tabs';
import { FileDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface Person {
  userId: string; name: string; code: string; position: string; department: string; joinedOn: string | null; probationUntil: string | null; leftOn: string | null;
  state: 'ACTIVE' | 'PROBATION' | 'LEAVING' | 'LEFT'; contract: { kind: string; endsOn: string | null } | null; contractEnding: boolean; certificatesExpiring: number; missing: string[];
}
type View = 'all' | 'probation' | 'contracts' | 'certificates' | 'missing' | 'left';

export const STATE: Record<Person['state'], { label: string; tone: Tone }> = {
  ACTIVE: { label: 'Đang làm', tone: 'success' }, PROBATION: { label: 'Thử việc', tone: 'info' }, LEAVING: { label: 'Sắp nghỉ', tone: 'warning' }, LEFT: { label: 'Đã nghỉ', tone: 'neutral' },
};
const VIEWS: { value: View; label: string; count: (all: Person[], working: Person[]) => number }[] = [
  { value: 'probation', label: 'Thử việc', count: (_, w) => w.filter((p) => p.state === 'PROBATION').length },
  { value: 'contracts', label: 'Hợp đồng sắp hết', count: (_, w) => w.filter((p) => p.contractEnding).length },
  { value: 'certificates', label: 'Chứng chỉ sắp hết hạn', count: (_, w) => w.filter((p) => p.certificatesExpiring).length },
  { value: 'missing', label: 'Thiếu thông tin', count: (_, w) => w.filter((p) => p.missing.length).length },
  { value: 'left', label: 'Nghỉ việc', count: (a) => a.filter((p) => p.state === 'LEFT' || p.state === 'LEAVING').length },
];
const KIND: Record<string, string> = { PROBATION: 'Thử việc', FIXED: 'Xác định thời hạn', INDEFINITE: 'Không xác định thời hạn', SERVICE: 'Dịch vụ, cộng tác' };

/** OP-01: everyone's staff file, with what needs attention first: probation, contracts and certificates running out, leavers. */
export function StaffScreen() {
  const router = useRouter();
  const { data } = useData<Person[]>('/api/staff');
  const [view, setView] = useState<View>('all');
  const [dept, setDept] = useState<string[]>([]);
  const working = data?.filter((p) => p.state !== 'LEFT') ?? [];
  const rows = !data ? [] : view === 'probation' ? working.filter((p) => p.state === 'PROBATION') : view === 'contracts' ? working.filter((p) => p.contractEnding) : view === 'certificates' ? working.filter((p) => p.certificatesExpiring) : view === 'missing' ? working.filter((p) => p.missing.length) : view === 'left' ? data.filter((p) => p.state === 'LEFT' || p.state === 'LEAVING') : working;
  const cols: Column<Person>[] = [
    { id: 'code', header: 'Mã nhân viên', kind: 'code', value: (p) => p.code },
    { id: 'name', header: 'Họ và tên', value: (p) => p.name, cell: (p) => <div className="font-medium text-navy">{p.name}</div> },
    { id: 'dept', header: 'Phòng ban', value: (p) => p.department },
    { id: 'title', header: 'Chức danh', value: (p) => p.position },
    { id: 'joined', header: 'Ngày vào làm', kind: 'date', value: (p) => (p.joinedOn ? vnDate(p.joinedOn) : null) },
    { id: 'contract', header: 'Hợp đồng', value: (p) => (p.contract ? `${KIND[p.contract.kind]}${p.contract.endsOn ? ` đến ${vnDate(p.contract.endsOn)}` : ''}` : '') },
    { id: 'alerts', header: 'Cần chú ý', cell: (p) => (
      <div className="flex flex-wrap gap-1">
        {p.contractEnding && <Badge tone="warning">Hợp đồng sắp hết</Badge>}
        {p.certificatesExpiring > 0 && <Badge tone="danger">{p.certificatesExpiring} chứng chỉ sắp hết hạn</Badge>}
        {p.state === 'PROBATION' && p.probationUntil && <Badge tone="info">Thử việc đến {vnDate(p.probationUntil)}</Badge>}
        {p.leftOn && <Badge tone="neutral">Nghỉ từ {vnDate(p.leftOn)}</Badge>}
        {view === 'missing' ? p.missing.map((m) => <Badge key={m} tone="neutral">Thiếu {m}</Badge>) : p.missing.length > 0 && <Badge tone="warning" title={p.missing.join(', ')}>Thiếu thông tin</Badge>}
      </div>
    ) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (p) => <Badge tone={STATE[p.state].tone}>{STATE[p.state].label}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Hồ sơ nhân sự" description={data && `${working.length} nhân sự đang làm`} actions={data && <Button size="sm" onClick={() => downloadXlsx('Ho-so-nhan-su', ['Mã NV', 'Họ tên', 'Vị trí', 'Ngày vào làm', 'Thử việc đến', 'Hợp đồng', 'Hết hạn hợp đồng', 'Ngày nghỉ', 'Trạng thái'], data.map((p) => [p.code, p.name, p.position, p.joinedOn ?? '', p.probationUntil ?? '', p.contract ? KIND[p.contract.kind] : '', p.contract?.endsOn ?? '', p.leftOn ?? '', STATE[p.state].label]))}><FileDown />Xuất Excel</Button>} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          {/* read only: a row opens the person's whole file; its edits sit on the file's tabs, gated by rights only the file loads */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={rows.filter((p) => !dept.length || dept.includes(p.department))} paging="local" rowKey={(p) => p.userId} onRowClick={(p) => router.push(`/ho-so-nhan-su/${p.userId}`)} emptyText="Không có ai"
            filters={[
              { id: 'dept', label: 'Phòng ban', options: [...new Set(data.map((p) => p.department).filter(Boolean))].sort().map((d) => ({ value: d, label: d })), value: dept, onChange: setDept },
              { id: 'view', label: 'Trạng thái', options: VIEWS.map((v) => ({ value: v.value, label: `${v.label} (${v.count(data, working)})` })), value: view === 'all' ? [] : [view], onChange: (v) => setView((v.at(-1) as View | undefined) ?? 'all') },
            ]} />
        </>
      )}
    </>
  );
}
