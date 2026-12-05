'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, MultiSelect, PageHeader, RowAction, Select, Skeleton, StatCard, Tabs, Textarea, toast, useData, type Column } from '@home/ui';
import { ScreenTabs } from '@/components/screen-tabs';
import { BadgeCheck, CalendarCheck, CalendarClock, Clock, Pencil, Plus, Send, Sparkles, Trash2, Wallet } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

type Kind = 'INTERNAL' | 'EXTERNAL' | 'CERTIFICATE';
const KIND: Record<Kind, string> = { INTERNAL: 'Nội bộ', EXTERNAL: 'Bên ngoài', CERTIFICATE: 'Chứng chỉ' };
const PLAN_STATE = { DRAFT: { label: 'Đang lập', tone: 'neutral' }, PENDING: { label: 'Chờ Giám đốc duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' } } as const;
interface Item { id: string; title: string; kind: Kind; quarter: number; userIds: string[]; who: string; competency: string; provider: string; hours: number; cost: number; held: number }
interface Plan { year: number; state: keyof typeof PLAN_STATE; budget: number; hours: number; people: { value: string; label: string }[]; items: Item[] }
interface Evaluation { id: string; name: string; seat: string; course: string; toDay: string; due: string; result: string }
interface Report {
  hoursTarget: number; from: string; to: string;
  totals: { courses: number; hours: number; cost: number; hoursPerPerson: number; planDone: number | null; certificates: number | null; idpDone: number | null; evaluationsDue: number };
  rows: { userId: string; name: string; seat: string; courses: number; hours: number; cost: number; yearHours: number }[];
}
type Tab = 'plan' | 'evaluations' | 'report';

async function call(path: string, method: string, body: object | undefined, ok: string) {
  try { await api(path, { method, body }); toast.success(ok); return true; } catch (e) { toast.error((e as Error).message); return false; }
}

/** QT-NS-04: the year's plan and budget, courses waiting for the head's review, and the quarterly report. */
export function TrainingScreen() {
  const params = useSearchParams();
  const { data: ev, reload: reloadEv } = useData<{ canHr: boolean; canSeePlan: boolean; rows: Evaluation[] }>('/api/training/evaluations');
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) || 'plan');
  const [year, setYear] = useState(Number(params.get('year')) || new Date().getFullYear());
  if (!ev) return <><PageHeader title="Lịch đào tạo" /><Skeleton className="h-96" /></>;
  const tabs = ev.canSeePlan ? [{ value: 'plan' as Tab, label: 'Kế hoạch năm' }, { value: 'evaluations' as Tab, label: `Đánh giá sau đào tạo (${ev.rows.length})` }, { value: 'report' as Tab, label: 'Báo cáo quý' }] : [{ value: 'evaluations' as Tab, label: 'Đánh giá sau đào tạo' }];
  const current = ev.canSeePlan ? tab : 'evaluations';
  const years = [year - 1, year, year + 1].map((y) => ({ value: String(y), label: `Năm ${y}` }));
  return (
    <>
      <PageHeader title="Lịch đào tạo" actions={ev.canSeePlan && current !== 'evaluations' && <Select className="w-32" value={String(year)} options={years} onChange={(v) => setYear(Number(v))} />} />
      <ScreenTabs />
      <div className="mb-3"><Tabs tabs={tabs} value={current} onChange={setTab} /></div>
      {current === 'plan' && <PlanTab key={year} year={year} canEdit={ev.canHr} />}
      {current === 'evaluations' && <Evaluations rows={ev.rows} onDone={reloadEv} />}
      {current === 'report' && <ReportTab year={year} />}
    </>
  );
}

function PlanTab({ year, canEdit }: { year: number; canEdit: boolean }) {
  const { data, reload } = useData<Plan>(`/api/training/plans/${year}`);
  const [editing, setEditing] = useState<Item | 'new' | null>(null);
  const [holding, setHolding] = useState<Item | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  const draft = canEdit && data.state === 'DRAFT';
  const suggest = async () => {
    try { const r = await api<{ added: number }>(`/api/training/plans/${year}/suggest`, { method: 'POST' }); toast.success(r.added ? `Đã thêm ${r.added} khoá` : 'Không có gì mới để thêm'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const submit = async () => { if ((await confirm(`Trình Giám đốc Khối duyệt kế hoạch đào tạo năm ${year}, ngân sách ${formatMoney(data.budget)}?`)) && (await call(`/api/training/plans/${year}/submit`, 'POST', undefined, 'Đã trình duyệt'))) reload(); };
  const cols: Column<Item>[] = [
    { id: 'q', header: 'Quý', kind: 'code', value: (i) => `Q${i.quarter}` },
    { id: 'title', header: 'Khoá học', cell: (i) => <div><div className="font-medium text-navy">{i.title}</div><div className="text-xs text-muted">{[i.provider, i.competency].filter(Boolean).join(' · ')}</div></div> },
    { id: 'kind', header: 'Loại', value: (i) => KIND[i.kind] },
    { id: 'who', header: 'Người học', value: (i) => i.who },
    { id: 'hours', header: 'Giờ', kind: 'number', value: (i) => String(i.hours) },
    { id: 'cost', header: 'Chi phí', kind: 'money', value: (i) => i.cost },
    { id: 'held', header: 'Đã học', kind: 'status', cell: (i) => (i.held ? <Badge tone="success">Đã tổ chức</Badge>
      : new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }) > `${year}-${String(i.quarter * 3).padStart(2, '0')}-31` ? <Badge tone="danger">Quá hạn</Badge>
      : <Badge tone="neutral">Chưa tổ chức</Badge>) },
    ...(draft ? [{ id: 'row', header: '', kind: 'actions' as const, cell: (i: Item) => <div className="flex gap-1"><RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(i)} /><RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if ((await confirm(`Xoá «${i.title}»?`, { danger: true, confirmLabel: 'Xoá' })) && (await call(`/api/training/items/${i.id}`, 'DELETE', undefined, 'Đã xoá'))) reload(); }} /></div> }] : []),
    ...(canEdit && data.state === 'APPROVED' ? [{ id: 'row', header: '', kind: 'actions' as const, cell: (i: Item) => <RowAction label="Ghi đã tổ chức" icon={<CalendarCheck />} onClick={() => setHolding(i)} /> }] : []),
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={PLAN_STATE[data.state].tone}>{PLAN_STATE[data.state].label}</Badge>
        <span className="text-sm text-muted">Ngân sách {formatMoney(data.budget)} · {data.items.length} khoá</span>
        <div className="ml-auto flex flex-wrap gap-2">
          {draft && <Button size="sm" onClick={suggest}><Sparkles />Lấy từ kế hoạch phát triển, chứng chỉ</Button>}
          {draft && <Button size="sm" onClick={() => setEditing('new')}><Plus />Thêm khoá</Button>}
          {draft && <Button size="sm" variant="primary" disabled={!data.items.length} onClick={submit}><Send />Trình duyệt</Button>}
        </div>
      </div>
      <DataTable columns={cols} rows={data.items} paging="local" rowKey={(i) => i.id} onRowClick={draft ? (i) => setEditing(i) : canEdit && data.state === 'APPROVED' ? setHolding : undefined} emptyText="Chưa có khoá nào trong kế hoạch" />
      <Dialog open={!!holding} onOpenChange={(v) => !v && setHolding(null)}>
        {holding && <HeldForm item={holding} people={data.people} onDone={() => { setHolding(null); reload(); }} />}
      </Dialog>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && <ItemForm year={year} people={data.people} row={editing === 'new' ? undefined : editing} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </div>
  );
}

function ItemForm({ year, people, row, onDone }: { year: number; people: Plan['people']; row?: Item; onDone: () => void }) {
  const [f, setF] = useState({ title: row?.title ?? '', kind: row?.kind ?? 'EXTERNAL', quarter: String(row?.quarter ?? 1), userIds: row?.userIds ?? [], provider: row?.provider ?? '', hours: String(row?.hours ?? 8), cost: (row?.cost ?? 0) as number | null });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    if (await call(row ? `/api/training/items/${row.id}` : `/api/training/plans/${year}/items`, row ? 'PUT' : 'POST', { ...f, quarter: Number(f.quarter), hours: Number(f.hours) || 0, cost: f.cost ?? 0 }, 'Đã lưu khoá')) onDone();
    setBusy(false);
  };
  return (
    <DialogContent title={row ? row.title : 'Khoá đào tạo mới'} size="lg" footer={<Button variant="primary" disabled={busy || f.title.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Khoá học" htmlFor="it"><Input id="it" value={f.title} onChange={(e) => setF((x) => ({ ...x, title: e.target.value }))} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Loại" htmlFor="ik"><Select id="ik" value={f.kind} options={Object.entries(KIND).map(([value, label]) => ({ value, label }))} onChange={(v) => setF((x) => ({ ...x, kind: v as Kind }))} /></Field>
          <Field label="Quý" htmlFor="iq"><Select id="iq" value={f.quarter} options={[1, 2, 3, 4].map((q) => ({ value: String(q), label: `Quý ${q}` }))} onChange={(v) => setF((x) => ({ ...x, quarter: v }))} /></Field>
          <Field label="Đơn vị đào tạo" htmlFor="ip"><Input id="ip" value={f.provider} onChange={(e) => setF((x) => ({ ...x, provider: e.target.value }))} /></Field>
          <Field label="Số giờ" htmlFor="ih"><Input id="ih" type="number" min={0} value={f.hours} onChange={(e) => setF((x) => ({ ...x, hours: e.target.value }))} /></Field>
          <Field label="Chi phí" htmlFor="ic"><MoneyInput id="ic" value={f.cost} onChange={(v) => setF((x) => ({ ...x, cost: v }))} /></Field>
        </div>
        <Field label="Người học (bỏ trống là toàn Khối)" htmlFor="iu"><MultiSelect id="iu" value={f.userIds} options={people} onChange={(v) => setF((x) => ({ ...x, userIds: v }))} /></Field>
      </div>
    </DialogContent>
  );
}

/** QT-NS-04 step 3: a planned course took place; each learner gets it on their record, which starts the review three months on. */
function HeldForm({ item, people, onDone }: { item: Item; people: Plan['people']; onDone: () => void }) {
  const [f, setF] = useState({ fromDay: '', toDay: '', userIds: item.userIds.length ? item.userIds : people.map((p) => p.value), result: '', committedUntil: '' });
  const [busy, setBusy] = useState(false);
  const each = f.userIds.length ? Math.round(item.cost / f.userIds.length) : 0;
  const contract = each >= 10_000_000;
  async function save() {
    setBusy(true);
    let done = 0;
    try {
      for (const user of f.userIds) {
        await api(`/api/staff/${user}/trainings`, { method: 'POST', body: { course: item.title, provider: item.provider, fromDay: f.fromDay, toDay: f.toDay || f.fromDay, hours: item.hours, cost: each, result: f.result, planItemId: item.id, committedUntil: contract ? f.committedUntil : null } });
        done++;
      }
      toast.success(`Đã ghi khoá học vào hồ sơ ${done} người`);
      onDone();
    } catch (e) {
      toast.error(done ? `Đã ghi ${done}/${f.userIds.length} người; dừng ở người kế tiếp: ${(e as Error).message}` : (e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title={`Ghi đã tổ chức · ${item.title}`} description={`${item.hours} giờ · ${formatMoney(item.cost)}${f.userIds.length > 1 ? `, chia ${formatMoney(each)} mỗi người` : ''}`} size="lg"
      footer={<Button variant="primary" disabled={busy || !f.fromDay || !f.userIds.length || (contract && !f.committedUntil)} onClick={save}>Ghi vào hồ sơ</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Từ ngày" htmlFor="hf"><DatePicker id="hf" value={f.fromDay} onChange={(v) => setF((x) => ({ ...x, fromDay: v ?? '' }))} /></Field>
          <Field label="Đến ngày" htmlFor="ht"><DatePicker id="ht" value={f.toDay || f.fromDay} onChange={(v) => setF((x) => ({ ...x, toDay: v ?? '' }))} /></Field>
        </div>
        <Field label="Người đã học" htmlFor="hu"><MultiSelect id="hu" value={f.userIds} options={people} onChange={(v) => setF((x) => ({ ...x, userIds: v }))} /></Field>
        {contract && <Field label="Cam kết làm việc đến (hợp đồng đào tạo)" htmlFor="hc"><DatePicker id="hc" value={f.committedUntil} onChange={(v) => setF((x) => ({ ...x, committedUntil: v ?? '' }))} /></Field>}
        <Field label="Kết quả (chứng chỉ, điểm)" htmlFor="hr"><Textarea id="hr" rows={2} value={f.result} onChange={(e) => setF((x) => ({ ...x, result: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}

function Evaluations({ rows, onDone }: { rows: Evaluation[]; onDone: () => void }) {
  const [open, setOpen] = useState<Evaluation | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const cols: Column<Evaluation>[] = [
    { id: 'name', header: 'Người học', cell: (e) => <div><div className="font-medium text-navy">{e.name}</div><div className="text-xs text-muted">{e.seat}</div></div> },
    { id: 'course', header: 'Khoá học', value: (e) => e.course },
    { id: 'to', header: 'Kết thúc', kind: 'date', value: (e) => vnDate(e.toDay) },
    { id: 'due', header: 'Hạn đánh giá', kind: 'status', cell: (e) => <Badge tone={e.due < today ? 'danger' : 'info'}>{vnDate(e.due)}</Badge> },
  ];
  return (
    <>
      <DataTable columns={cols} rows={rows} paging="local" rowKey={(e) => e.id} onRowClick={setOpen} emptyText="Không có khoá nào chờ đánh giá" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <EvaluationForm e={open} onDone={() => { setOpen(null); onDone(); }} />}</Dialog>
    </>
  );
}

function EvaluationForm({ e, onDone }: { e: Evaluation; onDone: () => void }) {
  const [text, setText] = useState('');
  return (
    <DialogContent title={`${e.name} · ${e.course}`} footer={<Button variant="primary" disabled={text.trim().length < 5} onClick={async () => { if (await call(`/api/training/evaluations/${e.id}`, 'PUT', { evaluation: text }, 'Đã lưu đánh giá')) onDone(); }}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {e.result && <p className="text-sm text-muted">Kết quả khoá học: {e.result}</p>}
        <Field label="Kết quả bài kiểm tra, áp dụng vào công việc" htmlFor="ev"><Textarea id="ev" rows={4} value={text} onChange={(x) => setText(x.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function ReportTab({ year }: { year: number }) {
  const [quarter, setQuarter] = useState(String(Math.floor(new Date().getMonth() / 3) + 1));
  const { data } = useData<Report>(`/api/training/report?year=${year}&quarter=${quarter}`);
  const pct = (v: number | null) => (v === null ? '–' : `${v.toLocaleString('vi-VN')}%`);
  const cols: Column<Report['rows'][number]>[] = [
    { id: 'name', header: 'Họ tên', cell: (r) => <div><div className="font-medium text-navy">{r.name}</div><div className="text-xs text-muted">{r.seat}</div></div> },
    { id: 'courses', header: 'Số khoá trong quý', kind: 'number', value: (r) => String(r.courses) },
    { id: 'hours', header: 'Giờ trong quý', kind: 'number', value: (r) => String(r.hours) },
    { id: 'cost', header: 'Chi phí trong quý', kind: 'money', value: (r) => r.cost },
    { id: 'year', header: 'Giờ từ đầu năm', kind: 'number', cell: (r) => <span className={data && r.yearHours < data.hoursTarget ? 'text-warning' : undefined}>{r.yearHours}</span> },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="w-40"><Select value={quarter} options={[1, 2, 3, 4].map((q) => ({ value: String(q), label: `Quý ${q}` }))} onChange={setQuarter} /></div>
      {!data ? <Skeleton className="h-64" /> : (
        <>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Giờ học bình quân/người" value={String(data.totals.hoursPerPerson)} hint={`Mục tiêu ${data.hoursTarget} giờ/năm`} icon={Clock} tone="info" />
            <StatCard label="Chi phí đào tạo quý" value={formatMoney(data.totals.cost)} hint={`${data.totals.courses} khoá`} icon={Wallet} tone="info" />
            <StatCard label="Hoàn thành kế hoạch" value={pct(data.totals.planDone)} hint={`Đến hết quý · kế hoạch phát triển đạt ${pct(data.totals.idpDone)}${data.totals.evaluationsDue ? ` · ${data.totals.evaluationsDue} khoá quá hạn đánh giá` : ''}`} icon={CalendarClock} tone="success" />
            <StatCard label="Chứng chỉ bắt buộc còn hạn" value={pct(data.totals.certificates)} icon={BadgeCheck} tone={data.totals.certificates === 100 || data.totals.certificates === null ? 'success' : 'danger'} />
          </div>
          <DataTable columns={cols} rows={data.rows} paging="local" rowKey={(r) => r.userId} />
        </>
      )}
    </div>
  );
}
