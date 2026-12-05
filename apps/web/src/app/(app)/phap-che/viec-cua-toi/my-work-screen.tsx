'use client';

import { Badge, Button, Card, CardContent, CardHeader, DataTable, Dialog, PageHeader, StatCard, useData, type Column, type Option } from '@home/ui';
import { UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { numbered } from '@/lib/legal-table';
import { vnDate } from '@/lib/schedule';
import { ItemDialog } from '../../ke-hoach-thang/item-dialog';

interface Row { id: string; code: string; kind: string; title: string; link: string; sender: string; step: string | null; dueOn: string | null; status: 'PENDING' | 'REJECTED'; returnNote: string | null }
interface Data { waiting: Row[]; mine: Row[]; newLaws: number | null }

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

function Due({ on }: { on: string | null }) {
  if (!on) return null;
  const late = on < today();
  return <span className={late ? 'font-medium text-danger' : ''}>{vnDate(on)}{late ? ' — quá hạn' : ''}</span>;
}

/** SCR-CM-02 «Việc của tôi» as the Khối's legal app has it: what waits on me, and what I sent that waits or came back. */
export function LegalMyWorkScreen() {
  const router = useRouter();
  const { data } = useData<Data>('/api/legal/my-work');
  const month = today().slice(0, 7);
  const { data: team } = useData<{ rows: { userId: string; name: string; seat: string }[] }>(`/api/work-plans/team?month=${month}`);
  const [assign, setAssign] = useState<{ title: string } | null>(null);
  const people: Option[] | undefined = team?.rows.length ? team.rows.map((r) => ({ value: r.userId, label: `${r.name} · ${r.seat}` })) : undefined;
  const give = (title: string) => <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); setAssign({ title }); }}><UserPlus />Giao việc</Button>;
  const open = (r: Row) => <Link href={r.link} className="text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{r.title}</Link>;
  const waiting = data?.waiting ?? [];
  const mine = data?.mine ?? [];
  const returned = mine.filter((r) => r.status === 'REJECTED').length;

  const waitingCols = numbered<Row>(waiting, [
    { id: 'code', header: 'Mã hồ sơ', kind: 'code', value: (r) => r.code },
    { id: 'kind', header: 'Loại', value: (r) => r.kind },
    { id: 'title', header: 'Nội dung', value: (r) => r.title, cell: open },
    { id: 'sender', header: 'Người gửi', value: (r) => r.sender },
    { id: 'step', header: 'Bước', kind: 'status', value: (r) => r.step, cell: (r) => r.step && <Badge tone="info">{r.step}</Badge> },
    { id: 'due', header: 'Hạn bước', kind: 'date', value: (r) => r.dueOn, cell: (r) => <Due on={r.dueOn} /> },
    { id: 'give', header: '', kind: 'actions', cell: (r) => give(r.title) },
  ]);
  const mineCols = numbered<Row>(mine, [
    { id: 'code', header: 'Mã hồ sơ', kind: 'code', value: (r) => r.code },
    { id: 'kind', header: 'Loại', value: (r) => r.kind },
    { id: 'title', header: 'Nội dung', value: (r) => r.title, cell: open },
    { id: 'status', header: 'Trạng thái', kind: 'status', value: (r) => (r.status === 'REJECTED' ? 'Bị trả lại' : r.step ? `Chờ ${r.step}` : 'Đang chờ'), cell: (r) => <Badge tone={r.status === 'REJECTED' ? 'danger' : 'warning'}>{r.status === 'REJECTED' ? 'Bị trả lại' : r.step ? `Chờ ${r.step}` : 'Đang chờ'}</Badge> },
    { id: 'note', header: 'Lý do trả lại', value: (r) => r.returnNote },
    { id: 'give', header: '', kind: 'actions', cell: (r) => give(r.title) },
  ]);

  return (
    <>
      <PageHeader title="Việc của tôi" />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Chờ tôi xử lý" tone="info" value={data ? String(waiting.length) : undefined} />
        <StatCard label="Hồ sơ tôi lập đang chờ" tone="neutral" value={data ? String(mine.length - returned) : undefined} />
        <StatCard label="Bị trả lại" tone="danger" value={data ? String(returned) : undefined} />
        {data?.newLaws != null && <StatCard label="Văn bản mới chờ kiểm" tone="warning" value={String(data.newLaws)} onClick={() => router.push('/phap-luat-moi')} />}
      </div>
      <Card className="mb-4">
        <CardHeader title="Chờ tôi kiểm tra / duyệt" actions={<Button size="sm" onClick={() => setAssign({ title: '' })}><UserPlus />Giao việc</Button>} />
        <CardContent>
          <DataTable rows={data?.waiting} loading={!data} rowKey={(r) => r.id} columns={waitingCols} paging="local" emptyText="Không có dữ liệu." onRowClick={(r) => router.push(r.link)} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Hồ sơ tôi lập" />
        <CardContent>
          <DataTable rows={data?.mine} loading={!data} rowKey={(r) => r.id} columns={mineCols} paging="local" emptyText="Không có dữ liệu." onRowClick={(r) => router.push(r.link)} />
        </CardContent>
      </Card>
      <Dialog open={!!assign} onOpenChange={(v) => !v && setAssign(null)}>
        {assign && (
          <ItemDialog
            month={month}
            goals={[]}
            team={people}
            draft={{ title: assign.title.slice(0, 300), result: '', dueOn: `${month}-${String(Math.min(28, new Date().getDate() + 3)).padStart(2, '0')}`, week: null, goal: null, collaboratorIds: [] }}
            onDone={() => setAssign(null)}
          />
        )}
      </Dialog>
    </>
  );
}
