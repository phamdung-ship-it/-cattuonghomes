'use client';

import { Badge, Button, DataTable, downloadXlsx, PageHeader, RowAction, Select, Skeleton, Tabs, useData, type Column } from '@home/ui';
import { BadgeCheck, ChevronLeft, ChevronRight, FileDown, UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { REQUEST_KINDS, REQUEST_STATUS, shiftMonth, thisMonth, vnMonth, type RequestKind } from '@/lib/payroll';
import { vnDate } from '@/lib/schedule';

interface Request {
  id: string; code: string; userId: string; name: string; employeeCode: string; kind: RequestKind; fromDay: string; toDay: string; half: 'AM' | 'PM' | null; hours: number | null;
  reason: string; flag: string; status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'; handler: string;
}
type Group = 'all' | 'pending' | 'approved' | 'refused';

const KIND = Object.fromEntries(REQUEST_KINDS.map((k) => [k.value, k.label])) as Record<RequestKind, string>;
const inGroup = (r: Request, g: Group) => g === 'all' || (g === 'pending' ? r.status === 'PENDING' : g === 'approved' ? r.status === 'APPROVED' : r.status === 'REJECTED' || r.status === 'CANCELLED');
const when = (r: Request) => (r.kind === 'OVERTIME' ? `${vnDate(r.fromDay)} · ${r.hours ?? 0} giờ` : r.half ? `${vnDate(r.fromDay)} · ${r.half === 'AM' ? 'buổi sáng' : 'buổi chiều'}` : r.toDay !== r.fromDay ? `${vnDate(r.fromDay)} – ${vnDate(r.toDay)}` : vnDate(r.fromDay));

/** «Đơn từ» of the Khối's HCNS app: every leave, trip, overtime and forgotten-punch request of a month in one list; people file theirs from «Chấm công». */
export function RequestsScreen() {
  const router = useRouter();
  const [month, setMonth] = useState(thisMonth());
  const [kind, setKind] = useState('all');
  const [group, setGroup] = useState<Group>('all');
  const { data } = useData<{ month: string; rows: Request[] }>(`/api/attendance/requests?month=${month}`);
  const all = (data?.rows ?? []).filter((r) => kind === 'all' || r.kind === kind);
  const rows = all.filter((r) => inGroup(r, group));
  const count = (g: Group) => all.filter((r) => inGroup(r, g)).length;
  const cols: Column<Request>[] = [
    { id: 'kind', header: 'Loại đơn', value: (r) => KIND[r.kind] },
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Nhân viên', cell: (r) => <div><div className="font-medium text-navy">{r.name}</div>{r.employeeCode && <div className="text-xs text-muted">{r.employeeCode}</div>}</div>, value: (r) => `${r.name} ${r.employeeCode}` },
    { id: 'when', header: 'Thời gian', value: when },
    { id: 'what', header: 'Nội dung', cell: (r) => <div>{r.reason}{r.flag && <div><Badge tone="warning">{r.flag}</Badge></div>}</div>, value: (r) => r.reason },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={REQUEST_STATUS[r.status]!.tone}>{REQUEST_STATUS[r.status]!.label}</Badge> },
    { id: 'handler', header: 'Người đang xử lý', value: (r) => r.handler },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <>
          {r.status === 'PENDING' && <RowAction label="Duyệt" icon={<BadgeCheck />} onClick={() => router.push('/phe-duyet')} />}
          <RowAction label="Mở hồ sơ" icon={<UserRound />} onClick={() => router.push(`/ho-so-nhan-su/${r.userId}`)} />
        </>
      ),
    },
  ];
  const exportRows = () => downloadXlsx(`Don-tu-${month}`, ['Loại đơn', 'Mã', 'Mã NV', 'Nhân viên', 'Từ ngày', 'Đến ngày', 'Số giờ', 'Nội dung', 'Trạng thái'],
    rows.map((r) => [KIND[r.kind], r.code, r.employeeCode, r.name, r.fromDay, r.toDay, r.hours ?? '', r.reason, REQUEST_STATUS[r.status]!.label]));
  return (
    <>
      <PageHeader
        title="Đơn từ"
        description="Nghỉ phép, công tác, làm thêm giờ, quên chấm công — một danh sách · nhân viên tự làm đơn ở Bàn làm việc"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Tháng trước"><ChevronLeft /></Button>
            <span className="font-semibold text-navy">{vnMonth(month)}</span>
            <Button size="sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Tháng sau"><ChevronRight /></Button>
            <Select className="w-56" value={kind} onChange={setKind} options={[{ value: 'all', label: 'Tất cả loại đơn' }, ...REQUEST_KINDS]} />
            {data && <Button size="sm" onClick={exportRows}><FileDown />Xuất Excel</Button>}
          </div>
        }
      />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-3">
            <Tabs value={group} onChange={setGroup} tabs={[
              { value: 'all', label: `Tất cả (${count('all')})` }, { value: 'pending', label: `Chưa duyệt (${count('pending')})` },
              { value: 'approved', label: `Đã duyệt (${count('approved')})` }, { value: 'refused', label: `Từ chối / hủy (${count('refused')})` },
            ]} />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/ho-so-nhan-su/${r.userId}`)} emptyText="Không có đơn trong tháng này" />
        </>
      )}
    </>
  );
}
