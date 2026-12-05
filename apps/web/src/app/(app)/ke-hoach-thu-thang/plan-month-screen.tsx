'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, downloadXlsx, ExcelImportSheet, Field, formatMoney, formatNumber, Input, MoneyInput, PageHeader, prompt, RecordSheet, RowAction, Select, Sheet, StatCard, SuggestInput, toast, useData, useList, withRowActions, type Column, type Page, type Tone } from '@home/ui';
import { Banknote, Ban, CheckCheck, CircleCheck, Download, FileInput, FilePen, Hourglass, Plus, Send, ShieldCheck, Trash2, Undo2, X, XCircle } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useDepartmentOptions } from '@/lib/control';
import { monthLabel, PRIORITY_OPTIONS, thisMonth } from '@/lib/finance';
import { useEntities } from '@/lib/loans';
import { useProject, vnDate } from '@/lib/schedule';

type Status = 'DRAFT' | 'CONTROL' | 'APPROVAL' | 'APPROVED' | 'REJECTED';
interface Line {
  id: string; month: string; round: number; entityCode: string | null; entityName: string | null; projectCode: string | null; category: string; counterparty: string; note: string;
  amount: string; approvedAmount: string | null; done: string | null; donePct: number | null; expectedOn: string | null; status: Status; waitingOn: { label: string; mine: boolean } | null;
  department: string; priority: string; collectionProb: number | null; rejectReason: string;
}
type Action = 'SUBMIT' | 'CONTROL' | 'APPROVE' | 'REJECT' | 'RETURN';
interface List extends Page<Line> { counts: Record<Status, number>; totals: { amount: string; approvedAmount: string }; groups: string[]; canEdit: boolean }

const STATUS: Record<Status, { label: string; tone: Tone; icon: typeof FilePen }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral', icon: FilePen },
  CONTROL: { label: 'Chờ kiểm soát', tone: 'warning', icon: ShieldCheck },
  APPROVAL: { label: 'Chờ duyệt', tone: 'violet', icon: Hourglass },
  APPROVED: { label: 'Đã duyệt', tone: 'success', icon: CircleCheck },
  REJECTED: { label: 'Bị từ chối', tone: 'danger', icon: XCircle },
};
const num = (v: string | null) => (v === null ? '—' : formatNumber(Number(v)));
// The fiscal year runs April to March, as the plan months of the Khối's app.
const planMonths = () => {
  const now = thisMonth();
  const fy = Number(now.slice(5, 7)) >= 4 ? Number(now.slice(0, 4)) : Number(now.slice(0, 4)) - 1;
  return Array.from({ length: 12 }, (_, i) => { const m = ((i + 3) % 12) + 1; return `${m >= 4 ? fy : fy + 1}-${String(m).padStart(2, '0')}`; });
};

/** FIN-03 «Kế hoạch thu tháng» and FIN-05 «Kế hoạch chi tháng»: lines by legal entity and group, controlled then approved. */
export function PlanMonthScreen({ direction }: { direction: 'IN' | 'OUT' }) {
  const word = direction === 'IN' ? 'thu' : 'chi';
  const router = useRouter();
  const params = useSearchParams();
  const asked = params.get('month');
  const [month, setMonth] = useState(asked && /^\d{4}-\d{2}$/.test(asked) ? asked : thisMonth());
  const [round, setRound] = useState(params.get('round') ?? '1');
  // Opened from an approval: only the lines sent in that batch, until the person clears it.
  const [approval, setApproval] = useState(params.get('approval') ?? '');
  const [status, setStatus] = useState<Status | ''>('');
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  const list = useList<Line, List>('/api/finance/plans', { id: 'month', dir: 'asc' }, { direction, month, round, status: status || undefined, entity: entity || undefined, approval: approval || undefined });
  const d = list.data;
  const [open, setOpen] = useState<Line | 'new' | null>(null);
  const [importing, setImporting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const reload = () => { setPicked(new Set()); list.reload(); };
  const ticked = (list.rows ?? []).filter((l) => picked.has(l.id));
  const report = (r: { done?: number; deleted?: number; failed: { reason: string }[] }, ok: string) => {
    if (r.done || r.deleted) toast.success(`${ok} ${r.done ?? r.deleted} dòng`);
    if (r.failed.length) toast.error(`${r.failed.length} dòng không xử lý được: ${r.failed[0]!.reason}`);
    reload();
  };
  // «Từ chối» and «Trả lại» need a reason the planner reads; the rest asks once.
  const act = async (action: Action, ok: string, question: string) => {
    let note: string | null | undefined;
    if (action === 'REJECT' || action === 'RETURN') {
      note = await prompt(question, { title: action === 'REJECT' ? 'Lý do từ chối' : 'Lý do trả lại', confirmLabel: action === 'REJECT' ? 'Từ chối' : 'Trả lại', danger: true });
      if (!note) return;
    } else if (!(await confirm(question))) return;
    await api<{ done: number; failed: { reason: string }[] }>('/api/finance/plans/workflow', { method: 'POST', body: { ids: [...picked], action, note } }).then((r) => report(r, ok), (e: Error) => toast.error(e.message));
  };
  const removeTicked = async () => {
    if (!(await confirm(`Xoá ${picked.size} dòng kế hoạch đã chọn?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    await api<{ deleted: number; failed: { reason: string }[] }>('/api/finance/plans/bulk-delete', { method: 'POST', body: { ids: [...picked] } }).then((r) => report(r, 'Đã xoá'), (e: Error) => toast.error(e.message));
  };
  const waiting = (s: Status) => ticked.some((l) => l.status === s && l.waitingOn?.mine);
  const bulk = picked.size > 0 && <div className="flex flex-wrap gap-2">
    {d?.canEdit && ticked.some((l) => l.status === 'DRAFT' || l.status === 'REJECTED') && <Button size="sm" variant="primary" onClick={() => act('SUBMIT', 'Đã trình', `Trình ${picked.size} dòng đã chọn?`)}><Send />Trình</Button>}
    {waiting('CONTROL') && <Button size="sm" variant="primary" onClick={() => act('CONTROL', 'Đã kiểm soát', `Kiểm soát đạt ${picked.size} dòng đã chọn?`)}><ShieldCheck />Kiểm soát đạt</Button>}
    {waiting('APPROVAL') && <Button size="sm" variant="primary" onClick={() => act('APPROVE', 'Đã phê duyệt', `Phê duyệt ${picked.size} dòng đã chọn?`)}><CheckCheck />Phê duyệt</Button>}
    {(waiting('CONTROL') || waiting('APPROVAL')) && <Button size="sm" onClick={() => act('RETURN', 'Đã trả lại', `Trả lại ${picked.size} dòng đã chọn về nháp để sửa. Lý do:`)}><Undo2 />Trả lại</Button>}
    {(waiting('CONTROL') || waiting('APPROVAL')) && <Button size="sm" variant="danger" onClick={() => act('REJECT', 'Đã từ chối', `Từ chối ${picked.size} dòng đã chọn. Lý do:`)}><Ban />Từ chối</Button>}
    <Button size="sm" variant="danger" onClick={removeTicked}><Trash2 />Xoá {picked.size} dòng</Button>
  </div>;
  const run = async (path: string, body: object, question: string, ok: string) => {
    // A plan sent back needs a reason the planner reads.
    if ('action' in body && body.action === 'RETURN') {
      const note = await prompt(question, { title: 'Lý do trả lại', confirmLabel: 'Trả lại', danger: true });
      if (!note) return;
      body = { ...body, note };
    } else if (!(await confirm(question))) return;
    try {
      const r = await api<{ lines?: number; done?: string[]; skipped?: { title: string; reason: string }[] }>(`/api/finance/plans/${path}`, { method: 'POST', body });
      toast.success(r.lines !== undefined ? `${ok} ${r.lines} dòng` : `${ok} ${r.done?.length ?? 0} kế hoạch`);
      if (r.skipped?.length) toast.error(`${r.skipped[0]!.title}: ${r.skipped[0]!.reason}`);
      list.reload();
    } catch (e) { toast.error((e as Error).message); }
  };
  const batch = { direction, month, round: Number(round) };
  const columns: Column<Line>[] = [
    { id: 'entity', header: 'Pháp nhân', value: (l) => l.entityName ?? l.entityCode ?? 'Chung của Khối' },
    { id: 'month', header: 'Tháng kế hoạch', kind: 'code', value: (l) => monthLabel(l.month) },
    { id: 'round', header: 'Lần KH', kind: 'number', value: (l) => String(l.round) },
    { id: 'group', header: 'Nhóm', value: (l) => l.category, footer: <b>Tổng cộng ({d?.total ?? 0} dòng)</b> },
    { id: 'dept', header: 'Phòng ban', optional: true, value: (l) => l.department || null },
    { id: 'party', header: 'Đối tượng', value: (l) => l.counterparty || null },
    { id: 'note', header: 'Nội dung', value: (l) => l.note || null },
    { id: 'amount', header: 'KH đề xuất', kind: 'number', value: (l) => num(l.amount), footer: <b>{num(d?.totals.amount ?? '0')}</b> },
    { id: 'approved', header: 'Số tiền phê duyệt', kind: 'number', value: (l) => num(l.approvedAmount ?? (l.status === 'APPROVED' ? l.amount : null)), footer: <b>{num(d?.totals.approvedAmount ?? '0')}</b> },
    { id: 'done', header: direction === 'IN' ? 'Đã thu' : 'Đã chi', kind: 'number', value: (l) => num(l.done) },
    { id: 'pct', header: '% HT', kind: 'number', value: (l) => (l.donePct === null ? null : `${l.donePct.toLocaleString('vi-VN')}%`) },
    direction === 'IN'
      ? { id: 'prob', header: 'Khả năng thu', kind: 'number', optional: true, value: (l) => (l.collectionProb === null ? null : `${l.collectionProb}%`) }
      : { id: 'priority', header: 'Ưu tiên', optional: true, value: (l) => l.priority || null },
    {
      id: 'status', header: 'Trạng thái', kind: 'status',
      cell: (l) => <span title={l.rejectReason || undefined}><Badge tone={STATUS[l.status].tone}>{l.waitingOn ? `Chờ ${l.waitingOn.label}` : l.status === 'DRAFT' && l.rejectReason ? 'Bị trả lại' : STATUS[l.status].label}</Badge>{l.rejectReason && (l.status === 'DRAFT' || l.status === 'REJECTED') && <span className="block text-xs text-muted">{l.rejectReason}</span>}</span>,
    },
    // «Tạo từ khoản kế hoạch»: an approved spending line opens a spend request filled in from it.
    ...(direction === 'OUT' ? [{ id: 'spend', header: '', kind: 'actions' as const, cell: (l: Line) => (l.status === 'APPROVED' ? <RowAction label="Lập đề xuất chi" icon={<Banknote />} onClick={() => router.push(`/de-nghi-chi?new=1&planLine=${l.id}`)} /> : null) }] : []),
  ];
  // The file holds every line of the month and round, not just the page on screen.
  const exportAll = async () => {
    const rows: Line[] = [];
    for (let page = 0; ; page++) {
      const p = new URLSearchParams({ direction, month, round: String(round), page: String(page), size: '100', ...(status && { status }) });
      const r = await api<{ items: Line[]; total: number }>(`/api/finance/plans?${p}`);
      rows.push(...r.items);
      if (!r.items.length || rows.length >= r.total) break;
    }
    downloadXlsx(`Ke-hoach-${word}-thang-${month}`, ['Pháp nhân', 'Phòng ban', 'Tháng kế hoạch', 'Lần KH', 'Nhóm', 'Đối tượng', 'Nội dung', 'Ngày dự kiến', 'KH đề xuất', 'Số tiền phê duyệt', direction === 'IN' ? 'Khả năng thu (%)' : 'Ưu tiên', 'Trạng thái', 'Lý do'], (rows ?? []).map((l) => [l.entityName ?? l.entityCode, l.department, monthLabel(l.month), l.round, l.category, l.counterparty, l.note, l.expectedOn && vnDate(l.expectedOn), Number(l.amount), l.approvedAmount === null ? null : Number(l.approvedAmount), direction === 'IN' ? l.collectionProb : l.priority, STATUS[l.status].label, l.rejectReason]));
  };
  const deletable = (l: Line) => l.status === 'DRAFT' || l.status === 'REJECTED' || ((l.status === 'CONTROL' || l.status === 'APPROVAL') && !!l.waitingOn?.mine);
  return (
    <>
      <PageHeader title={`Kế hoạch ${word} tháng`} actions={<div className="flex flex-wrap gap-2">
        {d?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Lập trực tiếp</Button>}
        {d?.canEdit && <Button size="sm" onClick={() => setImporting(true)}><FileInput />Tải Excel lên</Button>}
        <Button size="sm" disabled={!list.rows?.length} onClick={() => void exportAll()}><Download />Xuất Excel</Button>
        {d?.canEdit && <Button size="sm" onClick={() => run('submit', batch, `Trình kế hoạch ${word} tháng ${monthLabel(month)} lần ${round}?`, 'Đã trình')}><Send />Trình toàn bộ</Button>}
        <Button size="sm" onClick={() => run('decide', { ...batch, action: 'CONTROL' }, `Kiểm soát kế hoạch ${word} tháng ${monthLabel(month)} lần ${round}?`, 'Đã kiểm soát')}><ShieldCheck />Kiểm soát toàn bộ</Button>
        <Button size="sm" onClick={() => run('decide', { ...batch, action: 'APPROVE' }, `Phê duyệt kế hoạch ${word} tháng ${monthLabel(month)} lần ${round}?`, 'Đã phê duyệt')}><CheckCheck />Phê duyệt toàn bộ</Button>
        <Button size="sm" onClick={() => run('decide', { ...batch, action: 'RETURN' }, `Trả lại toàn bộ kế hoạch ${word} tháng ${monthLabel(month)} lần ${round} đang chờ bạn?`, 'Đã trả lại')}><Undo2 />Trả lại toàn bộ</Button>
      </div>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Field label="Ngữ cảnh lập KH" htmlFor="month"><div className="w-48"><Select id="month" value={month} options={planMonths().map((m) => ({ value: m, label: `Tháng ${monthLabel(m)}` }))} onChange={setMonth} /></div></Field>
        <Field label="Lần KH" htmlFor="round"><div className="w-32"><Select id="round" value={round} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `Lần ${n}` }))} onChange={setRound} /></div></Field>
        <Field label="Pháp nhân" htmlFor="entity-filter"><div className="w-64"><Select id="entity-filter" value={entity} options={[{ value: '', label: 'Mọi pháp nhân' }, ...entities]} onChange={setEntity} /></div></Field>
      </div>
      {approval && <div className="mb-4"><Button size="sm" variant="ghost" onClick={() => setApproval('')}><X />Đang xem đợt trình duyệt · Xem cả tháng</Button></div>}
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Lọc trạng thái chứng từ</p>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {(Object.keys(STATUS) as Status[]).map((s) => <StatCard key={s} label={STATUS[s].label} value={String(d?.counts[s] ?? '…')} icon={STATUS[s].icon} tone={STATUS[s].tone} active={status === s} onClick={() => setStatus(status === s ? '' : s)} />)}
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={withRowActions(columns, !!d?.canEdit, { onEdit: setOpen, editBlocked: (l) => (deletable(l) ? undefined : l.status === 'APPROVED' ? 'Dòng đã duyệt không sửa được; lập lần kế hoạch mới để điều chỉnh' : `Chỉ ${l.waitingOn?.label ?? 'người duyệt'} sửa được dòng đang chờ`), onDelete: (l) => api(`/api/finance/plans/${l.id}`, { method: 'DELETE' }), deleteBlocked: (l) => (deletable(l) ? undefined : l.status === 'APPROVED' ? 'Dòng đã duyệt không xoá được' : `Chỉ ${l.waitingOn?.label ?? 'người duyệt'} xoá được dòng đang chờ`), deleteQuestion: (l) => `Xoá dòng «${l.note || l.category}»?`, onDeleted: reload })}
        rows={list.rows} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm nhóm, đối tượng, nội dung…' }}
        rowKey={(l) => l.id} onRowClick={setOpen} selection={{ selected: picked, onChange: setPicked }} actions={bulk}
        emptyText={`Chưa có kế hoạch ${word} tháng nào. Dùng nút Lập trực tiếp ở trên để bắt đầu.`}
      />
      <Sheet open={importing} onOpenChange={setImporting}>
        {importing && <ExcelImportSheet title={`Tải kế hoạch ${word} tháng ${monthLabel(month)} lần ${round} từ Excel`} description="Mỗi dòng thành một dòng nháp; tháng theo cột Năm, Tháng của file, để trống thì theo tháng đang chọn." base="/api/finance/plans/import" params={{ direction, month, round }} onDone={() => { setImporting(false); list.reload(); }} />}
      </Sheet>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && d && <LineForm direction={direction} month={month} round={Number(round)} groups={d.groups} entities={entities} canEdit={d.canEdit} row={open === 'new' ? null : open} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function LineForm({ direction, month, round, groups, entities, canEdit, row, onDone }: { direction: 'IN' | 'OUT'; month: string; round: number; groups: string[]; entities: { value: string; label: string }[]; canEdit: boolean; row: Line | null; onDone: () => void }) {
  const mine = !!row?.waitingOn?.mine;
  // The controller may still correct a line at control; the approver only sets the approved amount.
  const decides = mine && (row?.status === 'CONTROL' || row?.status === 'APPROVAL');
  const project = useProject();
  const departments = useDepartmentOptions().map((o) => o.label);
  const payees = useData<{ payees: { name: string }[] }>('/api/finance/spends/options').data?.payees.map((p) => p.name);
  const locked = !!row && !((canEdit && (row.status === 'DRAFT' || row.status === 'REJECTED')) || (mine && row.status === 'CONTROL'));
  const [f, setF] = useState({
    entityCode: row?.entityCode ?? '', projectCode: row?.projectCode ?? '', category: row?.category ?? '', counterparty: row?.counterparty ?? '', note: row?.note ?? '', amount: row ? Number(row.amount) : null as number | null, expectedOn: row?.expectedOn ?? '',
    approvedAmount: row?.approvedAmount ? Number(row.approvedAmount) : null as number | null, department: row?.department ?? '', priority: row?.priority ?? '', collectionProb: row?.collectionProb ?? null as number | null,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = {
    entityCode: f.entityCode || null, projectCode: f.projectCode || null, category: f.category, counterparty: f.counterparty, note: f.note, amount: String(f.amount ?? 0), expectedOn: f.expectedOn || null,
    department: f.department, ...(direction === 'IN' ? { collectionProb: f.collectionProb } : { priority: f.priority }),
  };
  const approved = f.approvedAmount === null ? {} : { approvedAmount: String(f.approvedAmount) };
  return (
    <RecordSheet
      title={row ? `Dòng kế hoạch ${direction === 'IN' ? 'thu' : 'chi'} tháng ${monthLabel(row.month)}` : `Lập kế hoạch ${direction === 'IN' ? 'thu' : 'chi'} tháng ${monthLabel(month)} lần ${round}`}
      readOnly={locked && !decides}
      canSave={decides && locked ? f.approvedAmount !== null : !!f.category && !!f.amount}
      onSave={() => (!row ? api('/api/finance/plans', { method: 'POST', body: { ...body, direction, month, round } })
        : api(`/api/finance/plans/${row.id}`, { method: 'PATCH', body: locked ? approved : decides ? { ...body, ...approved } : body }))}
      onDelete={row && (!locked || decides) ? () => api(`/api/finance/plans/${row.id}`, { method: 'DELETE' }) : undefined}
      saved="Đã lưu" onDone={onDone}
    >
      {row?.rejectReason && (row.status === 'DRAFT' || row.status === 'REJECTED') && <p className="rounded-md border border-danger/40 bg-danger/5 p-3 text-sm text-danger">{row.status === 'DRAFT' ? 'Bị trả lại' : 'Bị từ chối'}: {row.rejectReason}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode} options={[{ value: '', label: 'Chung của Khối' }, ...entities]} onChange={(v) => set('entityCode', v)} /></Field>
        <Field label={direction === 'IN' ? 'Nhóm thu' : 'Nhóm chi'} htmlFor="group"><Select id="group" value={f.category || undefined} options={groups.map((g) => ({ value: g, label: g }))} onChange={(v) => set('category', v)} placeholder="Chọn nhóm" /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Dự án" htmlFor="project"><Select id="project" value={f.projectCode} options={[{ value: '', label: 'Không gắn dự án' }, ...project.options]} onChange={(v) => set('projectCode', v)} /></Field>
        <Field label="Phòng ban" htmlFor="dept">{locked ? <Input id="dept" disabled value={f.department} /> : <Select id="dept" value={f.department || undefined} options={departments.map((d) => ({ value: d, label: d }))} placeholder="Chọn phòng ban" onChange={(v) => set('department', v)} />}</Field>
      </div>
      <Field label="Đối tượng" htmlFor="party"><SuggestInput id="party" disabled={locked} value={f.counterparty} options={payees} placeholder="Chọn từ danh mục đối tác hoặc gõ tên" onChange={(v) => set('counterparty', v)} /></Field>
      <Field label="Nội dung" htmlFor="note"><Input id="note" disabled={locked} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="KH đề xuất" htmlFor="amount"><MoneyInput id="amount" disabled={locked} value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        <Field label="Ngày dự kiến" htmlFor="on"><DatePicker id="on" clearable disabled={locked} value={f.expectedOn} onChange={(v) => set('expectedOn', v)} /></Field>
        {direction === 'IN'
          ? <Field label="Khả năng thu (%)" htmlFor="prob"><Input id="prob" type="number" min={0} max={100} disabled={locked} value={f.collectionProb ?? ''} onChange={(e) => set('collectionProb', e.target.value === '' ? null : Math.min(100, Math.max(0, Math.round(Number(e.target.value)))))} /></Field>
          : <Field label="Ưu tiên" htmlFor="priority"><Select id="priority" value={f.priority || undefined} placeholder="Chọn mức ưu tiên" options={PRIORITY_OPTIONS} onChange={(v) => set('priority', v)} /></Field>}
      </div>
      {row && row.status !== 'DRAFT' && <Field label="Số tiền phê duyệt" htmlFor="approved"><MoneyInput id="approved" disabled={!decides} value={f.approvedAmount} onChange={(v) => set('approvedAmount', v)} /></Field>}
      {row && <p className="text-sm text-muted">Số tiền đề xuất: {formatMoney(row.amount)} · {STATUS[row.status].label}</p>}
    </RecordSheet>
  );
}
