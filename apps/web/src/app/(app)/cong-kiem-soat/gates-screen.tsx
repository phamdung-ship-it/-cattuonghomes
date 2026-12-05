'use client';

import { api, Badge, Card, CardContent, CardHeader, DataTable, PageHeader, Skeleton, toast, type Column } from '@home/ui';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Gate { code: string; action: string; condition: string; state: 'blocking' | 'clear' | 'na'; count: number; items: string[]; href: string | null; note?: string }
interface Exception { gate: string; what: string; why: string; on: string | null }

const COLUMNS: Column<Gate>[] = [
  { id: 'action', header: 'Thao tác bị chặn', value: (g) => g.action, cell: (g) => <b className="text-navy">{g.action}</b> },
  { id: 'condition', header: 'Điều kiện', value: (g) => g.condition },
  {
    id: 'state', header: 'Đang chặn', kind: 'status',
    cell: (g) => (g.state === 'na' ? <Badge tone="neutral">{g.note}</Badge> : g.count ? <span className="flex flex-wrap gap-1">{g.items.map((i) => <Badge key={i} tone="danger">{i}</Badge>)}{g.count > g.items.length && <Badge tone="danger">+{g.count - g.items.length}</Badge>}</span> : <Badge tone="success">Không có hồ sơ bị chặn</Badge>),
  },
];

/** Spec 8.2 / mock-up «Cổng kiểm soát»: the ten gates, what each holds back now, and every exception granted to pass one. */
export function GatesScreen() {
  const project = useProject();
  const router = useRouter();
  const [data, setData] = useState<{ gates: Gate[]; exceptions: Exception[] }>();
  useEffect(() => { if (project.code) api<{ gates: Gate[]; exceptions: Exception[] }>(`/api/control/${project.code}/gates`).then(setData, (e: Error) => toast.error(e.message)); }, [project.code]);
  return (
    <>
      <PageHeader title="Cổng kiểm soát" description={project.current ? project.current.displayName ?? project.current.name : undefined} />
      <ScreenTabs />
      {!data ? <Skeleton className="h-64" /> : (
        <div className="flex flex-col gap-5">
          {/* short list: ten gates, fixed by spec 8.2; exceptions are rare */}
          {/* read only: a gate is a computed rule status; the row jumps to the screen holding the blocked records */}
          <DataTable columns={COLUMNS} rows={data.gates} rowKey={(g) => g.code} onRowClick={(g) => g.href && router.push(g.href)} />
          <Card>
            <CardHeader title="Ngoại lệ đã vượt cổng" />
            <CardContent>
              <DataTable<Exception>
                columns={[
                  { id: 'what', header: 'Thao tác', value: (e) => e.what },
                  { id: 'why', header: 'Người duyệt và lý do', value: (e) => e.why },
                  { id: 'on', header: 'Ngày', kind: 'date', value: (e) => (e.on ? vnDate(e.on) : null) },
                ]}
                rows={data.exceptions}
                rowKey={(e) => `${e.gate}-${e.what}`}
                emptyText="Chưa có lần vượt cổng nào"
              />
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
