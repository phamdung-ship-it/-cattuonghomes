'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, downloadXlsx, Field, Input, PageHeader, QuantityInput, RecordSheet, RowAction, SearchSelect, Select, Sheet, StatCard, Textarea, useData, useList, type Column, type Page } from '@home/ui';
import { CalendarCheck, CalendarClock, CalendarRange, CircleDollarSign, FileDown, FileWarning, KeyRound, Pencil } from 'lucide-react';
import Link from 'next/link';
import { BanHandoverSheet } from './ban-handover';
import { useState } from 'react';
import { TITLE_STEP, TITLE_STEP_OPTIONS, type LeadMeta } from '@/lib/sale';
import { vnDate } from '@/lib/schedule';
import { loadPeople } from '@/lib/people';
import { useLedgerSource } from '@/lib/sales';

type Step = { step: string; on: string; note?: string };
interface Row {
  contractId: string; code: string; projectCode: string; unit: string; unitStatus: string; customer: string; phone: string; signedOn: string | null;
  plannedOn: string | null; handedOn: string | null; rating: number | null; note: string; titleSteps: Step[]; step: string | null; late: boolean; ban: boolean; recordNo: string; keys: number | null;
  ticks: string[]; handedById: string | null; handedBy: string | null; operatorId: string | null; operator: string | null; electricity: number | null; water: number | null; postponeReason: string;
  condState: 'UNCHECKED' | 'OK' | 'FIX'; docs: string[]; confirmed: boolean; ownerId: string | null; owner: string | null; guided: boolean; cardGiven: boolean; holdState: string; eligible: boolean;
}
const TICKS: { key: string; label: string }[] = [
  { key: 'PRINTED', label: 'B2 · In biên bản' }, { key: 'NOTIFIED', label: 'B3 · Gửi thông báo' }, { key: 'ZALO', label: 'B3 · Nhắc Zalo' },
  { key: 'DEBT', label: 'B4 · Đối chiếu công nợ' }, { key: 'ELIGIBLE', label: 'B5 · Đủ điều kiện bàn giao' },
];
const STEPS = Object.keys(TITLE_STEP);
const DOCS = ['Biên bản bàn giao (bắt buộc)', 'Tài liệu hướng dẫn sử dụng', 'Chìa khóa', 'Thẻ từ / thẻ cư dân', 'Khách ký xác nhận hoàn tất (bắt buộc)'];
const COND: Record<string, string> = { UNCHECKED: 'Chưa kiểm tra', OK: 'Đạt', FIX: 'Cần xử lý' };
const HOLD = [{ value: 'HANDING', label: 'Đang bàn giao' }, { value: 'POSTPONED', label: 'Hoãn bàn giao' }, { value: 'NOT_RECEIVED', label: 'Khách chưa nhận' }];
type Stage = 'TERMS' | 'DATE' | 'BOOKED' | 'MISSING' | 'DONE';
// The stage cards of «Theo dõi bàn giao căn hộ» in the Khối's app, in their order.
const STAGES: { key: Stage; label: string; hint: string; icon: typeof KeyRound; tone: 'warning' | 'info' | 'violet' | 'danger' | 'success' }[] = [
  { key: 'TERMS', label: 'Chờ đủ điều kiện', hint: 'Còn khoản đến hạn chưa thu', icon: CircleDollarSign, tone: 'warning' },
  { key: 'DATE', label: 'Chờ hẹn khách', hint: 'Đủ điều kiện, chưa có lịch', icon: CalendarClock, tone: 'info' },
  { key: 'BOOKED', label: 'Đã hẹn khách', hint: 'Có lịch hẹn, chờ bàn giao', icon: CalendarCheck, tone: 'violet' },
  { key: 'MISSING', label: 'Thiếu xác nhận', hint: 'Thiếu biên bản / chìa khóa', icon: FileWarning, tone: 'danger' },
  { key: 'DONE', label: 'Đã bàn giao', hint: 'Đủ ngày, biên bản, chìa khóa', icon: KeyRound, tone: 'success' },
];

/** SL-08 «Bàn giao, làm sổ»: hand-over date and pink-book steps per signed contract. */
export function HandoversScreen({ canEdit }: { canEdit: boolean }) {
  const [stage, setStage] = useState<Stage | ''>('');
  const ledger = useLedgerSource();
  const list = useList<Row, Page<Row> & { stages: Record<Stage, number>; todo: { lateBooked: number; missing: number; waitingDate: number }; blocks: { project: string; block: string; stages: Record<Stage, number> }[] }>('/api/sale/handovers', { id: 'signedOn', dir: 'desc' }, { stage: stage || undefined, source: ledger.source });
  const counts = list.data?.stages;
  const signed = counts ? Object.values(counts).reduce((t, n) => t + n, 0) : 0;
  const { data: meta } = useData<LeadMeta>('/api/sale/leads/meta');
  const [open, setOpen] = useState<Row | null>(null);
  const [ban, setBan] = useState<Row | null>(null);
  const openRow = (r: Row) => (r.ban ? setBan(r) : setOpen(r));
  const columns: Column<Row>[] = [
    { id: 'unit', header: 'Mã căn', value: (r) => `${r.projectCode} · ${r.unit}` },
    { id: 'code', header: 'Hợp đồng', kind: 'code', sortable: true, value: (r) => r.code, cell: (r) => <Link href={`/hop-dong-ban/${r.contractId}`} onClick={(e) => e.stopPropagation()} className="text-link">{r.code}</Link> },
    { id: 'condState', header: 'Hiện trạng', kind: 'status', cell: (r) => <Badge tone={r.condState === 'OK' ? 'success' : r.condState === 'FIX' ? 'warning' : 'neutral'}>{COND[r.condState]}</Badge> },
    { id: 'eligible', header: 'ĐK thanh toán (đã thu đủ ngưỡng)', kind: 'status', cell: (r) => <Badge tone={r.eligible ? 'success' : 'warning'}>{r.eligible ? 'Đã đạt' : 'Chưa đạt'}</Badge> },
    { id: 'customer', header: 'Khách hàng', cell: (r) => <div><div>{r.customer}</div><div className="text-xs text-muted">{r.phone}</div></div> },
    { id: 'plannedOn', header: 'Lịch hẹn khách', kind: 'date', cell: (r) => <span className={r.late ? 'font-medium text-danger' : ''}>{vnDate(r.plannedOn)}</span> },
    { id: 'handedOn', header: 'Ngày bàn giao thực tế', kind: 'date', value: (r) => (r.handedOn ? `${vnDate(r.handedOn)}${r.rating ? ` · ${r.rating}/5` : ''}` : null) },
    { id: 'ticks', header: 'Checklist B2–B5', value: (r) => `${r.ticks.length}/${TICKS.length}` },
    { id: 'handedBy', header: 'Người bàn giao', optional: true, value: (r) => r.handedBy },
    { id: 'operator', header: 'QLVH', optional: true, value: (r) => r.operator },
    { id: 'meters', header: 'Chỉ số điện / nước', optional: true, value: (r) => (r.electricity === null && r.water === null ? null : `${r.electricity ?? '—'} / ${r.water ?? '—'}`) },
    { id: 'postponeReason', header: 'Lý do hoãn', optional: true, value: (r) => r.postponeReason || null },
    { id: 'guided', header: 'QLVH hướng dẫn', kind: 'status', cell: (r) => <Badge tone={r.guided ? 'success' : 'neutral'}>{r.guided ? 'Đã hướng dẫn' : 'Chưa hướng dẫn'}</Badge> },
    { id: 'recordNo', header: 'Số biên bản', optional: true, value: (r) => r.recordNo || null },
    { id: 'keys', header: 'Chìa khóa / thẻ', optional: true, value: (r) => (r.keys === null ? (r.handedOn ? 'Chưa giao' : null) : `Đã giao ${r.keys}${r.cardGiven ? ' · có thẻ' : ''}`) },
    { id: 'stage', header: 'Trạng thái', kind: 'status', cell: (r) => (r.handedOn ? <Badge tone="success">Đã bàn giao</Badge> : r.late ? <Badge tone="danger">Quá hẹn</Badge> : r.plannedOn ? <Badge tone="info">Đã hẹn</Badge> : <Badge tone="warning">Chưa hẹn</Badge>) },
    { id: 'step', header: 'Làm sổ', kind: 'status', cell: (r) => (r.ban ? (r.handedOn ? <Badge tone="info">Theo dõi ở Làm sổ đỏ</Badge> : null) : r.step ? <Badge>{TITLE_STEP[r.step]} {vnDate(r.titleSteps.at(-1)?.on)}</Badge> : null) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {r.ban ? <RowAction label={r.handedOn ? 'Biên bản bàn giao' : 'Bàn giao theo quy trình của Ban'} icon={<KeyRound />} onClick={() => setBan(r)} /> : canEdit && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setOpen(r)} />}
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Theo dõi bàn giao căn hộ" description={counts ? `${signed} căn đã ký HĐ · đã bàn giao ${counts.DONE} (${signed ? Math.round((counts.DONE / signed) * 100) : 0}%) · bấm một bước để lọc` : undefined} actions={<>{ledger.picker(undefined)}<Button size="sm" asChild><Link href="/ke-hoach-ban-giao"><CalendarRange />Kế hoạch bàn giao</Link></Button><Button size="sm" disabled={!list.rows?.length} onClick={() => downloadXlsx('Theo-doi-ban-giao', ['Hợp đồng', 'Căn', 'Khách hàng', 'Điện thoại', 'Hẹn bàn giao', 'Đã bàn giao', 'Số biên bản'], (list.rows ?? []).map((r) => [r.code, `${r.projectCode} · ${r.unit}`, r.customer, r.phone, r.plannedOn, r.handedOn, r.recordNo]))}><FileDown />Xuất Excel</Button></>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-5">
        {STAGES.map((x) => <StatCard key={x.key} label={x.label} value={counts ? String(counts[x.key]) : undefined} hint={x.hint} icon={x.icon} tone={x.tone} active={stage === x.key} onClick={() => setStage(stage === x.key ? '' : x.key)} />)}
      </div>
      <div className="mb-4 grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Việc cần làm" description="tự gom từ dữ liệu · bấm để xem các căn" />
          <CardContent>
            {list.data && !list.data.todo.lateBooked && !list.data.todo.missing && !list.data.todo.waitingDate ? <p className="py-4 text-center text-sm text-success">Không có việc tồn đọng</p> : (
              <div className="flex flex-col gap-2 text-sm">
                {!!list.data?.todo.lateBooked && <button type="button" className="flex justify-between rounded-md border border-border p-2 text-left hover:bg-surface-2" onClick={() => setStage('BOOKED')}><span>Quá ngày hẹn, chưa bàn giao</span><b className="text-danger">{list.data.todo.lateBooked}</b></button>}
                {!!list.data?.todo.missing && <button type="button" className="flex justify-between rounded-md border border-border p-2 text-left hover:bg-surface-2" onClick={() => setStage('MISSING')}><span>Đã bàn giao, thiếu biên bản hoặc chìa khóa</span><b className="text-warning">{list.data.todo.missing}</b></button>}
                {!!list.data?.todo.waitingDate && <button type="button" className="flex justify-between rounded-md border border-border p-2 text-left hover:bg-surface-2" onClick={() => setStage('DATE')}><span>Đủ điều kiện, chưa hẹn khách</span><b className="text-navy">{list.data.todo.waitingDate}</b></button>}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Tiến độ từng tòa" description="số căn ở từng bước" />
          <CardContent>
            {/* short list: one row per building */}
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              rows={list.data?.blocks} rowKey={(b) => `${b.project}|${b.block}`} emptyText="Chưa có căn nào" columns={[
              { id: 'b', header: 'Tòa', value: (b) => `${b.project} · ${b.block || 'Chưa xếp tòa'}` },
              ...STAGES.map((x) => ({ id: x.key, header: x.label, kind: 'number' as const, value: (b: { stages: Record<Stage, number> }) => b.stages[x.key] })),
            ]} />
          </CardContent>
        </Card>
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={list.rows}
        rowKey={(r) => r.contractId}
        loading={list.loading}
        onRowClick={openRow}
        search={{ ...list.search, placeholder: 'Tìm hợp đồng, căn, khách hàng…' }}
        filters={[
          { id: 'project', label: 'Dự án', options: meta?.projects ?? [], ...list.filter('project') },
          { id: 'step', label: 'Làm sổ', options: [{ value: 'NONE', label: 'Chưa nộp hồ sơ' }, ...TITLE_STEP_OPTIONS], ...list.filter('step') },
          { id: 'late', label: 'Bàn giao', options: [{ value: 'true', label: 'Trễ hẹn' }], ...list.filter('late') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có hợp đồng đã ký"
      />
      <Sheet open={!!ban} onOpenChange={(v) => !v && setBan(null)}>{ban && <BanHandoverSheet contractId={ban.contractId} onChanged={list.reload} />}</Sheet>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <HandoverForm row={open} readOnly={!canEdit} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function HandoverForm({ row, readOnly, onDone }: { row: Row; readOnly: boolean; onDone: () => void }) {
  const [f, setF] = useState({
    plannedOn: row.plannedOn ?? '', handedOn: row.handedOn ?? '', rating: row.rating ? String(row.rating) : '', note: row.note, recordNo: row.recordNo, keys: row.keys === null ? '' : String(row.keys),
    ticks: row.ticks, handedById: row.handedById, handedBy: row.handedBy, operatorId: row.operatorId, operator: row.operator, electricity: row.electricity === null ? '' : String(row.electricity), water: row.water === null ? '' : String(row.water), postponeReason: row.postponeReason,
    condState: row.condState, docs: row.docs, confirmed: row.confirmed, ownerId: row.ownerId, owner: row.owner, guided: row.guided, cardGiven: row.cardGiven, holdState: row.holdState,
  });
  const meter = (v: string) => (v === '' ? null : Number(v.replace(',', '.')));
  const [steps, setSteps] = useState<Record<string, string>>(Object.fromEntries(row.titleSteps.map((s) => [s.step, s.on])));
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  // A step opens once the one before it has a date, so the file is always recorded in order.
  const reachable = (i: number) => i === 0 || !!steps[STEPS[i - 1]!];
  const save = () => {
    const titleSteps: Step[] = [];
    for (const s of STEPS) { if (!steps[s]) break; titleSteps.push({ step: s, on: steps[s]! }); }
    return api(`/api/sale/handovers/${row.contractId}`, { method: 'PUT', body: { plannedOn: f.plannedOn || null, handedOn: f.handedOn || null, rating: f.handedOn && f.rating ? Number(f.rating) : null, note: f.note, titleSteps, recordNo: f.recordNo, keys: f.keys === '' ? null : Number(f.keys),
      ticks: f.ticks, handedById: f.handedById, operatorId: f.operatorId, electricity: meter(f.electricity), water: meter(f.water), postponeReason: f.postponeReason,
      condState: f.condState, docs: f.docs, confirmed: f.confirmed, ownerId: f.ownerId, guided: f.guided, cardGiven: f.cardGiven, holdState: f.holdState } });
  };
  return (
    <RecordSheet title={`${row.code} · ${row.unit}`} description={`${row.customer} · ${row.phone}`} readOnly={readOnly} onSave={save} saved="Đã lưu" onDone={onDone}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Lịch hẹn khách" htmlFor="hp"><DatePicker id="hp" value={f.plannedOn} disabled={readOnly} clearable onChange={(v) => set({ plannedOn: v })} /></Field>
        <Field label="Ngày bàn giao thực tế" htmlFor="hh"><DatePicker id="hh" value={f.handedOn} disabled={readOnly} clearable onChange={(v) => set({ handedOn: v })} /></Field>
        {f.handedOn && <Field label="Số biên bản" htmlFor="hb"><Input id="hb" value={f.recordNo} disabled={readOnly} onChange={(e) => set({ recordNo: e.target.value })} /></Field>}
        {f.handedOn && <Field label="Số chìa khóa đã giao" htmlFor="hk"><Input id="hk" inputMode="numeric" value={f.keys} disabled={readOnly} onChange={(e) => set({ keys: e.target.value.replace(/\D/g, '') })} /></Field>}
        {f.handedOn && <Field label="Khách hài lòng" htmlFor="hr"><Select id="hr" value={f.rating} placeholder="Chưa chấm" options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} / 5` }))} onChange={(v) => set({ rating: v })} /></Field>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="ĐK hợp đồng (đã ký)" htmlFor="hc1"><Input id="hc1" disabled value="Đã đạt" /></Field>
        <Field label="ĐK thanh toán (đã thu đủ ngưỡng)" htmlFor="hc2"><Input id="hc2" disabled value={row.eligible ? 'Đã đạt' : 'Chưa đạt'} /></Field>
        <Field label="Hiện trạng" htmlFor="hcs"><Select id="hcs" value={f.condState} options={Object.entries(COND).map(([value, label]) => ({ value, label }))} onChange={(v) => set({ condState: v as Row['condState'] })} /></Field>
        <Field label="Hiện trạng đạt" htmlFor="hc3"><Input id="hc3" disabled value={f.condState === 'OK' ? 'Đã đạt' : 'Chưa'} /></Field>
        <Field label="Người phụ trách" htmlFor="how"><SearchSelect id="how" value={f.ownerId} label={f.owner} load={loadPeople} disabled={readOnly} clearable onChange={(v, o) => set({ ownerId: v, owner: o?.label ?? null })} placeholder="Gõ tên nhân viên" /></Field>
        <Field label="Trạng thái bàn giao (chọn tay)" htmlFor="hhs"><Select id="hhs" value={f.holdState} placeholder="Theo tiến độ" options={[{ value: '', label: 'Theo tiến độ' }, ...HOLD]} onChange={(v) => set({ holdState: v })} /></Field>
        {f.holdState && f.holdState !== 'HANDING' && <Field label="Lý do hoãn / khách chưa nhận" htmlFor="hpr2"><Input id="hpr2" value={f.postponeReason} disabled={readOnly} onChange={(e) => set({ postponeReason: e.target.value })} /></Field>}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <span className="text-sm font-medium text-navy sm:col-span-2">Hồ sơ bàn giao</span>
        {DOCS.map((d) => <Checkbox key={d} checked={f.docs.includes(d)} disabled={readOnly} onChange={(v) => set({ docs: v ? [...f.docs, d] : f.docs.filter((x) => x !== d) })}>{d}</Checkbox>)}
        <Checkbox checked={f.confirmed} disabled={readOnly} onChange={(v) => set({ confirmed: v })}>Khách xác nhận lịch</Checkbox>
        <Checkbox checked={f.guided} disabled={readOnly} onChange={(v) => set({ guided: v })}>QLVH hướng dẫn</Checkbox>
        <Checkbox checked={f.cardGiven} disabled={readOnly} onChange={(v) => set({ cardGiven: v })}>Thẻ từ / thẻ cư dân đã giao</Checkbox>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {TICKS.map((t) => <Checkbox key={t.key} checked={f.ticks.includes(t.key)} disabled={readOnly} onChange={(v) => set({ ticks: v ? [...f.ticks, t.key] : f.ticks.filter((x) => x !== t.key) })}>{t.label}</Checkbox>)}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Người bàn giao" htmlFor="hby"><SearchSelect id="hby" value={f.handedById} label={f.handedBy} load={loadPeople} disabled={readOnly} clearable onChange={(v, o) => set({ handedById: v, handedBy: o?.label ?? null })} placeholder="Gõ tên nhân viên" /></Field>
        <Field label="QLVH" htmlFor="hop"><SearchSelect id="hop" value={f.operatorId} label={f.operator} load={loadPeople} disabled={readOnly} clearable onChange={(v, o) => set({ operatorId: v, operator: o?.label ?? null })} placeholder="Gõ tên quản lý vận hành" /></Field>
        <Field label="Chỉ số điện" htmlFor="hel"><QuantityInput id="hel" value={f.electricity} disabled={readOnly} onChange={(v) => set({ electricity: v })} /></Field>
        <Field label="Chỉ số nước" htmlFor="hwa"><QuantityInput id="hwa" value={f.water} disabled={readOnly} onChange={(v) => set({ water: v })} /></Field>
        {!f.handedOn && !f.holdState && <div className="sm:col-span-2"><Field label="Lý do hoãn / khách chưa nhận" htmlFor="hpr"><Input id="hpr" value={f.postponeReason} disabled={readOnly} placeholder="Khách xin dời lịch, chưa đủ công nợ…" onChange={(e) => set({ postponeReason: e.target.value })} /></Field></div>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {STEPS.map((s, i) => (
          <Field key={s} label={TITLE_STEP[s]!} htmlFor={`hs-${s}`}>
            <DatePicker id={`hs-${s}`} value={steps[s] ?? ''} disabled={readOnly || !reachable(i)} clearable onChange={(v) => setSteps((x) => ({ ...x, [s]: v }))} />
          </Field>
        ))}
      </div>
      <Field label="Ghi chú" htmlFor="hn"><Textarea id="hn" rows={2} value={f.note} disabled={readOnly} onChange={(e) => set({ note: e.target.value })} /></Field>
    </RecordSheet>
  );
}
