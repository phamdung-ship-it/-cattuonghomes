'use client';

import { api, Badge, Button, Card, DataTable, downloadXlsx, Field, formatDateTime, PageHeader, prompt, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, toast, useData, useList, type Column, type Page } from '@home/ui';
import { AlertTriangle, Bell, BellRing, Check, CheckCircle2, Download, ExternalLink, Hand, Info, OctagonAlert, Play } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ALERT_LEVEL, ALERT_STATUS, MODULES } from '@/lib/milestones';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Row { id: string; code: string; ruleCode: string; rule: string; module: string; level: string; content: string; objectKind: string; objectLabel: string; link: string | null; compareValue: string; dueOn: string | null; status: string; assignee: string | null; mine: boolean; raisedAt: string }
interface List extends Page<Row> { chips: Record<string, number>; unassigned: number; canHandle: boolean }
type Tab = 'alerts' | 'notices' | 'runs';

/** SCR-CM-06 «Rủi ro và cảnh báo»: rule alerts with an owner and a life cycle, my notifications, and the generator. */
export function AlertsScreen({ canRun }: { canRun: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (params.get('tab') === 'thong-bao' ? 'notices' : params.get('tab') === 'bo-sinh' ? 'runs' : 'alerts') as Tab;
  const pick = (t: Tab) => { const n = new URLSearchParams(params); if (t === 'alerts') n.delete('tab'); else n.set('tab', t === 'notices' ? 'thong-bao' : 'bo-sinh'); router.replace(`${pathname}?${n}`, { scroll: false }); };
  const project = useProject();
  return (
    <>
      <PageHeader title="Cảnh báo và thông báo" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={<Link href={`/rui-ro?project=${project.code}`} className="text-sm text-primary hover:underline">Sổ rủi ro dự án</Link>} />
      <ScreenTabs />
      <Tabs className="mb-4" tabs={[{ value: 'alerts', label: 'Cảnh báo' }, { value: 'notices', label: 'Thông báo' }, ...(canRun ? [{ value: 'runs' as Tab, label: 'Bộ sinh cảnh báo' }] : [])]} value={tab} onChange={pick} />
      {tab === 'alerts' && <Alerts />}
      {tab === 'notices' && <Notices />}
      {tab === 'runs' && canRun && <Runs />}
    </>
  );
}

function Alerts() {
  const project = useProject();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [segment, setSegment] = useState<'all' | 'mine' | 'unassigned'>('all');
  const [state, setState] = useState<'open' | 'closed'>('open');
  const list = useList<Row, List>(`/api/projects/${project.code ?? '_'}/alerts`, { id: 'raisedAt', dir: 'desc' }, { segment: segment === 'all' ? undefined : segment, state });
  const openId = params.get('id');
  const open = (id: string | null) => { const n = new URLSearchParams(params); if (id) n.set('id', id); else n.delete('id'); router.replace(`${pathname}?${n}`, { scroll: false }); };
  const act = async (r: Row, status: string) => { try { await api(`/api/alerts/${r.id}/act`, { method: 'POST', body: { status } }); toast.success('Đã nhận cảnh báo'); list.reload(); } catch (e) { toast.error((e as Error).message); } };
  const c = list.data?.chips;
  const level = list.filter('level');
  const exportRows = async () => {
    try {
      const rows = await list.all();
      downloadXlsx(`Canh-bao-${project.code}`, ['Mã', 'Mức', 'Nội dung', 'Đối tượng', 'Giá trị so sánh', 'Quy tắc', 'Hạn', 'Trạng thái', 'Người được giao', 'Phát sinh'],
        rows.map((r) => [r.code, ALERT_LEVEL[r.level]?.label ?? r.level, r.content, r.objectLabel, r.compareValue, `${r.ruleCode} · ${r.rule}`, r.dueOn ? vnDate(r.dueOn) : null, ALERT_STATUS[r.status]?.label ?? r.status, r.assignee, formatDateTime(r.raisedAt)]));
    } catch (e) { toast.error((e as Error).message); }
  };
  const columns: Column<Row>[] = [
    { id: 'level', header: 'Mức', kind: 'status', cell: (r) => <Badge tone={ALERT_LEVEL[r.level]!.tone}>{ALERT_LEVEL[r.level]!.label}</Badge> },
    { id: 'content', header: 'Nội dung', cell: (r) => <div className="min-w-0"><div className="truncate">{r.content}</div><div className="text-xs text-muted">{r.code}</div></div> },
    { id: 'object', header: 'Đối tượng', cell: (r) => (r.link ? <Link href={r.link} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{r.objectLabel || 'Mở'}</Link> : r.objectLabel || '—') },
    { id: 'compare', header: 'Giá trị so sánh', optional: true, value: (r) => r.compareValue || null },
    { id: 'rule', header: 'Loại · quy tắc', cell: (r) => <div className="min-w-0"><div className="truncate">{r.ruleCode === 'NV-THU-CONG' ? 'Nhắc việc' : 'Cảnh báo theo quy tắc'}</div><Link href={`/tham-so?tab=quy-tac&q=${r.ruleCode}`} onClick={(e) => e.stopPropagation()} className="text-xs text-primary hover:underline">{r.ruleCode} · {r.rule}</Link></div> },
    { id: 'dueOn', header: 'Hạn', kind: 'date', sortable: true, value: (r) => (r.dueOn ? vnDate(r.dueOn) : null) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={ALERT_STATUS[r.status]!.tone}>{ALERT_STATUS[r.status]!.label}</Badge> },
    { id: 'assignee', header: 'Người được giao', value: (r) => r.assignee },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <div className="flex gap-1">
        {r.status === 'NEW' && !r.assignee && <RowAction label="Nhận cảnh báo" icon={<Hand />} onClick={() => act(r, 'ACKNOWLEDGED')} />}
        <RowAction label="Xem chi tiết, xử lý" icon={<ExternalLink />} onClick={() => open(r.id)} />
      </div>
    ) },
  ];
  return (
    <>
      <Tabs className="mb-3" tabs={[{ value: 'all', label: 'Toàn dự án' }, { value: 'mine', label: 'Giao cho tôi' }, { value: 'unassigned', label: `Chờ nhận${list.data?.unassigned ? ` · ${list.data.unassigned}` : ''}` }]} value={segment} onChange={setSegment} />
      <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {([['RED', OctagonAlert, 'danger'], ['YELLOW', AlertTriangle, 'warning'], ['INFO', Info, 'info']] as const).map(([l, icon, tone]) => (
          <StatCard key={l} label={ALERT_LEVEL[l]!.label} value={String(c?.[l] ?? 0)} hint="Đang mở" icon={icon} tone={tone}
            active={state === 'open' && level.value.length === 1 && level.value[0] === l}
            onClick={() => { setState('open'); level.onChange(level.value.length === 1 && level.value[0] === l ? [] : [l]); }} />
        ))}
        <StatCard label="Đã đóng" value={String(c?.closed ?? 0)} hint="Đã xử lý hoặc bỏ qua" icon={CheckCircle2} tone="neutral" active={state === 'closed'} onClick={() => setState((x) => (x === 'closed' ? 'open' : 'closed'))} />
      </div>
      {!!list.data?.unassigned && <Card className="mb-3 border-warning/40 bg-warning-soft p-3 text-sm text-warning">Chưa giao: {list.data.unassigned} cảnh báo đang mở chưa có người được giao.</Card>}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => open(r.id)}
        search={{ ...list.search, placeholder: 'Tìm mã, nội dung, đối tượng…' }}
        filters={[
          { id: 'level', label: 'Mức', options: Object.entries(ALERT_LEVEL).map(([value, l]) => ({ value, label: l.label })), ...level },
          { id: 'status', label: 'Trạng thái', options: Object.entries(ALERT_STATUS).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') },
          { id: 'module', label: 'Phân hệ', options: Object.entries(MODULES).map(([value, label]) => ({ value, label })), ...list.filter('module') },
          { id: 'kind', label: 'Loại', options: [{ value: 'reminder', label: 'Nhắc việc' }, { value: 'rule', label: 'Cảnh báo theo quy tắc' }], ...list.filter('kind') },
        ]}
        actions={<Button size="sm" onClick={exportRows} disabled={!list.data?.total}><Download />Xuất Excel</Button>}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText={state === 'open' ? 'Không có cảnh báo đang mở' : 'Chưa có cảnh báo đã đóng'} />
      <Sheet open={!!openId} onOpenChange={(v) => !v && open(null)}>{openId && <AlertDrawer id={openId} onChanged={list.reload} />}</Sheet>
    </>
  );
}

interface Detail { id: string; code: string; level: string; ruleCode: string; rule: string; condition: string; content: string; compareValue: string; params: { code: string; name: string; value: string; unit: string; validFrom: string | null }[]; objectKind: string; objectLabel: string; link: string | null; raisedAt: string; dueOn: string | null; status: string; note: string; assignee: string | null; history: { at: string; status: string; by: string | null; note?: string }[]; next: string[]; canHandle: boolean }
const ACTION: Record<string, string> = { ACKNOWLEDGED: 'Nhận', WORKING: 'Đang xử lý', RESOLVED: 'Đã xử lý', IGNORED: 'Bỏ qua' };

function AlertDrawer({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data: a, reload } = useData<Detail>(`/api/alerts/${id}`);
  const [note, setNote] = useState('');
  const act = async (status: string) => {
    const text = status === 'IGNORED' ? await prompt('Lý do bỏ qua', { confirmLabel: 'Bỏ qua' }) : note;
    if (status === 'IGNORED' && !text) return;
    try { await api(`/api/alerts/${id}/act`, { method: 'POST', body: { status, note: text } }); toast.success('Đã cập nhật cảnh báo'); setNote(''); reload(); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <SheetContent title={a ? a.content : 'Cảnh báo'} description={a ? `${a.code} · ${a.ruleCode} ${a.rule}` : undefined} size="lg"
      footer={a?.canHandle && a.next.length > 0 ? <>{a.next.map((s) => <Button key={s} variant={s === 'RESOLVED' ? 'primary' : 'secondary'} onClick={() => act(s)}>{s === 'RESOLVED' && <Check />}{ACTION[s]}</Button>)}</> : undefined}>
      {!a ? <Skeleton className="h-64" /> : (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-wrap gap-2"><Badge tone={ALERT_LEVEL[a.level]!.tone}>{ALERT_LEVEL[a.level]!.label}</Badge><Badge tone={ALERT_STATUS[a.status]!.tone}>{ALERT_STATUS[a.status]!.label}</Badge></div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
            {[['Quy tắc', `${a.ruleCode} · ${a.rule}`], ['Giá trị so sánh', a.compareValue || '—'], ['Đối tượng', a.objectLabel || '—'], ['Phát sinh', formatDateTime(a.raisedAt)], ['Hạn', a.dueOn ? vnDate(a.dueOn) : '—'], ['Người được giao', a.assignee ?? 'Chưa giao'], ['Ghi chú xử lý', a.note || '—']].map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="text-navy">{v}</dd></div>)}
          </dl>
          {a.link && <Link href={a.link} className="text-primary hover:underline">Mở đối tượng</Link>}
          {a.condition && <p className="text-text-2">{a.condition}</p>}
          {a.params.length > 0 && <div><h4 className="mb-1 text-xs font-semibold uppercase text-muted">Tham số dùng</h4>{a.params.map((p) => <p key={p.code}>{p.code} · {p.name}: <b>{p.value} {p.unit}</b>{p.validFrom ? ` (từ ${vnDate(p.validFrom)})` : ''}</p>)}</div>}
          {a.canHandle && a.next.length > 0 && <Field label="Ghi chú xử lý" htmlFor="al-note"><Textarea id="al-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
          <div><h4 className="mb-1 text-xs font-semibold uppercase text-muted">Lịch sử trạng thái</h4>{a.history.map((h, i) => <p key={i}>{formatDateTime(h.at)} · {ALERT_STATUS[h.status]?.label ?? h.status}{h.by ? ` · ${h.by}` : ''}{h.note ? ` · ${h.note}` : ''}</p>)}</div>
        </div>
      )}
    </SheetContent>
  );
}

interface Notice { id: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string }
const KINDS = [{ value: 'approval', label: 'Luồng duyệt' }, { value: 'alert', label: 'Cảnh báo' }, { value: 'task', label: 'Giao việc' }, { value: 'legal', label: 'Pháp lý, văn bản' }];

/** SCR-CM-06 «Trung tâm thông báo»: what was sent to me, unread first. */
function Notices() {
  const router = useRouter();
  const [unread, setUnread] = useState(true);
  const list = useList<Notice>('/api/notifications', { id: 'createdAt', dir: 'desc' }, { unread: unread ? 'true' : undefined });
  const read = async (n: Notice) => { if (!n.readAt) await api(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined); if (n.link) router.push(n.link); else list.reload(); };
  const columns: Column<Notice>[] = [
    { id: 'title', header: 'Thông báo', cell: (n) => <div className="flex min-w-0 items-center gap-2">{n.readAt ? <Bell className="size-4 shrink-0 text-faint" /> : <BellRing className="size-4 shrink-0 text-primary" />}<div className="min-w-0"><div className={n.readAt ? 'truncate' : 'truncate font-semibold text-navy'}>{n.title}</div>{n.body && <div className="truncate text-xs text-muted">{n.body}</div>}</div></div> },
    { id: 'createdAt', header: 'Thời điểm', kind: 'date', sortable: true, value: (n) => formatDateTime(n.createdAt) },
    { id: 'act', header: '', kind: 'actions', cell: (n) => <RowAction label="Mở" icon={<ExternalLink />} onClick={() => read(n)} /> },
  ];
  return (
    <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={columns} rows={list.rows} rowKey={(n) => n.id} loading={list.loading} onRowClick={read}
      // no search: notifications have no text index; the kind filter and the unread switch narrow them
      filters={[{ id: 'kind', label: 'Loại', options: KINDS, ...list.filter('kind') }]}
      actions={<div className="flex gap-2">
        <Tabs tabs={[{ value: 'unread', label: 'Chưa đọc' }, { value: 'all', label: 'Tất cả' }]} value={unread ? 'unread' : 'all'} onChange={(v) => setUnread(v === 'unread')} />
        <Button size="sm" onClick={async () => { await api('/api/notifications/read-all', { method: 'POST' }); toast.success('Đã đánh dấu tất cả đã đọc'); list.reload(); }}>Đánh dấu tất cả đã đọc</Button>
      </div>}
      sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText={unread ? 'Không có thông báo chưa đọc' : 'Chưa có thông báo'} />
  );
}

interface Run { id: string; trigger: string; by: string | null; projectCode: string | null; startedAt: string; finishedAt: string | null; status: string; rulesRun: number; created: number; kept: number; closed: number; notified: number; notRunnable: { rule: string; reason: string }[]; error: string }
const RUN_STATUS: Record<string, { label: string; tone: 'info' | 'success' | 'danger' }> = { RUNNING: { label: 'Đang chạy', tone: 'info' }, DONE: { label: 'Xong', tone: 'success' }, FAILED: { label: 'Lỗi', tone: 'danger' } };

/** SCR-CM-06 «Bộ sinh cảnh báo»: the schedule, «Chạy ngay», and every run with what it raised and closed. */
function Runs() {
  const project = useProject();
  const list = useList<Run, Page<Run> & { hour: string; busy: boolean; canRun: boolean }>('/api/alert-runs', { id: 'startedAt', dir: 'desc' });
  const [scope, setScope] = useState<'all' | 'one'>('one');
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { const r = await api<Run>('/api/alert-runs', { method: 'POST', body: scope === 'one' && project.code ? { project: project.code } : {} }); toast.success(`Đã chạy: ${r.created} cảnh báo mới, ${r.closed} tự đóng`); list.reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const columns: Column<Run>[] = [
    { id: 'startedAt', header: 'Bắt đầu', kind: 'date', sortable: true, value: (r) => formatDateTime(r.startedAt) },
    { id: 'end', header: 'Kết thúc', kind: 'date', value: (r) => (r.finishedAt ? formatDateTime(r.finishedAt) : null) },
    { id: 'how', header: 'Cách chạy', value: (r) => (r.trigger === 'SCHEDULE' ? 'Theo lịch' : `Chạy tay${r.by ? ` · ${r.by}` : ''}`) },
    { id: 'scope', header: 'Phạm vi', value: (r) => r.projectCode ?? 'Mọi dự án' },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={RUN_STATUS[r.status]?.tone ?? 'info'}>{RUN_STATUS[r.status]?.label ?? r.status}</Badge> },
    { id: 'rules', header: 'Quy tắc đã chạy', kind: 'number', value: (r) => r.rulesRun },
    { id: 'new', header: 'Cảnh báo mới', kind: 'number', value: (r) => r.created },
    { id: 'closed', header: 'Tự đóng', kind: 'number', value: (r) => r.closed },
    { id: 'kept', header: 'Giữ nguyên', kind: 'number', value: (r) => r.kept },
    { id: 'notified', header: 'Thông báo', kind: 'number', value: (r) => r.notified },
    { id: 'skip', header: 'Quy tắc chưa chạy được', value: (r) => (r.notRunnable.length ? `${r.notRunnable.length} quy tắc` : null) },
    { id: 'error', header: 'Lỗi', optional: true, value: (r) => r.error || null },
  ];
  return (
    <>
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-4">
        <div className="text-sm"><div className="text-muted">Lịch chạy</div><b className="text-navy">Hằng ngày {list.data?.hour ?? '06:00'}</b></div>
        <Field label="Phạm vi chạy tay" htmlFor="run-scope"><Select id="run-scope" value={scope} options={[{ value: 'one', label: 'Dự án đang chọn' }, { value: 'all', label: 'Mọi dự án' }]} onChange={(v) => setScope(v as 'all' | 'one')} /></Field>
        <Button variant="primary" disabled={busy || list.data?.busy} onClick={run}><Play />Chạy ngay</Button>
      </Card>
      {/* read only: a log of runs; no search: runs are found by date */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Bộ sinh chưa chạy lần nào" />
    </>
  );
}
