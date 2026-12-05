'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, RowAction, Select, toast, useData, type Column } from '@home/ui';
import { CalendarPlus, Pencil } from 'lucide-react';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface Line { id: string; contractId: string; contract: string; unit: string; customer: string; seq: number; kind: 'INTEREST' | 'PRINCIPAL'; periodFrom: string; periodTo: string; dueOn: string; amount: number; paidOn: string | null; paidAmount: number; note: string }
interface Loan { id: string; number: string; unit: string; customer: string; value: number; loan: { effOn: string; expOn: string | null; termMonths: number; intPeriod: number; intMode: 'RENT' | 'RATE'; rate: number | null; rent: number | null; principal: string } | null }

/** Their «Lịch trả lãi & gốc HĐ vay» (CN-07): interest and principal the company owes the buyer of a loan agreement, period by period. */
export function LoanSchedule({ canEdit }: { canEdit: boolean }) {
  const { data, reload } = useData<Line[]>('/api/sale/loan-schedule');
  const [contract, setContract] = useState('');
  const [planning, setPlanning] = useState(false);
  const [editing, setEditing] = useState<Line | null>(null);
  const rows = (data ?? []).filter((r) => !contract || r.contractId === contract);
  const options = [...new Map((data ?? []).map((r) => [r.contractId, r.contract])).entries()].map(([value, label]) => ({ value, label }));
  const cols: Column<Line>[] = [
    { id: 'contract', header: 'Hợp đồng vay', kind: 'code', cell: (r) => <div><div>{r.contract}</div><div className="text-xs text-muted">{r.unit} · {r.customer}</div></div>, value: (r) => r.contract },
    { id: 'seq', header: 'Kỳ', kind: 'number', value: (r) => r.seq },
    { id: 'kind', header: 'Khoản trả', kind: 'status', cell: (r) => <Badge tone={r.kind === 'PRINCIPAL' ? 'violet' : 'info'}>{r.kind === 'PRINCIPAL' ? 'Trả gốc' : 'Tiền lãi'}</Badge> },
    { id: 'from', header: 'Tính từ', kind: 'date', value: (r) => vnDate(r.periodFrom) },
    { id: 'to', header: 'Đến', kind: 'date', value: (r) => vnDate(r.periodTo) },
    { id: 'due', header: 'Hạn trả', kind: 'date', value: (r) => vnDate(r.dueOn) },
    { id: 'amount', header: 'Phải trả', kind: 'money', value: (r) => r.amount },
    { id: 'paidOn', header: 'Ngày đã trả', kind: 'date', value: (r) => (r.paidOn ? vnDate(r.paidOn) : null) },
    { id: 'paid', header: 'Số tiền đã trả', kind: 'money', value: (r) => r.paidAmount },
    { id: 'note', header: 'Ghi chú', optional: true, value: (r) => r.note },
    ...(canEdit ? [{ id: 'act', header: '', kind: 'actions' as const, cell: (r: Line) => <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(r)} /> }] : []),
  ];
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="w-72"><Select value={contract} options={[{ value: '', label: 'Mọi hợp đồng vay' }, ...options]} onChange={setContract} /></div>
        {canEdit && <Button size="sm" variant="primary" onClick={() => setPlanning(true)}><CalendarPlus />Lập lịch trả lãi</Button>}
      </div>
      <DataTable columns={cols} rows={rows} rowKey={(r) => r.id} paging="local" loading={!data} wide onRowClick={canEdit ? setEditing : undefined} emptyText="Chưa lập lịch trả lãi, gốc cho hợp đồng vay nào" />
      <Dialog open={planning} onOpenChange={setPlanning}>{planning && <PlanForm onDone={() => { setPlanning(false); reload(); }} />}</Dialog>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <PayForm line={editing} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
    </>
  );
}

function PlanForm({ onDone }: { onDone: () => void }) {
  const { data } = useData<Loan[]>('/api/sale/loan-schedule/contracts');
  const [id, setId] = useState('');
  const [f, setF] = useState({ effOn: '', expOn: '', termMonths: 12, intPeriod: 3, intMode: 'RENT', rate: 0, rent: null as number | null, principal: 'AT_MATURITY' });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const pick = (v: string) => {
    setId(v);
    const l = data?.find((c) => c.id === v)?.loan;
    if (l) setF({ effOn: l.effOn, expOn: l.expOn ?? '', termMonths: l.termMonths, intPeriod: l.intPeriod, intMode: l.intMode, rate: l.rate ?? 0, rent: l.rent, principal: l.principal });
  };
  const save = () => api('/api/sale/loan-schedule/plan', { method: 'POST', body: { contractId: id, effOn: f.effOn, expOn: f.expOn || null, termMonths: f.termMonths, intPeriod: f.intPeriod, intMode: f.intMode, rate: f.intMode === 'RATE' ? f.rate : undefined, rent: f.intMode === 'RENT' ? f.rent ?? 0 : undefined, principal: f.principal } })
    .then(() => { toast.success('Đã lập lịch trả lãi, gốc'); onDone(); }, (e: Error) => toast.error(e.message));
  return (
    <DialogContent title="Lập lịch trả lãi & gốc" footer={<Button variant="primary" disabled={!id || !f.effOn} onClick={save}>Lập lịch</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Hợp đồng vay" htmlFor="lc"><Select id="lc" value={id} placeholder="— chọn hợp đồng —" options={(data ?? []).map((c) => ({ value: c.id, label: `${c.number} · ${c.unit} · ${c.customer}` }))} onChange={pick} /></Field>
        <Field label="Ngày hiệu lực" htmlFor="le"><DatePicker id="le" value={f.effOn} onChange={(v) => set({ effOn: v })} /></Field>
        <Field label="Số tháng vay" htmlFor="lt"><Input id="lt" type="number" min={1} value={f.termMonths} onChange={(e) => set({ termMonths: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} /></Field>
        <Field label="Ngày đáo hạn" htmlFor="lx"><DatePicker id="lx" value={f.expOn} clearable onChange={(v) => set({ expOn: v })} /></Field>
        <Field label="Kỳ trả lãi" htmlFor="lp"><Select id="lp" value={String(f.intPeriod)} options={[{ value: '1', label: 'Hàng tháng' }, { value: '3', label: 'Hàng quý' }, { value: '6', label: '6 tháng' }, { value: '12', label: 'Hàng năm' }, { value: '0', label: 'Khi đáo hạn' }]} onChange={(v) => set({ intPeriod: Number(v) })} /></Field>
        <Field label="Cách tính lãi" htmlFor="lm"><Select id="lm" value={f.intMode} options={[{ value: 'RENT', label: 'Tiền thuê 1 tháng / tháng' }, { value: 'RATE', label: 'Lãi suất' }]} onChange={(v) => set({ intMode: v })} /></Field>
        {f.intMode === 'RENT'
          ? <Field label="Tiền thuê 1 tháng (đồng)" htmlFor="lr"><MoneyInput id="lr" value={f.rent} onChange={(v) => set({ rent: v })} /></Field>
          : <Field label="Lãi suất (%/năm)" htmlFor="lr"><Input id="lr" type="number" min={0} step="0.01" value={f.rate} onChange={(e) => set({ rate: Number(e.target.value) || 0 })} /></Field>}
        <Field label="Phương thức trả gốc" htmlFor="lg"><Select id="lg" value={f.principal} options={[{ value: 'AT_MATURITY', label: 'Trả gốc khi đáo hạn' }, { value: 'PER_PERIOD', label: 'Trả gốc theo kỳ' }, { value: 'NONE', label: 'Không trả gốc' }]} onChange={(v) => set({ principal: v })} /></Field>
      </div>
    </DialogContent>
  );
}

function PayForm({ line, onDone }: { line: Line; onDone: () => void }) {
  const [paidOn, setPaidOn] = useState(line.paidOn ?? '');
  const [paid, setPaid] = useState<number | null>(line.paidAmount);
  const [note, setNote] = useState(line.note);
  const save = () => api(`/api/sale/loan-schedule/${line.id}`, { method: 'PUT', body: { paidOn: paidOn || null, paidAmount: paid ?? 0, note } }).then(() => { toast.success('Đã ghi nhận'); onDone(); }, (e: Error) => toast.error(e.message));
  return (
    <DialogContent title={`${line.kind === 'PRINCIPAL' ? 'Trả gốc' : `Lãi kỳ ${line.seq}`} · ${line.contract}`} footer={<Button variant="primary" onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Ngày đã trả" htmlFor="pd"><DatePicker id="pd" value={paidOn} clearable onChange={setPaidOn} /></Field>
        <Field label="Số tiền đã trả (đồng)" htmlFor="pa"><MoneyInput id="pa" value={paid} onChange={setPaid} /></Field>
        <Field label="Ghi chú" htmlFor="pn"><Input id="pn" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
