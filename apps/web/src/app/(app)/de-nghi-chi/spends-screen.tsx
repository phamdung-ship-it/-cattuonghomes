'use client';

import { api, Badge, Button, buttonVariants, cn, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, FilePicker, formatMoney, formatNumber, Input, MoneyInput, PageHeader, RecordSheet, RowAction, Select, Sheet, StatCard, SuggestInput, Tabs, Textarea, toast, useList, type Column, type Option, type Tone } from '@home/ui';
import { Ban, Banknote, CheckCheck, Download, FileDown, FilePen, Hourglass, Plus, Send, ShieldCheck, Trash2, Undo2, Upload, type LucideIcon } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Fragment, useEffect, useState } from 'react';
import { kindOptions, monthLabel, monthOptions, pct, PRIORITY_OPTIONS, SPEND_KIND, SPEND_STATUS, submitSpend, type SpendKind, type SpendStatus } from '@/lib/finance';
import { PendingFiles, uploadPending } from '@/components/attachments';
import { useEntities } from '@/lib/loans';
import { useProject, vnDate } from '@/lib/schedule';
import { PayManyDialog } from '@/components/pay-form';

export interface Spend {
  id: string; code: string; kind: SpendKind; projectCode: string | null; payee: string; purpose: string; amount: string; paidAmount: string;
  dueOn: string; status: SpendStatus; createdBy: string; overBudget: boolean; settleBy: string | null; settleLate: boolean; settled: boolean; slaDue: string | null; slaLate: boolean; mine: boolean; bankAccount: string; budgetLine: string;
  approvalRequestId?: string | null; entity?: string | null; entityCode?: string | null; waiting?: { label: string; canDecide: boolean } | null;
  category?: string | null; approvedAmount?: string | null; returnReason?: string | null; priority?: string; invoiceNo?: string;
}

const PRIORITY: Option[] = [{ value: '', label: 'Không đặt' }, ...PRIORITY_OPTIONS];

type View = 'mine' | 'all';
type Chip = 'draft' | 'control' | 'approval' | 'payable' | 'rejected';
interface List { items: Spend[]; total: number; canPay: boolean; chips: Record<Chip, { count: number; amount: string }>; totals: { amount: string; paid: string } }

/** The status cards of the old «Đề xuất chi» screen: one click filters the list, a second click clears it. */
const CHIPS: { key: Chip; label: string; tone: Tone; icon: LucideIcon }[] = [
  { key: 'draft', label: 'Nháp', tone: 'neutral', icon: FilePen },
  { key: 'control', label: 'Chờ kiểm soát', tone: 'warning', icon: ShieldCheck },
  { key: 'approval', label: 'Chờ duyệt', tone: 'violet', icon: Hourglass },
  { key: 'payable', label: 'Đã duyệt', tone: 'success', icon: CheckCheck },
  { key: 'rejected', label: 'Bị từ chối', tone: 'danger', icon: Ban },
];

const COLUMNS: Column<Spend>[] = [
  // The Khối's «Đề xuất chi» columns, one line each: the legal entity by its short code, kind and project on the content's hover.
  { id: 'entity', header: 'Pháp nhân', kind: 'code', cell: (s) => s.entityCode ?? 'Khối', value: (s) => s.entity ?? 'Chung của Khối' },
  { id: 'code', header: 'Mã phiếu', kind: 'code', sortable: true, cell: (s) => <b className="text-navy">{s.code}</b> },
  { id: 'purpose', header: 'Nội dung', cell: (s) => <span title={[s.purpose, SPEND_KIND[s.kind], s.projectCode].filter(Boolean).join(' · ')}>{s.purpose}</span>, value: (s) => s.purpose },
  { id: 'category', header: 'Nhóm chi', hidden: true, value: (s) => s.category ?? null },
  { id: 'payee', header: 'Đối tượng', value: (s) => s.payee },
  { id: 'dueOn', header: 'Tháng', kind: 'date', sortable: true, cell: (s) => <span title={`Cần chi ${vnDate(s.dueOn)}`}>{monthLabel(s.dueOn.slice(0, 7))}</span>, value: (s) => vnDate(s.dueOn) },
  { id: 'amount', header: 'Đề xuất', kind: 'number', sortable: true, value: (s) => formatNumber(Number(s.amount)) },
  { id: 'approved', header: 'Phê duyệt', kind: 'number', value: (s) => (['APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'].includes(s.status) ? formatNumber(Number(s.approvedAmount ?? s.amount)) : null) },
  { id: 'paid', header: 'Đã chi', kind: 'number', cell: (s) => (Number(s.paidAmount) ? <span className="text-success">{formatNumber(Number(s.paidAmount))}</span> : null) },
  { id: 'status', header: 'Trạng thái', kind: 'status', cell: (s) => (s.waiting
    ? <span title={s.slaDue ? `Hạn xử lý ${vnDate(s.slaDue)}` : undefined}><Badge tone={s.slaLate ? 'danger' : SPEND_STATUS[s.status].tone}>Chờ {s.waiting.label} duyệt</Badge></span>
    : s.status === 'DRAFT' && s.returnReason ? <Badge tone="warning">Bị trả lại</Badge> : <Badge tone={SPEND_STATUS[s.status].tone}>{SPEND_STATUS[s.status].label}</Badge>) },
  { id: 'flag', header: 'Lưu ý', optional: true, kind: 'status', cell: (s) => (s.slaLate ? <Badge tone="danger">Quá hạn xử lý</Badge> : s.overBudget ? <Badge tone="warning">Ngoài ngân sách</Badge> : s.settleLate ? <Badge tone="danger">Quá hạn hoàn ứng</Badge> : s.settled ? <Badge tone="success">Đã hoàn ứng</Badge> : null) },
  { id: 'by', header: 'Người lập', value: (s) => s.createdBy },
];

/** FI-02, laid out like the old «Đề xuất chi»: status cards, month and project filters, totals under the list. */
export function SpendsScreen({ canSeeAll, canContract }: { canSeeAll: boolean; canContract: boolean }) {
  const router = useRouter();
  const project = useProject();
  const [view, setView] = useState<View>(canSeeAll ? 'all' : 'mine');
  const [chip, setChip] = useState<Chip | null>(null);
  const [month, setMonth] = useState('');
  const [proj, setProj] = useState('');
  const [entity, setEntity] = useState('');
  const entities = useEntities();
  // «Lập đề nghị chi» (home page, a monthly plan line) lands here with ?new=1. Read through the router, not window at
  // first render: that ran on the server as «no» and the form stayed shut.
  const params = useSearchParams();
  const [creating, setCreating] = useState(false);
  useEffect(() => { if (params.has('new')) setCreating(true); }, [params]);
  const [importing, setImporting] = useState(false);
  const fixed = { mine: view === 'mine' ? 'true' : undefined, chip: chip ?? undefined, month: month || undefined, project: proj || undefined, entity: entity || undefined };
  const list = useList<Spend, List>('/api/finance/spends', { id: 'createdAt', dir: 'desc' }, fixed);
  const d = list.data;
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState<Spend[] | null>(null);
  const reload = () => { setPicked(new Set()); list.reload(); };
  const chosen = (list.rows ?? []).filter((s) => picked.has(s.id));
  const payable = d?.canPay ? chosen.filter((s) => s.status === 'APPROVED' || s.status === 'EXPORTED' || s.status === 'PAID_PART') : [];
  // The bulk buttons act on the ticked rows, or on every row of the page when none is ticked, as theirs do.
  async function bulk(action: 'SUBMIT' | 'CONTROL' | 'APPROVE', label: string) {
    const scope = chosen.length ? chosen : list.rows ?? [];
    const ids = scope.filter((s) => (action === 'SUBMIT' ? s.mine && s.status === 'DRAFT' : s.waiting?.canDecide)).map((s) => s.id);
    if (!ids.length) { toast.error(action === 'SUBMIT' ? 'Không có phiếu nháp nào của bạn để trình.' : 'Không có phiếu nào đang chờ bạn.'); return; }
    if (!(await confirm(`${label} ${ids.length} phiếu?`))) return;
    const r = await api<{ done: string[]; skipped: { code: string; reason: string }[] }>('/api/finance/spends/bulk', { method: 'POST', body: { action, ids } }).catch((e: Error) => { toast.error(e.message); return null; });
    if (!r) return;
    if (r.done.length) toast.success(`${label}: ${r.done.length} phiếu`);
    if (r.skipped.length) toast.error(`${r.skipped.length} phiếu chưa xong. ${r.skipped[0]!.code}: ${r.skipped[0]!.reason}`);
    reload();
  }
  const deletable = (s: Spend) => !Number(s.paidAmount) && (((s.mine || d?.canPay) && ['DRAFT', 'REJECTED', 'CANCELLED'].includes(s.status)) || !!s.waiting?.canDecide);
  // The server decides who may delete what (author, the person holding the step, fin.pay); every refusal is listed.
  async function removePicked() {
    const ids = chosen.map((s) => s.id);
    const sure = chosen.filter(deletable).length;
    const ask = sure === ids.length ? `Xoá ${ids.length} đề xuất?` : `Xoá ${ids.length} đề xuất đã chọn? ${ids.length - sure} phiếu có thể không xoá được (đã có lần chi hoặc không phải bước của bạn); phiếu nào không xoá được sẽ báo lý do.`;
    if (!(await confirm(ask, { danger: true, confirmLabel: 'Xoá' }))) return;
    const r = await api<{ done: string[]; skipped: { code: string; reason: string }[] }>('/api/finance/spends/bulk-delete', { method: 'POST', body: { ids } }).catch((e: Error) => { toast.error(e.message); return null; });
    if (!r) return;
    if (r.done.length) toast.success(`Đã xoá ${r.done.length} phiếu`);
    if (r.skipped.length) toast.error(`${r.skipped.length} phiếu không xoá được`, { description: r.skipped.map((x) => `${x.code}: ${x.reason}`).join('\n') });
    reload();
  }
  const act = (s: Spend, path: string, ok: string) => (path === 'submit' ? submitSpend(s.id) : api(`/api/finance/spends/${s.id}/${path}`, { method: 'POST', body: {} })).then((sent) => { if (sent === false) return; toast.success(ok); reload(); }, (e: Error) => {
    // Past the budget the request needs a reason, which its own page asks for.
    if (path === 'submit' && /ngoài ngân sách/.test(e.message)) router.push(`/de-nghi-chi/${s.id}`);
    else toast.error(e.message);
  });

  async function exportAll() {
    const params = new URLSearchParams({ size: '100' });
    for (const [k, v] of Object.entries(fixed)) if (v) params.set(k, v);
    if (list.search.value) params.set('q', list.search.value);
    const kinds = list.filter('kind').value;
    if (kinds.length) params.set('kind', kinds.join(','));
    const rows: Spend[] = [];
    for (let page = 0; ; page++) {
      params.set('page', String(page));
      const r = await api<List>(`/api/finance/spends?${params}`);
      rows.push(...r.items);
      if (rows.length >= r.total || !r.items.length) break;
    }
    // The first nine columns are the import sheet's, so drafts can be fixed in Excel and loaded back.
    await downloadXlsx('De-nghi-chi', ['Mã phiếu', 'Loại', 'Dự án', 'Dòng ngân sách', 'Người nhận', 'Tài khoản nhận', 'Nội dung', 'Số tiền', 'Ngày cần chi', 'Đã chi', 'Trạng thái', 'Người lập'],
      rows.map((s) => [s.code, SPEND_KIND[s.kind], s.projectCode ?? 'Chung', s.budgetLine, s.payee, s.bankAccount, s.purpose, s.amount, vnDate(s.dueOn), s.paidAmount, SPEND_STATUS[s.status].label, s.createdBy]));
  }

  const rowActions: Column<Spend> = {
    id: 'act', header: '', kind: 'actions', cell: (s) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {s.waiting?.canDecide && s.approvalRequestId && <RowAction label="Duyệt" icon={<CheckCheck />} onClick={() => router.push(`/phe-duyet/${s.approvalRequestId}`)} />}
        {s.mine && s.status === 'DRAFT' && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => act(s, 'submit', `Đã trình ${s.code}`)} />}
        {s.mine && (s.status === 'DRAFT' || s.status === 'IN_APPROVAL') && <RowAction label="Rút đề nghị" icon={<Undo2 />} onClick={async () => { if (await confirm(`Rút đề nghị ${s.code}?`)) await act(s, 'cancel', `Đã rút ${s.code}`); }} />}
        {deletable(s) && <RowAction label="Xoá" danger icon={<Trash2 />} onClick={async () => { if (await confirm(`Xoá đề xuất ${s.code}?`, { danger: true, confirmLabel: 'Xoá' })) await api(`/api/finance/spends/${s.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, (e: Error) => toast.error(e.message)); }} />}
        {d?.canPay && (s.status === 'APPROVED' || s.status === 'EXPORTED' || s.status === 'PAID_PART') && <RowAction label="Ghi đã chi" icon={<Banknote />} onClick={() => setPaying([s])} />}
      </span>
    ),
  };
  const columns = [...COLUMNS.filter((c) => !(view === 'mine' && c.id === 'by')), rowActions].map((c) => (c.id === 'purpose' ? { ...c, footer: <b>Tổng cộng ({d?.total ?? 0} phiếu)</b> } : c.id === 'amount' ? { ...c, footer: <b>{formatNumber(Number(d?.totals.amount ?? 0))}</b> } : c.id === 'paid' ? { ...c, footer: <b className="text-success">{formatNumber(Number(d?.totals.paid ?? 0))}</b> } : c));
  return (
    <>
      <PageHeader
        title="Đề xuất chi"
        actions={<div className="flex flex-wrap gap-2">
          <a href="/api/finance/spends/template.xlsx" className={buttonVariants({ size: 'sm' })}><FileDown />Tải mẫu</a>
          <Button size="sm" onClick={() => setImporting(true)}><Upload />Tải Excel lên</Button>
          <Button size="sm" onClick={() => exportAll().catch((e: Error) => toast.error(e.message))}><Download />Excel</Button>
          <Button variant="primary" size="sm" onClick={() => setCreating(true)}><Plus />Tạo đề xuất</Button>
          <Button size="sm" onClick={() => bulk('SUBMIT', 'Trình')}><Send />Trình toàn bộ</Button>
          <Button size="sm" onClick={() => bulk('CONTROL', 'Kiểm soát')}><ShieldCheck />Kiểm soát toàn bộ</Button>
          <Button size="sm" onClick={() => bulk('APPROVE', 'Phê duyệt')}><CheckCheck />Phê duyệt toàn bộ</Button>
        </div>}
      />
      {canSeeAll && <Tabs className="mb-4" tabs={[{ value: 'all', label: 'Tất cả' }, { value: 'mine', label: 'Của tôi' }]} value={view} onChange={setView} />}
      <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">Lọc trạng thái chứng từ</p>
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {CHIPS.map((c) => <StatCard key={c.key} label={c.label} value={String(d?.chips[c.key].count ?? '…')} hint={d ? formatMoney(d.chips[c.key].amount) : undefined} icon={c.icon} tone={c.tone} active={chip === c.key} onClick={() => setChip(chip === c.key ? null : c.key)} />)}
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={list.rows}
        rowKey={(s) => s.id}
        loading={list.loading}
        onRowClick={(s) => router.push(`/de-nghi-chi/${s.id}`)}
        selection={{ selected: picked, onChange: setPicked }}
        search={{ ...list.search, placeholder: 'Tìm mã, nội dung, người nhận…' }}
        filters={[{ id: 'kind', label: 'Loại', options: kindOptions(true), ...list.filter('kind') }]}
        actions={<div className="flex flex-wrap gap-2">
          {payable.length > 0 && <Button size="sm" variant="primary" onClick={() => setPaying(payable)}><Banknote />Ghi đã chi {payable.length} phiếu</Button>}
          {chosen.length > 0 && <Button size="sm" variant="danger" onClick={() => void removePicked()}><Trash2 />Xoá {chosen.length} phiếu</Button>}
          <div className="w-44"><Select value={month} options={[{ value: '', label: 'Mọi tháng' }, ...monthOptions()]} onChange={setMonth} placeholder="Tháng cần chi" /></div>
          <div className="w-56"><Select value={proj} options={[{ value: '', label: 'Mọi dự án' }, { value: '-', label: 'Chi phí chung của Khối' }, ...project.options]} onChange={setProj} placeholder="Dự án" /></div>
          <div className="w-56"><Select value={entity} options={[{ value: '', label: 'Mọi pháp nhân' }, { value: '-', label: 'Chung của Khối' }, ...entities]} onChange={setEntity} placeholder="Pháp nhân" /></div>
        </div>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có đề nghị chi"
      />
      <Dialog open={!!paying} onOpenChange={(v) => !v && setPaying(null)}>
        {paying && <PayManyDialog rows={paying} onDone={() => { setPaying(null); reload(); }} />}
      </Dialog>
      <Dialog open={importing} onOpenChange={setImporting}>
        {importing && <ImportDialog onDone={() => { setImporting(false); reload(); }} />}
      </Dialog>
      <Sheet open={creating} onOpenChange={setCreating}>
        {creating && <SpendForm canContract={canContract} onDone={(id) => { setCreating(false); if (id) router.push(`/de-nghi-chi/${id}`); else list.reload(); }} />}
      </Sheet>
    </>
  );
}

interface Check { name: string; amount: string; used: string; left: string; request: string; after: string; ratio: number | null; state: 'ok' | 'warn' | 'over' }
const CHECK: Record<Check['state'], { text: string; className: string }> = {
  ok: { text: 'Trong ngân sách', className: 'border-success/40 bg-success/10' },
  warn: { text: 'Dùng tới 80% ngân sách', className: 'border-warning/40 bg-warning/10' },
  over: { text: 'Vượt ngân sách còn lại: khi trình phải ghi lý do và duyệt ngoài ngân sách', className: 'border-danger/40 bg-danger/10' },
};

/** The budget panel of the old form: the line before this request, the request, and what is left after it. */
export function BudgetPanel({ line, amount, except }: { line: string; amount: string; except?: string }) {
  const [c, setC] = useState<Check>();
  useEffect(() => {
    const t = setTimeout(() => void api<Check>(`/api/finance/spends/budget-check?line=${line}&amount=${amount || 0}${except ? `&except=${except}` : ''}`).then(setC, () => setC(undefined)), 300);
    return () => clearTimeout(t);
  }, [line, amount, except]);
  if (!c) return null;
  const rows: [string, string][] = [['Ngân sách', c.amount], ['Đã dùng (cam kết, đã chi)', c.used], ['Còn lại trước phiếu', c.left], ['Giá trị phiếu này', c.request], ['Còn lại sau phiếu', c.after]];
  return (
    <div className={cn('rounded-md border p-3 text-sm', CHECK[c.state].className)}>
      <p className="mb-2 font-semibold">{CHECK[c.state].text}</p>
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
        {rows.map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k}</dt><dd className={cn('text-right', Number(v) < 0 && 'text-danger')}>{formatMoney(v)}</dd></Fragment>)}
        <dt className="text-muted">Tỷ lệ sau phiếu</dt><dd className="text-right">{pct(c.ratio ?? NaN)}</dd>
      </dl>
    </div>
  );
}

/** What the chosen plan line allows, as HTQT shows it: past what is left the request cannot be saved. */
function PlanRoom({ line, amount }: { line: PlanLine; amount: number }) {
  const after = Number(line.left) - amount;
  const rows: [string, number][] = [['Kế hoạch', Number(line.total)], ['Đã đề xuất (cả phiếu nháp)', Number(line.used)], ['Còn lại', Number(line.left)], ['Phiếu này', amount], ['Còn lại sau phiếu', after]];
  return (
    <div className={cn('rounded-md border p-3 text-sm', after < 0 ? 'border-danger/40 bg-danger/10' : 'border-border bg-surface-2')}>
      {after < 0 && <p className="mb-2 font-semibold">Vượt khoản kế hoạch: không lưu được, hãy giảm số tiền hoặc điều chỉnh kế hoạch.</p>}
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 tabular-nums">
        {rows.map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k}</dt><dd className={cn('text-right', v < 0 && 'text-danger')}>{formatMoney(v)}</dd></Fragment>)}
      </dl>
    </div>
  );
}

interface PlanLine { id: string; month: string; category: string; counterparty: string; note: string; projectCode: string | null; entityCode: string | null; expectedOn: string | null; total: string; used: string; left: string }
interface Options {
  projectEntity?: string | null;
  planLines: PlanLine[];
  lines: { id: string; label: string; scope: 'PROJECT' | 'OPERATING' }[];
  contracts: { id: string; label: string; contractor: string }[];
  claims: { id: string; contractId: string; label: string; amount: string; payee: string }[];
  advances: { id: string; label: string; amount: string }[];
  payees: { name: string; account: string }[];
  groups?: string[];
}

export function SpendForm({ canContract, row, onDone }: { canContract: boolean; row?: Spend & { planLineId: string | null; budgetLineId: string | null; bankAccount: string; contractId: string | null; paymentClaimId: string | null; advanceId: string | null }; onDone: (id?: string) => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const project = useProject();
  const entities = useEntities();
  // Other screens open a new request half filled in through the address, e.g. a trip's advance from «Chấm công».
  const [q] = useState(() => (row || typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search)));
  const asked = q.get('kind') as SpendKind | null;
  const [f, setF] = useState({
    kind: (row?.kind ?? (asked && asked in SPEND_KIND && asked !== 'CONTRACT_PAYMENT' ? asked : 'EXPENSE')) as SpendKind, projectCode: row?.projectCode ?? project.code ?? '', entityCode: row?.entityCode ?? '', planLineId: row?.planLineId ?? q.get('planLine') ?? '', budgetLineId: row?.budgetLineId ?? '', contractId: row?.contractId ?? '', paymentClaimId: row?.paymentClaimId ?? '',
    category: row?.category ?? '', priority: row?.priority ?? '', invoiceNo: row?.invoiceNo ?? '',
    advanceId: row?.advanceId ?? '', payee: row?.payee ?? q.get('payee') ?? '', bankAccount: row?.bankAccount ?? '', purpose: row?.purpose ?? q.get('purpose') ?? '', amount: row ? Number(row.amount) : null as number | null, dueOn: row?.dueOn ?? q.get('dueOn') ?? '',
  });
  const [opts, setOpts] = useState<Options>({ planLines: [], lines: [], contracts: [], claims: [], advances: [], payees: [] });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  useEffect(() => { void api<Options>(`/api/finance/spends/options${f.projectCode ? `?project=${f.projectCode}` : ''}`).then(setOpts); }, [f.projectCode]);
  // Opened from «Kế hoạch chi tháng»: the request starts from the plan line.
  const fromPlan = (l: PlanLine) => setF((x) => ({ ...x, planLineId: l.id, entityCode: l.entityCode ?? x.entityCode, projectCode: l.projectCode ?? x.projectCode, payee: x.payee || l.counterparty, purpose: x.purpose || l.note || l.category, amount: x.amount ?? Number(l.left), dueOn: x.dueOn || l.expectedOn || '' }));
  const planLine = opts.planLines.find((l) => l.id === f.planLineId);
  useEffect(() => { if (planLine && !row) fromPlan(planLine); }, [planLine?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const contract = f.kind === 'CONTRACT_PAYMENT';
  const claim = opts.claims.find((c) => c.id === f.paymentClaimId);
  const toOptions = (xs: { id: string; label: string }[]): Option[] => xs.map((x) => ({ value: x.id, label: x.label }));
  const body = {
    ...(row ? {} : { kind: f.kind, contractId: f.contractId || undefined, paymentClaimId: f.paymentClaimId || undefined, advanceId: f.advanceId || undefined }),
    projectCode: f.projectCode || null, entityCode: f.entityCode || null, planLineId: f.planLineId || null, budgetLineId: f.budgetLineId || null, payee: f.payee || (contract ? '—' : undefined), bankAccount: f.bankAccount, purpose: f.purpose,
    amount: claim ? claim.amount : f.amount === null ? undefined : String(f.amount), dueOn: f.dueOn,
    category: planLine ? undefined : f.category || undefined, priority: f.priority, invoiceNo: f.invoiceNo,
  };
  // The plan line or the project's investor decides the legal entity; a Khối-wide cost has it picked.
  const fixedEntity = planLine?.entityCode || (f.projectCode ? opts.projectEntity : null) || null;
  const entityCode = fixedEntity ?? f.entityCode;
  const ready = (!!entityCode || f.kind === 'SETTLEMENT' || f.kind === 'CONTRACT_PAYMENT') && !!f.purpose.trim() && !!f.dueOn && (contract ? !!(f.contractId || f.paymentClaimId) && (!!claim || !!f.amount) : (!!f.payee.trim() || f.kind === 'SETTLEMENT') && !!f.amount) && (f.kind !== 'SETTLEMENT' || !!f.advanceId);
  return (
    <RecordSheet
      title={row ? `Sửa ${row.code}` : 'Tạo đề xuất chi'}
      canSave={ready}
      onSave={async () => {
        const saved = await (row ? api<{ id: string }>(`/api/finance/spends/${row.id}`, { method: 'PATCH', body }) : api<{ id: string }>('/api/finance/spends', { method: 'POST', body }));
        if (!row) await uploadPending('spend', saved.id, files);
        onDone(row ? undefined : saved.id);
      }}
      saved={row ? 'Đã lưu' : 'Đã lập đề nghị nháp; đính kèm chứng từ rồi trình duyệt'}
      onDone={() => undefined}
    >
      {!row && <Field label="Loại" htmlFor="kind"><Select id="kind" value={f.kind} options={kindOptions(canContract)} onChange={(v) => setF((x) => ({ ...x, kind: v as SpendKind, contractId: '', paymentClaimId: '', advanceId: '' }))} /></Field>}
      {f.kind !== 'SETTLEMENT' && <Field label="Khoản kế hoạch chi tháng" htmlFor="planLine"><Select id="planLine" value={f.planLineId} placeholder="Chọn khoản kế hoạch đã duyệt"
        options={[{ value: '', label: 'Không theo khoản kế hoạch' }, ...opts.planLines.map((l) => ({ value: l.id, label: `Tháng ${monthLabel(l.month)} · ${l.entityCode ?? 'Chung'} · ${l.category}${l.note ? ` · ${l.note}` : ''} · còn ${formatMoney(l.left)}` }))]}
        onChange={(v) => { const l = opts.planLines.find((x) => x.id === v); if (l) fromPlan(l); else set('planLineId', ''); }} /></Field>}
      {planLine && <PlanRoom line={planLine} amount={f.amount ?? 0} />}
      {f.kind !== 'SETTLEMENT' && f.kind !== 'CONTRACT_PAYMENT' && (planLine
        ? <Field label="Nhóm chi" htmlFor="cat"><Input id="cat" disabled value={planLine.category} /></Field>
        : <Field label="Nhóm chi" htmlFor="cat"><Select id="cat" value={f.category || undefined} placeholder="Chọn nhóm chi" options={(opts.groups ?? []).map((g) => ({ value: g, label: g }))} onChange={(v) => set('category', v)} /></Field>)}
      {f.kind !== 'SETTLEMENT' && <Field label="Dự án" htmlFor="project"><Select id="project" value={f.projectCode} options={[{ value: '', label: 'Chi phí chung của Khối' }, ...project.options]} onChange={(v) => setF((x) => ({ ...x, projectCode: v, budgetLineId: '', contractId: '', paymentClaimId: '' }))} /></Field>}
      {f.kind !== 'SETTLEMENT' && <Field label="Pháp nhân" htmlFor="entity">{fixedEntity
        ? <Input id="entity" disabled value={entities.find((e) => e.value === fixedEntity)?.label ?? fixedEntity} />
        : <Select id="entity" value={f.entityCode || undefined} placeholder="Chọn pháp nhân" options={entities} onChange={(v) => set('entityCode', v)} />}</Field>}
      {contract && !row && (
        <>
          <Field label="Hồ sơ thanh toán đã duyệt" htmlFor="claim"><Select id="claim" value={f.paymentClaimId || undefined} options={toOptions(opts.claims)} onChange={(v) => set('paymentClaimId', v)} placeholder={opts.claims.length ? 'Chọn đợt thanh toán' : 'Không có đợt nào chờ lập lệnh chi'} /></Field>
          {!f.paymentClaimId && <Field label="Hoặc hợp đồng" htmlFor="contract"><Select id="contract" value={f.contractId || undefined} options={toOptions(opts.contracts)} onChange={(v) => set('contractId', v)} placeholder="Chọn hợp đồng" /></Field>}
        </>
      )}
      {f.kind === 'SETTLEMENT' && !row && <Field label="Khoản tạm ứng cần hoàn ứng" htmlFor="advance"><Select id="advance" value={f.advanceId || undefined} options={toOptions(opts.advances)} onChange={(v) => set('advanceId', v)} placeholder={opts.advances.length ? 'Chọn khoản tạm ứng' : 'Bạn không có khoản tạm ứng nào'} /></Field>}
      {(f.kind === 'EXPENSE' || f.kind === 'ADVANCE') && <Field label="Dòng ngân sách" htmlFor="line"><Select id="line" value={f.budgetLineId || undefined} options={toOptions(opts.lines)} onChange={(v) => set('budgetLineId', v)} placeholder="Chọn dòng ngân sách đã duyệt" /></Field>}
      {f.budgetLineId && (f.kind === 'EXPENSE' || f.kind === 'ADVANCE') && <BudgetPanel line={f.budgetLineId} amount={f.amount === null ? '' : String(f.amount)} except={row?.id} />}
      {!contract && <Field label="Người nhận" htmlFor="payee"><SuggestInput id="payee" value={f.payee} options={opts.payees?.map((p) => p.name)} placeholder="Gõ tên đối tác hoặc người nhận"
        onChange={(v) => { const known = opts.payees?.find((p) => p.name === v); setF((x) => ({ ...x, payee: v, bankAccount: known?.account && !x.bankAccount ? known.account : x.bankAccount })); }} /></Field>}
      <Field label="Tài khoản nhận" htmlFor="bank"><SuggestInput id="bank" value={f.bankAccount} options={[...new Set(opts.payees?.filter((p) => p.name === f.payee && p.account).map((p) => p.account))]} onChange={(v) => set('bankAccount', v)} placeholder="Số tài khoản · ngân hàng · chi nhánh" /></Field>
      <Field label="Nội dung" htmlFor="purpose"><Textarea id="purpose" rows={2} value={f.purpose} onChange={(e) => set('purpose', e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Số tiền" htmlFor="amount">{claim ? <Input id="amount" disabled value={formatMoney(claim.amount)} /> : <MoneyInput id="amount" value={f.amount} onChange={(v) => set('amount', v)} />}</Field>
        <Field label={f.kind === 'ADVANCE' ? 'Ngày xong việc' : 'Ngày cần chi'} htmlFor="due"><DatePicker id="due" value={f.dueOn} onChange={(v) => set('dueOn', v)} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ưu tiên" htmlFor="prio"><Select id="prio" value={f.priority} options={PRIORITY} onChange={(v) => set('priority', v)} /></Field>
        <Field label="Số hóa đơn" htmlFor="inv"><Input id="inv" value={f.invoiceNo} onChange={(e) => set('invoiceNo', e.target.value)} /></Field>
      </div>
      {!row && <Field label="Tệp đính kèm" htmlFor="files"><PendingFiles id="files" files={files} onChange={setFiles} /></Field>}
    </RecordSheet>
  );
}


/** Loads the sheet; nothing is written while a row is wrong, and the rows to fix are listed by their line number. */
function ImportDialog({ onDone }: { onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<{ row: number; message: string }[]>([]);
  async function send() {
    const form = new FormData();
    form.set('file', file!);
    try {
      const r = await api<{ created: number; updated: number; errors: { row: number; message: string }[] }>('/api/finance/spends/import', { method: 'POST', body: form });
      if (r.errors.length) return setErrors(r.errors);
      toast.success(`Đã tạo ${r.created} phiếu nháp${r.updated ? `, sửa ${r.updated} phiếu` : ''}`);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  return (
    <DialogContent title="Nhập đề nghị chi từ Excel" description="Mỗi dòng thành một phiếu nháp; dòng có mã phiếu thì sửa phiếu nháp đó" footer={<Button variant="primary" disabled={!file} onClick={send}><Upload />Nhập</Button>}>
      <FilePicker accept=".xlsx" file={file} onChange={(f) => { setFile(f); setErrors([]); }} />
      {errors.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-base text-danger">Chưa nhập dòng nào: sửa {errors.length} dòng sau rồi nhập lại.</p>
          <ul className="max-h-60 overflow-y-auto text-base">{errors.map((e) => <li key={e.row} className="border-b border-border py-1.5"><b>Dòng {e.row}:</b> {e.message}</li>)}</ul>
        </div>
      )}
    </DialogContent>
  );
}
