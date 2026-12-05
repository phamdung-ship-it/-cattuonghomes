'use client';

import { api, Badge, Button, DataTable, downloadXlsx, PageHeader, RowAction, Skeleton, StatCard, Tabs, toast, useData, type Column, DatePicker, Field, Input, RecordSheet, SearchSelect, Sheet, Textarea } from '@home/ui';
import { CalendarClock, Check, FileDown, Gavel, ListChecks, Undo2, UserCheck, FileText } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { KIND, type MeetingKind } from '@/lib/meetings';
import { loadPeople } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

interface Row { id: string; ownerId: string | null; content: string; meetingId: string; meeting: string; kind: MeetingKind; heldOn: string; owner: string; unit: string | null; dueOn: string | null; doneAt: string | null; doneNote: string; overdue: boolean; mine: boolean }
interface Data { canWrite: boolean; tasks: Row[]; decisions: Row[] }
type View = 'open' | 'mine' | 'overdue' | 'done' | 'decisions';

/** OP-07: what every Khối meeting has handed out, until it is done, and the register of what was decided. */
export function FollowUpScreen() {
  const router = useRouter();
  const { data, reload } = useData<Data>('/api/ops-meetings/register');
  const [view, setView] = useState<View>('open');
  const [task, setTask] = useState<Row | null>(null);

  async function run(path: string, ok: string) {
    try {
      await api(path, { method: 'POST', body: {} });
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const taskCols: Column<Row>[] = [
    { id: 'content', header: 'Việc', value: (r) => r.content },
    { id: 'owner', header: 'Người nhận', value: (r) => (r.unit ? `${r.owner} (${r.unit})` : r.owner) },
    { id: 'due', header: 'Hạn', kind: 'date', value: (r) => (r.dueOn ? vnDate(r.dueOn) : '') },
    { id: 'meeting', header: 'Từ cuộc họp', value: (r) => r.meeting },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => (r.doneAt ? <Badge tone="success">Xong</Badge> : r.overdue ? <Badge tone="danger">Quá hạn</Badge> : <Badge tone="warning">Đang làm</Badge>) },
    {
      id: 'row', header: '', kind: 'actions', cell: (r) => (r.mine || data?.canWrite) && (r.doneAt
        ? <RowAction label="Chưa xong" icon={<Undo2 />} onClick={() => run(`/api/meetings/actions/${r.id}/undo`, 'Đã chuyển lại chưa xong')} />
        : <RowAction label="Báo xong" icon={<Check />} onClick={() => run(`/api/meetings/actions/${r.id}/done`, 'Đã báo xong')} />),
    },
  ];
  const decisionCols: Column<Row>[] = [
    { id: 'held', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.heldOn) },
    { id: 'kind', header: 'Loại họp', cell: (r) => <Badge tone={KIND[r.kind].tone}>{KIND[r.kind].label}</Badge> },
    { id: 'content', header: 'Quyết định', value: (r) => r.content },
    { id: 'meeting', header: 'Cuộc họp', value: (r) => r.meeting },
  ];

  const open = data?.tasks.filter((t) => !t.doneAt) ?? [];
  const rows = !data ? [] : view === 'open' ? open : view === 'mine' ? open.filter((t) => t.mine) : view === 'overdue' ? open.filter((t) => t.overdue) : view === 'done' ? data.tasks.filter((t) => t.doneAt) : data.decisions;
  const exportXlsx = () => data && (view === 'decisions'
    ? downloadXlsx('So-quyet-dinh', ['Ngày', 'Loại họp', 'Quyết định', 'Cuộc họp'], data.decisions.map((r) => [vnDate(r.heldOn), KIND[r.kind].label, r.content, r.meeting]))
    : downloadXlsx('Viec-sau-hop', ['Việc', 'Người nhận', 'Phòng', 'Hạn', 'Từ cuộc họp', 'Trạng thái', 'Ghi chú khi xong'], data.tasks.map((r) => [r.content, r.owner, r.unit ?? '', r.dueOn ? vnDate(r.dueOn) : '', r.meeting, r.doneAt ? 'Xong' : r.overdue ? 'Quá hạn' : 'Đang làm', r.doneNote])));

  return (
    <>
      <PageHeader title="Việc sau họp" actions={<Button size="sm" disabled={!data} onClick={exportXlsx}><FileDown />Xuất Excel</Button>} />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Việc đang làm" value={String(open.length)} icon={ListChecks} tone="info" onClick={() => setView('open')} active={view === 'open'} />
            <StatCard label="Việc của tôi" value={String(open.filter((t) => t.mine).length)} icon={UserCheck} tone="warning" onClick={() => setView('mine')} active={view === 'mine'} />
            <StatCard label="Quá hạn" value={String(open.filter((t) => t.overdue).length)} icon={CalendarClock} tone={open.some((t) => t.overdue) ? 'danger' : 'success'} onClick={() => setView('overdue')} active={view === 'overdue'} />
            <StatCard label="Quyết định" value={String(data.decisions.length)} icon={Gavel} tone="violet" onClick={() => setView('decisions')} active={view === 'decisions'} />
          </div>
          <div className="mb-3">
            <Tabs<View>
              tabs={[{ value: 'open', label: 'Đang làm' }, { value: 'mine', label: 'Của tôi' }, { value: 'overdue', label: 'Quá hạn' }, { value: 'done', label: 'Đã xong' }, { value: 'decisions', label: 'Sổ quyết định' }]}
              value={view}
              onChange={setView}
            />
          </div>
          {view === 'decisions'
            ? <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={decisionCols} rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/lich-hop/bien-ban?id=${r.meetingId}`)} emptyText="Chưa có quyết định nào" />
            : <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={taskCols} rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={setTask} emptyText="Không có việc nào" />}
          <Sheet open={!!task} onOpenChange={(o) => !o && setTask(null)}>{task && <TaskSheet task={task} keeper={!!data?.canWrite} onDone={() => { setTask(null); reload(); }} />}</Sheet>
        </>
      )}
    </>
  );
}

/** One task between meetings: where it stands, and for whoever keeps the minutes its date and the person on it. */
function TaskSheet({ task, keeper, onDone }: { task: Row; keeper: boolean; onDone: () => void }) {
  const [note, setNote] = useState(task.doneNote);
  const [dueOn, setDueOn] = useState(task.dueOn ?? '');
  const [owner, setOwner] = useState<{ id: string | null; label: string }>({ id: task.ownerId, label: task.owner });
  const mayEdit = keeper || task.mine;
  return (
    <RecordSheet title="Việc sau họp" description={task.meeting} readOnly={!mayEdit} saved="Đã cập nhật" onDone={onDone}
      onSave={() => api(`/api/meetings/actions/${task.id}`, { method: 'PATCH', body: { note, ...(keeper && { dueOn: dueOn || undefined, ownerId: owner.id ?? undefined }) } })}
      actions={mayEdit && (<Button size="sm" asChild><Link href={`/lich-hop/bien-ban?id=${task.meetingId}`}><FileText />Mở biên bản</Link></Button>)}>
      <p className="whitespace-pre-line text-base font-medium text-navy">{task.content}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Người nhận" htmlFor="owner">{keeper ? <SearchSelect id="owner" value={owner.id} label={owner.label} load={loadPeople} onChange={(v, o) => setOwner({ id: v, label: o?.label ?? '' })} /> : <Input id="owner" value={task.owner} disabled />}</Field>
        <Field label="Hạn" htmlFor="due"><DatePicker id="due" value={dueOn} disabled={!keeper} onChange={setDueOn} /></Field>
      </div>
      <Field label="Tiến độ, ghi chú" htmlFor="note"><Textarea id="note" rows={4} value={note} disabled={!mayEdit} onChange={(e) => setNote(e.target.value)} placeholder="Đã làm đến đâu, vướng gì, cần ai hỗ trợ" /></Field>
    </RecordSheet>
  );
}
