'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, formatDateTime, Input, PageHeader, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, useData, useList, type Column } from '@home/ui';
import { Lock, Plus, Send, Trash2, Zap } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { Fragment, useState } from 'react';
import { dong } from '@/lib/sales';

interface Item { id: string; code: string; kind: 'WEEKLY' | 'FLASH'; weekOf: string | null; lockedAt: string | null; status: string; sentAt: string | null; sentBy: string; provisional: boolean; event: string; createdAt: string }
interface Figure { key: string; group: string; label: string; unit: string; level: boolean; week: number; month: number; monthPlan: number | null; year: number; yearPlan: number | null; diff: { week: number; month: number; year: number } | null }
interface Report extends Item {
  rows: Figure[]; risks: { risk: string; impact?: string; action?: string }[]; proposals: { text: string; dueOn: string }[]; focus: string; impact: string; done: string; proposal: string;
  can: { edit: boolean; send: boolean };
}
interface Plan { year: number; months: { month: number; values: Record<string, number> }[]; note: string; status: string; approvedAt: string | null; rows: { key: string; group: string; label: string; unit: string; level: boolean }[]; canEdit: boolean }

type Tab = 'week' | 'flash' | 'plan';
const fail = (e: unknown) => toast.error((e as Error).message);
const value = (v: number | null | undefined, unit: string) => (v === null || v === undefined ? '—' : unit === 'đ' ? dong(v) : `${v.toLocaleString('vi-VN')}${unit === '%' ? ' %' : ''}`);
const PLAN_STATUS = { DRAFT: { label: 'Đang lập', tone: 'neutral' }, IN_APPROVAL: { label: 'Chờ Tổng giám đốc duyệt', tone: 'warning' }, APPROVED: { label: 'Tổng giám đốc đã duyệt', tone: 'success' } } as const;

/** QT-19 and QT-18 steps 1–2: BM-23 weekly with figures locked at 16:00 Friday, the same-day report, and the year plan by month. */
export function BanReportScreen() {
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? 'week');
  const [open, setOpen] = useState<string | null>(params.get('id'));
  return (
    <>
      <PageHeader title="Báo cáo, kế hoạch của Ban" description="Báo cáo tuần gửi Tổng giám đốc trước 9 giờ thứ Hai, số liệu khóa 16 giờ thứ Sáu" />
      <Tabs className="mb-4" tabs={[{ value: 'week', label: 'Báo cáo tuần' }, { value: 'flash', label: 'Báo cáo nhanh' }, { value: 'plan', label: 'Kế hoạch năm' }]} value={tab} onChange={setTab} />
      {tab === 'plan' ? <PlanTab year={Number(params.get('year')) || new Date().getFullYear()} /> : <Reports kind={tab === 'week' ? 'WEEKLY' : 'FLASH'} onOpen={setOpen} />}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <ReportSheet id={open} />}</Sheet>
    </>
  );
}

function Reports({ kind, onOpen }: { kind: 'WEEKLY' | 'FLASH'; onOpen: (id: string) => void }) {
  const list = useList<Item>('/api/sale/ban-reports', { id: 'createdAt', dir: 'desc' }, { kind });
  const [flash, setFlash] = useState(false);
  const lock = async () => { try { const r = await api<{ id: string }>('/api/sale/ban-reports/lock', { method: 'POST', body: {} }); toast.success('Đã khóa số liệu tuần'); list.reload(); onOpen(r.id); } catch (e) { fail(e); } };
  const remove = async (r: Item) => { try { await api(`/api/sale/ban-reports/${r.id}`, { method: 'DELETE' }); toast.success('Đã bỏ, có thể khóa lại'); list.reload(); } catch (e) { fail(e); } };
  const cols: Column<Item>[] = kind === 'WEEKLY' ? [
    { id: 'code', header: 'Số', kind: 'code', value: (r) => r.code },
    { id: 'week', header: 'Tuần từ', kind: 'date', value: (r) => r.weekOf },
    { id: 'locked', header: 'Khóa số lúc', value: (r) => (r.lockedAt ? formatDateTime(r.lockedAt) : '—') },
    { id: 'sent', header: 'Gửi Tổng giám đốc', value: (r) => (r.sentAt ? `${formatDateTime(r.sentAt)} · ${r.sentBy}` : '—') },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={r.status === 'SENT' ? 'success' : 'warning'}>{r.status === 'SENT' ? (r.provisional ? 'Đã gửi · số tạm tính' : 'Đã gửi') : 'Chờ gửi'}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (r.status === 'DRAFT' ? <Button size="icon" variant="ghost" title="Bỏ để khóa lại" onClick={(e) => { e.stopPropagation(); void remove(r); }}><Trash2 /></Button> : null) },
  ] : [
    { id: 'code', header: 'Số', kind: 'code', value: (r) => r.code },
    { id: 'at', header: 'Lúc gửi', value: (r) => (r.sentAt ? formatDateTime(r.sentAt) : '—') },
    { id: 'event', header: 'Sự việc', value: (r) => r.event },
    { id: 'st', header: 'Số liệu', kind: 'status', cell: () => <Badge tone="warning">Số tạm tính</Badge> },
  ];
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm mã, trọng tâm, sự việc…' }} sort={list.sort} onSortChange={list.onSortChange} onRowClick={(r) => onOpen(r.id)}
        actions={kind === 'WEEKLY' ? <Button size="sm" onClick={lock}><Lock />Khóa số liệu tuần này</Button> : <Button size="sm" variant="primary" onClick={() => setFlash(true)}><Zap />Báo cáo nhanh</Button>}
        emptyText={kind === 'WEEKLY' ? 'Chưa có tuần nào khóa số liệu · 16 giờ thứ Sáu khóa số, hệ thống lập báo cáo gửi Tổng giám đốc' : 'Chưa có báo cáo nhanh'}
        emptyAction={kind === 'WEEKLY' ? <Button size="sm" variant="primary" onClick={lock}><Lock />Khóa số liệu tuần này</Button> : <Button size="sm" variant="primary" onClick={() => setFlash(true)}><Zap />Báo cáo nhanh</Button>} />
      <Dialog open={flash} onOpenChange={setFlash}>{flash && <FlashForm onDone={() => { setFlash(false); list.reload(); }} />}</Dialog>
    </>
  );
}

function FlashForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ event: '', impact: '', done: '', proposal: '' });
  const [busy, setBusy] = useState(false);
  const ok = f.event.trim().length >= 5 && f.impact.trim().length >= 2 && f.done.trim().length >= 2 && f.proposal.trim().length >= 2;
  const send = async () => { setBusy(true); try { await api('/api/sale/ban-reports/flash', { method: 'POST', body: f }); toast.success('Đã gửi Tổng giám đốc'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <DialogContent title="Báo cáo nhanh gửi Tổng giám đốc" size="lg" footer={<Button variant="primary" loading={busy} disabled={!ok} onClick={send}><Send />Gửi trong ngày</Button>}>
      {([['event', 'Sự việc'], ['impact', 'Ảnh hưởng'], ['done', 'Việc đã làm'], ['proposal', 'Đề xuất']] as const).map(([k, label]) => (
        <Field key={k} label={label} htmlFor={k}><Textarea id={k} rows={2} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>
      ))}
      <p className="text-sm text-muted">Số liệu trong báo cáo nhanh được ghi là số tạm tính.</p>
    </DialogContent>
  );
}

function ReportSheet({ id }: { id: string }) {
  const { data, reload } = useData<Report>(`/api/sale/ban-reports/${id}`);
  const [risks, setRisks] = useState<Report['risks'] | null>(null);
  const [proposals, setProposals] = useState<Report['proposals'] | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [provisional, setProvisional] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <SheetContent title="Báo cáo" size="lg"><Skeleton className="h-96" /></SheetContent>;
  if (data.kind === 'FLASH') {
    return (
      <SheetContent title={`Báo cáo nhanh ${data.code}`} size="lg">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          {([['Sự việc', data.event], ['Ảnh hưởng', data.impact], ['Việc đã làm', data.done], ['Đề xuất', data.proposal], ['Gửi lúc', data.sentAt ? `${formatDateTime(data.sentAt)} · ${data.sentBy}` : '—']] as const).map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></Fragment>)}
        </dl>
        <Badge className="mt-3" tone="warning">Số tạm tính</Badge>
      </SheetContent>
    );
  }
  const r = risks ?? data.risks, p = proposals ?? data.proposals, fo = focus ?? data.focus, pv = provisional ?? data.provisional;
  const diff = (d: number | undefined, unit: string) => (d ? <span className="ml-1 text-xs text-warning" title="Số liệu đã thay đổi sau khi khóa">({d > 0 ? '+' : ''}{value(d, unit)})</span> : null);
  const cols: Column<Figure>[] = [
    { id: 'l', header: 'Chỉ tiêu', value: (f) => `${f.group.toUpperCase()} – ${f.label}` },
    { id: 'w', header: 'Tuần này', kind: 'number', cell: (f) => <>{value(f.week, f.unit)}{diff(f.diff?.week, f.unit)}</> },
    { id: 'm', header: 'Lũy kế tháng', kind: 'number', cell: (f) => <>{value(f.month, f.unit)}{diff(f.diff?.month, f.unit)}</> },
    { id: 'mp', header: 'Kế hoạch tháng', kind: 'number', value: (f) => value(f.monthPlan, f.unit) },
    { id: 'y', header: 'Lũy kế năm', kind: 'number', cell: (f) => <>{value(f.year, f.unit)}{diff(f.diff?.year, f.unit)}</> },
    { id: 'yp', header: 'Kế hoạch năm', kind: 'number', value: (f) => value(f.yearPlan, f.unit) },
  ];
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-reports/${id}`, { method: 'PATCH', body: { risks: r, proposals: p, focus: fo, provisional: pv } }); toast.success('Đã lưu'); setRisks(null); setProposals(null); setFocus(null); setProvisional(null); reload(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const send = async () => { setBusy(true); try { await api(`/api/sale/ban-reports/${id}/send`, { method: 'POST' }); toast.success('Đã gửi Tổng giám đốc'); reload(); } catch (e) { fail(e); } finally { setBusy(false); } };
  return (
    <SheetContent title={`Báo cáo tuần từ ${formatDate(data.weekOf)}`} size="lg">
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted">Số liệu khóa lúc {data.lockedAt ? formatDateTime(data.lockedAt) : '—'}; số trong ngoặc là thay đổi sau khi khóa.{data.provisional ? ' Có số tạm tính.' : ''}</p>
        {/* short list: the twelve rows of BM-23 */}
        <DataTable columns={cols} rows={data.rows} rowKey={(f) => f.key} />
        <h3 className="text-base font-semibold text-navy">Rủi ro, vướng mắc lớn nhất</h3>
        {r.map((x, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-3">
            <Input aria-label="Rủi ro" disabled={!data.can.edit} value={x.risk} onChange={(e) => setRisks(r.map((y, k) => (k === i ? { ...y, risk: e.target.value } : y)))} />
            <Input aria-label="Ảnh hưởng" placeholder="Ảnh hưởng" disabled={!data.can.edit} value={x.impact ?? ''} onChange={(e) => setRisks(r.map((y, k) => (k === i ? { ...y, impact: e.target.value } : y)))} />
            <Input aria-label="Việc Ban đang làm" placeholder="Việc Ban đang làm" disabled={!data.can.edit} value={x.action ?? ''} onChange={(e) => setRisks(r.map((y, k) => (k === i ? { ...y, action: e.target.value } : y)))} />
          </div>
        ))}
        {data.can.edit && r.length < 3 && <div><Button size="sm" onClick={() => setRisks([...r, { risk: '', impact: '', action: '' }])}><Plus />Thêm rủi ro</Button></div>}
        <h3 className="text-base font-semibold text-navy">Kiến nghị cần Tổng giám đốc quyết định</h3>
        {p.map((x, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_10rem]">
            <Input aria-label="Kiến nghị" disabled={!data.can.edit} value={x.text} onChange={(e) => setProposals(p.map((y, k) => (k === i ? { ...y, text: e.target.value } : y)))} />
            <DatePicker aria-label="Hạn quyết định" disabled={!data.can.edit} value={x.dueOn} onChange={(v) => setProposals(p.map((y, k) => (k === i ? { ...y, dueOn: v } : y)))} />
          </div>
        ))}
        {data.can.edit && p.length < 3 && <div><Button size="sm" onClick={() => setProposals([...p, { text: '', dueOn: '' }])}><Plus />Thêm kiến nghị</Button></div>}
        <Field label="Trọng tâm tuần tới" htmlFor="fo"><Textarea id="fo" rows={2} disabled={!data.can.edit} value={fo} onChange={(e) => setFocus(e.target.value)} /></Field>
        {data.can.edit && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Select value={pv ? 'yes' : 'no'} options={[{ value: 'no', label: 'Số liệu đã đối soát' }, { value: 'yes', label: 'Có số tạm tính' }]} onChange={(v) => setProvisional(v === 'yes')} />
            <div className="flex gap-2">
              <Button loading={busy} onClick={save}>Lưu</Button>
              {data.can.send && <Button variant="primary" loading={busy} disabled={risks !== null || proposals !== null || focus !== null || provisional !== null} onClick={send}><Send />Gửi Tổng giám đốc</Button>}
            </div>
          </div>
        )}
      </div>
    </SheetContent>
  );
}

function PlanTab({ year: start }: { year: number }) {
  const [year, setYear] = useState(start);
  const { data, reload } = useData<Plan>(`/api/sale/ban-plan/${year}`);
  const [grid, setGrid] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return <Skeleton className="h-96" />;
  const key = (row: string, m: number) => `${row}|${m}`;
  const cells = grid ?? Object.fromEntries(data.months.flatMap((m) => Object.entries(m.values).map(([k, v]) => [key(k, m.month), String(v)])));
  const save = async () => {
    setBusy(true);
    const months = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => ({ month: m, values: Object.fromEntries(data.rows.map((r) => [r.key, cells[key(r.key, m)]]).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, Number(String(v).replace(/\./g, '').replace(',', '.'))])) })).filter((m) => Object.keys(m.values).length);
    try { await api(`/api/sale/ban-plan/${year}`, { method: 'PUT', body: { months, note: data.note } }); toast.success('Đã lưu kế hoạch'); setGrid(null); reload(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const submit = async () => { setBusy(true); try { await api(`/api/sale/ban-plan/${year}/submit`, { method: 'POST' }); toast.success('Đã trình Tổng giám đốc'); reload(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const cols: Column<Plan['rows'][number]>[] = [
    { id: 'l', header: 'Chỉ tiêu', value: (r) => `${r.group} – ${r.label}${r.unit ? ` (${r.unit})` : ''}` },
    ...Array.from({ length: 12 }, (_, i) => ({
      id: `m${i + 1}`, header: `T${i + 1}`, kind: 'number' as const,
      cell: (r: Plan['rows'][number]) => (data.canEdit
        ? <Input aria-label={`${r.label} tháng ${i + 1}`} inputMode="decimal" value={cells[key(r.key, i + 1)] ?? ''} onChange={(e) => setGrid({ ...cells, [key(r.key, i + 1)]: e.target.value })} />
        : value(cells[key(r.key, i + 1)] ? Number(cells[key(r.key, i + 1)]) : null, r.unit)),
    })),
  ];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="w-36"><Select value={String(year)} options={[year - 1, year, year + 1].map((y) => ({ value: String(y), label: `Năm ${y}` }))} onChange={(v) => { setYear(Number(v)); setGrid(null); }} /></div>
        <Badge tone={PLAN_STATUS[data.status as keyof typeof PLAN_STATUS]?.tone ?? 'neutral'}>{PLAN_STATUS[data.status as keyof typeof PLAN_STATUS]?.label ?? data.status}</Badge>
        <span className="text-sm text-muted">Tỷ lệ và số dư: nhập mức cuối tháng; kế hoạch năm lấy tháng 12</span>
        {data.canEdit && <div className="ml-auto flex gap-2"><Button loading={busy} disabled={!grid} onClick={save}>Lưu kế hoạch</Button>{data.status === 'DRAFT' && data.months.length > 0 && !grid && <Button variant="primary" loading={busy} onClick={submit}><Send />Trình Tổng giám đốc</Button>}</div>}
      </div>
      {/* short list: the twelve BM-23 indicators */}
      <DataTable columns={cols} rows={data.rows} rowKey={(r) => r.key} />
    </>
  );
}

