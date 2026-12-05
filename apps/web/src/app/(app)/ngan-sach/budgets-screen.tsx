'use client';

import { api, Badge, Button, DataTable, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, Skeleton, StatCard, Tabs, Textarea, toast, withRowActions, type Column, type Option } from '@home/ui';
import { ArrowRightLeft, Gauge, Landmark, Plus, Send, TrendingUp, Wallet } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { BUDGET_STATE, pct } from '@/lib/finance';
import { useProject } from '@/lib/schedule';
import { useLots } from '@/lib/site';
import { ScreenTabs } from '@/components/screen-tabs';

type Scope = 'PROJECT' | 'OPERATING';
interface Line {
  id: string; name: string; lotCode: string | null; costGroupCode: string | null; departmentCode: string | null; category: string | null;
  amount: string; pendingAmount: string | null; pendingReason: string | null; inApproval: boolean; quarters: string[];
  committed: string; spent: string; actual: string; forecast: string | null; used: number; state: 'ok' | 'warn' | 'over' | 'empty';
}
interface Budget { year: number; rows: Line[]; totals: { amount: string; committed: string; spent: string; actual: string; forecast: string }; pending: number; inApproval: number; canEdit: boolean; categories: string[] }

const thisYear = () => { const d = new Date(); return d.getMonth() + 1 >= 4 ? d.getFullYear() : d.getFullYear() - 1; };
const YEARS: Option[] = Array.from({ length: 4 }, (_, i) => thisYear() - 1 + i).map((y) => ({ value: String(y), label: `Năm tài chính ${y} (04/${y} – 03/${y + 1})` }));

/** FI-01 / Quy chế tài chính Điều 6–7: project budgets by lot and cost group, the Khối's running budget by department and quarter. */
export function BudgetsScreen() {
  const params = useSearchParams();
  const project = useProject();
  const lots = useLots(project.code);
  const [scope, setScope] = useState<Scope>(params.get('tab') === 'operating' ? 'OPERATING' : 'PROJECT');
  const [year, setYear] = useState(params.get('year') ?? String(thisYear()));
  const [data, setData] = useState<Budget>();
  const [open, setOpen] = useState<Line | 'new' | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [moving, setMoving] = useState(false);
  const [refs, setRefs] = useState<{ groups: Option[]; departments: Option[] }>({ groups: [], departments: [] });
  const load = useCallback(() => {
    const q = scope === 'PROJECT' ? `project=${project.code ?? ''}` : `year=${year}`;
    api<Budget>(`/api/finance/budgets?scope=${scope}&${q}`).then(setData, (e: Error) => toast.error(e.message));
  }, [scope, year, project.code]);
  useEffect(load, [load]);
  useEffect(() => {
    void Promise.all([
      api<{ items: { code: string; name: string }[] }>('/api/cost-groups?size=100'),
      api<{ code: string; name: string }[]>('/api/departments/options'),
    ]).then(([g, d]) => setRefs({ groups: g.items.map((x) => ({ value: x.code, label: x.name, hint: x.code })), departments: d.map((x) => ({ value: x.code, label: x.name })) }), () => undefined);
  }, []);

  const columns: Column<Line>[] = [
    { id: 'name', header: 'Dòng ngân sách', cell: (l) => <span className="flex flex-wrap items-center gap-1.5"><span className="font-medium text-navy">{l.name}</span>{l.inApproval ? <Badge tone="warning">Đang chờ duyệt</Badge> : l.pendingAmount !== null && <Badge tone="info" title={l.pendingReason ?? ''}>Đề xuất {formatMoney(l.pendingAmount)}</Badge>}</span> },
    ...(scope === 'PROJECT'
      ? [{ id: 'lot', header: 'Gói', kind: 'code' as const, value: (l: Line) => l.lotCode }, { id: 'group', header: 'Nhóm chi phí', kind: 'code' as const, value: (l: Line) => l.costGroupCode }]
      : [{ id: 'dept', header: 'Phòng', value: (l: Line) => refs.departments.find((d) => d.value === l.departmentCode)?.label ?? l.departmentCode }, { id: 'cat', header: 'Khoản mục', value: (l: Line) => l.category }]),
    { id: 'amount', header: 'Ngân sách duyệt', kind: 'number', value: (l) => formatMoney(l.amount) },
    { id: 'committed', header: 'Đã cam kết', kind: 'number', value: (l) => formatMoney(l.committed) },
    { id: 'spent', header: 'Đã chi', kind: 'number', value: (l) => formatMoney(l.spent) },
    { id: 'actual', header: 'MISA ghi nhận', kind: 'number', value: (l) => (Number(l.actual) ? formatMoney(l.actual) : null) },
    ...(scope === 'PROJECT' ? [{ id: 'forecast', header: 'Dự báo hoàn thành', kind: 'number' as const, cell: (l: Line) => (l.forecast === null ? null : BigInt(l.forecast) > BigInt(l.amount) ? <span className="text-danger" title={`Vượt ${formatMoney(String(BigInt(l.forecast) - BigInt(l.amount)))}`}>{formatMoney(l.forecast)}</span> : formatMoney(l.forecast)) }] : []),
    { id: 'used', header: 'Đã dùng', kind: 'status', cell: (l) => <Badge tone={BUDGET_STATE[l.state].tone} title={BUDGET_STATE[l.state].label}>{pct(l.used)}</Badge> },
  ];
  const t = data?.totals;
  return (
    <>
      <PageHeader
        title="KH năm từng đơn vị"
        description={scope === 'PROJECT' ? project.current?.displayName ?? project.current?.name : undefined}
        actions={<div className="w-full sm:w-80">{scope === 'OPERATING' ? <Select value={year} options={YEARS} onChange={setYear} /> : <Select value={project.code ?? undefined} options={project.options} onChange={project.select} placeholder="Chọn dự án…" />}</div>}
      />
      <ScreenTabs />
      <Tabs className="mb-4" tabs={[{ value: 'PROJECT', label: 'Ngân sách dự án' }, { value: 'OPERATING', label: 'Ngân sách hoạt động' }]} value={scope} onChange={setScope} />
      {!data || !t ? <Skeleton className="h-64" /> : (
        <>
          <div className={`mb-5 grid grid-cols-2 gap-3 ${scope === 'PROJECT' ? 'xl:grid-cols-5' : 'xl:grid-cols-4'}`}>
            <StatCard label="Ngân sách đã duyệt" value={formatMoney(t.amount)} hint={`${data.rows.length} dòng`} icon={Landmark} tone="info" />
            <StatCard label="Đã cam kết" value={formatMoney(t.committed)} hint={Number(t.amount) ? `${pct(Number(t.committed) / Number(t.amount))} ngân sách` : undefined} icon={Gauge} tone={data.rows.some((r) => r.state === 'over') ? 'danger' : data.rows.some((r) => r.state === 'warn') ? 'warning' : 'success'} />
            <StatCard label="Đã chi" value={formatMoney(t.spent)} hint={Number(t.actual) ? `MISA ghi nhận ${formatMoney(t.actual)}` : undefined} icon={Wallet} tone="violet" />
            {scope === 'PROJECT' && <StatCard label="Dự báo hoàn thành" value={formatMoney(t.forecast)} hint={BigInt(t.forecast) > BigInt(t.amount) ? `Vượt ${formatMoney(String(BigInt(t.forecast) - BigInt(t.amount)))}` : 'Trong ngân sách'} icon={TrendingUp} tone={BigInt(t.forecast) > BigInt(t.amount) ? 'danger' : 'neutral'} />}
            <StatCard label="Thay đổi chờ trình" value={String(data.pending)} hint={data.inApproval ? `${data.inApproval} dòng đang chờ duyệt` : 'Không dòng nào đang chờ duyệt'} icon={Send} tone={data.pending ? 'warning' : 'neutral'} />
          </div>
          {/* short list: a budget has tens of lines, one per lot and cost group or department and category */}
          <DataTable
            columns={withRowActions(columns, data.canEdit, { onEdit: setOpen, onDelete: (l) => api(`/api/finance/budgets/${l.id}`, { method: 'DELETE' }), deleteQuestion: (l) => `Xoá dòng «${l.name}»?`, onDeleted: load })}
            rows={data.rows}
            rowKey={(l) => l.id}
            onRowClick={data.canEdit ? setOpen : undefined}
            actions={data.canEdit && <div className="flex gap-2">
              {data.pending > 0 && <Button size="sm" onClick={() => setSubmitting(true)}><Send />Trình duyệt {data.pending} thay đổi</Button>}
              {data.rows.filter((l) => !l.inApproval && l.pendingAmount === null).length > 1 && <Button size="sm" onClick={() => setMoving(true)}><ArrowRightLeft />Điều chuyển</Button>}
              <Button variant="primary" size="sm" disabled={scope === 'PROJECT' && !project.code} onClick={() => setOpen('new')}><Plus />Thêm dòng</Button>
            </div>}
            emptyText="Chưa lập ngân sách"
            emptyAction={data.canEdit && <Button variant="primary" size="sm" disabled={scope === 'PROJECT' && !project.code} onClick={() => setOpen('new')}><Plus />Thêm dòng ngân sách</Button>}
          />
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && data && <LineForm scope={scope} project={project.code} year={Number(year)} row={open === 'new' ? null : open} lots={lots} groups={refs.groups} departments={refs.departments} categories={data.categories} onDone={() => { setOpen(null); load(); }} />}
      </Sheet>
      <Sheet open={moving} onOpenChange={setMoving}>
        {moving && data && <TransferForm rows={data.rows.filter((l) => !l.inApproval && l.pendingAmount === null)} onDone={() => { setMoving(false); load(); }} />}
      </Sheet>
      <Sheet open={submitting} onOpenChange={setSubmitting}>
        {submitting && <SubmitForm scope={scope} project={project.code} year={Number(year)} onDone={() => { setSubmitting(false); load(); }} />}
      </Sheet>
    </>
  );
}

function LineForm({ scope, project, year, row, lots, groups, departments, categories, onDone }: { scope: Scope; project: string | null; year: number; row: Line | null; lots: Option[]; groups: Option[]; departments: Option[]; categories: string[]; onDone: () => void }) {
  const quarter = (i: number) => (row && Number(row.amount) ? Math.round((Number(row.quarters[i] ?? 0) / Number(row.amount)) * 100) : 25);
  const [f, setF] = useState({
    name: row?.name ?? '', lotCode: row?.lotCode ?? '', costGroupCode: row?.costGroupCode ?? '', departmentCode: row?.departmentCode ?? '', category: row?.category ?? '',
    amount: Number(row?.pendingAmount ?? row?.amount ?? 0) || null as number | null, reason: row?.pendingReason ?? '', quarters: [0, 1, 2, 3].map(quarter),
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const changed = !row || String(f.amount ?? 0) !== row.amount;
  const body = {
    name: f.name, amount: String(f.amount ?? 0), reason: f.reason || undefined,
    ...(scope === 'PROJECT' ? { lotCode: f.lotCode || null, costGroupCode: f.costGroupCode || null } : { departmentCode: f.departmentCode, category: f.category, quarters: f.quarters }),
  };
  const quartersOk = scope === 'PROJECT' || f.quarters.reduce((a, b) => a + b, 0) === 100;
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm dòng ngân sách'}
      readOnly={row?.inApproval}
      canSave={!!f.name.trim() && f.amount !== null && quartersOk && (scope === 'PROJECT' || (!!f.departmentCode && !!f.category)) && (!row || !changed || !!f.reason.trim())}
      onSave={() => (row ? api(`/api/finance/budgets/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/budgets', { method: 'POST', body: { ...body, scope, ...(scope === 'PROJECT' ? { projectCode: project } : { fiscalYear: year }) } }))}
      saved="Đã lưu; số tiền mới có hiệu lực sau khi được duyệt"
      onDone={onDone}
    >
      <Field label="Tên dòng" htmlFor="name"><Input id="name" value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus={!row} /></Field>
      {scope === 'PROJECT' ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Gói thầu" htmlFor="lot"><Select id="lot" value={f.lotCode} options={[{ value: '', label: 'Chung toàn dự án' }, ...lots]} onChange={(v) => set('lotCode', v)} /></Field>
          <Field label="Nhóm chi phí" htmlFor="group"><Select id="group" value={f.costGroupCode} options={[{ value: '', label: 'Mọi nhóm' }, ...groups]} onChange={(v) => set('costGroupCode', v)} /></Field>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phòng" htmlFor="dept"><Select id="dept" value={f.departmentCode || undefined} options={departments} onChange={(v) => set('departmentCode', v)} placeholder="Chọn phòng" /></Field>
            <Field label="Khoản mục" htmlFor="cat"><Select id="cat" value={f.category || undefined} options={categories.map((c) => ({ value: c, label: c }))} onChange={(v) => set('category', v)} placeholder="Chọn khoản mục" /></Field>
          </div>
          <div className="grid grid-cols-4 gap-3">
            {f.quarters.map((q, i) => <Field key={i} label={`Quý ${i + 1} (%)`} htmlFor={`q${i}`}><Input id={`q${i}`} inputMode="numeric" value={String(q)} onChange={(e) => set('quarters', f.quarters.map((x, k) => (k === i ? Number(e.target.value.replace(/\D/g, '') || 0) : x)))} /></Field>)}
          </div>
        </>
      )}
      <Field label={row ? 'Số tiền đề xuất' : 'Số tiền'} htmlFor="amount"><MoneyInput id="amount" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
      {row && changed && <Field label="Lý do điều chỉnh" htmlFor="reason"><Textarea id="reason" rows={2} value={f.reason} onChange={(e) => set('reason', e.target.value)} /></Field>}
    </RecordSheet>
  );
}

function SubmitForm({ scope, project, year, onDone }: { scope: Scope; project: string | null; year: number; onDone: () => void }) {
  const [reason, setReason] = useState('');
  return (
    <RecordSheet
      title="Trình duyệt ngân sách"
      canSave={!!reason.trim()}
      onSave={() => api('/api/finance/budgets/submit', { method: 'POST', body: { scope, project: project ?? undefined, year, reason } })}
      saved="Đã trình Kế toán trưởng và Giám đốc Khối"
      onDone={onDone}
    >
      <Field label="Căn cứ, lý do" htmlFor="reason"><Textarea id="reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </RecordSheet>
  );
}

/** QT-TC-01 step 5: money moved between two approved lines; up to 10% of the source is BOD-01's call. */
function TransferForm({ rows, onDone }: { rows: Line[]; onDone: () => void }) {
  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const options = rows.map((l) => ({ value: l.id, label: `${l.name} · ${formatMoney(l.amount)}` }));
  const from = rows.find((l) => l.id === fromId);
  const free = from ? Math.max(0, Number(from.amount) - Number(from.committed)) : 0;
  const share = from && amount && Number(from.amount) ? (amount / Number(from.amount)) * 100 : 0;
  return (
    <RecordSheet
      title="Điều chuyển ngân sách"
      canSave={!!fromId && !!toId && fromId !== toId && !!amount && amount <= free && !!reason.trim()}
      onSave={() => api('/api/finance/budgets/transfer', { method: 'POST', body: { fromId, toId, amount: String(amount), reason } })}
      saved={share > 10 ? 'Đã trình duyệt; quá 10% dòng nên lên cả Tập đoàn' : 'Đã trình duyệt'}
      onDone={onDone}
    >
      <Field label="Từ dòng" htmlFor="from"><Select id="from" value={fromId || undefined} options={options} onChange={setFromId} placeholder="Chọn dòng chuyển đi" /></Field>
      <Field label="Sang dòng" htmlFor="to"><Select id="to" value={toId || undefined} options={options.filter((o) => o.value !== fromId)} onChange={setToId} placeholder="Chọn dòng nhận" /></Field>
      <Field label={from ? `Số tiền (còn ${formatMoney(String(free))} chưa cam kết)` : 'Số tiền'} htmlFor="amount"><MoneyInput id="amount" value={amount} onChange={setAmount} /></Field>
      {share > 0 && <Badge tone={share > 10 ? 'warning' : 'neutral'}>{share.toFixed(1)}% dòng chuyển đi</Badge>}
      <Field label="Lý do" htmlFor="reason"><Textarea id="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </RecordSheet>
  );
}
