'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, SearchSelect, Select, Skeleton, StatCard, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { CalendarClock, FileDown, Inbox, Lock, Pencil, Plus, Reply, Send, Trash2, Undo2, UserPlus } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useProject, vnDate } from '@/lib/schedule';
import { useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

interface Letter {
  id: string; projectCode: string | null; direction: 'IN' | 'OUT'; number: string; issuedOn: string; counterpart: string; subject: string; lotCode: string | null;
  replyDue: string | null; assigneeId: string | null; assignee: string | null; replyToId: string | null; replyTo: string | null; answeredBy: string[];
  status: 'NEW' | 'OPEN' | 'ANSWERED' | 'CLOSED'; note: string; createdBy: string; overdue: boolean; mine: boolean;
}
interface Data { canWrite: boolean; letters: Letter[] }
type Filter = 'IN' | 'OUT' | 'OPEN';

const loadPeople = (q: string) => api<Option[]>(`/api/meetings/people?q=${encodeURIComponent(q)}`);
const today = () => new Date().toISOString().slice(0, 10);
const STATUS = { NEW: { label: 'Chờ phân công', tone: 'info' }, OPEN: { label: 'Chờ trả lời', tone: 'warning' }, ANSWERED: { label: 'Đã trả lời', tone: 'success' }, CLOSED: { label: 'Đã vào sổ', tone: 'neutral' } } as const;

/** PL-06: letters in and out of the project; one that needs an answer has an owner and a due date until a letter out answers it. */
export function LettersScreen() {
  const project = useProject();
  const { data, reload } = useData<Data>(project.code ? `/api/letters?project=${project.code}` : null);
  const [filter, setFilter] = useState<Filter>('IN');
  const [editing, setEditing] = useState<Letter | 'IN' | 'OUT' | null>(null);
  const [replying, setReplying] = useState<Letter | null>(null);
  const [viewing, setViewing] = useState<Letter | null>(null);

  async function run(path: string, method: 'POST' | 'DELETE', ok: string, ask?: string) {
    if (ask && !(await confirm(ask))) return;
    try { await api(path, { method, body: method === 'POST' ? {} : undefined }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); }
  }

  const rows = useMemo(() => (data?.letters ?? []).filter((l) => (filter === 'OPEN' ? l.status === 'OPEN' : l.direction === filter)), [data, filter]);
  const columns: Column<Letter>[] = [
    { id: 'number', header: 'Số', kind: 'code', value: (l) => l.number || '—' },
    { id: 'issuedOn', header: 'Ngày', kind: 'date', value: (l) => vnDate(l.issuedOn) },
    { id: 'counterpart', header: filter === 'OUT' ? 'Nơi nhận' : 'Nơi gửi', value: (l) => l.counterpart },
    { id: 'subject', header: 'Trích yếu', cell: (l) => <span>{l.subject}{l.replyTo && <span className="text-muted"> · trả lời {l.replyTo}</span>}</span> },
    { id: 'lot', header: 'Gói', filter: true, kind: 'code', value: (l) => l.lotCode ?? '—' },
    ...(filter !== 'OUT' ? [
      { id: 'assignee', header: 'Người trả lời', filter: true, value: (l: Letter) => l.assignee ?? '—' },
      { id: 'due', header: 'Hạn trả lời', kind: 'date', value: (l: Letter) => vnDate(l.replyDue) },
    ] satisfies Column<Letter>[] : []),
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => (l.overdue ? <Badge tone="danger">Quá hạn</Badge> : <Badge tone={STATUS[l.status].tone}>{STATUS[l.status].label}</Badge>) },
    {
      id: 'row', header: '', kind: 'actions', cell: (l) => data?.canWrite && (
        <div className="flex gap-1">
          {l.status === 'NEW' && <RowAction label="Phân công" icon={<UserPlus />} onClick={() => setEditing(l)} />}
          {l.status === 'OPEN' && <RowAction label="Trả lời" icon={<Reply />} onClick={() => setReplying(l)} />}
          {l.status === 'OPEN' && <RowAction label="Đóng, không cần trả lời" icon={<Lock />} onClick={() => run(`/api/letters/${l.id}/close`, 'POST', 'Đã đóng')} />}
          {l.status === 'CLOSED' && l.direction === 'IN' && l.replyDue && <RowAction label="Mở lại" icon={<Undo2 />} onClick={() => run(`/api/letters/${l.id}/reopen`, 'POST', 'Đã mở lại')} />}
          <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(l)} />
          <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => run(`/api/letters/${l.id}`, 'DELETE', 'Đã xoá', `Xoá văn bản ${l.number || l.subject}?`)} />
        </div>
      ),
    },
  ];

  const open = data?.letters.filter((l) => l.status === 'OPEN') ?? [];
  return (
    <>
      <PageHeader
        title="Sổ công văn đi, đến"
        description={project.current ? project.current.displayName ?? project.current.name : undefined}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!data} onClick={() => downloadXlsx(`So-cong-van-${project.code}`, ['Chiều', 'Số', 'Ngày', 'Nơi gửi/nhận', 'Trích yếu', 'Gói', 'Người trả lời', 'Hạn trả lời', 'Trạng thái'], rows.map((l) => [l.direction === 'IN' ? 'Đến' : 'Đi', l.number, vnDate(l.issuedOn), l.counterpart, l.subject, l.lotCode, l.assignee, vnDate(l.replyDue), STATUS[l.status].label]))}><FileDown />Xuất Excel</Button>
            {data?.canWrite && <Button size="sm" onClick={() => setEditing('OUT')}><Send />Vào sổ văn bản đi</Button>}
            {data?.canWrite && <Button size="sm" variant="primary" onClick={() => setEditing('IN')}><Plus />Vào sổ văn bản đến</Button>}
          </div>
        }
      />
      <ScreenTabs />
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Văn bản đến" value={String(data.letters.filter((l) => l.direction === 'IN').length)} icon={Inbox} tone="info" onClick={() => setFilter('IN')} active={filter === 'IN'} />
            <StatCard label="Văn bản đi" value={String(data.letters.filter((l) => l.direction === 'OUT').length)} icon={Send} tone="violet" onClick={() => setFilter('OUT')} active={filter === 'OUT'} />
            <StatCard label="Chờ trả lời" value={String(open.length)} icon={Reply} tone="warning" onClick={() => setFilter('OPEN')} active={filter === 'OPEN'} />
            <StatCard label="Quá hạn trả lời" value={String(open.filter((l) => l.overdue).length)} icon={CalendarClock} tone={open.some((l) => l.overdue) ? 'danger' : 'success'} onClick={() => setFilter('OPEN')} />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={rows} paging="local" rowKey={(l) => l.id} onRowClick={setViewing} emptyText="Chưa có văn bản" />
        </>
      )}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && project.code && <LetterForm project={project.code} letter={typeof editing === 'string' ? null : editing} direction={typeof editing === 'string' ? editing : editing.direction} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
      <Dialog open={!!replying} onOpenChange={(v) => !v && setReplying(null)}>
        {replying && <ReplyForm letter={replying} onDone={() => { setReplying(null); reload(); }} />}
      </Dialog>
      <Dialog open={!!viewing} onOpenChange={(v) => !v && setViewing(null)}>
        {viewing && (
          <DialogContent title={`${viewing.direction === 'IN' ? 'Văn bản đến' : 'Văn bản đi'} ${viewing.number}`} description={viewing.subject} size="lg">
            <div className="flex flex-col gap-3 text-sm">
              <p><span className="text-muted">{viewing.direction === 'IN' ? 'Nơi gửi' : 'Nơi nhận'}:</span> {viewing.counterpart} · {vnDate(viewing.issuedOn)}</p>
              {viewing.answeredBy.length > 0 && <p><span className="text-muted">Đã trả lời bằng:</span> {viewing.answeredBy.join(', ')}</p>}
              {viewing.note && <p className="whitespace-pre-line">{viewing.note}</p>}
              <Attachments ownerType="letter" ownerId={viewing.id} canEdit={!!data?.canWrite} />
            </div>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function LetterForm({ project, letter, direction, onDone }: { project: string; letter: Letter | null; direction: 'IN' | 'OUT'; onDone: () => void }) {
  const lots = useLots(project);
  const [f, setF] = useState({
    number: letter?.number ?? '', issuedOn: letter?.issuedOn ?? today(), counterpart: letter?.counterpart ?? '', subject: letter?.subject ?? '', lotCode: letter?.lotCode ?? '',
    needsReply: direction === 'IN' && (letter ? !!letter.replyDue : true), replyDue: letter?.replyDue ?? '', assigneeId: letter?.assigneeId ?? '', assignee: letter?.assignee ?? '', note: letter?.note ?? '',
  });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const ok = f.counterpart.trim().length >= 2 && f.subject.trim().length >= 2 && (!f.needsReply || (f.replyDue && f.assigneeId));
  async function save() {
    setBusy(true);
    try {
      const body = { projectCode: project, direction, number: f.number, issuedOn: f.issuedOn, counterpart: f.counterpart, subject: f.subject, lotCode: f.lotCode || null, needsReply: f.needsReply, replyDue: f.needsReply ? f.replyDue : null, assigneeId: f.needsReply ? f.assigneeId : null, note: f.note };
      await api(letter ? `/api/letters/${letter.id}` : '/api/letters', { method: letter ? 'PATCH' : 'POST', body });
      toast.success(letter ? 'Đã lưu' : f.needsReply ? 'Đã vào sổ, người trả lời đã có thông báo' : 'Đã vào sổ');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={letter ? 'Sửa văn bản' : direction === 'IN' ? 'Vào sổ văn bản đến' : 'Vào sổ văn bản đi'} size="lg" footer={<Button variant="primary" disabled={!ok || busy} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Số văn bản" htmlFor="no"><Input id="no" value={f.number} onChange={(e) => set({ number: e.target.value })} /></Field>
        <Field label="Ngày văn bản" htmlFor="on"><DatePicker id="on" value={f.issuedOn} onChange={(v) => set({ issuedOn: v })} /></Field>
        <Field label={direction === 'IN' ? 'Nơi gửi' : 'Nơi nhận'} htmlFor="cp"><Input id="cp" value={f.counterpart} onChange={(e) => set({ counterpart: e.target.value })} /></Field>
        <Field label="Gói" htmlFor="lot"><Select value={f.lotCode} options={[{ value: '', label: 'Chung dự án' }, ...lots]} onChange={(v) => set({ lotCode: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Trích yếu" htmlFor="sub"><Input id="sub" value={f.subject} onChange={(e) => set({ subject: e.target.value })} /></Field></div>
        {direction === 'IN' && (
          <>
            <div className="sm:col-span-2"><Field label="Cần trả lời" htmlFor="need"><Select value={f.needsReply ? 'yes' : 'no'} options={[{ value: 'yes', label: 'Có' }, { value: 'no', label: 'Không, chỉ vào sổ' }]} onChange={(v) => set({ needsReply: v === 'yes' })} /></Field></div>
            {f.needsReply && (
              <>
                <Field label="Người trả lời" htmlFor="as"><SearchSelect id="as" value={f.assigneeId} label={f.assignee} load={loadPeople} onChange={(v, o) => set({ assigneeId: v ?? '', assignee: o?.label ?? '' })} /></Field>
                <Field label="Hạn trả lời" htmlFor="due"><DatePicker id="due" value={f.replyDue} onChange={(v) => set({ replyDue: v })} /></Field>
              </>
            )}
          </>
        )}
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={3} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
    </DialogContent>
  );
}

function ReplyForm({ letter, onDone }: { letter: Letter; onDone: () => void }) {
  const [number, setNumber] = useState('');
  const [issuedOn, setIssuedOn] = useState(today());
  const [subject, setSubject] = useState(`Trả lời: ${letter.subject}`);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/letters/${letter.id}/reply`, { method: 'POST', body: { number, issuedOn, subject } });
      toast.success('Đã vào sổ văn bản trả lời');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={`Trả lời văn bản ${letter.number || ''} của ${letter.counterpart}`} footer={<Button variant="primary" disabled={busy || subject.trim().length < 2} onClick={save}><Reply />Vào sổ văn bản trả lời</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Số văn bản đi" htmlFor="rno"><Input id="rno" value={number} onChange={(e) => setNumber(e.target.value)} /></Field>
          <Field label="Ngày" htmlFor="ron"><DatePicker id="ron" value={issuedOn} onChange={setIssuedOn} /></Field>
        </div>
        <Field label="Trích yếu" htmlFor="rsub"><Input id="rsub" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
