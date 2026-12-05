'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, PageHeader, prompt, RecordSheet, RowAction, SearchSelect, Select, Sheet, Tabs, Textarea, toast, useList, type Column, type Option, type Page, type Tone } from '@home/ui';
import { Check, CheckCheck, Pencil, Plus, Send, Trash2, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { ProcessButtons } from '@/components/process-button';
import { SaleRecordSheet } from '@/components/sale-record';
import { dong } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

type Kind = 'REFUND' | 'OFFSET' | 'TRANSFER';
type State = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'DONE';
type Ref = { id: string; code: string; unit: string; customer: string } | null;
interface Row {
  id: string; code: string; kind: Kind; kindLabel: string; contractId: string; toContractId: string | null; amount: string; reason: string; status: State; doneVoucher: string; doneOn: string | null;
  paymentId: string | null; contract: Ref; toContract: Ref; canDecide: boolean;
}
const KIND: Record<Kind, string> = { REFUND: 'Hoàn tiền', OFFSET: 'Đối trừ công nợ', TRANSFER: 'Chuyển giữa các khoản phải thu' };
const STATE: Record<State, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'info' }, REJECTED: { label: 'Từ chối', tone: 'danger' }, DONE: { label: 'Kế toán đã thực hiện', tone: 'success' },
};
const fail = (e: Error) => toast.error(e.message);
const contractOptions = async (q: string): Promise<Option[]> =>
  (await api<Page<{ id: string; code: string; contractNo: string | null; unit: { code: string }; customer: { name: string } }>>(`/api/sale/contracts?size=20&q=${encodeURIComponent(q)}`)).items.map((c) => ({ value: c.id, label: `${c.contractNo ?? c.code} · ${c.customer.name}`, hint: c.unit.code }));

/** Their «Đề xuất hoàn tiền – đối trừ» (module 06): proposed with papers, approved by the head of sales or the director, carried out by accounting. */
export function RefundsScreen({ canEdit }: { canEdit: boolean }) {
  const [tab, setTab] = useState<State | 'all'>('all');
  const list = useList<Row, Page<Row> & { counts: Record<State, number>; canDone: boolean }>('/api/sale/refunds', { id: 'createdAt', dir: 'desc' }, { status: tab === 'all' ? undefined : tab });
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [shown, setShown] = useState<string | null>(useSearchParams().get('id'));
  const [doing, setDoing] = useState<Row | null>(null);
  const run = (id: string, path: string, ok: string, body?: unknown) => api(`/api/sale/refunds/${id}/${path}`, { method: 'POST', body }).then(() => { toast.success(ok); list.reload(); }, fail);
  const reject = async (r: Row) => { const note = await prompt('Lý do từ chối', { confirmLabel: 'Từ chối' }); if (note) await run(r.id, 'decide', 'Đã từ chối đề xuất', { decision: 'REJECT', note }); };
  const open = (s: State) => s === 'DRAFT' || s === 'REJECTED';
  const actions = (r: Row) => (
    <>
      {canEdit && open(r.status) && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => run(r.id, 'submit', 'Đã trình duyệt')} />}
      {r.canDecide && <RowAction label="Duyệt" icon={<Check />} onClick={() => run(r.id, 'decide', 'Đã duyệt', { decision: 'APPROVE' })} />}
      {r.canDecide && <RowAction label="Từ chối" icon={<X />} danger onClick={() => reject(r)} />}
      {list.data?.canDone && r.status === 'APPROVED' && <RowAction label="Kế toán xác nhận thực hiện" icon={<CheckCheck />} onClick={() => setDoing(r)} />}
      {canEdit && open(r.status) && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(r)} />}
      {canEdit && open(r.status) && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => api(`/api/sale/refunds/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); list.reload(); }, fail)} />}
    </>
  );
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã đề xuất', kind: 'code', sortable: true, value: (r) => r.code },
    { id: 'kind', header: 'Loại', value: (r) => r.kindLabel },
    { id: 'contract', header: 'Hợp đồng', value: (r) => (r.contract ? `${r.contract.code} · ${r.contract.unit}` : null) },
    { id: 'customer', header: 'Khách hàng', value: (r) => r.contract?.customer ?? null },
    { id: 'to', header: 'Chuyển sang hợp đồng', optional: true, value: (r) => (r.toContract ? `${r.toContract.code} · ${r.toContract.unit}` : null) },
    { id: 'amount', header: 'Số tiền', kind: 'money', sortable: true, value: (r) => Number(r.amount) },
    { id: 'reason', header: 'Lý do', value: (r) => r.reason },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={STATE[r.status].tone}>{STATE[r.status].label}</Badge> },
    { id: 'voucher', header: 'Số chứng từ kế toán', value: (r) => (r.doneVoucher ? `${r.doneVoucher} · ${vnDate(r.doneOn)}` : null) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>{actions(r)}</span> },
  ];
  const counts = list.data?.counts;
  const row = list.rows?.find((r) => r.id === shown);
  return (
    <>
      <PageHeader title="Đề xuất hoàn tiền – đối trừ" description={list.data ? `${list.data.total} đề xuất` : undefined} actions={<><ProcessButtons title="Đề xuất hoàn tiền – đối trừ" steps={['Lập đề xuất trên hợp đồng: loại, số tiền (hoàn tiền không vượt số đã thu), lý do', 'Đính kèm chứng từ', 'Trình Trưởng phòng Kinh doanh / Giám đốc Khối duyệt', 'Kế toán xác nhận thực hiện: số chứng từ, ngày, phiếu chi hoàn tiền']} />{canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Lập đề xuất</Button>}</>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'all' as const, label: 'Tất cả', count: counts ? Object.values(counts).reduce((t, c) => t + c, 0) : undefined },
        ...(Object.keys(STATE) as State[]).map((k) => ({ value: k, label: STATE[k].label, count: counts?.[k] })),
      ]} />
      <DataTable columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange} onRowClick={(r) => setShown(r.id)}
        search={{ ...list.search, placeholder: 'Tìm mã đề xuất, lý do, chứng từ…' }} emptyText="Chưa có đề xuất hoàn tiền – đối trừ nào" />
      {row && (
        <SaleRecordSheet open onClose={() => setShown(null)} title={`${row.kindLabel} ${row.code}`} description={STATE[row.status].label} entity="refund" id={row.id} ownerType="salerefund" canAttach={canEdit && open(row.status)} actions={<div className="flex flex-wrap gap-1">{actions(row)}</div>}>
          <div>
            {([['Loại', row.kindLabel], ['Hợp đồng', row.contract ? `${row.contract.code} · ${row.contract.unit} · ${row.contract.customer}` : ''], ['Chuyển sang hợp đồng', row.toContract ? `${row.toContract.code} · ${row.toContract.unit}` : ''],
              ['Số tiền', dong(row.amount)], ['Lý do', row.reason], ['Số chứng từ kế toán', row.doneVoucher], ['Ngày thực hiện', vnDate(row.doneOn)]] as [string, string][]).map(([l, v]) => (
              <div key={l} className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{l}</span><span className="text-right">{v || '—'}</span></div>
            ))}
          </div>
        </SaleRecordSheet>
      )}
      <Sheet open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <RefundForm refund={editing === 'new' ? null : editing} onDone={() => { setEditing(null); list.reload(); }} />}</Sheet>
      <Dialog open={!!doing} onOpenChange={(v) => !v && setDoing(null)}>{doing && <DoneForm refund={doing} onDone={() => { setDoing(null); list.reload(); }} />}</Dialog>
    </>
  );
}

function RefundForm({ refund, onDone }: { refund: Row | null; onDone: () => void }) {
  const [kind, setKind] = useState<Kind>(refund?.kind ?? 'REFUND');
  const [contractId, setContract] = useState<string | null>(refund?.contractId ?? null);
  const [toContractId, setTo] = useState<string | null>(refund?.toContractId ?? null);
  const [amount, setAmount] = useState<number | null>(refund ? Number(refund.amount) : null);
  const [reason, setReason] = useState(refund?.reason ?? '');
  const save = () => api(refund ? `/api/sale/refunds/${refund.id}` : '/api/sale/refunds', { method: refund ? 'PUT' : 'POST', body: { kind, contractId, toContractId: kind === 'REFUND' ? null : toContractId, amount, reason } });
  return (
    <RecordSheet title={refund ? `Sửa ${refund.code}` : 'Lập đề xuất hoàn tiền – đối trừ'} canSave={!!contractId && !!amount && reason.trim().length >= 3 && (kind !== 'TRANSFER' || !!toContractId)} onSave={save} saved="Đã lưu đề xuất. Đính kèm chứng từ rồi trình duyệt." onDone={onDone}>
      <Field label="Loại" htmlFor="rk"><Select id="rk" value={kind} options={Object.entries(KIND).map(([value, label]) => ({ value, label }))} onChange={(v) => setKind(v as Kind)} /></Field>
      <Field label="Hợp đồng" htmlFor="rc"><SearchSelect id="rc" value={contractId} load={contractOptions} onChange={setContract} placeholder="Tìm số hợp đồng, mã căn, khách hàng" /></Field>
      {kind !== 'REFUND' && <Field label="Chuyển sang hợp đồng" htmlFor="rt"><SearchSelect id="rt" value={toContractId} load={contractOptions} onChange={setTo} placeholder="Tìm số hợp đồng, mã căn, khách hàng" /></Field>}
      <Field label="Số tiền (đồng)" htmlFor="ra"><MoneyInput id="ra" value={amount} onChange={setAmount} /></Field>
      <Field label="Lý do" htmlFor="rr"><Textarea id="rr" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </RecordSheet>
  );
}

function DoneForm({ refund, onDone }: { refund: Row; onDone: () => void }) {
  const [doneVoucher, setVoucher] = useState('');
  const [doneOn, setOn] = useState(new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10));
  const [paymentId, setPayment] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A refund is paid by a refund payment voucher of the same contract, never above the approved amount.
  const payments = async (q: string): Promise<Option[]> =>
    (await api<{ rows: { id: string; type: string; code: string; amount: number; contractId?: string | null; kind: string; cancelled: boolean; on: string }[] }>('/api/sale/vouchers?from=2000-01-01')).rows
      .filter((v) => v.type === 'OUT' && !v.cancelled && v.contractId === refund.contractId && ['REFUND', 'LIQUIDATION_REFUND'].includes(v.kind) && v.code.toLowerCase().includes(q.toLowerCase()))
      .map((v) => ({ value: v.id, label: `${v.code} · ${v.amount.toLocaleString('vi-VN')} đ`, hint: vnDate(v.on) }));
  const save = () => {
    setBusy(true);
    api(`/api/sale/refunds/${refund.id}/done`, { method: 'POST', body: { doneVoucher, doneOn, paymentId } }).then(() => { toast.success('Đã ghi nhận kế toán thực hiện'); onDone(); }, fail).finally(() => setBusy(false));
  };
  return (
    <DialogContent title={`Kế toán xác nhận thực hiện ${refund.code}`} description={`${refund.kindLabel} · ${dong(refund.amount)}`} footer={<Button variant="primary" disabled={busy || !doneVoucher.trim() || !doneOn || (refund.kind === 'REFUND' && !paymentId)} onClick={save}>Xác nhận</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số chứng từ kế toán" htmlFor="dv"><Input id="dv" value={doneVoucher} onChange={(e) => setVoucher(e.target.value)} /></Field>
        <Field label="Ngày thực hiện" htmlFor="do"><DatePicker id="do" value={doneOn} onChange={setOn} /></Field>
        {refund.kind === 'REFUND' && <Field label="Phiếu chi hoàn tiền" htmlFor="dp"><SearchSelect id="dp" value={paymentId} load={payments} onChange={setPayment} placeholder="Tìm phiếu chi của hợp đồng" /></Field>}
      </div>
    </DialogContent>
  );
}
