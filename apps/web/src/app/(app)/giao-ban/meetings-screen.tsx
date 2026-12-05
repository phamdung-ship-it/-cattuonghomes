'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, SearchSelect, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { CalendarClock, Check, FileDown, ListChecks, Pencil, Plus, Send, Trash2, Undo2, Users, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Action { id: string; meetingId: string; meetingNumber: number; content: string; ownerId: string; owner: string; dueOn: string; doneAt: string | null; doneNote: string; overdue: boolean; mine: boolean }
interface Meeting { id: string; number: number; heldOn: string; title: string; attendees: string; notes: string; status: 'DRAFT' | 'ISSUED'; issuedAt: string | null; createdBy: string; mine: boolean; actions: Action[] }
interface Data { canWrite: boolean; meetings: Meeting[]; open: Action[] }
interface Draft { content: string; ownerId: string; owner: string; dueOn: string }

const loadPeople = (q: string) => api<Option[]>(`/api/meetings/people?q=${encodeURIComponent(q)}`);
const today = () => new Date().toISOString().slice(0, 10);

/** NK-07: coordination meetings, their conclusions as actions with an owner and a due date, and what is still open from earlier meetings. */
export function MeetingsScreen() {
  const project = useProject();
  const { data, reload } = useData<Data>(project.code ? `/api/meetings/project/${project.code}` : null);
  const [tab, setTab] = useState<'meetings' | 'open'>('meetings');
  const [editing, setEditing] = useState<Meeting | 'new' | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  useEffect(() => { const id = new URLSearchParams(window.location.search).get('id'); if (id) setViewing(id); }, []);

  async function run(path: string, ok: string, ask?: string, body: object = {}) {
    if (ask && !(await confirm(ask))) return;
    try {
      await api(path, { method: path.endsWith('/remove') ? 'DELETE' : 'POST', body });
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  const remove = async (m: Meeting) => {
    if (!(await confirm(`Xoá biên bản nháp số ${m.number}?`))) return;
    try { await api(`/api/meetings/${m.id}`, { method: 'DELETE' }); toast.success('Đã xoá'); reload(); } catch (e) { toast.error((e as Error).message); }
  };

  const meetingCols: Column<Meeting>[] = [
    { id: 'number', header: 'Số', kind: 'code', value: (m) => String(m.number) },
    { id: 'heldOn', header: 'Ngày họp', kind: 'date', value: (m) => vnDate(m.heldOn) },
    { id: 'title', header: 'Nội dung', value: (m) => m.title },
    { id: 'actions', header: 'Việc kết luận', value: (m) => `${m.actions.filter((a) => a.doneAt).length}/${m.actions.length} xong` },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (m) => (m.status === 'ISSUED' ? <Badge tone="success">Đã phát hành</Badge> : <Badge tone="neutral">Nháp</Badge>) },
    {
      id: 'row', header: '', kind: 'actions', cell: (m) => data?.canWrite && (
        <div className="flex gap-1">
          {m.status === 'DRAFT' ? (
            <>
              <RowAction label="Phát hành" icon={<Send />} onClick={() => run(`/api/meetings/${m.id}/issue`, 'Đã phát hành, người nhận việc đã có thông báo', `Phát hành biên bản số ${m.number}?`)} />
              <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(m)} />
              <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(m)} />
            </>
          ) : <RowAction label="Mở lại để sửa" icon={<Undo2 />} onClick={() => run(`/api/meetings/${m.id}/reopen`, 'Đã mở lại biên bản', 'Mở lại biên bản để sửa?')} />}
        </div>
      ),
    },
  ];
  const actionCols: Column<Action>[] = [
    { id: 'meeting', header: 'Giao ban', kind: 'code', value: (a) => `Số ${a.meetingNumber}` },
    { id: 'content', header: 'Việc', value: (a) => a.content },
    { id: 'owner', header: 'Người nhận', value: (a) => a.owner },
    { id: 'due', header: 'Hạn', kind: 'date', value: (a) => vnDate(a.dueOn) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (a) => (a.overdue ? <Badge tone="danger">Quá hạn</Badge> : <Badge tone="warning">Đang làm</Badge>) },
    { id: 'row', header: '', kind: 'actions', cell: (a) => (a.mine || data?.canWrite) && <RowAction label="Báo xong" icon={<Check />} onClick={() => run(`/api/meetings/actions/${a.id}/done`, 'Đã báo xong')} /> },
  ];

  const current = data?.meetings.find((m) => m.id === viewing) ?? null;
  return (
    <>
      <PageHeader
        title="Biên bản giao ban"
        description={project.current ? project.current.displayName ?? project.current.name : undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!data} onClick={() => data && downloadXlsx(`Viec-giao-ban-${project.code}`, ['Giao ban', 'Việc', 'Người nhận', 'Hạn', 'Xong'], data.meetings.flatMap((m) => m.actions.map((a) => [m.number, a.content, a.owner, vnDate(a.dueOn), a.doneAt ? 'Xong' : ''])))}><FileDown />Xuất Excel</Button>
            {data?.canWrite && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Biên bản mới</Button>}
          </div>
        }
      />
      <ScreenTabs />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-3">
            <StatCard label="Buổi giao ban" value={String(data.meetings.length)} icon={Users} tone="info" onClick={() => setTab('meetings')} active={tab === 'meetings'} />
            <StatCard label="Việc chưa xong" value={String(data.open.length)} icon={ListChecks} tone="warning" onClick={() => setTab('open')} active={tab === 'open'} />
            <StatCard label="Quá hạn" value={String(data.open.filter((a) => a.overdue).length)} icon={CalendarClock} tone={data.open.some((a) => a.overdue) ? 'danger' : 'success'} onClick={() => setTab('open')} />
          </div>
          <div className="mb-3"><Tabs tabs={[{ value: 'meetings', label: 'Biên bản' }, { value: 'open', label: 'Việc chưa xong' }]} value={tab} onChange={(v) => setTab(v as 'meetings' | 'open')} /></div>
          {tab === 'meetings'
            ? <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={meetingCols} rows={data.meetings} paging="local" rowKey={(m) => m.id} onRowClick={(m) => setViewing(m.id)} emptyText="Chưa có biên bản giao ban" />
            : <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={actionCols} rows={data.open} paging="local" rowKey={(a) => a.id} emptyText="Không còn việc nào chưa xong" />}
        </>
      )}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && project.code && <MeetingForm project={project.code} meeting={editing === 'new' ? null : editing} carried={data?.open ?? []} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
      <Dialog open={!!current} onOpenChange={(v) => !v && setViewing(null)}>
        {current && <MeetingView meeting={current} canWrite={!!data?.canWrite} onAct={run} />}
      </Dialog>
    </>
  );
}

function MeetingView({ meeting: m, canWrite, onAct }: { meeting: Meeting; canWrite: boolean; onAct: (path: string, ok: string) => void }) {
  return (
    <DialogContent title={`Giao ban số ${m.number} · ${vnDate(m.heldOn)}`} description={m.title} size="lg">
      <div className="flex flex-col gap-4 text-sm">
        {m.attendees && <p><span className="text-muted">Thành phần:</span> {m.attendees}</p>}
        {m.notes && <p className="whitespace-pre-line">{m.notes}</p>}
        <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
          {m.actions.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span>{a.content} <span className="text-muted">· {a.owner} · hạn {vnDate(a.dueOn)}</span></span>
              {m.status === 'ISSUED' && (a.doneAt
                ? <span className="flex items-center gap-2"><Badge tone="success">Xong</Badge>{(a.mine || canWrite) && <Button size="sm" onClick={() => onAct(`/api/meetings/actions/${a.id}/undo`, 'Đã chuyển lại chưa xong')}><Undo2 />Chưa xong</Button>}</span>
                : (a.mine || canWrite) && <Button size="sm" onClick={() => onAct(`/api/meetings/actions/${a.id}/done`, 'Đã báo xong')}><Check />Báo xong</Button>)}
            </li>
          ))}
        </ul>
        <Attachments ownerType="meeting" ownerId={m.id} canEdit={canWrite} />
      </div>
    </DialogContent>
  );
}

function MeetingForm({ project, meeting, carried, onDone }: { project: string; meeting: Meeting | null; carried: Action[]; onDone: () => void }) {
  const [heldOn, setHeldOn] = useState(meeting?.heldOn ?? today());
  const [title, setTitle] = useState(meeting?.title ?? 'Giao ban công trường');
  const [attendees, setAttendees] = useState(meeting?.attendees ?? '');
  const [notes, setNotes] = useState(meeting?.notes ?? (carried.length ? `Việc kỳ trước chưa xong:\n${carried.map((a) => `- ${a.content} (${a.owner}, hạn ${vnDate(a.dueOn)})`).join('\n')}` : ''));
  const [actions, setActions] = useState<Draft[]>(meeting?.actions.map((a) => ({ content: a.content, ownerId: a.ownerId, owner: a.owner, dueOn: a.dueOn })) ?? []);
  const [busy, setBusy] = useState(false);
  const set = (i: number, patch: Partial<Draft>) => setActions((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const ok = title.trim().length >= 2 && actions.every((a) => a.content.trim() && a.ownerId && a.dueOn);

  async function save() {
    setBusy(true);
    try {
      const body = { heldOn, title, attendees, notes, actions: actions.map(({ owner: _, ...a }) => a) };
      await api(meeting ? `/api/meetings/${meeting.id}` : `/api/meetings/project/${project}`, { method: meeting ? 'PATCH' : 'POST', body });
      toast.success(meeting ? 'Đã lưu biên bản' : 'Đã tạo biên bản nháp');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={meeting ? `Sửa biên bản số ${meeting.number}` : 'Biên bản giao ban mới'} size="lg" footer={<Button variant="primary" disabled={!ok || busy} onClick={save}>Lưu nháp</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
          <Field label="Ngày họp" htmlFor="held"><DatePicker id="held" value={heldOn} onChange={setHeldOn} /></Field>
          <Field label="Nội dung" htmlFor="title"><Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        </div>
        <Field label="Thành phần" htmlFor="att"><Input id="att" value={attendees} onChange={(e) => setAttendees(e.target.value)} /></Field>
        <Field label="Diễn biến, kết luận" htmlFor="notes"><Textarea id="notes" rows={5} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-navy">Việc giao</span>
          <Button size="sm" onClick={() => setActions((xs) => [...xs, { content: '', ownerId: '', owner: '', dueOn: '' }])}><Plus />Thêm việc</Button>
        </div>
        {actions.map((a, i) => (
          <div key={i} className="grid items-end gap-2 sm:grid-cols-[1fr_14rem_10rem_auto]">
            <Field label={i === 0 ? 'Việc' : ''} htmlFor={`c${i}`}><Input id={`c${i}`} value={a.content} onChange={(e) => set(i, { content: e.target.value })} /></Field>
            <Field label={i === 0 ? 'Người nhận' : ''} htmlFor={`o${i}`}><SearchSelect id={`o${i}`} value={a.ownerId} label={a.owner} load={loadPeople} onChange={(v, o) => set(i, { ownerId: v ?? '', owner: o?.label ?? '' })} /></Field>
            <Field label={i === 0 ? 'Hạn' : ''} htmlFor={`d${i}`}><DatePicker id={`d${i}`} value={a.dueOn} onChange={(v) => set(i, { dueOn: v })} /></Field>
            <Button size="sm" aria-label="Bỏ việc" onClick={() => setActions((xs) => xs.filter((_, j) => j !== i))}><X /></Button>
          </div>
        ))}
      </div>
    </DialogContent>
  );
}
