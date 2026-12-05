'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, StatCard, Tabs, toast, withRowActions, type Column } from '@home/ui';
import { AlertTriangle, CalendarRange, Landmark, Plus, TrendingDown, TrendingUp } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { CashCharts } from '@/lib/cash-charts';
import { monthLabel } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';
import { ProjectName } from '@/components/project-name';

interface Row { month: string; opening: string; closing: string; inflow: string; outflow: string; requests: string; contracts: string; operating: string; loans: string; other: string; floor: string; short: boolean }
interface Line { id: string; month: string; direction: 'IN' | 'OUT'; category: string; projectCode: string | null; amount: string; note: string }
interface Balance { id: string; on: string; account: string; amount: string; source: string }
interface Plan {
  from: string; opening: string; rows: Row[]; shortfall: { month: string; closing: string; floor: string; urgent: boolean } | null; forecast90: { inflow: string; outflow: string; closing: string };
  canEdit: boolean; categories: { IN: string[]; OUT: string[] }; lines: Line[]; balanceRows: Balance[];
}

const money = (v: string) => (Number(v) ? formatMoney(v) : '—');
const COLUMNS: Column<Row>[] = [
  { id: 'month', header: 'Tháng', kind: 'code', value: (r) => monthLabel(r.month) },
  { id: 'opening', header: 'Đầu kỳ', kind: 'number', value: (r) => formatMoney(r.opening) },
  { id: 'in', header: 'Thu', kind: 'number', value: (r) => money(r.inflow) },
  { id: 'req', header: 'Chi theo đề nghị', kind: 'number', value: (r) => money(r.requests) },
  { id: 'ctr', header: 'Chi theo hợp đồng', kind: 'number', value: (r) => money(r.contracts) },
  { id: 'op', header: 'Chi hoạt động', kind: 'number', value: (r) => money(r.operating) },
  { id: 'loans', header: 'Trả nợ vay', kind: 'number', value: (r) => money(r.loans) },
  { id: 'other', header: 'Chi khác', kind: 'number', value: (r) => money(r.other) },
  { id: 'closing', header: 'Cuối kỳ', kind: 'number', cell: (r) => <span className={r.short ? 'font-semibold text-danger' : 'font-semibold'}>{formatMoney(r.closing)}</span> },
  { id: 'floor', header: 'Số dư tối thiểu', kind: 'number', value: (r) => money(r.floor) },
  { id: 'state', header: '', kind: 'status', cell: (r) => (r.short ? <Badge tone="danger">Thiếu hụt</Badge> : null) },
];

const DELAY = [0, 1, 2, 3, 6].map((n) => ({ value: String(n), label: n ? `Thu chậm ${n} tháng` : 'Thu đúng hạn' }));
const CUT = [0, 10, 20, 30, 50].map((n) => ({ value: String(n), label: n ? `Thu giảm ${n}%` : 'Thu đủ' }));
const RISE = [0, 10, 20, 30, 50].map((n) => ({ value: String(n), label: n ? `Chi tăng ${n}%` : 'Chi theo kế hoạch' }));

/** FI-03 / Quy chế tài chính Điều 8: twelve months rolling, shortfall reported 60 days ahead; BC-W-04 on the week tab. */
export function CashScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = params.get('tab') === 'tuan' ? 'tuan' : 'thang';
  return (
    <>
      <PageHeader title="Rolling Cash" />
      <Tabs className="mb-4" tabs={[{ value: 'thang', label: '12 tháng' }, { value: 'tuan', label: 'Tuần' }]} value={tab} onChange={(v) => router.replace(v === 'tuan' ? `${pathname}?tab=tuan` : pathname)} />
      {tab === 'tuan' ? <WeekView /> : <MonthsView />}
    </>
  );
}

function MonthsView() {
  const [data, setData] = useState<Plan>();
  const [line, setLine] = useState<Line | 'new' | null>(null);
  const [balance, setBalance] = useState(false);
  const [sc, setSc] = useState({ inDelay: '0', inCut: '0', outRise: '0' });
  const load = useCallback(() => { api<Plan>(`/api/finance/cash?inDelay=${sc.inDelay}&inCut=${sc.inCut}&outRise=${sc.outRise}`).then(setData, (e: Error) => toast.error(e.message)); }, [sc]);
  useEffect(load, [load]);
  if (!data) return <Skeleton className="h-96" />;
  const sum = (k: 'inflow' | 'outflow') => data.rows.reduce((s, r) => s + Number(r[k]), 0);
  const s = data.shortfall;
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <div className="w-48"><Field label="Thời điểm thu" htmlFor="sc-delay"><Select id="sc-delay" value={sc.inDelay} options={DELAY} onChange={(v) => setSc({ ...sc, inDelay: v })} /></Field></div>
        <div className="w-48"><Field label="Tỷ lệ thu" htmlFor="sc-cut"><Select id="sc-cut" value={sc.inCut} options={CUT} onChange={(v) => setSc({ ...sc, inCut: v })} /></Field></div>
        <div className="w-48"><Field label="Mức chi" htmlFor="sc-rise"><Select id="sc-rise" value={sc.outRise} options={RISE} onChange={(v) => setSc({ ...sc, outRise: v })} /></Field></div>
      </div>
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Số dư hiện có" value={formatMoney(data.opening)} hint={data.balanceRows.length ? `Cập nhật ${vnDate(data.balanceRows[0]!.on)}` : 'Chưa nhập số dư'} icon={Landmark} tone={data.balanceRows.length ? 'info' : 'warning'} onClick={data.canEdit ? () => setBalance(true) : undefined} />
        <StatCard label="Thu 12 tháng" value={formatMoney(sum('inflow'))} hint={`Chi ${formatMoney(sum('outflow'))}`} icon={TrendingUp} tone="success" />
        <StatCard label="Số dư sau 90 ngày" value={formatMoney(data.forecast90.closing)} hint={`Thu ${formatMoney(data.forecast90.inflow)} · chi ${formatMoney(data.forecast90.outflow)}`} icon={CalendarRange} tone={Number(data.forecast90.closing) < 0 ? 'danger' : 'neutral'} />
        <StatCard label="Thiếu hụt" value={!data.balanceRows.length ? '—' : s ? monthLabel(s.month) : 'Không'} hint={!data.balanceRows.length ? 'Nhập số dư để tính' : s ? `Cuối kỳ ${formatMoney(s.closing)}, cần ${formatMoney(s.floor)}${s.urgent ? ' · trong 60 ngày' : ''}` : 'Đủ số dư tối thiểu cả 12 tháng'} icon={AlertTriangle} tone={s ? (s.urgent ? 'danger' : 'warning') : 'success'} />
      </div>
      <CashCharts rows={data.rows} />
      {/* short list: twelve months */}
      <DataTable columns={COLUMNS} rows={data.rows} rowKey={(r) => r.month} />
      <div className="mt-5 grid gap-5 2xl:grid-cols-[1fr_24rem]">
        <Card>
          <CardHeader title="Dòng thu chi nhập tay" actions={data.canEdit && <Button size="sm" onClick={() => setLine('new')}><Plus />Thêm dòng</Button>} />
          <CardContent>
            {/* short list: a few lines a month for loans, taxes and receipts */}
            <DataTable<Line>
              columns={withRowActions<Line>([
                { id: 'month', header: 'Tháng', kind: 'code', value: (l) => monthLabel(l.month) },
                { id: 'dir', header: 'Thu / chi', kind: 'status', cell: (l) => <Badge tone={l.direction === 'IN' ? 'success' : 'violet'}>{l.direction === 'IN' ? 'Thu' : 'Chi'}</Badge> },
                { id: 'cat', header: 'Khoản mục', value: (l) => l.category },
                { id: 'project', header: 'Dự án', kind: 'code', optional: true, cell: (l) => <ProjectName code={l.projectCode} />, value: (l) => l.projectCode },
                { id: 'amount', header: 'Số tiền', kind: 'number', value: (l) => formatMoney(l.amount) },
                { id: 'note', header: 'Ghi chú', optional: true, value: (l) => l.note || null },
              ], data.canEdit, { onEdit: setLine, onDelete: (l) => api(`/api/finance/cash/lines/${l.id}`, { method: 'DELETE' }), deleteQuestion: () => 'Xoá dòng này?', onDeleted: load })}
              rows={data.lines}
              rowKey={(l) => l.id}
              emptyText="Chưa có dòng thu chi nhập tay"
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Số dư tài khoản" actions={data.canEdit && <Button size="sm" onClick={() => setBalance(true)}><Plus />Nhập số dư</Button>} />
          <CardContent>
            {/* short list: the latest fifty balances */}
            <DataTable<Balance>
              columns={[{ id: 'on', header: 'Ngày', kind: 'date', value: (b) => vnDate(b.on) }, { id: 'acc', header: 'Tài khoản', value: (b) => b.account }, { id: 'amt', header: 'Số dư', kind: 'number', value: (b) => formatMoney(b.amount) }]}
              rows={data.balanceRows}
              rowKey={(b) => b.id}
              emptyText="Chưa có số dư; nhập tay hoặc nhập từ MISA"
            />
          </CardContent>
        </Card>
      </div>
      <Sheet open={!!line} onOpenChange={(v) => !v && setLine(null)}>{line && <LineForm plan={data} row={line === 'new' ? null : line} onDone={() => { setLine(null); load(); }} />}</Sheet>
      <Sheet open={balance} onOpenChange={setBalance}>{balance && <BalanceForm onDone={() => { setBalance(false); load(); }} />}</Sheet>
    </>
  );
}

function LineForm({ plan, row, onDone }: { plan: Plan; row: Line | null; onDone: () => void }) {
  const months = plan.rows.map((r) => ({ value: r.month, label: monthLabel(r.month) }));
  const [f, setF] = useState({ month: row?.month ?? plan.from, direction: row?.direction ?? 'IN', category: row?.category ?? '', amount: row ? Number(row.amount) : null as number | null, note: row?.note ?? '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, amount: String(f.amount ?? 0) };
  return (
    <RecordSheet title={row ? 'Sửa dòng thu chi' : 'Thêm dòng thu chi'} canSave={!!f.category && !!f.amount}
      onSave={() => (row ? api(`/api/finance/cash/lines/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/cash/lines', { method: 'POST', body }))} saved="Đã lưu" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tháng" htmlFor="month"><Select id="month" value={f.month} options={months} onChange={(v) => set('month', v)} /></Field>
        <Field label="Thu hay chi" htmlFor="dir"><Select id="dir" value={f.direction} options={[{ value: 'IN', label: 'Thu' }, { value: 'OUT', label: 'Chi' }]} onChange={(v) => setF((x) => ({ ...x, direction: v as 'IN' | 'OUT', category: '' }))} /></Field>
      </div>
      <Field label="Khoản mục" htmlFor="cat"><Select id="cat" value={f.category || undefined} options={plan.categories[f.direction].map((c) => ({ value: c, label: c }))} onChange={(v) => set('category', v)} placeholder="Chọn khoản mục" /></Field>
      <Field label="Số tiền" htmlFor="amt"><MoneyInput id="amt" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
      <Field label="Ghi chú" htmlFor="note"><Input id="note" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

function BalanceForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ on: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }), account: '', amount: null as number | null });
  return (
    <RecordSheet title="Nhập số dư tài khoản" canSave={!!f.account.trim() && f.amount !== null}
      onSave={() => api('/api/finance/cash/balances', { method: 'POST', body: { ...f, amount: String(f.amount) } })} saved="Đã lưu số dư" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày" htmlFor="on"><DatePicker id="on" value={f.on} onChange={(v) => setF((x) => ({ ...x, on: v }))} /></Field>
        <Field label="Số dư" htmlFor="amt"><MoneyInput id="amt" allowNegative value={f.amount} onChange={(v) => setF((x) => ({ ...x, amount: v }))} /></Field>
      </div>
      <Field label="Tài khoản" htmlFor="acc"><Input id="acc" value={f.account} onChange={(e) => setF((x) => ({ ...x, account: e.target.value }))} placeholder="BIDV 1234 · tài khoản dự án ĐHP" /></Field>
    </RecordSheet>
  );
}

interface Week { today: string; balance: string | null; paidLastWeek: string; weeks: { from: string; to: string; requests: string; loans: string; total: string }[]; largest: { id: string; code: string; payee: string; purpose: string; dueOn: string; left: string; approved: boolean }[]; loans: { dueOn: string; principal: string; interest: string; overdue: boolean }[]; guarantees: { id: string; number: string; bank: string; party: string; amount: string; expiresOn: string }[] }

/** BC-W-04: balance, last week out, the next four weeks due, large payments, loans and guarantees coming up. */
function WeekView() {
  const router = useRouter();
  const [w, setW] = useState<Week>();
  useEffect(() => { api<Week>('/api/finance/cash/weekly').then(setW, (e: Error) => toast.error(e.message)); }, []);
  if (!w) return <Skeleton className="h-96" />;
  const ahead = w.weeks.reduce((s, x) => s + Number(x.total), 0);
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard label="Số dư hiện có" value={w.balance === null ? '—' : formatMoney(w.balance)} icon={Landmark} tone={w.balance === null ? 'warning' : 'info'} />
        <StatCard label="Tuần qua đã chi" value={formatMoney(w.paidLastWeek)} icon={TrendingDown} tone="violet" />
        <StatCard label="4 tuần tới phải chi" value={formatMoney(String(ahead))} icon={CalendarRange} tone={w.balance !== null && ahead > Number(w.balance) ? 'danger' : 'neutral'} />
      </div>
      <DataTable
        columns={[
          { id: 'w', header: 'Tuần', value: (x) => `${vnDate(x.from)} – ${vnDate(x.to)}` },
          { id: 'r', header: 'Đề nghị chi đến hạn', kind: 'number', value: (x) => money(x.requests) },
          { id: 'l', header: 'Trả nợ vay', kind: 'number', value: (x) => money(x.loans) },
          { id: 't', header: 'Tổng', kind: 'number', value: (x) => money(x.total) },
        ]}
        rows={w.weeks}
        rowKey={(x) => x.from}
      />
      <Card>
        <CardHeader title="Khoản chi lớn sắp đến hạn" />
        <CardContent>
          <DataTable
            columns={[
              { id: 'c', header: 'Mã phiếu', kind: 'code', value: (x) => x.code },
              { id: 'p', header: 'Người nhận', value: (x) => x.payee },
              { id: 'n', header: 'Nội dung', value: (x) => x.purpose },
              { id: 'd', header: 'Ngày cần chi', kind: 'date', cell: (x) => (x.dueOn < w.today ? <Badge tone="danger">{vnDate(x.dueOn)}</Badge> : x.dueOn === w.today ? <Badge tone="warning">{vnDate(x.dueOn)}</Badge> : vnDate(x.dueOn)) },
              { id: 's', header: 'Trạng thái', value: (x) => (x.approved ? 'Đã duyệt' : 'Chờ duyệt') },
              { id: 'a', header: 'Số tiền', kind: 'number', value: (x) => formatMoney(x.left) },
            ]}
            rows={w.largest}
            rowKey={(x) => x.id}
            onRowClick={(x) => router.push(`/de-nghi-chi/${x.id}`)}
            emptyText="Không có khoản nào đến hạn trong 4 tuần"
          />
        </CardContent>
      </Card>
      {w.guarantees.length > 0 && (
        <Card>
          <CardHeader title="Bảo lãnh sắp hết hạn" />
          <CardContent>
            <DataTable columns={[{ id: 'n', header: 'Số', kind: 'code', value: (g) => g.number }, { id: 'b', header: 'Ngân hàng', value: (g) => g.bank }, { id: 'p', header: 'Bên nhận', value: (g) => g.party }, { id: 'e', header: 'Hết hạn', kind: 'date', value: (g) => vnDate(g.expiresOn) }, { id: 'a', header: 'Số tiền', kind: 'number', value: (g) => formatMoney(g.amount) }]} rows={w.guarantees} rowKey={(g) => g.id} />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
