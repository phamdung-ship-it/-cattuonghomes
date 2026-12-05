'use client';

import { ScreenTabs } from '@/components/screen-tabs';
import { Badge, Card, CardContent, CardHeader, DataTable, formatDateTime, PageHeader, Skeleton, StatCard, useData } from '@home/ui';
import { CalendarClock, UserX, Users } from 'lucide-react';
import { vnDate } from '@/lib/schedule';

interface Review {
  multi: { user: string; username: string; seats: string[]; conflict: boolean }[];
  idle: { fullName: string; username: string; lastLoginAt: string | null }[];
  ending: { user: string; seat: string; project: string | null; endsOn: string | null }[];
}

/** SCR-CM-08 tab «Rà soát quyền»: what an access review looks at, read from today's holdings. */
export function ReviewScreen() {
  const { data } = useData<Review>('/api/access-review');
  if (!data) return <Skeleton className="h-96" />;
  // read only: each row is fixed on «Vị trí & người giữ» or «Tài khoản».
  return (
    <>
      <PageHeader title="Rà soát quyền" />
      <ScreenTabs />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Người giữ từ 2 vị trí" value={String(data.multi.length)} hint={`${data.multi.filter((m) => m.conflict).length} người giữ cả Giám đốc Khối và Trưởng phòng QLDA`} icon={Users} tone={data.multi.some((m) => m.conflict) ? 'danger' : 'info'} />
        <StatCard label="Không đăng nhập quá 30 ngày" value={String(data.idle.length)} icon={UserX} tone={data.idle.length ? 'warning' : 'success'} />
        <StatCard label="Phân công sắp hết trong 7 ngày" value={String(data.ending.length)} icon={CalendarClock} tone={data.ending.length ? 'warning' : 'success'} />
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card><CardHeader title="Người giữ từ 2 vị trí" /><CardContent>
          <DataTable columns={[{ id: 'user', header: 'Người dùng', value: (m) => `${m.user} · ${m.username}` }, { id: 'seats', header: 'Vị trí', value: (m) => m.seats.join(', ') }, { id: 'conflict', header: '', kind: 'status', cell: (m) => (m.conflict ? <Badge tone="danger">Cần tách vai</Badge> : null) }]}
            rows={data.multi} rowKey={(m) => m.username} paging="local" emptyText="Không có ai" />
        </CardContent></Card>
        <Card><CardHeader title="Không đăng nhập quá 30 ngày" /><CardContent>
          <DataTable columns={[{ id: 'user', header: 'Người dùng', value: (u) => `${u.fullName} · ${u.username}` }, { id: 'last', header: 'Đăng nhập cuối', value: (u) => (u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Chưa đăng nhập') }]}
            rows={data.idle} rowKey={(u) => u.username} paging="local" emptyText="Không có ai" />
        </CardContent></Card>
        <Card><CardHeader title="Phân công sắp hết" /><CardContent>
          <DataTable columns={[{ id: 'user', header: 'Người dùng', value: (e) => e.user }, { id: 'seat', header: 'Vị trí', value: (e) => `${e.seat}${e.project ? ` · dự án ${e.project}` : ''}` }, { id: 'ends', header: 'Hiệu lực đến', kind: 'date', value: (e) => vnDate(e.endsOn) }]}
            rows={data.ending} rowKey={(e) => `${e.user}-${e.seat}-${e.endsOn}`} paging="local" emptyText="Không có phân công sắp hết" />
        </CardContent></Card>
      </div>
    </>
  );
}
