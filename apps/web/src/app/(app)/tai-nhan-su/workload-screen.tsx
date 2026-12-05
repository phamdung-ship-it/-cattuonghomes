'use client';

import { Badge, Card, CardContent, CardHeader, DataTable, PageHeader, Skeleton, StatCard, useData, type Column, type Tone } from '@home/ui';
import { AlertTriangle, ListTodo, UserX, Users } from 'lucide-react';
import { ScreenTabs } from '@/components/screen-tabs';

type Rating = 'ok' | 'near' | 'over' | 'vacant' | 'none';
interface Row { code: string; title: string; people: string[]; byProject: Record<string, number>; open: number; soon: number; overdue: number; perPerson: number; rating: Rating }
interface Workload { today: string; days: number; limit: number; projects: { code: string; name: string }[]; rows: Row[] }

const RATING: Record<Rating, { label: string; tone: Tone }> = {
  over: { label: 'Quá tải', tone: 'danger' },
  vacant: { label: 'Chưa có người giữ', tone: 'danger' },
  near: { label: 'Sát ngưỡng', tone: 'warning' },
  ok: { label: 'Bình thường', tone: 'success' },
  none: { label: 'Chưa có việc', tone: 'neutral' },
};
const ORDER: Rating[] = ['over', 'vacant', 'near', 'ok', 'none'];

/** Spec DH-05 / mock-up «Tải nhân sự liên dự án»: one person holds a seat on several projects; their open lines add up. */
export function WorkloadScreen() {
  const { data } = useData<Workload>('/api/khoi/workload');
  if (!data) return <><PageHeader title="Tải nhân sự liên dự án" /><ScreenTabs /><Skeleton className="h-96" /></>;
  const rows = [...data.rows].sort((a, b) => ORDER.indexOf(a.rating) - ORDER.indexOf(b.rating) || b.soon - a.soon);
  const heavy = rows.filter((r) => r.rating === 'over' || r.rating === 'near');
  const vacant = rows.filter((r) => r.rating === 'vacant');
  // Mock-up «Cảnh báo khi thêm dự án thứ hai»: a seat already heavy that now carries more than one project.
  const shared = heavy.filter((r) => Object.values(r.byProject).filter(Boolean).length > 1);
  const name = new Map(data.projects.map((p) => [p.code, p.name]));
  const columns: Column<Row>[] = [
    { id: 'seat', header: 'Vị trí', cell: (r) => <span title={r.code}><b className="text-navy">{r.title}</b>{r.people.length > 0 && <span className="text-muted"> · {r.people.join(', ')}</span>}</span> },
    { id: 'people', header: 'Người giữ', value: (r) => r.people.join(', ') || null },
    ...data.projects.map((p) => ({ id: p.code, header: `${p.code} · ${p.name}`, kind: 'number' as const, value: (r: Row) => (r.byProject[p.code] ? String(r.byProject[p.code]) : null) })),
    { id: 'open', header: 'Tổng việc mở', kind: 'number', value: (r) => String(r.open) },
    { id: 'soon', header: `Đến hạn ${data.days} ngày tới`, kind: 'number', cell: (r) => <span>{r.soon}{r.overdue ? <Badge className="ml-1.5" tone="danger">{r.overdue} quá hạn</Badge> : null}</span> },
    { id: 'per', header: 'Mỗi người', kind: 'number', value: (r) => (r.people.length ? String(r.perPerson) : null) },
    { id: 'rating', header: 'Đánh giá', filter: true, kind: 'status', cell: (r) => <Badge tone={RATING[r.rating].tone} title={`Quá tải khi quá ${data.limit} việc đến hạn trong ${data.days} ngày, cộng mọi dự án`}>{RATING[r.rating].label}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Tải nhân sự liên dự án" />
      <ScreenTabs />
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Vị trí có việc" value={String(rows.filter((r) => r.open).length)} hint={`${data.projects.length} dự án`} icon={Users} tone="info" />
          <StatCard label="Quá tải hoặc sát ngưỡng" value={String(heavy.length)} hint={heavy.map((r) => r.title).join(', ') || 'Không vị trí nào'} icon={AlertTriangle} tone={heavy.length ? 'danger' : 'success'} />
          <StatCard label="Vị trí chưa có người" value={String(vacant.length)} hint={vacant.map((r) => r.title).join(', ') || 'Đủ người giữ'} icon={UserX} tone={vacant.length ? 'danger' : 'success'} />
          <StatCard label="Việc quá hạn" value={String(rows.reduce((n, r) => n + r.overdue, 0))} hint="Trên mọi dự án" icon={ListTodo} tone="warning" />
        </div>
        {shared.length > 0 && (
          <div className="rounded-md border border-warning/50 bg-warning-soft p-3 text-sm">
            <p className="mb-1 flex items-center gap-2 font-semibold text-warning"><AlertTriangle className="size-4" />Vị trí gánh nhiều dự án đã sát hoặc quá ngưỡng</p>
            <ul className="ml-6 list-disc text-text-2">
              {shared.map((r) => <li key={r.code}><b>{r.code}</b> {r.title}: {Object.entries(r.byProject).filter(([, n]) => n).map(([p, n]) => `${n} việc ở ${name.get(p) ?? p}`).join(', ')}. Cần quyết định tăng định biên hay giao người riêng cho từng dự án.</li>)}
            </ul>
          </div>
        )}
        <Card>
          <CardHeader title="Việc theo vị trí và dự án" />
          <CardContent>
            {/* short list: one row per seat, a few dozen at most */}
            <DataTable columns={columns} rows={rows} rowKey={(r) => r.code} emptyText="Chưa có vị trí nào được giao việc" />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
