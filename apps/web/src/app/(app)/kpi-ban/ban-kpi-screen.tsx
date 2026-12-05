'use client';

import { api, Badge, Button, Checkbox, DataTable, Dialog, DialogContent, Field, formatDate, Input, PageHeader, RecordSheet, RowAction, RowActions, Select, Sheet, Skeleton, Textarea, toast, useData, type Column, type Tone } from '@home/ui';
import { CheckCheck, ClipboardEdit, Lock, MessageSquareReply, Plus, Send, Trash2, UserCheck } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { dong } from '@/lib/sales';

export interface KpiItem { metric: string; name: string; unit: string; weight: number; target: number; actual: number | null; down: boolean }
export interface Sheet { id: string; month: string; items: KpiItem[]; newcomer: boolean; score: number | null; payRate: number | null; assignedAt: string | null; ackAt: string | null; confirmedAt: string | null; complaint: string; answer: string; adjustNote: string; remark: string }
interface Row { userId: string; name: string; seat: string; seatTitle: string; sheet: Sheet | null; low: boolean }
interface Month {
  month: string; status: string; rows: Row[]; metrics: Record<string, { label: string; unit: string; down?: boolean }>;
  rules: { kpiFloor: number; kpiCap: number; kpiMaxItems: number; kpiLowMonths: number };
  deadlines: { assignBy: string; closeBy: string; hrBy: string };
  can: { assign: boolean; close: boolean; submit: boolean; send: boolean; manual: boolean; answer: boolean };
}

export const MONTH_STATUS: Record<string, { label: string; tone: Tone }> = {
  OPEN: { label: 'Đang thực hiện', tone: 'info' }, CLOSED: { label: 'Đã chốt, chờ xác nhận', tone: 'warning' }, IN_APPROVAL: { label: 'Chờ Giám đốc Ban duyệt', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt, chờ gửi Nhân sự', tone: 'info' }, SENT: { label: 'Đã gửi Nhân sự', tone: 'success' },
};
export const monthLabel = (m: string) => `Tháng ${m.slice(5)}/${m.slice(0, 4)}`;
export const showValue = (v: number | null, unit: string) => (v === null ? '—' : unit === 'đ' ? dong(v) : `${v.toLocaleString('vi-VN')}${unit === '%' ? ' %' : unit ? ` ${unit}` : ''}`);
const shift = (m: string, n: number) => { const d = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const thisMonth = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
const MONTHS = [-3, -2, -1, 0, 1].map((n) => shift(thisMonth(), n)).map((m) => ({ value: m, label: monthLabel(m) }));
const fail = (e: unknown) => toast.error((e as Error).message);

function stateOf(s: Sheet | null, month: string, assignBy: string, who: string): { label: string; tone: Tone } {
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const late = Math.round((Date.parse(today) - Date.parse(assignBy.slice(0, 10))) / 86_400_000);
  if (!s) return month === 'OPEN' && late > 0 ? { label: `Chưa lập · trễ hạn giao ${late} ngày`, tone: 'danger' } : { label: 'Chưa lập', tone: 'neutral' };
  if (month === 'OPEN') return s.assignedAt ? (s.ackAt ? { label: 'Đã nhận chỉ tiêu', tone: 'success' } : { label: `Chờ ${who} nhận`, tone: 'warning' }) : late > 0 ? { label: `Đang soạn · trễ hạn giao ${late} ngày`, tone: 'danger' } : { label: 'Đang soạn', tone: 'neutral' };
  if (s.complaint && !s.answer) return { label: 'Khiếu nại chờ trả lời', tone: 'danger' };
  return s.confirmedAt ? { label: 'Đã xác nhận kết quả', tone: 'success' } : { label: 'Chờ xác nhận kết quả', tone: 'warning' };
}

/** QT-18 for the Giám đốc Ban and Kế toán Ban: BM-22 per person, measured from the data, closed, approved and sent to HR. */
export function BanKpiScreen() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get('month') ?? thisMonth());
  const { data, reload } = useData<Month>(`/api/sale/ban-kpi?month=${month}`);
  const [edit, setEdit] = useState<Row | null>(null);
  const [manual, setManual] = useState<Row | null>(null);
  const [answer, setAnswer] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (path: string, ok: string) => {
    setBusy(true);
    try { await api(path, { method: 'POST', body: { month } }); toast.success(ok); reload(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const remove = async (r: Row) => { try { await api(`/api/sale/ban-kpi/${r.sheet!.id}`, { method: 'DELETE' }); toast.success('Đã xoá bảng'); reload(); } catch (e) { fail(e); } };
  const header = (
    <><PageHeader title="KPI của Ban" description={data ? `Giao trước ${formatDate(data.deadlines.assignBy)} · chốt trước ${formatDate(data.deadlines.closeBy)} · gửi Nhân sự trước ${formatDate(data.deadlines.hrBy)}` : undefined}
      actions={<div className="w-44"><Select value={month} options={MONTHS.some((m) => m.value === month) ? MONTHS : [...MONTHS, { value: month, label: monthLabel(month) }]} onChange={setMonth} /></div>} /></>
  );
  if (!data) return <>{header}<Skeleton className="h-96" /></>;
  const drafts = data.rows.filter((r) => r.sheet && !r.sheet.assignedAt).length;
  const cols: Column<Row>[] = [
    { id: 'name', header: 'Nhân sự', cell: (r) => <div><div className="font-medium text-navy">{r.name}{r.low && <Badge className="ml-2" tone="danger">Dưới {data.rules.kpiFloor} % {data.rules.kpiLowMonths} tháng liền</Badge>}</div><div className="text-xs text-muted">{r.seatTitle}</div></div> },
    { id: 'items', header: 'Chỉ tiêu', cell: (r) => (r.sheet ? <span className="truncate" title={r.sheet.items.map((i) => `${i.name} (${i.weight} %)`).join('; ')}>{r.sheet.items.map((i) => i.name).join(' · ')}</span> : '—') },
    { id: 'score', header: 'Điểm KPI', kind: 'number', value: (r) => (r.sheet?.score ?? null) },
    { id: 'pay', header: 'Chi lương hiệu suất', kind: 'number', value: (r) => (r.sheet?.payRate === null || r.sheet?.payRate === undefined ? null : `${r.sheet.payRate.toLocaleString('vi-VN')} %`) },
    { id: 'state', header: 'Bước', kind: 'status', cell: (r) => { const s = stateOf(r.sheet, data.status, data.deadlines.assignBy, r.name); return <Badge tone={s.tone}>{s.label}</Badge>; } },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <RowActions>
          {data.can.assign && <RowAction label={r.sheet ? 'Sửa chỉ tiêu' : 'Lập chỉ tiêu'} icon={r.sheet ? <ClipboardEdit /> : <Plus />} onClick={() => setEdit(r)} />}
          {data.can.assign && r.sheet && !r.sheet.assignedAt && <RowAction label="Xoá bảng" icon={<Trash2 />} onClick={() => remove(r)} />}
          {data.can.manual && r.sheet?.items.some((i) => i.metric === 'MANUAL') && <RowAction label="Nhập kết quả theo công việc" icon={<CheckCheck />} onClick={() => setManual(r)} />}
          {data.can.answer && r.sheet?.complaint && !r.sheet.answer && <RowAction label="Trả lời khiếu nại" icon={<MessageSquareReply />} onClick={() => setAnswer(r)} />}
        </RowActions>
      ),
    },
  ];
  return (
    <>
      {header}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone={MONTH_STATUS[data.status]?.tone}>{MONTH_STATUS[data.status]?.label}</Badge>
        <span className="text-sm text-muted">Lương hiệu suất: dưới {data.rules.kpiFloor} % không chi, đến 100 % theo tỷ lệ, tối đa {data.rules.kpiCap} %</span>
      </div>
      {/* short list: one row per person of the Ban, about nine people */}
      <DataTable columns={cols} rows={data.rows} rowKey={(r) => r.userId} onRowClick={data.can.assign ? setEdit : undefined}
        actions={<div className="flex flex-wrap gap-2">
          {data.can.assign && drafts > 0 && <Button size="sm" variant="primary" loading={busy} onClick={() => act('/api/sale/ban-kpi/assign', 'Đã giao KPI; từng người được báo')}><UserCheck />Giao {drafts} bảng cho nhân sự</Button>}
          {data.can.close && <Button size="sm" loading={busy} onClick={() => act('/api/sale/ban-kpi/close', 'Đã chốt kết quả từ số liệu hệ thống')}><Lock />Chốt kết quả</Button>}
          {data.can.submit && <Button size="sm" variant="primary" loading={busy} onClick={() => act('/api/sale/ban-kpi/submit', 'Đã trình Giám đốc Ban')}><Send />Trình duyệt</Button>}
          {data.can.send && <Button size="sm" variant="primary" loading={busy} onClick={() => act('/api/sale/ban-kpi/send', 'Đã gửi Phòng Nhân sự')}><Send />Gửi Nhân sự</Button>}
        </div>}
        emptyText="Chưa có ai giữ vị trí của Ban" />
      <Sheet open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>{edit && <SheetForm month={month} row={edit} data={data} onDone={() => { setEdit(null); reload(); }} />}</Sheet>
      <Dialog open={!!manual} onOpenChange={(v) => !v && setManual(null)}>{manual?.sheet && <ManualForm sheet={manual.sheet} name={manual.name} onDone={() => { setManual(null); reload(); }} />}</Dialog>
      <Dialog open={!!answer} onOpenChange={(v) => !v && setAnswer(null)}>{answer?.sheet && <AnswerForm sheet={answer.sheet} onDone={() => { setAnswer(null); reload(); }} />}</Dialog>
    </>
  );
}

function SheetForm({ month, row, data, onDone }: { month: string; row: Row; data: Month; onDone: () => void }) {
  const [items, setItems] = useState<KpiItem[]>(row.sheet?.items ?? []);
  const [newcomer, setNewcomer] = useState(row.sheet?.newcomer ?? false);
  const [note, setNote] = useState('');
  const options = Object.entries(data.metrics).map(([value, m]) => ({ value, label: m.label }));
  const set = (i: number, patch: Partial<KpiItem>) => setItems(items.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const total = items.reduce((s, i) => s + (Number(i.weight) || 0), 0);
  const fromTemplate = async () => { try { const t = await api<{ items: KpiItem[] }>(`/api/sale/ban-kpi/template?userId=${row.userId}`); setItems(t.items); } catch (e) { fail(e); } };
  const body = { items: items.map((i) => ({ metric: i.metric, name: i.name, weight: Number(i.weight), target: Number(i.target) })), newcomer, ...(row.sheet?.assignedAt && { adjustNote: note }) };
  return (
    <RecordSheet
      title={`${row.sheet ? 'Sửa' : 'Lập'} KPI ${monthLabel(month)} · ${row.name}`}
      canSave={items.length > 0 && items.length <= data.rules.kpiMaxItems && Math.abs(total - 100) < 0.01 && items.every((i) => !!i.metric && !!i.name.trim() && (i.down || i.metric === 'MANUAL' || i.target > 0)) && (!row.sheet?.assignedAt || !!note.trim())}
      onSave={() => (row.sheet ? api(`/api/sale/ban-kpi/${row.sheet.id}`, { method: 'PATCH', body }) : api('/api/sale/ban-kpi', { method: 'POST', body: { ...body, month, userId: row.userId } }))}
      saved="Đã lưu bảng KPI" onDone={onDone}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className={`text-sm ${Math.abs(total - 100) < 0.01 ? 'text-text-2' : 'text-danger'}`}>Tổng trọng số {total} % · tối đa {data.rules.kpiMaxItems} chỉ tiêu</span>
        <div className="flex gap-2">
          {!items.length && <Button size="sm" onClick={fromTemplate}>Lấy theo quy chế vị trí</Button>}
          {items.length < data.rules.kpiMaxItems && <Button size="sm" onClick={() => setItems([...items, { metric: newcomer ? 'MANUAL' : '', name: '', unit: '', weight: 0, target: 0, actual: null, down: false }])}><Plus />Thêm chỉ tiêu</Button>}
        </div>
      </div>
      <Checkbox checked={newcomer} onChange={setNewcomer}>Nhân sự mới: tháng đầu giao theo công việc</Checkbox>
      {items.map((it, i) => (
        <div key={i} className="grid gap-2 rounded-lg border border-border p-3 sm:grid-cols-2">
          <Field label="Đo bằng" htmlFor={`m${i}`}><Select id={`m${i}`} value={it.metric || undefined} options={newcomer ? options.filter((o) => o.value === 'MANUAL') : options} onChange={(v) => set(i, { metric: v, name: it.name || data.metrics[v]!.label, unit: data.metrics[v]!.unit })} placeholder="Chọn chỉ tiêu" /></Field>
          <Field label="Tên chỉ tiêu" htmlFor={`n${i}`}><Input id={`n${i}`} value={it.name} onChange={(e) => set(i, { name: e.target.value })} /></Field>
          <Field label="Trọng số (%)" htmlFor={`w${i}`}><Input id={`w${i}`} inputMode="decimal" value={String(it.weight || '')} onChange={(e) => set(i, { weight: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
          <Field label={`Kế hoạch${it.unit ? ` (${it.unit})` : ''}`} htmlFor={`t${i}`}><Input id={`t${i}`} inputMode="decimal" value={String(it.target || '')} onChange={(e) => set(i, { target: Number(e.target.value.replace(/\./g, '').replace(',', '.')) || 0 })} /></Field>
          <div className="sm:col-span-2 flex justify-end"><Button size="sm" variant="ghost" onClick={() => setItems(items.filter((_, k) => k !== i))}><Trash2 />Bỏ chỉ tiêu</Button></div>
        </div>
      ))}
      {row.sheet?.assignedAt && <Field label="Lý do điều chỉnh chỉ tiêu đã giao" htmlFor="adj"><Textarea id="adj" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
    </RecordSheet>
  );
}

function ManualForm({ sheet, name, onDone }: { sheet: Sheet; name: string; onDone: () => void }) {
  const [values, setValues] = useState(sheet.items.map((i) => (i.actual === null ? '' : String(i.actual))));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-kpi/${sheet.id}/manual`, { method: 'POST', body: { actuals: values.map((v, i) => (sheet.items[i]!.metric === 'MANUAL' && v !== '' ? Number(v.replace(',', '.')) : null)) } }); toast.success('Đã ghi kết quả'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Kết quả theo công việc · ${name}`} footer={<Button variant="primary" loading={busy} onClick={save}>Lưu</Button>}>
      {sheet.items.map((it, i) => it.metric === 'MANUAL' && (
        <Field key={i} label={`${it.name} (kế hoạch ${showValue(it.target, it.unit)})`} htmlFor={`v${i}`}><Input id={`v${i}`} inputMode="decimal" value={values[i]} onChange={(e) => setValues(values.map((x, k) => (k === i ? e.target.value : x)))} /></Field>
      ))}
    </DialogContent>
  );
}

function AnswerForm({ sheet, onDone }: { sheet: Sheet; onDone: () => void }) {
  const [answer, setAnswer] = useState('');
  const [values, setValues] = useState(sheet.items.map((i) => (i.actual === null ? '' : String(i.actual))));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-kpi/${sheet.id}/answer`, { method: 'POST', body: { answer, actuals: values.map((v) => (v === '' ? null : Number(v.replace(',', '.')))) } }); toast.success('Đã trả lời, tính lại điểm'); onDone(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Trả lời khiếu nại KPI" footer={<Button variant="primary" loading={busy} disabled={answer.trim().length < 2} onClick={save}>Trả lời</Button>}>
      <p className="text-sm text-text-2">{sheet.complaint}</p>
      {sheet.items.map((it, i) => <Field key={i} label={`${it.name}: kết quả`} htmlFor={`a${i}`}><Input id={`a${i}`} inputMode="decimal" value={values[i]} onChange={(e) => setValues(values.map((x, k) => (k === i ? e.target.value : x)))} /></Field>)}
      <Field label="Quyết định của Giám đốc Ban" htmlFor="ans"><Textarea id="ans" rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} /></Field>
    </DialogContent>
  );
}
