'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, formatMoney, Input, MoneyInput, PageHeader, RowAction, RowActions, Select, Skeleton, StatCard, Tabs, Textarea, toast, useData, useList, type Column, type Page, type Tone } from '@home/ui';
import { AlertTriangle, Banknote, FileSignature, Gavel, HandCoins, Home, Pause, PenLine, PhoneCall, Plus, Printer, Undo2, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { KhoiProject, printText, today, useSaleProject } from '@/lib/sales';

interface Can { call: boolean; letter: boolean; ban: boolean; confirm: boolean; finance: boolean }
interface Debt {
  key: string; kind: 'SALE' | 'RENT'; id: string; ref: string; debtor: string; phone: string; units: string; due: string; nextDue: string | null; nextAmount: string; late: number; band: string; stage: string;
  ownerName: string; doNotContact: boolean; noticeId: string; calls: number; lastCall?: { at: string; reason: string; promisedOn: string | null }; letter?: { id: string; status: string }; proposal?: { id: string; status: string; measure: string };
}
type DebtPage = Page<Debt> & { totals: { due: string; sale: string; rent: string; late30: string } };
interface Action { id: string; code: string; kind: string; debtor: string; daysLate: number; amount: string; reason: string; promisedOn: string | null; measureLabel: string | null; status: string; approvalRequestId: string | null; by: string; signedBy: string | null; createdAt: string; createdById: string }
interface Week { week: string; sale: string; rent: string; promised: string; total: string }
interface Rec { id: string; month: string; value: string; collected: string; owed: string; bookCollected: string | null; difference: string | null; note: string; count: number; preparedBy: string; financeBy: string | null; financeAt: string | null }
interface BankLine { id: string; on: string; amount: string; content: string; ref: string; status: string; note: string; age: number; overdue: boolean; refundAmount: string | null; refundReason: string; refundRequestId: string | null; refundOn: string | null; refundRef: string }

const STAGE: Record<string, { label: string; tone: Tone }> = {
  NOTICE: { label: 'Sắp đến hạn', tone: 'info' }, CALL: { label: 'Quá hạn · gọi khách', tone: 'warning' }, LETTER: { label: 'Văn bản nhắc nợ', tone: 'danger' }, PROPOSAL: { label: 'Trình Tổng giám đốc', tone: 'danger' },
};
const ACTION_KIND: Record<string, string> = { CALL: 'Cuộc gọi', LETTER: 'Văn bản nhắc nợ', PROPOSAL: 'Tờ trình biện pháp' };
const ACTION_STATUS: Record<string, { label: string; tone: Tone }> = {
  DONE: { label: 'Đã ghi', tone: 'neutral' }, DRAFT: { label: 'Chờ Giám đốc Ban ký', tone: 'warning' }, SIGNED: { label: 'Đã ký', tone: 'success' }, IN_APPROVAL: { label: 'Chờ duyệt', tone: 'warning' },
  APPROVED: { label: 'Tổng giám đốc đã duyệt', tone: 'success' }, REJECTED: { label: 'Không duyệt', tone: 'danger' }, WITHDRAWN: { label: 'Đã rút', tone: 'neutral' },
};
const BANK_STATUS: Record<string, { label: string; tone: Tone }> = {
  OPEN: { label: 'Đang làm rõ', tone: 'warning' }, HELD: { label: 'Tài chính treo theo dõi', tone: 'info' }, REFUND: { label: 'Chờ duyệt hoàn', tone: 'warning' }, REFUND_APPROVED: { label: 'Đã duyệt, chờ hoàn', tone: 'info' },
};
const MEASURES = [{ value: 'EXTEND', label: 'Gia hạn có điều kiện' }, { value: 'INTEREST', label: 'Tính lãi chậm trả theo hợp đồng' }, { value: 'HOLD', label: 'Tạm dừng bàn giao hoặc cấp sổ' }, { value: 'TERMINATE', label: 'Chấm dứt hợp đồng' }];
type Tab = 'rows' | 'actions' | 'forecast' | 'reconcile' | 'bank';
const fail = (e: unknown) => toast.error((e as Error).message);

/** QT-11 for Ban projects: one call list over sale and rent, the written reminder, the proposal to the CEO, BM-14, the 13-week forecast and money nobody placed. */
export function BanDebtScreen({ can, tab: first }: { can: Can; tab?: Tab }) {
  const { project, picker, current } = useSaleProject(true, 'BAN');
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(first ?? (params.get('tab') as Tab) ?? 'rows');
  return (
    <>
      <PageHeader title={first === 'forecast' ? 'Dự báo thu 13 tuần của Ban' : 'Công nợ của Ban'} actions={picker} />
      {current?.owner === 'BLOCK' ? <KhoiProject what="danh sách nhắc nợ" /> : (
        <>
          <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'rows', label: 'Danh sách gọi' }, { value: 'actions', label: 'Nhắc nợ, tờ trình' }, { value: 'forecast', label: 'Dự báo 13 tuần' }, { value: 'reconcile', label: 'Đối soát tháng' }, { value: 'bank', label: 'Tiền chưa rõ nội dung' }]} />
          {project && tab === 'rows' && <Rows project={project} can={can} initialKind={params.get('kind')} onForecast={() => setTab('forecast')} />}
          {project && tab === 'actions' && <Actions project={project} can={can} />}
          {project && tab === 'forecast' && <Forecast project={project} />}
          {project && tab === 'reconcile' && <Reconcile project={project} can={can} />}
          {project && tab === 'bank' && <Bank project={project} can={can} />}
        </>
      )}
    </>
  );
}

type Step = { kind: 'call' | 'letter' | 'proposal'; debt: Debt };

function Rows({ project, can, initialKind, onForecast }: { project: string; can: Can; initialKind: string | null; onForecast: () => void }) {
  const list = useList<Debt, DebtPage>('/api/sale/ban-debt/rows', { id: 'late', dir: 'desc' }, { project }, initialKind ? { kind: [initialKind] } : {});
  const [step, setStep] = useState<Step | null>(null);
  const t = list.data?.totals;
  const kind = list.filter('kind');
  const print = (d: Debt) => printText(d.kind === 'SALE' ? `/api/sale/ban-debt/notice/${d.noticeId}` : `/api/sale/leases/periods/${d.noticeId}/notice`).catch(fail);
  const cols: Column<Debt>[] = [
    { id: 'ref', header: 'Hợp đồng', cell: (d) => <div><div className="font-medium text-navy">{d.kind === 'RENT' ? 'Thuê · ' : ''}{d.ref}</div><div className="text-xs text-muted">{d.units}</div></div> },
    { id: 'debtor', header: 'Khách', cell: (d) => <div><div>{d.debtor}</div><div className="text-xs text-muted">{d.phone || '—'}{d.doNotContact ? ' · không liên hệ tiếp thị' : ''}</div></div> },
    { id: 'due', header: 'Đến hạn chưa trả', kind: 'money', value: (d) => Number(d.due) || null },
    { id: 'late', header: 'Quá hạn', kind: 'number', value: (d) => (d.late ? `${d.late} ngày` : '—') },
    { id: 'next', header: 'Kỳ tới', cell: (d) => (d.nextDue ? <span>{formatDate(d.nextDue)} · {formatMoney(d.nextAmount)}</span> : '—') },
    { id: 'call', header: 'Lần gọi gần nhất', cell: (d) => (d.lastCall ? <div><div className="truncate">{d.lastCall.reason}</div><div className="text-xs text-muted">{d.lastCall.promisedOn ? `hẹn trả ${formatDate(d.lastCall.promisedOn)}` : 'chưa hẹn'} · {d.calls} lần</div></div> : '—') },
    { id: 'stage', header: 'Bước', kind: 'status', cell: (d) => <Badge tone={STAGE[d.stage]?.tone}>{STAGE[d.stage]?.label}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (d) => (
        <RowActions>
          <RowAction label="In thông báo thanh toán" icon={<Printer />} onClick={() => print(d)} />
          {can.call && d.late > 0 && <RowAction label="Ghi cuộc gọi" icon={<PhoneCall />} onClick={() => setStep({ kind: 'call', debt: d })} />}
          {can.letter && ['LETTER', 'PROPOSAL'].includes(d.stage) && !d.letter && <RowAction label="Soạn văn bản nhắc nợ" icon={<PenLine />} onClick={() => setStep({ kind: 'letter', debt: d })} />}
          {can.ban && d.stage === 'PROPOSAL' && d.proposal?.status !== 'IN_APPROVAL' && <RowAction label="Trình biện pháp" icon={<Gavel />} onClick={() => setStep({ kind: 'proposal', debt: d })} />}
        </RowActions>
      ),
    },
  ];
  const card = (label: string, v: string | undefined, icon: typeof Wallet, k: string[] | null, tone: Tone = 'neutral') => (
    <StatCard label={label} value={v === undefined ? undefined : formatMoney(v)} icon={icon} tone={tone} onClick={k ? () => kind.onChange(kind.value.join() === k.join() ? [] : k) : undefined} active={!!k && kind.value.join() === k.join()} />
  );
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        {card('Đến hạn chưa trả', t?.due, Wallet, null, 'info')}
        {card('Tiền bán', t?.sale, HandCoins, ['SALE'])}
        {card('Tiền thuê', t?.rent, Home, ['RENT'])}
        {card('Quá hạn trên 30 ngày', t?.late30, AlertTriangle, null, 'danger')}
      </div>
      <DataTable columns={cols} rows={list.rows} rowKey={(d) => d.key} loading={list.loading} paging={list.paging}
        search={{ ...list.search, placeholder: 'Tìm hợp đồng, khách, SĐT, căn…' }}
        filters={[
          { id: 'kind', label: 'Loại', options: [{ value: 'SALE', label: 'Bán' }, { value: 'RENT', label: 'Cho thuê' }], ...kind },
          { id: 'stage', label: 'Bước', options: Object.entries(STAGE).map(([value, x]) => ({ value, label: x.label })), ...list.filter('stage') },
        ]}
        emptyText="Không có khoản quá hạn hay sắp đến hạn nhắc"
        emptyAction={<Button size="sm" onClick={onForecast}>Xem dự báo 13 tuần</Button>} />
      <Dialog open={!!step} onOpenChange={(v) => !v && setStep(null)}>{step && <StepForm step={step} onDone={() => { setStep(null); list.reload(); }} />}</Dialog>
    </>
  );
}

function StepForm({ step, onDone }: { step: Step; onDone: () => void }) {
  const d = step.debt;
  const target = d.kind === 'SALE' ? { contractId: d.id } : { leaseId: d.id };
  const [f, setF] = useState({ reason: '', promisedOn: '', newDue: '', measure: '', legalOpinion: '' });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const spec = {
    call: ['Ghi cuộc gọi', '/api/sale/ban-debt/calls', { ...target, reason: f.reason, promisedOn: f.promisedOn || null }, f.reason.trim().length >= 2],
    letter: ['Soạn văn bản nhắc nợ', '/api/sale/ban-debt/letters', { ...target, newDue: f.newDue }, !!f.newDue],
    proposal: ['Trình Tổng giám đốc biện pháp', '/api/sale/ban-debt/proposals', { ...target, measure: f.measure, reason: f.reason, legalOpinion: f.legalOpinion }, !!f.measure && f.reason.trim().length >= 5],
  } as const;
  const [title, path, body, ok] = spec[step.kind];
  const save = async () => {
    setBusy(true);
    try { await api(path, { method: 'POST', body }); toast.success('Đã lưu'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`${title} · ${d.ref}`} description={`${d.debtor} · ${formatMoney(d.due)} · quá hạn ${d.late} ngày`} footer={<Button variant="primary" loading={busy} disabled={!ok} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {step.kind === 'call' && <>
          <Field label="Lý do khách chậm trả" htmlFor="cr"><Textarea id="cr" rows={2} value={f.reason} onChange={(e) => set({ reason: e.target.value })} /></Field>
          <Field label="Ngày khách hẹn trả" htmlFor="cp"><DatePicker id="cp" value={f.promisedOn} clearable onChange={(v) => set({ promisedOn: v })} /></Field>
        </>}
        {step.kind === 'letter' && <Field label="Hạn thanh toán mới ghi trong văn bản" htmlFor="ln"><DatePicker id="ln" value={f.newDue} onChange={(v) => set({ newDue: v })} /></Field>}
        {step.kind === 'proposal' && <>
          <Field label="Biện pháp theo hợp đồng" htmlFor="pm"><Select id="pm" value={f.measure} options={MEASURES} onChange={(v) => set({ measure: v })} /></Field>
          <Field label="Căn cứ, đề xuất" htmlFor="pr"><Textarea id="pr" rows={3} value={f.reason} onChange={(e) => set({ reason: e.target.value })} /></Field>
          <Field label="Ý kiến Pháp chế (nếu đã có)" htmlFor="pl"><Textarea id="pl" rows={2} value={f.legalOpinion} onChange={(e) => set({ legalOpinion: e.target.value })} /></Field>
        </>}
      </div>
    </DialogContent>
  );
}

function Actions({ project, can }: { project: string; can: Can }) {
  const list = useList<Action>('/api/sale/ban-debt/actions', { id: 'createdAt', dir: 'desc' }, { project });
  const sign = async (a: Action) => {
    try { await api(`/api/sale/ban-debt/letters/${a.id}/sign`, { method: 'POST' }); toast.success('Đã ký văn bản nhắc nợ'); list.reload(); } catch (e) { fail(e); }
  };
  const cols: Column<Action>[] = [
    { id: 'code', header: 'Số', kind: 'code', sortable: true, value: (a) => a.code },
    { id: 'kind', header: 'Loại', value: (a) => ACTION_KIND[a.kind] },
    { id: 'debtor', header: 'Khách', value: (a) => a.debtor },
    { id: 'what', header: 'Nội dung', value: (a) => (a.kind === 'CALL' ? `${a.reason}${a.promisedOn ? ` · hẹn ${formatDate(a.promisedOn)}` : ''}` : a.kind === 'LETTER' ? `Hạn mới ${formatDate(a.promisedOn)}` : `${a.measureLabel} · ${a.reason}`) },
    { id: 'daysLate', header: 'Quá hạn', kind: 'number', sortable: true, value: (a) => `${a.daysLate} ngày` },
    { id: 'amount', header: 'Số nợ', kind: 'money', value: (a) => a.amount },
    { id: 'by', header: 'Người lập', value: (a) => a.by },
    { id: 'createdAt', header: 'Ngày', kind: 'date', sortable: true, value: (a) => a.createdAt },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone={ACTION_STATUS[a.status]?.tone}>{ACTION_STATUS[a.status]?.label}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (a) => (
        <RowActions onDelete={a.kind === 'CALL' || a.status === 'DRAFT' ? () => api(`/api/sale/ban-debt/actions/${a.id}`, { method: 'DELETE' }) : undefined} deleteQuestion={`Xoá ${a.code}?`} onDeleted={list.reload}>
          {a.kind === 'LETTER' && <RowAction label="In văn bản" icon={<Printer />} onClick={() => printText(`/api/sale/ban-debt/actions/${a.id}/print`).catch(fail)} />}
          {a.kind === 'LETTER' && a.status === 'DRAFT' && can.ban && <RowAction label="Ký văn bản" icon={<FileSignature />} onClick={() => sign(a)} />}
          {a.approvalRequestId && <Link className="text-sm text-link underline" href={`/phe-duyet/${a.approvalRequestId}`}>Hồ sơ duyệt</Link>}
        </RowActions>
      ),
    },
  ];
  return (
    <DataTable columns={cols} rows={list.rows} rowKey={(a) => a.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
      filters={[{ id: 'kind', label: 'Loại', options: Object.entries(ACTION_KIND).map(([value, label]) => ({ value, label })), ...list.filter('kind') }]} emptyText="Chưa có cuộc gọi, văn bản hay tờ trình nào" />
  );
}

function Forecast({ project }: { project: string }) {
  const { data } = useData<{ weeks: Week[]; unpromised: string }>(`/api/sale/ban-debt/forecast?project=${project}`);
  if (!data) return <Skeleton className="h-64" />;
  const sum = (f: (w: Week) => string) => data.weeks.reduce((s, w) => s + Number(f(w)), 0);
  const cols: Column<Week>[] = [
    { id: 'week', header: 'Tuần từ thứ Hai', kind: 'date', value: (w) => w.week, footer: 'Cộng' },
    { id: 'sale', header: 'Tiền bán đến hạn', kind: 'money', value: (w) => w.sale, footer: formatMoney(sum((w) => w.sale)) },
    { id: 'rent', header: 'Tiền thuê đến hạn', kind: 'money', value: (w) => w.rent, footer: formatMoney(sum((w) => w.rent)) },
    { id: 'promised', header: 'Nợ quá hạn khách hẹn trả', kind: 'money', value: (w) => w.promised, footer: formatMoney(sum((w) => w.promised)) },
    { id: 'total', header: 'Dự kiến thu', kind: 'money', value: (w) => w.total, footer: formatMoney(sum((w) => w.total)) },
  ];
  return (
    <>
      {/* short list: the forecast weeks, thirteen by default */}
      <DataTable columns={cols} rows={data.weeks} rowKey={(w) => w.week} emptyText="Không có khoản đến hạn" />
      <p className="mt-3 text-sm text-text-2">Nợ quá hạn chưa có ngày hẹn, không đưa vào dự báo: {formatMoney(data.unpromised)}</p>
    </>
  );
}

function Reconcile({ project, can }: { project: string; can: Can }) {
  const list = useList<Rec>('/api/sale/ban-debt/reconciliations', { id: 'month', dir: 'desc' }, { project });
  const [adding, setAdding] = useState(false);
  const [booking, setBooking] = useState<Rec | null>(null);
  const confirmBook = async (r: Rec) => {
    try { await api(`/api/sale/ban-debt/reconciliations/${r.id}/confirm`, { method: 'POST' }); toast.success('Đã ký biên bản'); list.reload(); } catch (e) { fail(e); }
  };
  const cols: Column<Rec>[] = [
    { id: 'month', header: 'Tháng', sortable: true, value: (r) => `${r.month.slice(5)}/${r.month.slice(0, 4)}` },
    { id: 'count', header: 'Hợp đồng', kind: 'number', value: (r) => r.count },
    { id: 'value', header: 'Giá trị', kind: 'money', value: (r) => r.value },
    { id: 'collected', header: 'Đã thu theo hệ thống', kind: 'money', value: (r) => r.collected },
    { id: 'book', header: 'Đã thu theo sổ', kind: 'money', value: (r) => r.bookCollected },
    { id: 'diff', header: 'Chênh lệch', kind: 'money', value: (r) => r.difference },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => (r.financeAt ? <Badge tone="success">Đã ký hai bên</Badge> : <Badge tone="warning">Chờ Tài chính ký</Badge>) },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <RowActions onDelete={can.confirm && !r.financeAt ? () => api(`/api/sale/ban-debt/reconciliations/${r.id}`, { method: 'DELETE' }) : undefined} deleteQuestion="Xoá biên bản?" onDeleted={list.reload}>
          <RowAction label="In biên bản BM-14" icon={<Printer />} onClick={() => printText(`/api/sale/ban-debt/reconciliations/${r.id}/print`).catch(fail)} />
          {!r.financeAt && (can.confirm || can.finance) && <RowAction label="Nhập số theo sổ kế toán" icon={<PenLine />} onClick={() => setBooking(r)} />}
          {!r.financeAt && can.finance && <RowAction label="Ký biên bản" icon={<FileSignature />} onClick={() => confirmBook(r)} />}
        </RowActions>
      ),
    },
  ];
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        actions={can.confirm && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Lập biên bản tháng</Button>} emptyText="Chưa có biên bản đối soát" />
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <ReconcileForm project={project} onDone={() => { setAdding(false); list.reload(); }} />}</Dialog>
      <Dialog open={!!booking} onOpenChange={(v) => !v && setBooking(null)}>{booking && <BookForm rec={booking} onDone={() => { setBooking(null); list.reload(); }} />}</Dialog>
    </>
  );
}

function ReconcileForm({ project, onDone }: { project: string; onDone: () => void }) {
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const [month, setMonth] = useState(months[0]!);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api('/api/sale/ban-debt/reconciliations', { method: 'POST', body: { projectCode: project, month } }); toast.success('Đã lập biên bản từ số liệu hệ thống'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Lập biên bản đối soát tháng" footer={<Button variant="primary" loading={busy} onClick={save}>Lập biên bản</Button>}>
      <Field label="Tháng" htmlFor="rm"><Select id="rm" value={month} options={months.map((m) => ({ value: m, label: `Tháng ${m.slice(5)}/${m.slice(0, 4)}` }))} onChange={setMonth} /></Field>
    </DialogContent>
  );
}

function BookForm({ rec, onDone }: { rec: Rec; onDone: () => void }) {
  const [f, setF] = useState({ bookCollected: rec.bookCollected === null ? null : Number(rec.bookCollected), note: rec.note });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-debt/reconciliations/${rec.id}`, { method: 'PATCH', body: f }); toast.success('Đã lưu'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Số theo sổ kế toán tháng ${rec.month.slice(5)}/${rec.month.slice(0, 4)}`} description={`Hệ thống: đã thu ${formatMoney(rec.collected)}`} footer={<Button variant="primary" loading={busy} disabled={f.bookCollected === null} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Đã thu theo sổ kế toán" htmlFor="bc"><MoneyInput id="bc" value={f.bookCollected} onChange={(v) => setF({ ...f, bookCollected: v })} /></Field>
        <Field label="Nguyên nhân chênh lệch, cách điều chỉnh" htmlFor="bn"><Textarea id="bn" rows={3} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
      </div>
    </DialogContent>
  );
}

type BankStep = { kind: 'hold' | 'refund' | 'refunded'; line: BankLine };

function Bank({ project, can }: { project: string; can: Can }) {
  const list = useList<BankLine>('/api/sale/ban-debt/bank', { id: 'on', dir: 'asc' }, { project });
  const [step, setStep] = useState<BankStep | null>(null);
  const cols: Column<BankLine>[] = [
    { id: 'on', header: 'Ngày tiền về', kind: 'date', sortable: true, value: (l) => l.on },
    { id: 'amount', header: 'Số tiền', kind: 'money', sortable: true, value: (l) => l.amount },
    { id: 'content', header: 'Nội dung chuyển khoản', cell: (l) => <div><div className="truncate">{l.content}</div>{l.note && <div className="text-xs text-muted">{l.note}</div>}</div> },
    { id: 'age', header: 'Số ngày', kind: 'number', cell: (l) => <span className={l.overdue ? 'font-medium text-danger' : ''}>{l.age}</span> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => <Badge tone={l.overdue ? 'danger' : BANK_STATUS[l.status]?.tone}>{l.overdue ? 'Quá hạn làm rõ' : BANK_STATUS[l.status]?.label}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (l) => (
        <RowActions>
          {can.confirm && l.status === 'OPEN' && <RowAction label="Chuyển Tài chính treo theo dõi" icon={<Pause />} onClick={() => setStep({ kind: 'hold', line: l })} />}
          {can.confirm && ['OPEN', 'HELD'].includes(l.status) && <RowAction label="Đề nghị hoàn tiền" icon={<Undo2 />} onClick={() => setStep({ kind: 'refund', line: l })} />}
          {can.finance && l.status === 'REFUND_APPROVED' && <RowAction label="Ghi đã hoàn" icon={<Banknote />} onClick={() => setStep({ kind: 'refunded', line: l })} />}
        </RowActions>
      ),
    },
  ];
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(l) => l.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        filters={[{ id: 'status', label: 'Trạng thái', options: Object.entries(BANK_STATUS).map(([value, x]) => ({ value, label: x.label })), ...list.filter('status') }]}
        emptyText="Không có khoản tiền nào chưa đối soát trên tài khoản dự án" />
      <Dialog open={!!step} onOpenChange={(v) => !v && setStep(null)}>{step && <BankForm step={step} onDone={() => { setStep(null); list.reload(); }} />}</Dialog>
    </>
  );
}

function BankForm({ step, onDone }: { step: BankStep; onDone: () => void }) {
  const l = step.line;
  const [f, setF] = useState({ note: '', amount: Number(l.amount) as number | null, reason: '', refundOn: today(), refundRef: '' });
  const [busy, setBusy] = useState(false);
  const spec = {
    hold: ['Chuyển Tài chính treo theo dõi', 'hold', { note: f.note }, f.note.trim().length >= 2],
    refund: ['Đề nghị hoàn tiền', 'refund', { amount: f.amount, reason: f.reason }, !!f.amount && f.reason.trim().length >= 5],
    refunded: ['Ghi đã hoàn tiền', 'refunded', { refundOn: f.refundOn, refundRef: f.refundRef }, f.refundRef.trim().length >= 2],
  } as const;
  const [title, path, body, ok] = spec[step.kind];
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-debt/bank/${l.id}/${path}`, { method: 'POST', body }); toast.success('Đã lưu'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={title} description={`${formatDate(l.on)} · ${formatMoney(l.amount)}`} footer={<Button variant="primary" loading={busy} disabled={!ok} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {step.kind === 'hold' && <Field label="Đã làm rõ những gì" htmlFor="bh"><Textarea id="bh" rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>}
        {step.kind === 'refund' && <>
          <Field label="Số tiền hoàn" htmlFor="ba"><MoneyInput id="ba" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} /></Field>
          <Field label="Lý do" htmlFor="br"><Textarea id="br" rows={2} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="Khách chuyển thừa, chuyển nhầm…" /></Field>
        </>}
        {step.kind === 'refunded' && <>
          <Field label="Ngày hoàn" htmlFor="bo"><DatePicker id="bo" value={f.refundOn} onChange={(v) => setF({ ...f, refundOn: v })} /></Field>
          <Field label="Mã giao dịch" htmlFor="bf"><Input id="bf" value={f.refundRef} onChange={(e) => setF({ ...f, refundRef: e.target.value })} /></Field>
        </>}
      </div>
    </DialogContent>
  );
}
