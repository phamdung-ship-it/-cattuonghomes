'use client';

import { api, Badge, Button, confirm, CopyButton, DataTable, Dialog, DialogContent, Field, Input, MoneyInput, MultiSelect, PageHeader, RecordSheet, RowAction, RowActions, Select, Sheet, Skeleton, Tabs, Textarea, toast, useData, useList, type Column, type Option, type Tone } from '@home/ui';
import { KeyRound, Plus, Send, Trash2, Wallet } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { LEAD_SOURCE, SOURCE_OPTIONS } from '@/lib/sale';
import { KhoiProject, useSaleProject } from '@/lib/sales';

interface PlanLine { group: string; channel: string; budget: number; goalLeads: number; note?: string }
interface Plan { id: string; projectCode: string; month: string; lines: PlanLine[]; note: string; status: string; late: boolean; budget: number; goalLeads: number; approvalRequestId: string | null }
interface Cell { source: string; week: string; leads: number; qualified: number; visits: number; deals: number; spend: string; cpl: string | null }
interface Report { weeks: string[]; cells: Cell[]; costly: string[]; rule: { weeks: number; factor: number } }
interface Consultant { userId: string; name: string; groups: string[] }

const GROUPS: Option[] = [{ value: 'A', label: 'Nhóm A' }, { value: 'B', label: 'Nhóm B' }, { value: 'C', label: 'Nhóm C' }, { value: 'D', label: 'Nhóm D' }];
const PLAN_STATUS: Record<string, { label: string; tone: Tone }> = { DRAFT: { label: 'Đang soạn', tone: 'neutral' }, IN_APPROVAL: { label: 'Chờ Giám đốc Ban duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' } };
type Tab = 'plans' | 'channels' | 'form' | 'portfolio';
const monthLabel = (m: string) => `Tháng ${m.slice(5)}/${m.slice(0, 4)}`;
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** QT-03 for Ban projects: monthly plan by product group, the Monday channel report, the web-form key and the consultants' product lists. */
export function MarketingBanScreen({ canMarketing, canBan }: { canMarketing: boolean; canBan: boolean }) {
  const { project, picker, current } = useSaleProject(true, 'BAN');
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? 'plans');
  return (
    <>
      <PageHeader title="Marketing của Ban" description="Kế hoạch tháng theo nhóm hàng, hiệu quả kênh, biểu mẫu web, danh mục tư vấn" actions={picker} />
      {current?.owner === 'BLOCK' ? <KhoiProject what="kế hoạch marketing" /> : (
        <>
          <Tabs className="mb-3" tabs={[{ value: 'plans', label: 'Kế hoạch tháng' }, { value: 'channels', label: 'Hiệu quả kênh' }, { value: 'form', label: 'Biểu mẫu web' }, { value: 'portfolio', label: 'Danh mục tư vấn' }]} value={tab} onChange={setTab} />
          {project && tab === 'plans' && <Plans project={project} canEdit={canMarketing} />}
          {project && tab === 'channels' && <Channels project={project} canEdit={canMarketing} />}
          {project && tab === 'form' && <IntakeKey project={project} canEdit={canMarketing || canBan} />}
          {project && tab === 'portfolio' && <Portfolio project={project} canEdit={canBan} />}
        </>
      )}
    </>
  );
}

function Plans({ project, canEdit }: { project: string; canEdit: boolean }) {
  const list = useList<Plan>('/api/sale/ban/plans', { id: 'month', dir: 'desc' }, { project });
  const [open, setOpen] = useState<Plan | 'new' | null>(null);
  const submit = async (p: Plan) => {
    try { await api(`/api/sale/ban/plans/${p.id}/submit`, { method: 'POST' }); toast.success('Đã trình Giám đốc Ban'); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Plan>[] = [
    { id: 'month', header: 'Tháng', sortable: true, value: (p) => monthLabel(p.month) },
    { id: 'groups', header: 'Nhóm hàng, kênh', value: (p) => p.lines.map((l) => `${l.group} · ${LEAD_SOURCE[l.channel] ?? l.channel}`).join('; ') },
    { id: 'budget', header: 'Ngân sách', kind: 'money', value: (p) => p.budget },
    { id: 'goal', header: 'Khách đạt chuẩn mục tiêu', kind: 'number', value: (p) => p.goalLeads },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (p) => <div className="flex flex-col items-start gap-1"><Badge tone={PLAN_STATUS[p.status]?.tone}>{PLAN_STATUS[p.status]?.label}</Badge>{p.late && <Badge tone="danger">Nộp sau hạn</Badge>}</div> },
    {
      id: 'act', header: '', kind: 'actions', cell: (p) => (canEdit && p.status === 'DRAFT' ? (
        <RowActions onEdit={() => setOpen(p)} onDelete={() => api(`/api/sale/ban/plans/${p.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá kế hoạch ${monthLabel(p.month)}?`} onDeleted={list.reload}>
          <RowAction label="Trình duyệt" icon={<Send />} onClick={() => submit(p)} />
        </RowActions>
      ) : null),
    },
  ];
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(p) => p.id} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm dự án, tháng, ghi chú…' }} sort={list.sort} onSortChange={list.onSortChange}
        filters={[{ id: 'status', label: 'Trạng thái', options: Object.entries(PLAN_STATUS).map(([value, x]) => ({ value, label: x.label })), ...list.filter('status') }]}
        actions={canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Lập kế hoạch tháng</Button>}
        onRowClick={(p) => canEdit && p.status === 'DRAFT' && setOpen(p)} emptyText="Chưa có kế hoạch tháng" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <PlanForm project={project} plan={open === 'new' ? null : open} onDone={() => { setOpen(null); list.reload(); }} />}</Sheet>
    </>
  );
}

function PlanForm({ project, plan, onDone }: { project: string; plan: Plan | null; onDone: () => void }) {
  const months = Array.from({ length: 4 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const [month, setMonth] = useState(plan?.month ?? months[1]!);
  const [lines, setLines] = useState<PlanLine[]>(plan?.lines ?? [{ group: 'C', channel: 'FACEBOOK', budget: 0, goalLeads: 0 }]);
  const [note, setNote] = useState(plan?.note ?? '');
  const set = (i: number, patch: Partial<PlanLine>) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const body = { projectCode: project, month, lines, note };
  return (
    <RecordSheet title={plan ? `Kế hoạch ${monthLabel(plan.month)}` : 'Lập kế hoạch marketing tháng'} size="lg" canSave={lines.length > 0 && lines.every((l) => l.budget >= 0 && l.goalLeads >= 0)}
      onSave={() => (plan ? api(`/api/sale/ban/plans/${plan.id}`, { method: 'PATCH', body }) : api('/api/sale/ban/plans', { method: 'POST', body }))} saved="Đã lưu kế hoạch" onDone={onDone}>
      <Field label="Tháng" htmlFor="pm"><Select id="pm" value={month} options={months.map((m) => ({ value: m, label: monthLabel(m) }))} onChange={setMonth} /></Field>
      {lines.map((l, i) => (
        <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 sm:grid-cols-4">
          <Field label="Nhóm hàng" htmlFor={`g${i}`}><Select id={`g${i}`} value={l.group} options={GROUPS} onChange={(v) => set(i, { group: v })} /></Field>
          <Field label="Kênh" htmlFor={`c${i}`}><Select id={`c${i}`} value={l.channel} options={SOURCE_OPTIONS} onChange={(v) => set(i, { channel: v })} /></Field>
          <Field label="Ngân sách" htmlFor={`b${i}`}><MoneyInput id={`b${i}`} value={l.budget || null} onChange={(v) => set(i, { budget: v ?? 0 })} /></Field>
          <Field label="Khách đạt chuẩn mục tiêu" htmlFor={`k${i}`}><Input id={`k${i}`} inputMode="numeric" value={String(l.goalLeads)} onChange={(e) => set(i, { goalLeads: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
          {lines.length > 1 && <div className="col-span-2 sm:col-span-4"><Button size="sm" variant="ghost" onClick={() => setLines((xs) => xs.filter((_, j) => j !== i))}><Trash2 />Bỏ dòng</Button></div>}
        </div>
      ))}
      <Button size="sm" onClick={() => setLines((xs) => [...xs, { group: 'C', channel: 'ADS', budget: 0, goalLeads: 0 }])}><Plus />Thêm dòng</Button>
      <Field label="Ghi chú" htmlFor="pn"><Textarea id="pn" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </RecordSheet>
  );
}

interface Row { source: string; leads: number; qualified: number; visits: number; deals: number; spend: number; cpl: number | null; lastCpl: number | null; costly: boolean }

function Channels({ project, canEdit }: { project: string; canEdit: boolean }) {
  const { data, reload } = useData<Report>(`/api/sale/ban/channels?project=${project}&weeks=8`);
  const [adding, setAdding] = useState(false);
  if (!data) return <Skeleton className="h-64" />;
  const last = data.weeks.at(-1);
  const rows: Row[] = [...new Set(data.cells.map((c) => c.source))].map((source) => {
    const cs = data.cells.filter((c) => c.source === source);
    const sum = (f: (c: Cell) => number) => cs.reduce((s, c) => s + f(c), 0);
    const spend = sum((c) => Number(c.spend));
    const qualified = sum((c) => c.qualified);
    const lw = cs.find((c) => c.week === last);
    return { source, leads: sum((c) => c.leads), qualified, visits: sum((c) => c.visits), deals: sum((c) => c.deals), spend, cpl: qualified ? Math.round(spend / qualified) : null, lastCpl: lw?.cpl ? Number(lw.cpl) : null, costly: data.costly.includes(source) };
  });
  const cols: Column<Row>[] = [
    { id: 'source', header: 'Kênh', cell: (r) => <div className="flex items-center gap-2">{LEAD_SOURCE[r.source] ?? r.source}{r.costly && <Badge tone="danger">Đề xuất dừng</Badge>}</div> },
    { id: 'leads', header: 'Khách vào', kind: 'number', value: (r) => r.leads },
    { id: 'qualified', header: 'Đạt chuẩn', kind: 'number', value: (r) => r.qualified },
    { id: 'visits', header: 'Đến xem', kind: 'number', value: (r) => r.visits },
    { id: 'deals', header: 'Đặt cọc', kind: 'number', value: (r) => r.deals },
    { id: 'spend', header: 'Chi phí 8 tuần', kind: 'money', value: (r) => r.spend },
    { id: 'cpl', header: 'Chi phí mỗi khách đạt chuẩn', kind: 'money', value: (r) => r.cpl },
    { id: 'last', header: `Tuần ${last ? dmy(last) : ''}`, kind: 'money', value: (r) => r.lastCpl },
  ];
  return (
    <>
      {/* short list: one row per lead source, nine at most */}
      <DataTable columns={cols} rows={rows} rowKey={(r) => r.source}
        actions={canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Wallet />Ghi chi phí tuần</Button>}
        emptyText="Chưa có khách hay chi phí trong 8 tuần qua" />
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <SpendForm project={project} weeks={data.weeks} onDone={() => { setAdding(false); reload(); }} />}</Dialog>
    </>
  );
}

function SpendForm({ project, weeks, onDone }: { project: string; weeks: string[]; onDone: () => void }) {
  const [f, setF] = useState({ weekOf: weeks.at(-1) ?? '', source: 'FACEBOOK', amount: null as number | null });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api('/api/sale/ban/channels/spend', { method: 'PUT', body: { projectCode: project, ...f, amount: f.amount ?? 0 } }); toast.success('Đã ghi chi phí'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Ghi chi phí kênh trong tuần" footer={<Button variant="primary" loading={busy} disabled={f.amount === null} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tuần" htmlFor="sw"><Select id="sw" value={f.weekOf} options={[...weeks].reverse().map((w) => ({ value: w, label: `Tuần từ thứ Hai ${dmy(w)}` }))} onChange={(v) => setF({ ...f, weekOf: v })} /></Field>
        <Field label="Kênh" htmlFor="ss"><Select id="ss" value={f.source} options={SOURCE_OPTIONS} onChange={(v) => setF({ ...f, source: v })} /></Field>
        <Field label="Chi phí cả tuần" htmlFor="sa"><MoneyInput id="sa" value={f.amount} onChange={(v) => setF({ ...f, amount: v })} /></Field>
      </div>
    </DialogContent>
  );
}

function IntakeKey({ project, canEdit }: { project: string; canEdit: boolean }) {
  const { data, reload } = useData<{ key: string | null; path: string }>(canEdit ? `/api/sale/ban/intake/${project}` : null);
  if (!canEdit) return <p className="text-sm text-muted">Chuyên viên marketing hoặc Giám đốc Ban quản lý khóa biểu mẫu.</p>;
  if (!data) return <Skeleton className="h-32" />;
  const renew = async () => {
    if (data.key && !(await confirm('Tạo khóa mới? Biểu mẫu đang dùng khóa cũ sẽ ngừng nhận khách.', { danger: true, confirmLabel: 'Tạo khóa mới' }))) return;
    try { await api(`/api/sale/ban/intake/${project}`, { method: 'POST' }); toast.success('Đã tạo khóa'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const url = `${window.location.origin}${data.path}`;
  return (
    <div className="flex max-w-3xl flex-col gap-4 rounded-lg border border-border bg-card p-4 shadow-card">
      <Field label="Địa chỉ nhận khách" htmlFor="iu"><div className="flex gap-2"><Input id="iu" value={url} readOnly /><CopyButton text={url} iconOnly /></div></Field>
      <Field label="Khóa của dự án" htmlFor="ik"><div className="flex gap-2"><Input id="ik" value={data.key ?? 'Chưa có khóa'} readOnly />{data.key && <CopyButton text={data.key} iconOnly />}</div></Field>
      <p className="text-sm text-text-2">Biểu mẫu gửi POST với các trường: key, name, phone, email, source (WEBSITE, FACEBOOK, ZALO, ADS, EVENT), group (A–D), interest, message, consent.</p>
      <div><Button variant="primary" onClick={renew}><KeyRound />{data.key ? 'Tạo khóa mới' : 'Tạo khóa'}</Button></div>
    </div>
  );
}

function Portfolio({ project, canEdit }: { project: string; canEdit: boolean }) {
  const { data, reload } = useData<Consultant[]>(`/api/sale/ban/portfolio/${project}`);
  const [edit, setEdit] = useState<Record<string, string[]> | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Skeleton className="h-32" />;
  const value = edit ?? Object.fromEntries(data.map((c) => [c.userId, c.groups]));
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban/portfolio/${project}`, { method: 'PUT', body: { portfolio: value } }); toast.success('Đã lưu danh mục'); setEdit(null); reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const cols: Column<Consultant>[] = [
    { id: 'name', header: 'Nhân viên tư vấn', value: (c) => c.name },
    { id: 'groups', header: 'Nhóm hàng phụ trách', cell: (c) => (canEdit ? <MultiSelect value={value[c.userId] ?? []} options={GROUPS} placeholder="Mọi nhóm" onChange={(v) => setEdit({ ...value, [c.userId]: v })} /> : (c.groups.join(', ') || 'Mọi nhóm')) },
  ];
  return (
    <>
      {/* short list: the consultants holding the seat, three by the Quyết định */}
      <DataTable columns={cols} rows={data} rowKey={(c) => c.userId} actions={canEdit && edit && <Button size="sm" variant="primary" loading={busy} onClick={save}>Lưu danh mục</Button>} emptyText="Chưa có nhân viên tư vấn nào giữ vị trí" />
    </>
  );
}
