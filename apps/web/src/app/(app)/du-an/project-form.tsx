'use client';

import { api, Checkbox, DataTable, Field, Input, MoneyInput, MultiSelect, RecordSheet, SearchSelect, Select, SuggestInput, type Column, DatePicker, formatMoney, useData } from '@home/ui';
import { useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { dateInput, loadEntities, STAGES } from '@/lib/catalog';

export interface Project {
  code: string;
  name: string;
  shortName: string | null;
  displayName: string | null;
  investorCode: string | null;
  investor: { code: string; name: string } | null;
  location: string | null;
  kind: string | null;
  grade: string | null;
  fundingSource: string | null;
  decisionBy: string | null;
  scale: string | null;
  totalInvestment: string | null;
  startsOn: string | null;
  endsOn: string | null;
  stage: string;
  workWeek: number[];
  active: boolean;
  _count: { works: number };
  costBreakdown: { item: string; before: string | null; after: string | null }[];
  clearance: { item: string; amount: string; source: string; part: boolean }[];
}

/** ISO weekdays, Monday first, as the plan's working week stores them. */
const WEEKDAYS = ['Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy', 'Chủ nhật'].map((label, i) => ({ value: String(i + 1), label }));

export function ProjectForm({ row, readOnly, onDone }: { row: Project | null; readOnly: boolean; onDone: () => void }) {
  const [form, setForm] = useState({
    code: row?.code ?? '',
    name: row?.name ?? '',
    shortName: row?.shortName ?? '',
    displayName: row?.displayName ?? '',
    investorCode: row?.investorCode ?? null,
    location: row?.location ?? '',
    kind: row?.kind ?? '',
    grade: row?.grade ?? '',
    fundingSource: row?.fundingSource ?? '',
    decisionBy: row?.decisionBy ?? '',
    scale: row?.scale ?? '',
    totalInvestment: row?.totalInvestment ? Number(row.totalInvestment) : null,
    startsOn: dateInput(row?.startsOn),
    endsOn: dateInput(row?.endsOn),
    stage: row?.stage ?? 'PREPARING',
    workWeek: (row?.workWeek ?? [1, 2, 3, 4, 5, 6]).map(String),
    active: row?.active ?? true,
  });
  const [investorLabel, setInvestorLabel] = useState(row?.investor ? `${row.investor.code} · ${row.investor.name}` : '');
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const { code, ...rest } = form;
  const payload = { ...rest, workWeek: rest.workWeek.map(Number).sort(), startsOn: rest.startsOn || null, endsOn: rest.endsOn || null };
  const { data: wordings } = useData<{ fundingSource: string[]; decisionBy: string[] }>(readOnly ? null : '/api/projects/wordings');
  // A new project starts on the next free code instead of a guess.
  useEffect(() => { if (!row) void api<{ code: string | null }>('/api/projects/next-code').then((r) => r.code && setForm((f) => ({ ...f, code: f.code || r.code! })), () => undefined); }, [row]);
  const suggest = (k: 'fundingSource' | 'decisionBy', label: string, placeholder: string) => (
    <Field label={label} htmlFor={k}><SuggestInput id={k} value={form[k]} disabled={readOnly} onChange={(v) => set(k, v)} options={wordings?.[k]} placeholder={placeholder} /></Field>
  );
  const text = (k: 'name' | 'shortName' | 'displayName' | 'location' | 'scale', label: string) => (
    <Field label={label} htmlFor={k}><Input id={k} value={form[k]} disabled={readOnly} onChange={(e) => set(k, e.target.value)} /></Field>
  );
  return (
    <RecordSheet
      title={row ? row.name : 'Thêm dự án'}
      description={row ? `Mã ${row.code}` : undefined}
      size="lg"
      readOnly={readOnly}
      canSave={!!form.name.trim() && !!form.code.trim() && form.workWeek.length > 0}
      onSave={() => (row ? api(`/api/projects/${row.code}`, { method: 'PATCH', body: payload }) : api('/api/projects', { method: 'POST', body: { ...payload, code } }))}
      saved={row ? 'Đã lưu dự án' : 'Đã thêm dự án'}
      onDelete={row ? () => api(`/api/projects/${row.code}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={row ? `Xoá dự án ${row.code}?` : undefined}
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!row && <Field label="Mã dự án" htmlFor="code"><Input id="code" inputMode="numeric" maxLength={2} value={code} onChange={(e) => set('code', e.target.value.replace(/\D/g, ''))} placeholder="2 chữ số" /></Field>}
        {text('displayName', 'Tên gọi')}
        {text('shortName', 'Tên viết tắt')}
      </div>
      {text('name', 'Tên dự án')}
      <Field label="Chủ đầu tư" htmlFor="investor">
        <SearchSelect id="investor" value={form.investorCode} label={investorLabel} load={loadEntities} disabled={readOnly} clearable onChange={(v, o) => { set('investorCode', v); setInvestorLabel(o?.label ?? ''); }} />
      </Field>
      {text('location', 'Địa điểm xây dựng')}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Loại dự án" htmlFor="kind"><Select id="kind" value={form.kind} options={KINDS} placeholder="Chọn loại" onChange={(v) => set('kind', v)} /></Field>
        <Field label="Cấp công trình" htmlFor="grade"><Select id="grade" value={form.grade} options={GRADES} placeholder="Chọn cấp" onChange={(v) => set('grade', v)} /></Field>
        {text('scale', 'Quy mô')}
        <Field label="Tổng mức đầu tư" htmlFor="totalInvestment"><MoneyInput id="totalInvestment" value={form.totalInvestment} disabled={readOnly} onChange={(v) => set('totalInvestment', v)} /></Field>
        <Field label="Ngày bắt đầu" htmlFor="startsOn"><DatePicker id="startsOn" value={form.startsOn} disabled={readOnly} onChange={(v) => set('startsOn', v)} /></Field>
        <Field label="Ngày kết thúc" htmlFor="endsOn"><DatePicker id="endsOn" value={form.endsOn} clearable disabled={readOnly} onChange={(v) => set('endsOn', v)} /></Field>
      </div>
      {suggest('fundingSource', 'Nguồn vốn', 'VD: Vốn góp, vốn vay, vốn huy động')}
      {suggest('decisionBy', 'Cấp quyết định đầu tư', 'VD: UBND tỉnh Bắc Ninh')}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Giai đoạn" htmlFor="stage"><Select id="stage" value={form.stage} options={STAGES} onChange={(v) => set('stage', v)} /></Field>
        <Field label="Ngày làm việc trong tuần" htmlFor="workWeek"><MultiSelect id="workWeek" value={form.workWeek} options={WEEKDAYS} disabled={readOnly} onChange={(v) => set('workWeek', v)} /></Field>
      </div>
      <Checkbox checked={form.active} disabled={readOnly} onChange={(v) => set('active', v)}>Đang dùng</Checkbox>
      {row && row.costBreakdown.length > 0 && <Figures title="Tổng mức đầu tư theo khoản mục" head={['Khoản mục', 'Quyết định ban đầu', 'Quyết định điều chỉnh']} rows={row.costBreakdown.map((r) => [r.item, money(r.before), money(r.after)])} />}
      {row && row.clearance.length > 0 && <Figures title="Giải phóng mặt bằng" head={['Khoản', 'Số tiền', 'Nguồn']} rows={row.clearance.map((r) => [r.part ? `\u2003${r.item}` : r.item, money(r.amount), r.source])} />}
      {row && <><h3 className="mt-2 text-lg font-semibold text-navy">Tài liệu đính kèm</h3><Attachments ownerType="project" ownerId={row.code} canEdit={!readOnly} /></>}
    </RecordSheet>
  );
}

/** The API's PROJECT_KINDS and PROJECT_GRADES. */
const KINDS = [{ value: 'XH', label: 'XH · Nhà ở xã hội' }, { value: 'TM', label: 'TM · Nhà ở thương mại' }, { value: 'HH', label: 'HH · Hỗn hợp' }];
const GRADES = ['Cấp đặc biệt', 'Cấp I', 'Cấp II', 'Cấp III', 'Cấp IV'].map((g) => ({ value: g, label: g }));

const money = (v: string | null) => (v ? formatMoney(Number(v)) : '');

/** Read-only figures loaded from the approving decisions (spec 18.3–18.4); they change only with a new decision. */
function Figures({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  const columns: Column<string[]>[] = head.map((h, i) => ({ id: String(i), header: h, kind: i === 1 || (i === 2 && h !== 'Nguồn') ? 'number' : 'text', value: (r) => r[i] || null }));
  return (
    <section className="flex flex-col gap-2">
      <h3 className="mt-2 text-lg font-semibold text-navy">{title}</h3>
      {/* short list: eight cost items, about ten clearance lines */}
      <DataTable columns={columns} rows={rows} rowKey={(r) => r[0]!} />
    </section>
  );
}
