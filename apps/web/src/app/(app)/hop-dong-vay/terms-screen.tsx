'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, SheetContent, Skeleton, StatCard, Textarea, toast, withRowActions, type Column, SuggestInput } from '@home/ui';
import { CalendarClock, CheckCheck, Download, HandCoins, Landmark, Plus, Trash2, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { LoanExtras, type LoanCondition, type ProjectShare } from '@/components/loan-extras';
import { rateLabel, useEntities } from '@/lib/loans';
import { useProject, vnDate } from '@/lib/schedule';
import { BANKS } from '@/lib/banks';

interface Installment { id: string; no: number; dueOn: string; principal: string; interest: string; paidPrincipal: string; paidInterest: string; paidOn: string | null; note: string }
interface Term {
  id: string; entityCode: string | null; bank: string; number: string; signedOn: string | null; drawnOn: string | null; maturesOn: string | null;
  credit: string; principal: string; rate: string | null; projectCode: string | null; note: string; scheduled: string; left: string; periods: number; installments: Installment[];
  conditions: LoanCondition[]; projectShares: ProjectShare[];
}
interface Data { items: Term[]; totals: { credit: string; principal: string; scheduled: string; left: string }; canEdit: boolean }

/** FIN-27 «Hợp đồng vay trung dài hạn»: each loan with its repayment schedule. */
export function TermsScreen() {
  const [data, setData] = useState<Data>();
  const [open, setOpen] = useState<Term | 'new' | null>(null);
  const [schedule, setSchedule] = useState<string | null>(null);
  const load = useCallback(() => { api<Data>('/api/finance/loans/terms').then(setData, (e: Error) => toast.error(e.message)); }, []);
  useEffect(load, [load]);
  const columns: Column<Term>[] = [
    { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (t) => t.entityCode },
    { id: 'bank', header: 'Ngân hàng / hợp đồng', cell: (t) => <span><b className="block whitespace-nowrap text-navy">{t.number}</b>{t.bank}</span>, footer: <b>Tổng cộng</b> },
    { id: 'drawn', header: 'Ngày giải ngân', kind: 'date', value: (t) => (t.drawnOn ? vnDate(t.drawnOn) : null) },
    { id: 'matures', header: 'Ngày đáo hạn', kind: 'date', value: (t) => (t.maturesOn ? vnDate(t.maturesOn) : null) },
    { id: 'credit', header: 'Tín dụng được cấp', kind: 'number', value: (t) => formatMoney(t.credit), footer: <b>{formatMoney(data?.totals.credit ?? 0)}</b> },
    { id: 'principal', header: 'Số tiền vay', kind: 'number', value: (t) => formatMoney(t.principal), footer: <b>{formatMoney(data?.totals.principal ?? 0)}</b> },
    { id: 'rate', header: 'Lãi suất', kind: 'number', value: (t) => rateLabel(t.rate) },
    { id: 'periods', header: 'Số kỳ trả', kind: 'number', value: (t) => t.periods },
    { id: 'left', header: 'Gốc còn trả', kind: 'number', cell: (t) => <b className="text-danger">{formatMoney(t.left)}</b>, footer: <b className="text-danger">{formatMoney(data?.totals.left ?? 0)}</b> },
    { id: 'sched', header: '', kind: 'actions', cell: (t) => <Button size="sm" onClick={(e) => { e.stopPropagation(); setSchedule(t.id); }}><CalendarClock />Lịch trả</Button> },
  ];
  const current = data?.items.find((t) => t.id === schedule) ?? null;
  return (
    <>
      <PageHeader title="Hợp đồng vay trung dài hạn" actions={<div className="flex gap-2">
        <Button size="sm" disabled={!data?.items.length} onClick={() => data && downloadXlsx('Hop-dong-vay-trung-dai-han', ['Pháp nhân', 'Ngân hàng', 'Số hợp đồng', 'Kỳ', 'Ngày phải trả', 'Gốc', 'Lãi', 'Gốc đã trả', 'Lãi đã trả', 'Ngày đã trả'], data.items.flatMap((t) => t.installments.map((i) => [t.entityCode, t.bank, t.number, i.no, vnDate(i.dueOn), i.principal, i.interest, i.paidPrincipal, i.paidInterest, i.paidOn && vnDate(i.paidOn)])))}><Download />Xuất Excel</Button>
        {data?.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm hợp đồng</Button>}
      </div>} />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Tổng tín dụng được cấp" value={formatMoney(data.totals.credit)} icon={Landmark} tone="info" />
            <StatCard label="Tổng số tiền vay" value={formatMoney(data.totals.principal)} icon={HandCoins} tone="info" />
            <StatCard label="Gốc theo lịch trả" value={formatMoney(data.totals.scheduled)} icon={CalendarClock} tone="warning" />
            <StatCard label="Gốc còn phải trả" value={formatMoney(data.totals.left)} icon={Wallet} tone="danger" />
          </div>
          {/* short list: a few medium and long-term loans */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={withRowActions(columns, data.canEdit, { onEdit: setOpen, onDelete: (t) => api(`/api/finance/loans/terms/${t.id}`, { method: 'DELETE' }), deleteQuestion: (t) => `Xoá hợp đồng vay ${t.number}?`, onDeleted: load })}
            rows={data.items}
            rowKey={(t) => t.id}
            onRowClick={(t) => setSchedule(t.id)}
            emptyText="Chưa có hợp đồng vay trung dài hạn"
          />
        </>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <TermForm row={open === 'new' ? null : open} onDone={() => { setOpen(null); load(); }} />}</Sheet>
      <Sheet open={!!current} onOpenChange={(v) => !v && setSchedule(null)}>{current && <ScheduleSheet term={current} canEdit={!!data?.canEdit} onChange={load} />}</Sheet>
    </>
  );
}

interface Line { no: number; dueOn: string; principal: number | null; interest: number | null }

function TermForm({ row, onDone }: { row: Term | null; onDone: () => void }) {
  const entities = useEntities();
  const project = useProject();
  const paid = !!row?.installments.some((i) => Number(i.paidPrincipal) + Number(i.paidInterest) > 0);
  const [f, setF] = useState({
    entityCode: row?.entityCode ?? '', bank: row?.bank ?? '', number: row?.number ?? '', signedOn: row?.signedOn ?? '', drawnOn: row?.drawnOn ?? '', maturesOn: row?.maturesOn ?? '',
    credit: row ? Number(row.credit) : null as number | null, principal: row ? Number(row.principal) : null as number | null, rate: row?.rate ?? '', projectCode: row?.projectCode ?? '', note: row?.note ?? '',
  });
  const [lines, setLines] = useState<Line[]>(row?.installments.map((i) => ({ no: i.no, dueOn: i.dueOn, principal: Number(i.principal), interest: Number(i.interest) })) ?? [{ no: 1, dueOn: '', principal: null, interest: null }]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const setLine = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const total = lines.reduce((s, l) => s + (l.principal ?? 0) + (l.interest ?? 0), 0);
  const linesOk = lines.length > 0 && lines.every((l) => l.dueOn && (l.principal ?? 0) + (l.interest ?? 0) > 0);
  const body = {
    entityCode: f.entityCode || null, bank: f.bank, number: f.number, signedOn: f.signedOn || null, drawnOn: f.drawnOn || null, maturesOn: f.maturesOn || null,
    credit: String(f.credit ?? 0), principal: String(f.principal ?? 0), rate: f.rate || null, projectCode: f.projectCode || null, note: f.note,
    ...(!paid && { installments: lines.map((l) => ({ no: l.no, dueOn: l.dueOn, principal: String(l.principal ?? 0), interest: String(l.interest ?? 0) })) }),
  };
  return (
    <RecordSheet
      title={row ? `Sửa hợp đồng vay ${row.number}` : 'Thêm hợp đồng vay trung dài hạn'}
      size="lg"
      canSave={!!f.bank.trim() && !!f.number.trim() && !!f.credit && !!f.principal && f.principal <= f.credit && (paid || linesOk)}
      onSave={() => (row ? api(`/api/finance/loans/terms/${row.id}`, { method: 'PATCH', body }) : api('/api/finance/loans/terms', { method: 'POST', body }))}
      saved="Đã lưu hợp đồng vay"
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pháp nhân" htmlFor="entity"><Select id="entity" value={f.entityCode || undefined} options={entities} onChange={(v) => set('entityCode', v)} placeholder="Chọn pháp nhân" /></Field>
        <Field label="Dự án dùng vốn" htmlFor="project"><Select id="project" value={f.projectCode} options={[{ value: '', label: 'Chung của Khối' }, ...project.options]} onChange={(v) => set('projectCode', v)} /></Field>
        <Field label="Ngân hàng" htmlFor="bank"><SuggestInput id="bank" value={f.bank} onChange={(v) => set('bank', v)} options={BANKS} placeholder="Gõ tên ngân hàng, VD: BIDV Bắc Ninh" /></Field>
        <Field label="Số hợp đồng" htmlFor="number"><Input id="number" value={f.number} onChange={(e) => set('number', e.target.value)} /></Field>
        <Field label="Ngày hợp đồng" htmlFor="signed"><DatePicker id="signed" value={f.signedOn} onChange={(v) => set('signedOn', v)} /></Field>
        <Field label="Ngày giải ngân" htmlFor="drawn"><DatePicker id="drawn" value={f.drawnOn} onChange={(v) => set('drawnOn', v)} /></Field>
        <Field label="Ngày đáo hạn" htmlFor="matures"><DatePicker id="matures" value={f.maturesOn} onChange={(v) => set('maturesOn', v)} /></Field>
        <Field label="Lãi suất (%/năm)" htmlFor="rate"><Input id="rate" inputMode="decimal" value={f.rate} onChange={(e) => set('rate', e.target.value.replace(',', '.'))} /></Field>
        <Field label="Số tiền cấp tín dụng" htmlFor="credit"><MoneyInput id="credit" value={f.credit} onChange={(v) => set('credit', v)} /></Field>
        <Field label="Số tiền vay đã giải ngân" htmlFor="principal"><MoneyInput id="principal" value={f.principal} onChange={(v) => set('principal', v)} /></Field>
      </div>
      {f.credit !== null && f.principal !== null && f.principal > f.credit && <p className="text-sm text-danger">Số tiền vay không được vượt số tín dụng được cấp.</p>}
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      {paid ? <p className="text-sm text-muted">Lịch trả đã có kỳ đã trả; sửa từng kỳ trong «Lịch trả».</p> : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between"><b className="text-navy">Lịch trả nợ</b><Button size="sm" onClick={() => setLines((ls) => [...ls, { no: (ls.at(-1)?.no ?? 0) + 1, dueOn: '', principal: null, interest: null }])}><Plus />Thêm kỳ trả</Button></div>
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[4rem_repeat(3,minmax(0,1fr))_auto] items-end gap-2">
              <Field label="Kỳ" htmlFor={`no${i}`}><Input id={`no${i}`} inputMode="numeric" value={String(l.no)} onChange={(e) => setLine(i, { no: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
              <Field label="Ngày phải trả" htmlFor={`d${i}`}><DatePicker id={`d${i}`} value={l.dueOn} onChange={(v) => setLine(i, { dueOn: v })} /></Field>
              <Field label="Gốc phải trả" htmlFor={`p${i}`}><MoneyInput id={`p${i}`} value={l.principal} onChange={(v) => setLine(i, { principal: v })} /></Field>
              <Field label="Lãi phải trả" htmlFor={`i${i}`}><MoneyInput id={`i${i}`} value={l.interest} onChange={(v) => setLine(i, { interest: v })} /></Field>
              <Button size="sm" variant="ghost" aria-label="Xoá kỳ" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
          ))}
          <p className="text-right text-sm">Tổng lịch phải trả: <b>{formatMoney(total)}</b></p>
        </div>
      )}
    </RecordSheet>
  );
}

function ScheduleSheet({ term, canEdit, onChange }: { term: Term; canEdit: boolean; onChange: () => void }) {
  const [edit, setEdit] = useState<Installment | null>(null);
  async function markPaid(i: Installment) {
    try { await api(`/api/finance/loans/installments/${i.id}/paid`, { method: 'POST' }); toast.success(`Đã ghi trả kỳ ${i.no}`); onChange(); } catch (e) { toast.error((e as Error).message); }
  }
  const left = (i: Installment) => Number(i.principal) + Number(i.interest) - Number(i.paidPrincipal) - Number(i.paidInterest);
  return (
    <SheetContent title={`Lịch trả · ${term.number}`} description={`${term.bank} · gốc còn trả ${formatMoney(term.left)}`} size="xl">
      {/* short list: one row per repayment period */}
      <DataTable<Installment>
        // no export: the screen has its own Excel button
        noExport
        columns={[
          { id: 'no', header: 'Kỳ', kind: 'number', value: (i) => i.no },
          { id: 'due', header: 'Ngày phải trả', kind: 'date', value: (i) => vnDate(i.dueOn) },
          { id: 'p', header: 'Gốc', kind: 'number', value: (i) => formatMoney(i.principal) },
          { id: 'i', header: 'Lãi', kind: 'number', value: (i) => formatMoney(i.interest) },
          { id: 't', header: 'Tổng', kind: 'number', value: (i) => formatMoney(Number(i.principal) + Number(i.interest)) },
          { id: 'paidOn', header: 'Ngày đã trả', kind: 'date', value: (i) => (i.paidOn ? vnDate(i.paidOn) : null) },
          { id: 'state', header: 'Trạng thái', kind: 'status', cell: (i) => (left(i) <= 0 ? <Badge tone="success">Đã trả</Badge> : canEdit ? <Button size="sm" onClick={(e) => { e.stopPropagation(); void markPaid(i); }}><CheckCheck />Đánh dấu đã trả</Button> : <Badge tone="warning">Chưa trả</Badge>) },
        ]}
        rows={term.installments}
        rowKey={(i) => i.id}
        onRowClick={canEdit ? setEdit : undefined}
      />
      <div className="mt-5"><LoanExtras owner="term" id={term.id} conditions={term.conditions} shares={term.projectShares} canEdit={canEdit} onChange={onChange} /></div>
      <Sheet open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>{edit && <InstallmentForm row={edit} onDone={() => { setEdit(null); onChange(); }} />}</Sheet>
    </SheetContent>
  );
}

function InstallmentForm({ row, onDone }: { row: Installment; onDone: () => void }) {
  const [f, setF] = useState({ dueOn: row.dueOn, principal: Number(row.principal), interest: Number(row.interest), paidPrincipal: Number(row.paidPrincipal), paidInterest: Number(row.paidInterest), paidOn: row.paidOn ?? '', note: row.note });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const n = (v: number | null) => String(v ?? 0);
  return (
    <RecordSheet title={`Kỳ trả số ${row.no}`} onSave={() => api(`/api/finance/loans/installments/${row.id}`, { method: 'PATCH', body: { dueOn: f.dueOn, principal: n(f.principal), interest: n(f.interest), paidPrincipal: n(f.paidPrincipal), paidInterest: n(f.paidInterest), paidOn: f.paidOn || null, note: f.note } })} saved="Đã lưu kỳ trả" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngày đến hạn" htmlFor="due"><DatePicker id="due" value={f.dueOn} onChange={(v) => set('dueOn', v)} /></Field>
        <Field label="Ngày đã trả" htmlFor="paidOn"><DatePicker id="paidOn" value={f.paidOn} onChange={(v) => set('paidOn', v)} /></Field>
        <Field label="Gốc phải trả" htmlFor="p"><MoneyInput id="p" value={f.principal} onChange={(v) => set('principal', v ?? 0)} /></Field>
        <Field label="Lãi phải trả" htmlFor="i"><MoneyInput id="i" value={f.interest} onChange={(v) => set('interest', v ?? 0)} /></Field>
        <Field label="Gốc đã trả" htmlFor="pp"><MoneyInput id="pp" value={f.paidPrincipal} onChange={(v) => set('paidPrincipal', v ?? 0)} /></Field>
        <Field label="Lãi đã trả" htmlFor="pi"><MoneyInput id="pi" value={f.paidInterest} onChange={(v) => set('paidInterest', v ?? 0)} /></Field>
      </div>
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
