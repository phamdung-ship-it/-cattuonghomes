'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, SearchSelect, Select, Sheet, SheetContent, Tabs, Textarea, toast, useData, type Column } from '@home/ui';
import { Calculator, CheckCircle2, Eye, Plus, Scale, Send, Wallet, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ProcessButtons } from '@/components/process-button';
import { recentMonths } from '@/lib/sale';
import { vnDate } from '@/lib/schedule';

interface Entry {
  id: string; code: string; kind: string; period: string; agent: { id: string; code: string; name: string } | null; agentId: string; contractId: string | null; contract: string | null; policyId: string | null; policy: string | null;
  dealRef: string; base: number; amount: number; tax: number; net: number; payable: number; paid: number; netPayable: number; condContract: boolean; condPay: boolean; status: string;
  paidOn: string | null; voucher: string; confirmedOn: string | null; payLog: { on: string; amount: number; voucher: string }[]; note: string;
}
interface List { items: Entry[]; canEdit: boolean; canApprove: boolean; canPay: boolean }
interface Recon { agent: { id: string; code: string; name: string }; count: number; amount: number; tax: number; net: number; due: number; paid: number; advance: number; clawback: number; owed: number }

const KIND: Record<string, string> = { AUTO: 'Tự tính theo giao dịch', MANUAL: 'Khai tay — giao dịch ngoài app', BONUS: 'Thưởng', ADJUST: 'Điều chỉnh (+/−)', ADVANCE: 'Tạm ứng', CLAWBACK: 'Thu hồi' };
const STATUS: Record<string, { label: string; tone: 'neutral' | 'info' | 'warning' | 'success' | 'danger' }> = {
  EXPECTED: { label: 'Dự kiến', tone: 'neutral' }, READY: { label: 'Đủ điều kiện', tone: 'info' }, IN_APPROVAL: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' },
  REJECTED: { label: 'Từ chối', tone: 'danger' }, PAID: { label: 'Đã chi', tone: 'success' }, CLAWBACK: { label: 'Cần thu hồi', tone: 'danger' }, CANCELLED: { label: 'Hủy', tone: 'neutral' },
};
const money = (v: number) => formatMoney(v);
type Opt = { value: string; label: string };
// Select has no disabled state: a locked field shows the chosen label instead.
const Pick = ({ id, value, options, disabled, placeholder, onChange }: { id: string; value: string; options: Opt[]; disabled?: boolean; placeholder?: string; onChange: (v: string) => void }) =>
  disabled ? <Input id={id} disabled value={options.find((o) => o.value === value)?.label ?? ''} /> : <Select id={id} value={value || undefined} options={options} placeholder={placeholder} onChange={onChange} />;

/** «Đối soát hoa hồng» of the Khối's app: commission lines per deal, then each partner's balance. */
export function CommissionEntriesScreen() {
  const [tab, setTab] = useState<'lines' | 'recon'>('lines');
  const [period, setPeriod] = useState('');
  const [status, setStatus] = useState('');
  const q = new URLSearchParams({ ...(period && { period }), ...(status && { status }) }).toString();
  const list = useData<List>(`/api/sale/commission-entries?${q}`);
  const recon = useData<Recon[]>(tab === 'recon' ? `/api/sale/commission-entries/recon${period ? `?from=${period}&to=${period}` : ''}` : null);
  const [open, setOpen] = useState<Entry | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const calc = async () => {
    setBusy(true);
    try { const r = await api<{ touched: number }>('/api/sale/commission-entries/calc', { method: 'POST' }); toast.success(`Đã tính hoa hồng cho ${r.touched} giao dịch có đại lý`); list.reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const columns: Column<Entry>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (r) => r.code },
    { id: 'period', header: 'Kỳ đối soát', sortable: true, value: (r) => `${r.period.slice(5)}/${r.period.slice(0, 4)}` },
    { id: 'agent', header: 'Đại lý / CTV', value: (r) => (r.agent ? `${r.agent.code} · ${r.agent.name}` : null) },
    { id: 'kind', header: 'Loại', value: (r) => KIND[r.kind] ?? r.kind },
    { id: 'contract', header: 'Hợp đồng / căn', value: (r) => r.contract ?? r.dealRef },
    { id: 'amount', header: 'Hoa hồng (trước thuế)', kind: 'money', value: (r) => r.amount },
    { id: 'tax', header: 'Thuế TNCN khấu trừ', kind: 'money', value: (r) => r.tax },
    { id: 'net', header: 'Thực nhận', kind: 'money', value: (r) => r.net },
    { id: 'paid', header: 'Đã chi (thực nhận)', kind: 'money', value: (r) => r.paid },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={STATUS[r.status]?.tone}>{STATUS[r.status]?.label ?? r.status}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label={list.data?.canEdit ? 'Mở dòng hoa hồng' : 'Xem'} icon={<Eye />} onClick={() => setOpen(r)} /></span> },
  ];
  const reconCols: Column<Recon>[] = [
    { id: 'agent', header: 'Đại lý / CTV', value: (r) => `${r.agent.code} · ${r.agent.name}` },
    { id: 'count', header: 'Số dòng', kind: 'number', value: (r) => r.count },
    { id: 'amount', header: 'Hoa hồng (trước thuế)', kind: 'money', value: (r) => r.amount },
    { id: 'tax', header: 'Thuế TNCN khấu trừ', kind: 'money', value: (r) => r.tax },
    { id: 'due', header: 'Được chi đến nay (thực nhận)', kind: 'money', value: (r) => r.due },
    { id: 'paid', header: 'Đã chi', kind: 'money', value: (r) => r.paid },
    { id: 'advance', header: 'Tạm ứng đã chi', kind: 'money', value: (r) => r.advance },
    { id: 'clawback', header: 'Thu hồi chưa thu', kind: 'money', value: (r) => r.clawback },
    { id: 'owed', header: 'Còn phải chi', kind: 'money', value: (r) => r.owed },
  ];
  return (
    <>
      <PageHeader title="Đối soát hoa hồng" actions={<>
        <ProcessButtons title="Đối soát hoa hồng" steps={['Giao dịch có đại lý: bấm «Tính hoa hồng» — app tự tính theo chính sách', 'Thưởng, điều chỉnh, tạm ứng, thu hồi, giao dịch ngoài app: khai tay', 'Trình duyệt, Trưởng phòng duyệt', 'Kế toán xác nhận đã chi (một hoặc nhiều lần)', 'Đối tác ký xác nhận đối soát']} />
        <Link href="/dai-ly?tab=commissions" className="text-sm text-primary underline">Bảng hoa hồng tháng của Khối</Link>
      </>} />
      <Tabs className="mb-3" tabs={[{ value: 'lines', label: 'Dòng hoa hồng' }, { value: 'recon', label: 'Đối soát theo đối tác' }]} value={tab} onChange={setTab} />
      {tab === 'lines' ? (
        <DataTable
          columns={columns} rows={list.data?.items} rowKey={(r) => r.id} loading={!list.data} paging="local" wide onRowClick={setOpen}
          filters={[
            { id: 'period', label: 'Kỳ đối soát', options: recentMonths(), value: period ? [period] : [], onChange: (v: string[]) => setPeriod(v[0] ?? '') },
            { id: 'status', label: 'Trạng thái', options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })), value: status ? [status] : [], onChange: (v: string[]) => setStatus(v[0] ?? '') },
          ]}
          actions={list.data?.canEdit && <div className="flex gap-2"><Button size="sm" loading={busy} onClick={calc}><Calculator />Tính hoa hồng</Button><Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Tạo dòng hoa hồng</Button></div>}
          emptyText="Chưa có dòng hoa hồng. Bấm «Tính hoa hồng» để lập từ các giao dịch có đại lý."
        />
      ) : (
        <DataTable columns={reconCols} rows={recon.data} rowKey={(r) => r.agent.id} loading={!recon.data} paging="local" wide emptyText="Chưa có dòng hoa hồng nào để đối soát" />
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <EntryPanel entry={open === 'new' ? null : open} perms={list.data!} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

const loadAgents = (q: string) => api<{ value: string; label: string }[]>(`/api/sale/commission-entries/agents?q=${encodeURIComponent(q)}`);
const loadContracts = (q: string) => api<{ value: string; label: string }[]>(`/api/sale/commission-entries/contracts?q=${encodeURIComponent(q)}`);

function EntryPanel({ entry, perms, onDone }: { entry: Entry | null; perms: List; onDone: () => void }) {
  const schemes = useData<{ items: { id: string; code: string; name: string }[] }>('/api/sale/commission-schemes');
  const auto = entry?.kind === 'AUTO';
  const locked = !!entry && ['IN_APPROVAL', 'APPROVED', 'PAID'].includes(entry.status);
  const [f, setF] = useState({
    kind: entry?.kind ?? 'MANUAL', period: entry?.period ?? recentMonths()[0]!.value, agentId: entry?.agentId ?? null as string | null, agentName: entry?.agent ? `${entry.agent.code} · ${entry.agent.name}` : '',
    contractId: entry?.contractId ?? null as string | null, contractName: entry?.contract ?? '', policyId: entry?.policyId ?? '', dealRef: entry?.dealRef ?? '',
    base: entry?.base ?? null as number | null, amount: entry?.amount ?? null as number | null, note: entry?.note ?? '',
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const run = async (path: string, message: string, method = 'POST', body?: unknown) => {
    setBusy(true);
    try { await api(path, { method, body }); toast.success(message); onDone(); } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  const save = () => run(entry ? `/api/sale/commission-entries/${entry.id}` : '/api/sale/commission-entries', 'Đã lưu dòng hoa hồng', entry ? 'PATCH' : 'POST', { kind: f.kind, period: f.period, agentId: f.agentId, contractId: f.contractId, policyId: f.policyId || null, dealRef: f.dealRef, base: f.base, amount: f.amount, note: f.note });
  const readOnly = !perms.canEdit || locked;
  const manual = f.kind !== 'AUTO';
  const base = `/api/sale/commission-entries/${entry?.id}`;
  return (
    <SheetContent
      title={entry ? `${entry.code} · ${KIND[entry.kind] ?? entry.kind}` : 'Tạo dòng hoa hồng'} size="lg"
      footer={<>
        {entry && perms.canEdit && ['READY', 'REJECTED'].includes(entry.status) && <Button variant="primary" loading={busy} onClick={() => run(`${base}/submit`, 'Đã trình duyệt')}><Send />Trình duyệt</Button>}
        {entry && perms.canApprove && entry.status === 'IN_APPROVAL' && <><Button variant="primary" loading={busy} onClick={() => run(`${base}/approve`, 'Đã duyệt')}><CheckCircle2 />Duyệt</Button><Button variant="danger" loading={busy} onClick={() => run(`${base}/reject`, 'Đã từ chối')}><XCircle />Từ chối</Button></>}
        {entry && perms.canPay && entry.status === 'APPROVED' && entry.netPayable > entry.paid && <Button variant="primary" onClick={() => setPaying(true)}><Wallet />Kế toán xác nhận đã chi</Button>}
        {entry && (perms.canApprove || perms.canPay) && ['APPROVED', 'PAID'].includes(entry.status) && <Button onClick={() => setConfirming(true)}>Đối tác đã ký xác nhận đối soát</Button>}
        {entry && <Link href={`/dai-ly?tab=commissions`} className="inline-flex items-center gap-1 text-sm text-primary"><Scale className="size-4" />Đối soát theo đối tác</Link>}
        {!readOnly && <Button variant="primary" loading={busy} disabled={!f.agentId || (manual && !f.amount && !(f.base && f.policyId))} onClick={save}>Lưu</Button>}
      </>}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại" htmlFor="hk"><Pick id="hk" value={f.kind} disabled={readOnly || auto} options={Object.entries(KIND).filter(([k]) => k !== 'AUTO' || auto).map(([value, label]) => ({ value, label }))} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Kỳ đối soát" htmlFor="hp"><Pick id="hp" value={f.period} disabled={readOnly} options={recentMonths()} onChange={(v) => set({ period: v })} /></Field>
        <Field label="Đại lý / CTV" htmlFor="ha"><SearchSelect id="ha" value={f.agentId} label={f.agentName} load={loadAgents} disabled={readOnly || auto} placeholder="Gõ tên hoặc mã đối tác" onChange={(v, o) => set({ agentId: v, agentName: o?.label ?? '' })} /></Field>
        <Field label="Hợp đồng / căn" htmlFor="hc"><SearchSelect id="hc" value={f.contractId} label={f.contractName} load={loadContracts} disabled={readOnly || auto} clearable placeholder="Gõ số hợp đồng hoặc mã căn" onChange={(v, o) => set({ contractId: v, contractName: o?.label ?? '' })} /></Field>
        {manual && <div className="sm:col-span-2"><Field label="Giao dịch ghi tay" htmlFor="hd"><Input id="hd" value={f.dealRef} disabled={readOnly} placeholder="Mã căn, khách, nội dung khi không có hợp đồng trên app" onChange={(e) => set({ dealRef: e.target.value })} /></Field></div>}
        <Field label="Chính sách áp dụng" htmlFor="hs"><Pick id="hs" value={f.policyId} disabled={readOnly || auto} placeholder="Không dùng chính sách" options={(schemes.data?.items ?? []).map((s) => ({ value: s.id, label: s.name, hint: s.code }))} onChange={(v) => set({ policyId: v })} /></Field>
        <Field label="Giá trị làm căn cứ" htmlFor="hb"><MoneyInput id="hb" value={f.base} disabled={readOnly || auto} onChange={(v) => set({ base: v })} /></Field>
        <Field label="Hoa hồng (trước thuế)" htmlFor="hm"><MoneyInput id="hm" value={f.amount} disabled={readOnly || auto} allowNegative onChange={(v) => set({ amount: v })} /></Field>
        {entry && <>
          <Field label="Thuế TNCN khấu trừ" htmlFor="ht"><Input id="ht" disabled value={money(entry.tax)} /></Field>
          <Field label="Thực nhận" htmlFor="hn"><Input id="hn" disabled value={money(entry.net)} /></Field>
          <Field label="Được chi đến nay (trước thuế)" htmlFor="hy"><Input id="hy" disabled value={money(entry.payable)} /></Field>
          <Field label="Đã chi (thực nhận)" htmlFor="hi"><Input id="hi" disabled value={money(entry.paid)} /></Field>
          <Field label="ĐK: đã ký HĐ" htmlFor="h1"><Input id="h1" disabled value={entry.condContract ? 'Đã đạt' : 'Chưa'} /></Field>
          <Field label="ĐK: đã thu đủ tỷ lệ" htmlFor="h2"><Input id="h2" disabled value={entry.condPay ? 'Đã đạt' : 'Chưa'} /></Field>
          <Field label="Ngày chi gần nhất" htmlFor="h3"><Input id="h3" disabled value={entry.paidOn ? vnDate(entry.paidOn) : ''} /></Field>
          <Field label="Chứng từ chi" htmlFor="h4"><Input id="h4" disabled value={entry.voucher} /></Field>
          <Field label="Đối tác xác nhận đối soát" htmlFor="h5"><Input id="h5" disabled value={entry.confirmedOn ? vnDate(entry.confirmedOn) : ''} /></Field>
          <Field label="Trạng thái" htmlFor="h6"><div><Badge tone={STATUS[entry.status]?.tone}>{STATUS[entry.status]?.label ?? entry.status}</Badge></div></Field>
        </>}
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="hg"><Textarea id="hg" rows={2} value={f.note} disabled={!perms.canEdit} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
      {entry && entry.payLog.length > 0 && (
        <div className="mt-4"><h3 className="mb-2 text-sm font-semibold text-navy">Các lần chi</h3>
          <ul className="text-sm">{entry.payLog.map((p, i) => <li key={i}>{vnDate(p.on)} · {money(p.amount)} · {p.voucher}</li>)}</ul></div>
      )}
      <Dialog open={paying} onOpenChange={setPaying}>{entry && <PayForm entry={entry} onDone={onDone} />}</Dialog>
      <Dialog open={confirming} onOpenChange={setConfirming}>{entry && <ConfirmForm entry={entry} onDone={onDone} />}</Dialog>
    </SheetContent>
  );
}

function PayForm({ entry, onDone }: { entry: Entry; onDone: () => void }) {
  const can = entry.netPayable - entry.paid;
  const [paidOn, setPaidOn] = useState(new Date().toISOString().slice(0, 10));
  const [amount, setAmount] = useState<number | null>(can);
  const [voucher, setVoucher] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/commission-entries/${entry.id}/paid`, { method: 'POST', body: { paidOn, amount: amount ?? undefined, voucher } }); toast.success('Đã ghi chi hoa hồng'); onDone(); } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  return (
    <DialogContent title="Kế toán xác nhận đã chi" footer={<Button variant="primary" loading={busy} disabled={!voucher.trim() || !paidOn || !amount} onClick={save}>Ghi đã chi</Button>}>
      <div className="grid gap-3">
        <Field label="Ngày chi" htmlFor="pd"><DatePicker id="pd" value={paidOn} onChange={setPaidOn} /></Field>
        <Field label="Số tiền chi lần này (thực nhận)" htmlFor="pa"><MoneyInput id="pa" value={amount} onChange={setAmount} /></Field>
        <p className="text-xs text-muted">Còn được chi {money(can)} theo điều kiện hiện tại.</p>
        <Field label="Số chứng từ chi" htmlFor="pv"><Input id="pv" value={voucher} onChange={(e) => setVoucher(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function ConfirmForm({ entry, onDone }: { entry: Entry; onDone: () => void }) {
  const [on, setOn] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/commission-entries/${entry.id}/confirm`, { method: 'POST', body: { confirmedOn: on } }); toast.success('Đã ghi xác nhận đối soát'); onDone(); } catch (e) { toast.error((e as Error).message); setBusy(false); }
  };
  return (
    <DialogContent title="Đối tác đã ký xác nhận đối soát" footer={<Button variant="primary" loading={busy} disabled={!on} onClick={save}>Lưu</Button>}>
      <Field label="Ngày ký xác nhận" htmlFor="cd"><DatePicker id="cd" value={on} onChange={setOn} /></Field>
    </DialogContent>
  );
}
