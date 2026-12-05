'use client';

import { api, Badge, Button, buttonVariants, cn, DataTable, Input, PageHeader, RowAction, Select, Sheet, Skeleton, StatCard, Tabs, Textarea, toast, type Column, type Tone } from '@home/ui';
import { AlertTriangle, CalendarClock, CheckCircle2, ChevronLeft, ChevronRight, Circle, Clock, FileUp, Flag, FolderKanban, Gavel, Handshake, Hourglass, ListTodo, MessageSquare, PencilLine, PlayCircle, Plus, Search, Users, X, Zap, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { monthLabel } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';
import { type MyTask, type MyTasks } from '@/lib/tasks';
import type { ItemCan, ItemState } from '@/lib/workplan';
import { ItemSheet } from '../ke-hoach-thang/item-sheet';
import { TaskPanel } from './task-panel';

type Col = 'todo' | 'doing' | 'review' | 'done';
type View = 'board' | 'list' | 'calendar';
type Who = 'mine' | 'given';
type Due = 'all' | 'overdue' | 'today' | 'week' | 'soon';

interface PlanCard { kind: 'plan'; id: string; title: string; dueOn: string; state: ItemState; overdue: boolean; source: string; owner: string; comments: number; can: ItemCan; month: string; planState: string }
interface MeetingCard { kind: 'meeting'; id: string; title: string; dueOn: string | null; state: 'TODO' | 'DONE'; overdue: boolean; source: string; meeting: string; link: string }
interface Board { today: string; month: string; isHead: boolean; mine: (PlanCard | MeetingCard)[]; given: PlanCard[] }

/** One card on the board, whatever it came from. */
interface Card { key: string; kind: 'project' | 'plan' | 'meeting'; id: string; title: string; source: string; tag?: string; dueOn: string | null; col: Col; overdue: boolean; owner?: string; comments?: number; can?: ItemCan; link?: string; task?: MyTask; month?: string; planState?: string }

const COLS: { key: Col; title: string; tone: Tone; icon: LucideIcon }[] = [
  { key: 'todo', title: 'Cần làm', tone: 'warning', icon: Circle },
  { key: 'doing', title: 'Đang làm', tone: 'info', icon: PlayCircle },
  { key: 'review', title: 'Chờ nghiệm thu', tone: 'violet', icon: Hourglass },
  { key: 'done', title: 'Xong', tone: 'success', icon: CheckCircle2 },
];
const PLAN_COL: Record<ItemState, Col | null> = { TODO: 'todo', DOING: 'doing', REVIEW: 'review', DONE: 'done', CANCELLED: null, MOVED: null };
const ALL = 'all';
const SOON_DAYS = 3;
const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * «Công việc của tôi» as the Khối worked it in HTQT: everything I have to do — project tasks, my month's plan, what I
 * help with, meeting conclusions — on a board by state, a list or a calendar; and the work I handed to others.
 */
export function MyTasksScreen() {
  const router = useRouter();
  const [tasks, setTasks] = useState<MyTasks>();
  const [board, setBoard] = useState<Board>();
  const [version, setVersion] = useState(0);
  const [who, setWho] = useState<Who>('mine');
  const [view, setView] = useState<View>('board');
  const [q, setQ] = useState('');
  const [source, setSource] = useState(ALL);
  const [due, setDue] = useState<Due>('all');
  const [openTask, setOpenTask] = useState<string | null>(null);
  const [openItem, setOpenItem] = useState<string | null>(null);
  const [seat, setSeat] = useState<string>();
  const [seats, setSeats] = useState<{ value: string; label: string }[]>([]);
  const reload = () => setVersion((n) => n + 1);

  useEffect(() => {
    api<MyTasks>(`/api/tasks/mine${seat ? `?seat=${seat}` : ''}`).then(setTasks, (e: Error) => toast.error(e.message));
    api<Board>('/api/work-plans/board').then(setBoard, (e: Error) => toast.error(e.message));
  }, [version, seat]);
  // Who oversees every project may look at any seat's project work, as before.
  useEffect(() => {
    if (tasks?.canSwitch && !seats.length) void api<{ code: string; title: string }[]>('/api/positions/options').then((p) => setSeats(p.map((x) => ({ value: x.code, label: x.title }))));
  }, [tasks?.canSwitch, seats.length]);

  const today = board?.today ?? tasks?.today ?? '';
  const cards = useMemo<Card[]>(() => {
    if (!tasks || !board) return [];
    const month = today.slice(0, 7);
    if (who === 'given') return board.given.flatMap((i) => planCard(i, true));
    const project = tasks.lines
      .filter((t) => t.status !== 'later' && (t.status !== 'done' || (t.actualFinish ?? '').startsWith(month)))
      .map<Card>((t) => ({
        key: `p:${t.id}`, kind: 'project', id: t.id, title: t.name, source: 'Dự án', tag: t.project.code, dueOn: t.endsOn,
        col: t.status === 'done' ? 'done' : t.state === 'DOING' || t.status === 'stuck' ? 'doing' : 'todo', overdue: t.status === 'overdue', task: t,
      }));
    const rest = board.mine.flatMap<Card>((i) => (i.kind === 'plan' ? planCard(i, false) : [{ key: `m:${i.id}`, kind: 'meeting', id: i.id, title: i.title, source: i.source, tag: i.meeting, dueOn: i.dueOn, col: i.state === 'DONE' ? 'done' : 'todo', overdue: i.overdue, link: i.link }]));
    return [...project, ...rest];
  }, [tasks, board, who, today]);

  const sources = useMemo(() => [...new Set(cards.map((c) => c.source))].sort(), [cards]);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return cards
      .filter((c) => source === ALL || c.source === source)
      .filter((c) => words.every((w) => `${c.title} ${c.tag ?? ''} ${c.owner ?? ''}`.toLowerCase().includes(w)))
      .filter((c) => due === 'all' || (c.col !== 'done' && (
        due === 'overdue' ? c.overdue
          : due === 'today' ? c.dueOn === today
            : due === 'week' ? !!c.dueOn && c.dueOn >= today && c.dueOn <= plus(today, 6 - ((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
              : !!c.dueOn && c.dueOn >= today && c.dueOn <= plus(today, SOON_DAYS))))
      .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (a.dueOn ?? '9').localeCompare(b.dueOn ?? '9'));
  }, [cards, q, source, due, today]);

  const open = cards.filter((c) => c.col !== 'done');
  const soon = open.filter((c) => !!c.dueOn && c.dueOn >= today && c.dueOn <= plus(today, SOON_DAYS)).length;

  function show(c: Card) {
    if (c.kind === 'project') setOpenTask(c.id);
    else if (c.kind === 'plan') setOpenItem(c.id);
    else router.push(c.link!);
  }

  /** A move that needs no words is made at once; one that needs a result or a reason opens the card. */
  async function move(c: Card, to: Col) {
    if (c.col === to) return;
    const why = dropRule(c, to);
    if (why) {
      toast.info(why);
      return show(c);
    }
    const post = (path: string, body: object = {}) => api(path, { method: 'POST', body });
    let call: (() => Promise<unknown>) | null = null;
    if (c.kind === 'project' && to === 'doing' && c.col === 'todo') call = () => post(`/api/tasks/${c.id}/state`, { state: 'DOING' });
    if (c.kind === 'meeting' && to === 'done') call = () => post(`/api/meetings/actions/${c.id}/done`);
    if (c.kind === 'meeting' && to === 'todo' && c.col === 'done') call = () => post(`/api/meetings/actions/${c.id}/undo`);
    if (c.kind === 'plan' && to === 'doing' && c.col === 'todo' && c.can?.start) call = () => post(`/api/work-plans/items/${c.id}/state`, { state: 'DOING' });
    if (c.kind === 'plan' && to === 'done' && c.col === 'review' && c.can?.accept) call = () => post(`/api/work-plans/items/${c.id}/state`, { state: 'DONE' });
    if (!call) return show(c);
    try {
      await call();
      toast.success(`Đã chuyển sang «${COLS.find((x) => x.key === to)!.title}»`);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  /** A card added on the board goes into this month's plan, due a week from today (or the month's last day). */
  async function quickAdd(title: string) {
    const month = today.slice(0, 7);
    const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
    try {
      await api('/api/work-plans/items', { method: 'POST', body: { month, title, dueOn: [plus(today, 7), last].sort()[0] } });
      toast.success('Đã thêm vào kế hoạch tháng');
      reload();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  }

  const listCols: Column<Card>[] = [
    { id: 'title', header: 'Công việc', cell: (c) => <CardTitle c={c} /> },
    { id: 'source', header: 'Nguồn', cell: (c) => <Badge tone="neutral">{c.source}</Badge> },
    ...(who === 'mine' ? [{ id: 'paper', header: 'Tài liệu cần nộp', value: (c: Card) => (c.task ? `${c.task.paper.label}${c.task.paper.total !== null ? ` (${c.task.paper.done}/${c.task.paper.total})` : ''}` : null) } satisfies Column<Card>] : []),
    ...(who === 'given' ? [{ id: 'owner', header: 'Người làm', value: (c: Card) => c.owner ?? '' } satisfies Column<Card>] : []),
    { id: 'due', header: 'Hạn', kind: 'date', cell: (c) => <span className={cn(c.overdue && 'text-danger')}>{c.dueOn ? vnDate(c.dueOn) : '—'}</span> },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (c) => { const col = COLS.find((x) => x.key === c.col)!; return <span className="flex flex-wrap gap-1"><Badge tone={col.tone}>{col.title}</Badge>{c.overdue && <Badge tone="danger">Quá hạn</Badge>}</span>; } },
    {
      // Only the one-click moves that move() makes without opening the card.
      id: 'act', header: '', kind: 'actions', cell: (c) => {
        const start = c.col === 'todo' && (c.kind === 'project' || (c.kind === 'plan' && c.can?.start));
        const finish = c.kind === 'meeting' && c.col === 'todo';
        const accept = c.kind === 'plan' && c.col === 'review' && c.can?.accept;
        return (
          <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
            {c.task && c.col !== 'done' && <RowAction label="Nộp tài liệu" icon={<FileUp />} onClick={() => (c.task!.paper.auto && c.task!.paper.href ? router.push(c.task!.paper.href) : show(c))} />}
            {c.task && c.col !== 'done' && <RowAction label="Cập nhật" icon={<PencilLine />} onClick={() => show(c)} />}
            {start && <RowAction label="Bắt đầu" icon={<PlayCircle />} onClick={() => move(c, 'doing')} />}
            {finish && <RowAction label="Xong" icon={<CheckCircle2 />} onClick={() => move(c, 'done')} />}
            {accept && <RowAction label="Nghiệm thu" icon={<CheckCircle2 />} onClick={() => move(c, 'done')} />}
          </span>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title={who === 'given' ? 'Việc tôi giao' : 'Công việc của tôi'}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {tasks?.canSwitch && <div className="w-full sm:w-64"><Select id="seat" value={seat} options={seats} onChange={setSeat} placeholder="Xem việc dự án của vị trí…" /></div>}
            {board?.isHead && <Link href="/ke-hoach-thang?tab=team" className={buttonVariants({ size: 'sm' })}><Users />Xem việc cả phòng</Link>}
          </div>
        )}
      />
      {!board || !tasks ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Đang mở" value={String(open.length)} hint={`${open.filter((c) => c.col === 'doing').length} đang làm`} icon={ListTodo} tone="info" onClick={() => setDue('all')} />
            <StatCard label="Quá hạn" value={String(open.filter((c) => c.overdue).length)} hint={open.some((c) => c.overdue) ? 'Cần xử lý ngay' : 'Không có việc trễ'} icon={AlertTriangle} tone={open.some((c) => c.overdue) ? 'danger' : 'success'} onClick={() => setDue('overdue')} />
            <StatCard label="Sắp đến hạn" value={String(soon)} hint={`Trong ${SOON_DAYS} ngày tới`} icon={CalendarClock} tone="warning" onClick={() => setDue('soon')} />
            <StatCard label="Chờ nghiệm thu" value={String(cards.filter((c) => c.col === 'review').length)} hint={who === 'given' ? 'Bạn cần nghiệm thu' : 'Đã báo xong'} icon={Hourglass} tone="violet" onClick={() => setDue('all')} />
          </div>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <Tabs<Who> tabs={[{ value: 'mine', label: 'Việc của tôi' }, { value: 'given', label: 'Việc tôi giao', count: board.given.filter((i) => i.state !== 'DONE' && i.state !== 'CANCELLED').length }]} value={who} onChange={(v) => { setWho(v); setSource(ALL); }} />
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-faint" />
              <Input aria-label="Tìm công việc" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên việc, dự án" />
            </div>
            <div className="w-full sm:w-44"><Select id="src" value={source} onChange={setSource} options={[{ value: ALL, label: 'Mọi nguồn' }, ...sources.map((s) => ({ value: s, label: `${s} (${cards.filter((c) => c.source === s).length})` }))]} /></div>
            <div className="w-full sm:w-44"><Select id="due" value={due} onChange={(v) => setDue(v as Due)} options={[{ value: 'all', label: 'Mọi hạn' }, { value: 'overdue', label: `Quá hạn (${open.filter((c) => c.overdue).length})` }, { value: 'today', label: 'Hôm nay' }, { value: 'week', label: 'Tuần này' }, { value: 'soon', label: `Sắp đến hạn (${soon})` }]} /></div>
            <div className="sm:ml-auto">
              <Tabs<View> tabs={[{ value: 'board', label: 'Bảng' }, { value: 'list', label: 'Danh sách' }, { value: 'calendar', label: 'Lịch' }]} value={view} onChange={setView} />
            </div>
          </div>
          {view === 'board' && <BoardView cards={shown} given={who === 'given'} today={today} onOpen={show} onMove={move} onAdd={who === 'mine' ? quickAdd : undefined} />}
          {view === 'list' && <DataTable columns={listCols} rows={shown} paging="local" rowKey={(c) => c.key} onRowClick={show} emptyText={who === 'given' ? 'Bạn chưa giao việc nào' : 'Không có việc nào'} />}
          {view === 'calendar' && <CalendarView cards={shown} today={today} onOpen={show} />}
        </>
      )}
      <Sheet open={!!openTask} onOpenChange={(v) => !v && setOpenTask(null)}>
        {openTask && tasks?.lines.find((t) => t.id === openTask) && <TaskPanel task={tasks.lines.find((t) => t.id === openTask)!} onDone={() => { setOpenTask(null); reload(); }} />}
      </Sheet>
      <Sheet open={!!openItem} onOpenChange={(v) => !v && setOpenItem(null)}>
        {openItem && <ItemSheet key={openItem} id={openItem} onChanged={reload} onClose={() => setOpenItem(null)} />}
      </Sheet>
    </>
  );
}

const PLAN_WAIT: Record<string, string> = { DRAFT: 'chưa trình duyệt', PENDING: 'đang chờ duyệt' };

/** Null when the card may go to that list; otherwise what the person has to do instead. */
function dropRule(c: Card, to: Col): string | null {
  if (c.kind === 'project') return c.col === 'todo' && to === 'doing' ? null : 'Việc dự án: cập nhật tiến độ trong thẻ.';
  if (c.kind === 'meeting') return to === 'done' || (to === 'todo' && c.col === 'done') ? null : 'Việc từ cuộc họp chỉ đánh dấu xong hoặc mở lại.';
  const wait = PLAN_WAIT[c.planState ?? ''];
  if (wait) return `Kế hoạch tháng ${monthLabel(c.month ?? '')} ${wait}: việc bắt đầu được khi kế hoạch đã duyệt (trình ở «Kế hoạch tháng»).`;
  if (to === 'doing' && c.col === 'todo' && c.can?.start) return null;
  if (to === 'done' && c.col === 'review' && c.can?.accept) return null;
  if (to === 'review' && c.can?.report) return 'Bấm «Báo xong» trong thẻ và ghi kết quả để gửi nghiệm thu.';
  return 'Thẻ này không chuyển sang cột đó được.';
}

function planCard(i: PlanCard, given: boolean): Card[] {
  const col = PLAN_COL[i.state];
  return col ? [{ key: `w:${i.id}`, kind: 'plan', id: i.id, title: i.title, source: i.source, dueOn: i.dueOn, col, overdue: i.overdue, owner: given ? i.owner : undefined, comments: i.comments, can: i.can, month: i.month, planState: i.planState }] : [];
}

function CardTitle({ c }: { c: Card }) {
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span>{c.title}</span>
      {c.tag && <Badge tone="info" title={c.tag}>{c.tag.length > 24 ? `${c.tag.slice(0, 24)}…` : c.tag}</Badge>}
      {!!c.comments && <span className="inline-flex items-center gap-0.5 text-xs text-muted"><MessageSquare className="size-3.5" />{c.comments}</span>}
    </span>
  );
}

/** Each source keeps one icon on every board. */
const SOURCE_ICON: Record<string, LucideIcon> = { 'Kế hoạch phòng': Flag, 'Dự án': FolderKanban, 'Sau họp': Gavel, 'Phát sinh': Zap, 'Phối hợp': Handshake };
const initials = (name: string) => name.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();
const daysTo = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** The due date said the way people say it: late by, today, tomorrow, in n days. */
function DueChip({ c, today }: { c: Card; today: string }) {
  if (!c.dueOn) return <span className="text-xs text-faint">Chưa có hạn</span>;
  const n = daysTo(today, c.dueOn);
  // Colour only where it asks for action: late, or due today.
  const [text, tone] = c.col === 'done' ? [vnDate(c.dueOn).slice(0, 5), 'text-muted']
    : n < 0 ? [`Quá ${-n} ngày`, 'bg-danger-soft text-danger']
      : n === 0 ? ['Hôm nay', 'bg-warning-soft text-warning']
        : n === 1 ? ['Ngày mai', 'text-muted']
          : n <= 7 ? [`Còn ${n} ngày`, 'text-muted'] : [vnDate(c.dueOn).slice(0, 5), 'text-muted'];
  return <span className={cn('inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium', tone)} title={`Hạn ${vnDate(c.dueOn)}`}><Clock className="size-3.5" />{text}</span>;
}

function BoardCard({ c, given, today, dragging, onDragStart, onDragEnd, onOpen }: { c: Card; given: boolean; today: string; dragging: boolean; onDragStart: () => void; onDragEnd: () => void; onOpen: () => void }) {
  const Icon = SOURCE_ICON[c.source] ?? Zap;
  return (
    <button
      type="button"
      draggable
      // Chrome on Windows and Firefox refuse a drop unless the drag carries data.
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', c.key); e.dataTransfer.effectAllowed = 'move'; onDragStart(); }}
      onDragEnd={onDragEnd}
      onClick={onOpen}
      className={cn('group relative flex w-full shrink-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-left shadow-sm transition hover:border-primary hover:shadow-md', dragging && 'rotate-2 opacity-50')}
    >
      <span className="flex flex-col gap-2 px-3 pb-3 pt-2.5">
        <span className="flex items-center gap-1.5 text-xs font-medium text-muted">
          <Icon className="size-3.5 shrink-0" />
          <span className="truncate">{c.source}{c.tag ? ` · ${c.tag}` : ''}</span>
        </span>
        <span className={cn('line-clamp-3 text-sm font-medium leading-snug text-foreground', c.col === 'done' && 'font-normal text-muted line-through')}>{c.title}</span>
        <span className="flex items-center gap-2">
          <DueChip c={c} today={today} />
          {!!c.comments && <span className="inline-flex items-center gap-1 text-xs text-muted" title={`${c.comments} trao đổi`}><MessageSquare className="size-3.5" />{c.comments}</span>}
          {given && c.owner && <span title={c.owner} className="ml-auto grid size-7 shrink-0 place-items-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground ring-2 ring-card">{initials(c.owner)}</span>}
        </span>
      </span>
    </button>
  );
}

/** Trello-like lists by state: lists side by side, cards lifted on hover, dragged to move, added at the foot. */
function BoardView({ cards, given, today, onOpen, onMove, onAdd }: { cards: Card[]; given: boolean; today: string; onOpen: (c: Card) => void; onMove: (c: Card, to: Col) => void; onAdd?: (title: string) => Promise<boolean> }) {
  const [over, setOver] = useState<Col | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  // Columns run to the bottom of the window and scroll inside, so the whole board fits one screen with its header.
  const box = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const fit = () => box.current && setHeight(Math.max(320, window.innerHeight - box.current.getBoundingClientRect().top - window.scrollY - 24));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return (
    <div ref={box} style={{ height }} className="-mx-1 flex items-stretch gap-3 overflow-x-auto px-1 pb-3">
      {COLS.map((col) => {
        const list = cards.filter((c) => c.col === col.key);
        const Icon = col.icon;
        const dragged = drag ? cards.find((x) => x.key === drag) : undefined;
        // While a card is lifted, the lists it cannot go to fade; dropping there still says why.
        const closed = !!dragged && dragged.col !== col.key && !!dropRule(dragged, col.key);
        return (
          <section
            key={col.key}
            aria-label={`Cột ${col.title}`}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(col.key); }}
            onDragLeave={() => setOver((o) => (o === col.key ? null : o))}
            onDrop={(e) => { e.preventDefault(); setOver(null); const c = cards.find((x) => x.key === drag); if (c) onMove(c, col.key); setDrag(null); }}
            className={cn('flex min-h-0 w-72 shrink-0 flex-col overflow-hidden rounded-xl border border-border bg-foreground/[0.035] transition xl:w-auto xl:min-w-0 xl:flex-1', over === col.key && 'border-primary bg-primary-soft/40', closed && 'opacity-50')}
          >
            <h2 className="flex items-center gap-2 px-3 py-2.5 text-sm font-semibold text-foreground">
              <Icon className="size-4 text-muted" />
              {col.title}
              <span className="ml-auto rounded-full bg-card px-2 py-0.5 text-xs font-semibold text-muted ring-1 ring-border">{list.length}</span>
            </h2>
            <div className="flex flex-col gap-2.5 overflow-y-auto px-2.5 pb-2.5 pt-0.5">
              {list.length === 0 && <p className="rounded-lg border border-dashed border-border px-3 py-6 text-center text-xs text-faint">Kéo thẻ vào đây</p>}
              {list.map((c) => <BoardCard key={c.key} c={c} given={given} today={today} dragging={drag === c.key} onDragStart={() => setDrag(c.key)} onDragEnd={() => setDrag(null)} onOpen={() => onOpen(c)} />)}
              {col.key === 'todo' && onAdd && <QuickAdd onAdd={onAdd} />}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Trello's «Thêm thẻ»: a title is enough; the rest is filled in on the card. */
function QuickAdd({ onAdd }: { onAdd: (title: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  async function save() {
    if (title.trim().length < 2) return;
    setBusy(true);
    if (await onAdd(title.trim())) setTitle('');
    setBusy(false);
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1.5 rounded-lg px-2 py-2 text-left text-sm font-medium text-muted hover:bg-card hover:text-foreground"><Plus className="size-4" />Thêm thẻ</button>;
  return (
    <div className="flex flex-col gap-2">
      <Textarea autoFocus rows={2} value={title} aria-label="Tên việc" placeholder="Nhập tên việc…" onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void save(); } if (e.key === 'Escape') setOpen(false); }} />
      <div className="flex items-center gap-2">
        <Button size="sm" variant="primary" disabled={busy || title.trim().length < 2} onClick={save}>Thêm thẻ</Button>
        <Button size="sm" aria-label="Đóng" onClick={() => { setOpen(false); setTitle(''); }}><X /></Button>
      </div>
    </div>
  );
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const iso = (d: Date) => d.toISOString().slice(0, 10);

interface LayerEvent { layer: string; date: string; title: string; link: string }
const LAYERS: { key: string; label: string }[] = [
  { key: 'links', label: 'Việc trước, việc sau' }, { key: 'lot', label: 'Việc cùng gói' }, { key: 'milestones', label: 'Mốc' },
  { key: 'meetings', label: 'Giao ban' }, { key: 'inspections', label: 'Nghiệm thu' }, { key: 'deadlines', label: 'Bảo lãnh, pháp lý' },
];
const LAYER_KEY = 'my-work-layers';

/** A month grid with the work due on each day, and the layers around it (NV-05) the person turns on. */
function CalendarView({ cards, today, onOpen }: { cards: Card[]; today: string; onOpen: (c: Card) => void }) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [on, setOn] = useState<Set<string>>(new Set());
  useEffect(() => setOn(new Set(JSON.parse(localStorage.getItem(LAYER_KEY) ?? '[]') as string[])), []);
  const [events, setEvents] = useState<LayerEvent[]>([]);
  const first = new Date(`${month}-01T00:00:00Z`);
  const start = new Date(first);
  start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const weeks = Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => iso(new Date(start.getTime() + (w * 7 + d) * 86_400_000)))).filter((w) => w.some((d) => d.startsWith(month)));
  const from = weeks[0]![0]!, to = weeks.at(-1)!.at(-1)!;
  useEffect(() => {
    if (!on.size) return setEvents([]);
    api<LayerEvent[]>(`/api/tasks/layers?from=${from}&to=${to}`).then(setEvents, () => setEvents([]));
  }, [from, to, on.size]);
  const toggle = (k: string) => setOn((cur) => { const next = new Set(cur); if (!next.delete(k)) next.add(k); localStorage.setItem(LAYER_KEY, JSON.stringify([...next])); return next; });
  const byDay = new Map<string, Card[]>();
  for (const c of cards) if (c.dueOn) byDay.set(c.dueOn, [...(byDay.get(c.dueOn) ?? []), c]);
  const extra = new Map<string, LayerEvent[]>();
  for (const e of events) if (on.has(e.layer)) extra.set(e.date, [...(extra.get(e.date) ?? []), e]);
  const shift = (n: number) => { const d = new Date(first); d.setUTCMonth(d.getUTCMonth() + n); setMonth(iso(d).slice(0, 7)); };
  return (
    <div className="rounded-lg border border-border bg-card p-3">
      <div className="mb-2 flex items-center justify-between">
        <Button size="sm" onClick={() => shift(-1)} aria-label="Tháng trước"><ChevronLeft /></Button>
        <span className="font-semibold text-navy">Tháng {Number(month.slice(5))}/{month.slice(0, 4)}</span>
        <Button size="sm" onClick={() => shift(1)} aria-label="Tháng sau"><ChevronRight /></Button>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {LAYERS.map((l) => (
          <button key={l.key} type="button" aria-pressed={on.has(l.key)} onClick={() => toggle(l.key)} className={cn('rounded-full border px-2.5 py-0.5 text-xs', on.has(l.key) ? 'border-primary bg-primary-soft text-link' : 'border-border text-muted hover:text-foreground')}>{l.label}</button>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 text-sm">
        {WEEKDAYS.map((d) => <div key={d} className="text-center text-xs text-muted">{d}</div>)}
        {weeks.flat().map((d) => (
          <div key={d} className={cn('flex min-h-24 flex-col gap-1 rounded-md border border-border p-1.5', !d.startsWith(month) && 'opacity-40', d === today && 'border-primary')}>
            <span className="text-xs text-muted">{Number(d.slice(8))}</span>
            {(byDay.get(d) ?? []).slice(0, 3).map((c) => (
              <button key={c.key} type="button" onClick={() => onOpen(c)} title={c.title} className={cn('truncate rounded-sm px-1 text-left text-xs', c.col === 'done' ? 'bg-success-soft text-muted line-through' : c.overdue ? 'bg-danger-soft text-danger' : 'bg-primary-soft text-link')}>{c.title}</button>
            ))}
            {(byDay.get(d)?.length ?? 0) > 3 && <span className="text-xs text-muted">+{byDay.get(d)!.length - 3} việc</span>}
            {(extra.get(d) ?? []).slice(0, 3).map((e, i) => <a key={`${e.link}-${i}`} href={e.link} title={e.title} className="truncate rounded-sm border border-dashed border-border px-1 text-xs text-muted hover:text-foreground">{e.title}</a>)}
            {(extra.get(d)?.length ?? 0) > 3 && <span className="text-xs text-muted">+{extra.get(d)!.length - 3} mục</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

