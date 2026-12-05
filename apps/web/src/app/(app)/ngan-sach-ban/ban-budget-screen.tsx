'use client';

import { api, Badge, BarsChart, Button, Card, CardContent, CardHeader, DataTable, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, StatCard, Tabs, Textarea, withRowActions, useData, type Column } from '@home/ui';
import { ArrowRightLeft, Gauge, Landmark, Plus, Send, Wallet } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { BUDGET_STATE, pct } from '@/lib/finance';
import { dong } from '@/lib/sales';

interface Line {
  id: string; name: string; category: string | null; amount: string; pendingAmount: string | null; pendingReason: string | null; inApproval: boolean;
  months: number[]; pendingMonths: number[]; committed: string; spent: string; used: number; state: 'ok' | 'warn' | 'over' | 'empty';
}
interface Budget { year: number; rows: Line[]; totals: { amount: string; committed: string; spent: string }; pending: number; inApproval: number; canEdit: boolean; categories: string[] }
interface ReportRow { id: string; name: string; category: string; monthBudget: number; monthCommitted: number; monthPaid: number; ytdBudget: number; ytdCommitted: number; quarterBudget: number; forecast: number; year: number; committed: number; left: number; state: 'ok' | 'warn' | 'over' }
interface Report { year: number; month: number; quarterEnd: number; outside: number; rows: ReportRow[]; totals: Record<string, number> }

const nowYear = new Date().getFullYear();
const YEARS = [nowYear - 1, nowYear, nowYear + 1].map((y) => ({ value: String(y), label: `Năm ${y}` }));
const MONTHS = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `Tháng ${i + 1}` }));
type Tab = 'lines' | 'report';

/** QT-13: the Ban's own budget by cost item and month of the calendar year, its approval by the CEO, transfers and the monthly execution report. */
export function BanBudgetScreen() {
  const params = useSearchParams();
  const [year, setYear] = useState(params.get('year') ?? String(nowYear));
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? 'lines');
  return (
    <>
      <PageHeader title="Ngân sách của Ban" description="Theo khoản mục và tháng; chi trong ngân sách đến ngưỡng do Giám đốc Ban duyệt, trên ngưỡng hoặc ngoài ngân sách trình Tổng giám đốc"
        actions={<div className="w-40"><Select value={year} options={YEARS} onChange={setYear} /></div>} />
      <Tabs className="mb-4" tabs={[{ value: 'lines', label: 'Ngân sách theo tháng' }, { value: 'report', label: 'Thực hiện ngân sách' }]} value={tab} onChange={setTab} />
      {tab === 'lines' ? <Lines year={Number(year)} /> : <Execution year={Number(year)} />}
    </>
  );
}

function Lines({ year }: { year: number }) {
  const { data, reload } = useData<Budget>(`/api/finance/budgets?scope=BAN&year=${year}`);
  const [open, setOpen] = useState<Line | 'new' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [moving, setMoving] = useState(false);
  if (!data) return <Skeleton className="h-64" />;
  const t = data.totals;
  const cols: Column<Line>[] = [
    { id: 'name', header: 'Khoản mục', cell: (l) => <span className="flex flex-wrap items-center gap-1.5"><span className="font-medium text-navy">{l.name}</span>{l.inApproval ? <Badge tone="warning">Đang chờ duyệt</Badge> : l.pendingAmount !== null && <Badge tone="info" title={l.pendingReason ?? ''}>Có đề xuất</Badge>}</span> },
    { id: 'cat', header: 'Nhóm', value: (l) => l.category },
    { id: 'amount', header: 'Đã duyệt', kind: 'money', value: (l) => l.amount },
    { id: 'pending', header: 'Đề xuất chờ duyệt', kind: 'money', optional: true, value: (l) => l.pendingAmount },
    { id: 'committed', header: 'Đã cam kết', kind: 'money', value: (l) => l.committed },
    { id: 'spent', header: 'Đã chi', kind: 'money', value: (l) => l.spent },
    { id: 'used', header: 'Đã dùng', kind: 'status', cell: (l) => <Badge tone={BUDGET_STATE[l.state].tone} title={BUDGET_STATE[l.state].label}>{pct(l.used)}</Badge> },
  ];
  const ready = data.rows.filter((l) => !l.inApproval && l.pendingAmount === null);
  const done = () => { setOpen(null); setSubmitting(false); setMoving(false); reload(); };
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Ngân sách đã duyệt" value={formatMoney(t.amount)} hint={`${data.rows.filter((r) => Number(r.amount) > 0).length}/${data.rows.length} khoản mục đã duyệt`} icon={Landmark} tone="info" />
        <StatCard label="Đã cam kết" value={formatMoney(t.committed)} hint={Number(t.amount) ? `${pct(Number(t.committed) / Number(t.amount))} ngân sách` : undefined} icon={Gauge} tone={data.rows.some((r) => r.state === 'over') ? 'danger' : 'success'} />
        <StatCard label="Đã chi" value={formatMoney(t.spent)} icon={Wallet} tone="violet" />
        <StatCard label="Thay đổi chờ trình" value={String(data.pending)} hint={data.inApproval ? `${data.inApproval} dòng chờ Tổng giám đốc` : undefined} icon={Send} tone={data.pending ? 'warning' : 'neutral'} />
      </div>
      {/* short list: one row per cost item of the Ban, six items by default */}
      <DataTable
        columns={withRowActions(cols, data.canEdit, { onEdit: setOpen, onDelete: (l) => api(`/api/finance/budgets/${l.id}`, { method: 'DELETE' }), deleteQuestion: (l) => `Xoá khoản mục «${l.name}»?`, onDeleted: reload })}
        rows={data.rows} rowKey={(l) => l.id} onRowClick={data.canEdit ? setOpen : undefined}
        actions={data.canEdit && <div className="flex gap-2">
          {data.pending > 0 && <Button size="sm" onClick={() => setSubmitting(true)}><Send />Trình Tổng giám đốc {data.pending} thay đổi</Button>}
          {ready.length > 1 && <Button size="sm" onClick={() => setMoving(true)}><ArrowRightLeft />Điều chuyển</Button>}
          <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm khoản mục</Button>
        </div>}
        emptyText="Chưa lập ngân sách năm cho Ban" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <LineForm year={year} row={open === 'new' ? null : open} categories={data.categories} onDone={done} />}</Sheet>
      <Sheet open={submitting} onOpenChange={setSubmitting}>{submitting && <SubmitForm year={year} onDone={done} />}</Sheet>
      <Sheet open={moving} onOpenChange={setMoving}>{moving && <TransferForm rows={ready} onDone={done} />}</Sheet>
    </>
  );
}

function LineForm({ year, row, categories, onDone }: { year: number; row: Line | null; categories: string[]; onDone: () => void }) {
  const start = row ? (row.pendingMonths.length ? row.pendingMonths : row.months) : [];
  const [name, setName] = useState(row?.name ?? '');
  const [category, setCategory] = useState(row?.category ?? '');
  const [months, setMonths] = useState<(number | null)[]>(Array.from({ length: 12 }, (_, i) => start[i] ?? null));
  const [reason, setReason] = useState(row?.pendingReason ?? '');
  const values = months.map((m) => m ?? 0);
  const total = values.reduce((a, b) => a + b, 0);
  const changed = !row || values.join() !== row.months.join();
  const copyFirst = () => setMonths(Array.from({ length: 12 }, () => months[0] ?? null));
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm khoản mục ngân sách'}
      readOnly={row?.inApproval}
      canSave={!!name.trim() && !!category && total > 0 && (!row || !changed || !!reason.trim())}
      onSave={() => (row ? api(`/api/finance/budgets/${row.id}`, { method: 'PATCH', body: { name, category, months: values, reason: reason || undefined } }) : api('/api/finance/budgets', { method: 'POST', body: { scope: 'BAN', fiscalYear: year, name, category, months: values, reason: reason || undefined } }))}
      saved="Đã lưu; số tiền mới có hiệu lực khi Tổng giám đốc duyệt"
      onDone={onDone}
    >
      <Field label="Tên khoản mục" htmlFor="n"><Input id="n" value={name} onChange={(e) => setName(e.target.value)} autoFocus={!row} /></Field>
      <Field label="Nhóm khoản mục" htmlFor="c"><Select id="c" value={category || undefined} options={categories.map((c) => ({ value: c, label: c }))} onChange={setCategory} placeholder="Chọn nhóm" /></Field>
      <div className="flex items-center justify-between text-sm text-text-2"><span>Cả năm: {formatMoney(String(total))}</span><Button size="sm" variant="ghost" onClick={copyFirst}>Chép tháng 1 cho cả năm</Button></div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {months.map((m, i) => <Field key={i} label={`Tháng ${i + 1}`} htmlFor={`m${i}`}><MoneyInput id={`m${i}`} value={m} onChange={(v) => setMonths(months.map((x, k) => (k === i ? v : x)))} /></Field>)}
      </div>
      {row && changed && <Field label="Lý do điều chỉnh" htmlFor="r"><Textarea id="r" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
    </RecordSheet>
  );
}

function SubmitForm({ year, onDone }: { year: number; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <RecordSheet title="Trình Tổng giám đốc ngân sách của Ban" canSave={!!reason.trim()} onSave={() => api('/api/finance/budgets/submit', { method: 'POST', body: { scope: 'BAN', year, reason } })} saved="Đã trình Tổng giám đốc" onDone={onDone}>
      <Field label="Căn cứ: kế hoạch doanh thu, số sổ dự kiến, số liệu kỳ trước" htmlFor="r"><Textarea id="r" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </RecordSheet>
  );
}

/** QT-13 (b): up to the matrix's share of the receiving item the Giám đốc Ban decides; more goes to the CEO. */
function TransferForm({ rows, onDone }: { rows: Line[]; onDone: () => void }) {
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [month, setMonth] = useState(String(new Date().getMonth() + 1));
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const options = rows.map((l) => ({ value: l.id, label: `${l.name} · ${formatMoney(l.amount)}` }));
  const from = rows.find((l) => l.id === fromId);
  const to = rows.find((l) => l.id === toId);
  const inMonth = from ? from.months[Number(month) - 1] ?? 0 : 0;
  const share = to && amount && Number(to.amount) ? (amount / Number(to.amount)) * 100 : 0;
  return (
    <RecordSheet title="Điều chuyển giữa các khoản mục" canSave={!!fromId && !!toId && fromId !== toId && !!amount && amount <= inMonth && !!reason.trim()}
      onSave={() => api('/api/finance/budgets/transfer', { method: 'POST', body: { fromId, toId, month: Number(month), amount: String(amount), reason } })} saved="Đã trình duyệt điều chuyển" onDone={onDone}>
      <Field label="Từ khoản mục" htmlFor="f"><Select id="f" value={fromId || undefined} options={options} onChange={setFromId} placeholder="Chọn khoản mục chuyển đi" /></Field>
      <Field label="Sang khoản mục" htmlFor="t"><Select id="t" value={toId || undefined} options={options.filter((o) => o.value !== fromId)} onChange={setToId} placeholder="Chọn khoản mục nhận" /></Field>
      <Field label="Tháng" htmlFor="m"><Select id="m" value={month} options={MONTHS} onChange={setMonth} /></Field>
      <Field label={from ? `Số tiền (tháng này còn ${formatMoney(String(inMonth))})` : 'Số tiền'} htmlFor="a"><MoneyInput id="a" value={amount} onChange={setAmount} /></Field>
      {share > 0 && <Badge tone="neutral">{share.toFixed(1)} % khoản mục nhận</Badge>}
      <Field label="Lý do" htmlFor="r"><Textarea id="r" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </RecordSheet>
  );
}

/** QT-13 step 7: the month against its budget, the year to date, the forecast to the quarter's end. */
function Execution({ year }: { year: number }) {
  const [month, setMonth] = useState(String(new Date().getMonth() + 1));
  const { data } = useData<Report>(`/api/finance/budgets/ban-report?year=${year}&month=${month}`);
  const STATE = { ok: { label: 'Trong ngân sách', tone: 'success' }, warn: { label: 'Vượt ngân sách tháng', tone: 'warning' }, over: { label: 'Dự báo vượt quý', tone: 'danger' } } as const;
  const t = data?.totals;
  const cols: Column<ReportRow>[] = [
    { id: 'name', header: 'Khoản mục', value: (r) => r.name, footer: 'Tổng cộng' },
    { id: 'mb', header: 'Ngân sách tháng', kind: 'money', value: (r) => r.monthBudget, footer: t && dong(t.monthBudget) },
    { id: 'mc', header: 'Cam kết trong tháng', kind: 'money', value: (r) => r.monthCommitted, footer: t && dong(t.monthCommitted) },
    { id: 'mp', header: 'Đã chi trong tháng', kind: 'money', value: (r) => r.monthPaid, footer: t && dong(t.monthPaid) },
    { id: 'yc', header: 'Lũy kế cam kết', kind: 'money', value: (r) => r.ytdCommitted, footer: t && dong(t.ytdCommitted) },
    { id: 'fc', header: `Dự báo đến hết tháng ${data?.quarterEnd ?? ''}`, kind: 'money', value: (r) => r.forecast, footer: t && dong(t.forecast) },
    { id: 'left', header: 'Còn lại cả năm', kind: 'money', value: (r) => r.left, footer: t && dong(t.left) },
    { id: 'st', header: 'Tình trạng', kind: 'status', cell: (r) => <Badge tone={STATE[r.state].tone}>{STATE[r.state].label}</Badge> },
  ];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3"><div className="w-40"><Select value={month} options={MONTHS} onChange={setMonth} /></div>{!!data?.outside && <Badge tone="danger">{data.outside} khoản chi ngoài ngân sách trong năm</Badge>}</div>
      {!data ? <Skeleton className="h-64" /> : (
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={`Tháng ${data.month}/${data.year}: ngân sách và cam kết theo khoản mục`} />
            <CardContent>
              <BarsChart data={data.rows.map((r) => ({ name: r.name, budget: r.monthBudget, committed: r.monthCommitted }))} x="name" format={dong}
                series={[{ key: 'budget', label: 'Ngân sách tháng', color: 'var(--border-strong)' }, { key: 'committed', label: 'Cam kết' }]} height={240} />
            </CardContent>
          </Card>
          {/* short list: one row per cost item of the Ban */}
          <DataTable columns={cols} rows={data.rows} rowKey={(r) => r.id} emptyText="Chưa có ngân sách đã duyệt cho năm này" />
        </div>
      )}
    </>
  );
}
