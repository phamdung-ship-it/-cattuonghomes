'use client';

import { api, Badge, BarsChart, Button, buttonVariants, DataTable, DatePicker, Field, formatMoney, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, StatCard, Tabs, useData, useList, withRowActions, type Column, type Page, type Tone } from '@home/ui';
import { Activity, AlertTriangle, Ban, Coins, Eye, Library, ListChecks, Plus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Usage {
  today: { total: number; refused: number; fallback: number; errors: number };
  month: { spent: number; cap: number; percent: number | null; unpriced: number };
  errors24: number; keyConfigured: boolean; models: { light: string; sharp: string };
  days: { day: string; calls: number; cost: number }[]; byStatus: { status: string; count: number }[];
  bySeat: { seat: string | null; title: string | null; count: number; cost: number | null }[];
}
export interface Call {
  id: string; code: string; task: string; model: string; status: string; refusal: string | null; inputTokens: number; outputTokens: number; cacheRead: number; cacheWrite: number;
  durationMs: number; costVnd: number | null; seat: string | null; projectCode: string | null; question: string; createdAt: string;
}
interface Price { id: string; role: string; provider: string; model: string; priceIn: number; priceOut: number; priceCacheRead: number; priceCacheWrite: number; vndRate: number; validFrom: string; validTo: string | null }

export const CALL_STATUS: Record<string, { label: string; tone: Tone }> = {
  OK: { label: 'Trả lời', tone: 'success' }, REFUSED: { label: 'Từ chối', tone: 'warning' }, FALLBACK: { label: 'Dự phòng', tone: 'info' }, ERROR: { label: 'Lỗi dịch vụ', tone: 'danger' },
};
export const REFUSAL: Record<string, string> = { NO_BASIS: 'Thiếu căn cứ', PERSONAL_DATA: 'Dữ liệu cá nhân', OUT_OF_SCOPE: 'Ngoài phạm vi', QUOTA: 'Hết hạn mức', NO_KEY: 'Chưa cấu hình AI' };
export const TASKS: Record<string, string> = {
  ASK: 'Trợ lý AI', READ: 'Đọc tài liệu', PROJECT: 'Nhận dự án', SCREEN: 'Đọc hồ sơ ứng viên', LETTER: 'Đọc công văn', INVOICE: 'Đọc hóa đơn', MINUTES: 'Tóm tắt biên bản',
  CERTIFICATE: 'Đọc giấy chứng nhận', BRIEF: 'Soạn tóm tắt', BENCHMARK: 'Kiểm thử hồi quy',
};
const ROLES = [{ value: 'light', label: 'Mô hình nhanh' }, { value: 'sharp', label: 'Mô hình đọc kỹ' }];
type Tab = 'days' | 'status' | 'seats' | 'calls' | 'models' | 'params';

/** SCR-AI-04 «Quản trị Trợ lý AI»: use, cost and configuration of the assistant. */
export function AiAdminScreen() {
  const { data: u } = useData<Usage>('/api/ai-admin/usage');
  const [tab, setTab] = useState<Tab>('days');
  return (
    <>
      <PageHeader title="Quản trị Trợ lý AI" actions={<>
        <Link href="/ai/bo-cau-hoi" className={buttonVariants({ size: 'sm' })}><ListChecks />Bộ câu hỏi chuẩn</Link>
        <Link href="/ai/chi-muc" className={buttonVariants({ size: 'sm' })}><Library />Chỉ mục tri thức</Link>
      </>} />
      <ScreenTabs />
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Lượt hôm nay" icon={Activity} value={u ? String(u.today.total) : undefined} hint={u ? `${u.today.refused} từ chối · ${u.today.fallback} dự phòng · ${u.today.errors} lỗi` : undefined} />
        <StatCard label="Chi phí tháng" icon={Coins} tone={u?.month.percent !== null && (u?.month.percent ?? 0) >= 80 ? 'warning' : 'info'} value={u ? formatMoney(u.month.spent) : undefined}
          hint={u ? `${u.month.percent ?? 0}% trần ${formatMoney(u.month.cap)}${u.month.unpriced ? ` · ${u.month.unpriced} lượt thiếu giá hoặc tỷ giá` : ''}` : undefined} />
        <StatCard label="Tỷ lệ từ chối, dự phòng hôm nay" icon={Ban} value={u ? (u.today.total ? `${Math.round(((u.today.refused + u.today.fallback) * 100) / u.today.total)}%` : '0%') : undefined} />
        <StatCard label="Lỗi dịch vụ AI 24 giờ" icon={AlertTriangle} tone={u?.errors24 ? 'danger' : u && !u.keyConfigured ? 'warning' : 'info'} value={u ? String(u.errors24) : undefined} hint={u ? (u.keyConfigured ? 'Đã cấu hình key' : 'Chưa cấu hình key') : undefined} />
      </div>
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[
        { value: 'days', label: 'Theo ngày' }, { value: 'status', label: 'Theo trạng thái' }, { value: 'seats', label: 'Theo vai trò' },
        { value: 'calls', label: 'Nhật ký lượt' }, { value: 'models', label: 'Cấu hình mô hình' }, { value: 'params', label: 'Tham số Trợ lý AI' },
      ]} />
      {tab === 'days' && <Days u={u} />}
      {tab === 'status' && (
        // short list: four statuses.
        <DataTable rows={u?.byStatus} loading={!u} rowKey={(s) => s.status} emptyText="Chưa có lượt nào trong 30 ngày"
          columns={[{ id: 'status', header: 'Trạng thái', cell: (s) => <Badge tone={CALL_STATUS[s.status]?.tone ?? 'neutral'}>{CALL_STATUS[s.status]?.label ?? s.status}</Badge> }, { id: 'count', header: 'Lượt 30 ngày', kind: 'number', value: (s) => s.count }]} />
      )}
      {tab === 'seats' && (
        // short list: one row per seat that used the assistant.
        <DataTable rows={u?.bySeat} loading={!u} rowKey={(s) => s.seat ?? '-'} emptyText="Chưa có lượt nào trong 30 ngày"
          columns={[{ id: 'seat', header: 'Vai trò', value: (s) => s.title ?? 'Tác vụ hệ thống' }, { id: 'count', header: 'Lượt 30 ngày', kind: 'number', value: (s) => s.count }, { id: 'cost', header: 'Chi phí', kind: 'money', value: (s) => s.cost }]} />
      )}
      {tab === 'calls' && <Calls />}
      {tab === 'models' && <Prices models={u?.models} />}
      {tab === 'params' && <Params />}
    </>
  );
}

function Days({ u }: { u?: Usage }) {
  const rows = (u?.days ?? []).map((d) => ({ ...d, label: vnDate(d.day).slice(0, 5) }));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="rounded-lg border border-border bg-card p-4"><p className="mb-2 font-medium">Lượt</p><BarsChart data={rows} x="label" series={[{ key: 'calls', label: 'Lượt' }]} /></section>
      <section className="rounded-lg border border-border bg-card p-4"><p className="mb-2 font-medium">Chi phí (đồng)</p><BarsChart data={rows} x="label" series={[{ key: 'cost', label: 'Chi phí' }]} format={formatMoney} /></section>
    </div>
  );
}

export function Calls({ task }: { task?: string }) {
  const list = useList<Call, Page<Call> & { models: string[] }>('/api/ai-admin/calls', { id: 'createdAt', dir: 'desc' }, { task });
  const [open, setOpen] = useState<Call | null>(null);
  const columns: Column<Call>[] = [
    { id: 'createdAt', header: 'Thời điểm', kind: 'datetime', sortable: true, value: (c) => c.createdAt },
    { id: 'code', header: 'Mã lượt', kind: 'code', value: (c) => c.code },
    { id: 'task', header: 'Tác vụ', value: (c) => TASKS[c.task] ?? c.task },
    { id: 'model', header: 'Mô hình', value: (c) => c.model || '—' },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (c) => <Badge tone={CALL_STATUS[c.status]?.tone ?? 'neutral'}>{c.refusal ? REFUSAL[c.refusal] ?? c.refusal : CALL_STATUS[c.status]?.label ?? c.status}</Badge> },
    { id: 'inputTokens', header: 'Token vào / ra', kind: 'number', sortable: true, cell: (c) => <span className="tabular-nums">{c.inputTokens.toLocaleString('vi-VN')} / {c.outputTokens.toLocaleString('vi-VN')}</span> },
    { id: 'cache', header: 'Đọc / ghi đệm', kind: 'number', cell: (c) => <span className="tabular-nums">{c.cacheRead} / {c.cacheWrite}</span> },
    { id: 'durationMs', header: 'Thời gian', kind: 'number', sortable: true, value: (c) => `${(c.durationMs / 1000).toFixed(1)} giây` },
    { id: 'cost', header: 'Chi phí', kind: 'money', value: (c) => c.costVnd },
    { id: 'question', header: 'Câu hỏi đã che', value: (c) => c.question || null },
    { id: 'act', header: '', kind: 'actions', cell: (c) => <span onClick={(e) => e.stopPropagation()}><RowAction label="Xem lượt" icon={<Eye />} onClick={() => setOpen(c)} /></span> },
  ];
  return (
    <>
      <DataTable columns={columns} rows={list.rows} rowKey={(c) => c.id} loading={list.loading} onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mã lượt, câu hỏi…' }}
        filters={[
          ...(task ? [] : [{ id: 'task', label: 'Tác vụ', options: Object.entries(TASKS).map(([value, label]) => ({ value, label })), ...list.filter('task') }]),
          { id: 'status', label: 'Trạng thái', options: Object.entries(CALL_STATUS).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') },
          { id: 'model', label: 'Mô hình', options: (list.data?.models ?? []).map((m) => ({ value: m, label: m })), ...list.filter('model') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có lượt nào" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && (
          <RecordSheet title={`Lượt ${open.code}`} description={TASKS[open.task] ?? open.task} readOnly onDone={() => setOpen(null)}>
            <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              <dt className="text-muted">Mô hình</dt><dd>{open.model || '—'}</dd>
              <dt className="text-muted">Trạng thái</dt><dd>{open.refusal ? REFUSAL[open.refusal] : CALL_STATUS[open.status]?.label}</dd>
              <dt className="text-muted">Dự án</dt><dd>{open.projectCode ?? 'Không theo dự án'}</dd>
              <dt className="text-muted">Câu hỏi đã che</dt><dd className="whitespace-pre-line">{open.question || '—'}</dd>
            </dl>
          </RecordSheet>
        )}
      </Sheet>
    </>
  );
}

function Prices({ models }: { models?: { light: string; sharp: string } }) {
  const { data, reload } = useData<Price[]>('/api/ai-admin/prices');
  const [open, setOpen] = useState<Price | 'new' | null>(null);
  const columns: Column<Price>[] = [
    { id: 'role', header: 'Vai trò mô hình', value: (p) => ROLES.find((r) => r.value === p.role)?.label ?? p.role },
    { id: 'provider', header: 'Nhà cung cấp', value: (p) => p.provider },
    { id: 'model', header: 'Mã mô hình', kind: 'code', value: (p) => p.model },
    { id: 'in', header: 'USD/1M vào', kind: 'number', value: (p) => p.priceIn },
    { id: 'out', header: 'USD/1M ra', kind: 'number', value: (p) => p.priceOut },
    { id: 'cr', header: 'USD/1M đọc đệm', kind: 'number', value: (p) => p.priceCacheRead },
    { id: 'cw', header: 'USD/1M ghi đệm', kind: 'number', value: (p) => p.priceCacheWrite },
    { id: 'rate', header: 'Tỷ giá', kind: 'number', value: (p) => p.vndRate.toLocaleString('vi-VN') },
    { id: 'validFrom', header: 'Hiệu lực', value: (p) => `${vnDate(p.validFrom)}${p.validTo ? ` – ${vnDate(p.validTo)}` : ''}` },
  ];
  return (
    <>
      {/* short list: one or two prices per model. */}
      <DataTable rows={data} loading={!data} rowKey={(p) => p.id} onRowClick={setOpen}
        columns={withRowActions(columns, true, { onEdit: setOpen, onDelete: (p) => api(`/api/ai-admin/prices/${p.id}`, { method: 'DELETE' }), deleteQuestion: (p) => `Xoá giá ${p.model} từ ${vnDate(p.validFrom)}?`, onDeleted: reload })}
        actions={<Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm giá mô hình</Button>}
        emptyText="Chưa có giá mô hình · chi phí hiện «thiếu giá»" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <PriceForm row={open === 'new' ? null : open} models={models} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function PriceForm({ row, models, onDone }: { row: Price | null; models?: { light: string; sharp: string }; onDone: () => void }) {
  const [f, setF] = useState({ role: row?.role ?? 'light', provider: row?.provider ?? 'OpenAI', model: row?.model ?? models?.light ?? '', priceIn: String(row?.priceIn ?? ''), priceOut: String(row?.priceOut ?? ''),
    priceCacheRead: String(row?.priceCacheRead ?? 0), priceCacheWrite: String(row?.priceCacheWrite ?? 0), vndRate: String(row?.vndRate ?? 26000), validFrom: row?.validFrom ?? '', validTo: row?.validTo ?? '' });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v, ...(k === 'role' && !row && models ? { model: models[v as 'light' | 'sharp'] } : {}) }));
  const num = (k: keyof typeof f) => <Input id={k} inputMode="decimal" value={f[k]} onChange={(e) => set(k)(e.target.value)} />;
  const body = { ...f, priceIn: Number(f.priceIn), priceOut: Number(f.priceOut), priceCacheRead: Number(f.priceCacheRead), priceCacheWrite: Number(f.priceCacheWrite), vndRate: Number(f.vndRate), validTo: f.validTo || null };
  return (
    <RecordSheet title={row ? row.model : 'Thêm giá mô hình'} canSave={!!f.model && f.priceIn !== '' && f.priceOut !== '' && !!f.validFrom}
      onSave={() => api(row ? `/api/ai-admin/prices/${row.id}` : '/api/ai-admin/prices', { method: row ? 'PATCH' : 'POST', body })} saved="Đã lưu giá mô hình" onDone={onDone}>
      <Field label="Vai trò mô hình" htmlFor="role"><Select id="role" value={f.role} options={ROLES} onChange={set('role')} /></Field>
      <Field label="Nhà cung cấp" htmlFor="provider"><Select id="provider" value={f.provider} options={[{ value: 'OpenAI', label: 'OpenAI' }]} onChange={set('provider')} /></Field>
      <Field label="Mã mô hình" htmlFor="model"><Select id="model" value={f.model} options={[...new Set([models?.light, models?.sharp, row?.model].filter((m): m is string => !!m))].map((m) => ({ value: m, label: m }))} onChange={set('model')} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="USD/1M token vào" htmlFor="priceIn">{num('priceIn')}</Field>
        <Field label="USD/1M token ra" htmlFor="priceOut">{num('priceOut')}</Field>
        <Field label="USD/1M đọc đệm" htmlFor="priceCacheRead">{num('priceCacheRead')}</Field>
        <Field label="USD/1M ghi đệm" htmlFor="priceCacheWrite">{num('priceCacheWrite')}</Field>
      </div>
      <Field label="Tỷ giá (đồng/USD)" htmlFor="vndRate">{num('vndRate')}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Hiệu lực từ" htmlFor="validFrom"><DatePicker id="validFrom" value={f.validFrom} onChange={set('validFrom')} /></Field>
        <Field label="Đến" htmlFor="validTo"><DatePicker id="validTo" value={f.validTo} onChange={set('validTo')} clearable /></Field>
      </div>
    </RecordSheet>
  );
}

function Params() {
  const { data } = useData<{ code: string; name: string; value: string; unit: string }[]>('/api/ai-admin/params');
  return (
    // short list: the assistant's few TS-AI-* parameters.
    <DataTable rows={data} loading={!data} rowKey={(p) => p.code} emptyText="Chưa có tham số Trợ lý AI"
      actions={<Link href="/tham-so?q=TS-AI" className={buttonVariants({ size: 'sm' })}>Sửa ở Tham số</Link>}
      columns={[{ id: 'code', header: 'Mã', kind: 'code', value: (p) => p.code }, { id: 'name', header: 'Tham số', value: (p) => p.name }, { id: 'value', header: 'Giá trị', cell: (p) => <span className="tabular-nums">{Number.isFinite(Number(p.value)) ? Number(p.value).toLocaleString('vi-VN') : p.value} {p.unit}</span> }]} />
  );
}
