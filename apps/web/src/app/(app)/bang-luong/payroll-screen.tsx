'use client';

import { api, Badge, Button, Checkbox, confirm, prompt, DataTable, Dialog, DialogContent, downloadXlsx, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, SearchSelect, Select, Skeleton, StatCard, toast, useData, type Column, type Option } from '@home/ui';
import { Banknote, Calculator, Check, X, ChevronLeft, ChevronRight, FileDown, Landmark, Plus, Send, Trash2, Undo2, Users, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { SlipLines } from '@/components/slip-lines';
import { byEntity, entityOptions, PERIOD_STATUS, shiftMonth, thisMonth, vnMonth, type PayLine } from '@/lib/payroll';

interface Slip { userId: string; name: string; code: string; position: string; entity: string | null; gross: number; net: number; employer: number; bankAccount: string; bankName: string; taxCode: string; lines: PayLine[] }
interface Adjustment { id: string; userId: string; name: string; label: string; amount: number; taxable: boolean }
interface Data {
  period: { month: string; status: string; standardDays: number; approvalId: string | null; waiting: { label: string; canDecide: boolean } | null } | null;
  canRun: boolean; canPay: boolean; unconfirmed: number; entities: { code: string; name: string }[]; noProfile: { userId: string; name: string }[]; slips: Slip[]; adjustments: Adjustment[];
}

const sum = (xs: PayLine[], key: string) => xs.filter((l) => l.key === key).reduce((s, l) => s + l.amount, 0);

/** OP-02 / QT-NS-02 steps 2–4: the 3P payroll, its check and approval, payment and the files for the bank and MISA. */
export function PayrollScreen() {
  const params = useSearchParams();
  const [month, setMonth] = useState(params.get('month') ?? shiftMonth(thisMonth(), -1));
  const { data, reload } = useData<Data>(`/api/payroll/${month}`);
  const [slip, setSlip] = useState<Slip | null>(null);
  const [adding, setAdding] = useState(false);
  const [entity, setEntity] = useState('');

  async function run(path: string, ok: string, ask?: string) {
    if (ask && !(await confirm(ask))) return;
    try {
      await api(path, { method: 'POST', body: {} });
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function removeAdjustment(a: Adjustment) {
    if (!(await confirm(`Bỏ khoản «${a.label}» của ${a.name}?`))) return;
    try { await api(`/api/payroll/${month}/adjustments/${a.id}`, { method: 'DELETE' }); toast.success('Đã bỏ'); reload(); } catch (e) { toast.error((e as Error).message); }
  }

  async function decide(approve: boolean) {
    const id = data?.period?.approvalId;
    if (!id) return;
    const note = approve ? '' : await prompt('Lý do trả lại bảng lương');
    if (!approve && !note) return;
    try {
      await api(`/api/approvals/${id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: approve ? {} : { note } });
      toast.success(approve ? 'Đã duyệt bảng lương' : 'Đã trả lại bảng lương');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  const status = data?.period?.status;
  const waiting = data?.period?.waiting;
  // The bank file pays real money: only an approved payroll goes out.
  const paidOut = status === 'APPROVED' || status === 'PAID';
  const editable = data?.canRun && (status === 'CONFIRMING' || status === 'CALCULATED');
  const cols: Column<Slip>[] = [
    { id: 'code', header: 'Mã NV', kind: 'code', value: (s) => s.code },
    { id: 'name', header: 'Họ tên', value: (s) => s.name },
    { id: 'position', header: 'Vị trí', value: (s) => s.position },
    { id: 'entity', header: 'Pháp nhân', kind: 'code', value: (s) => s.entity ?? '', optional: true },
    { id: 'p1', header: 'Lương vị trí (P1)', kind: 'money', value: (s) => sum(s.lines, 'p1') },
    { id: 'p2', header: 'Phụ cấp (P2)', kind: 'money', value: (s) => sum(s.lines, 'p2') },
    { id: 'p3', header: 'Thưởng hiệu quả (P3)', kind: 'money', value: (s) => sum(s.lines, 'p3') || null },
    { id: 'gross', header: 'Tổng thu nhập', kind: 'money', value: (s) => s.gross },
    { id: 'ins', header: 'Bảo hiểm', kind: 'money', value: (s) => Math.abs(sum(s.lines, 'social') + sum(s.lines, 'health') + sum(s.lines, 'unemployment')) },
    { id: 'pit', header: 'Thuế TNCN', kind: 'money', value: (s) => Math.abs(sum(s.lines, 'pit')) },
    { id: 'net', header: 'Thực lĩnh', kind: 'money', value: (s) => s.net },
  ];
  const adjCols: Column<Adjustment>[] = [
    { id: 'name', header: 'Người', value: (a) => a.name },
    { id: 'label', header: 'Khoản', value: (a) => a.label },
    { id: 'amount', header: 'Số tiền', kind: 'money', value: (a) => a.amount },
    { id: 'tax', header: 'Chịu thuế', value: (a) => (a.taxable ? 'Có' : 'Không') },
    { id: 'row', header: '', kind: 'actions', cell: (a) => editable && <RowAction label="Bỏ" icon={<Trash2 />} danger onClick={() => removeAdjustment(a)} /> },
  ];

  // The Khối pays every company's staff in one run; the sheet per company is this run filtered by «Pháp nhân ký HĐ».
  const slips = byEntity(data?.slips ?? [], entity);
  const tag = entity ? `-${entity}` : '';
  const total = (f: (s: Slip) => number) => slips.reduce((t, s) => t + f(s), 0);
  const exportBank = () => downloadXlsx(`Chi-luong-${month}${tag}`, ['Mã NV', 'Họ tên', 'Số tài khoản', 'Ngân hàng', 'Số tiền', 'Nội dung'], slips.map((s) => [s.code, s.name, s.bankAccount, s.bankName, s.net, `Luong thang ${month.slice(5)}/${month.slice(0, 4)}`]));
  const exportMisa = () => downloadXlsx(`Bang-luong-MISA-${month}${tag}`, ['Mã nhân viên', 'Tên nhân viên', 'Chức danh', 'Mã số thuế', 'Lương vị trí P1', 'Phụ cấp P2', 'Làm thêm giờ', 'Lương hiệu quả P3', 'Khoản khác', 'Tổng thu nhập', 'BHXH NLĐ', 'BHYT NLĐ', 'BHTN NLĐ', 'Thuế TNCN', 'Khấu trừ khác', 'Thực lĩnh', 'Bảo hiểm và KPCĐ công ty đóng'], slips.map((s) => [
    s.code, s.name, s.position, s.taxCode, sum(s.lines, 'p1'), sum(s.lines, 'p2'), sum(s.lines, 'ot'), sum(s.lines, 'p3'), sum(s.lines, 'extra'), s.gross,
    -sum(s.lines, 'social'), -sum(s.lines, 'health'), -sum(s.lines, 'unemployment'), -sum(s.lines, 'pit'), -sum(s.lines, 'deduct'), s.net, s.employer,
  ]));

  return (
    <>
      <PageHeader
        title="Bảng lương tháng"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Tháng trước"><ChevronLeft /></Button>
            <span className="font-semibold text-navy">{vnMonth(month)}</span>
            <Button size="sm" onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Tháng sau"><ChevronRight /></Button>
            {data?.period && <div className="w-56"><Select value={entity} options={entityOptions(data.entities, data.slips)} onChange={setEntity} /></div>}
            {status && <Badge tone={PERIOD_STATUS[status]!.tone}>{waiting ? `Chờ ${waiting.label} duyệt` : PERIOD_STATUS[status]!.label}</Badge>}
            {data?.period?.approvalId && <Link className="text-sm text-link" href={`/phe-duyet/${data.period.approvalId}`}>Hồ sơ duyệt</Link>}
            {waiting?.canDecide && <Button size="sm" onClick={() => decide(false)}><X />Trả lại</Button>}
            {waiting?.canDecide && <Button size="sm" variant="primary" onClick={() => decide(true)}><Check />Duyệt bảng lương</Button>}
            {editable && <Button size="sm" onClick={() => run(`/api/payroll/${month}/calculate`, 'Đã tính lương')}><Calculator />Tính lương</Button>}
            {data?.canRun && status === 'CALCULATED' && <Button size="sm" onClick={() => run(`/api/payroll/${month}/reopen`, 'Đã mở lại bảng công', 'Mở lại bảng công? Bảng lương đã tính sẽ bỏ.')}><Undo2 />Mở lại bảng công</Button>}
            {data?.canRun && status === 'CALCULATED' && <Button size="sm" variant="primary" onClick={() => run(`/api/payroll/${month}/submit`, 'Đã trình Kế toán trưởng kiểm tra', `Trình bảng lương ${vnMonth(month).toLowerCase()}?`)}><Send />Trình duyệt</Button>}
            {data?.canPay && status === 'APPROVED' && <Button size="sm" variant="primary" onClick={() => run(`/api/payroll/${month}/paid`, 'Đã ghi nhận chi lương', 'Ghi nhận đã chi lương?')}><Wallet />Đã chi lương</Button>}
            {slips.length > 0 && <Button size="sm" disabled={!paidOut} title={paidOut ? undefined : 'Bảng lương cần được duyệt trước khi lập file chi'} onClick={exportBank}><Landmark />File chi ngân hàng</Button>}
            {slips.length > 0 && <Button size="sm" onClick={exportMisa}><FileDown />Xuất MISA</Button>}
          </div>
        }
      />
      {!data ? <Skeleton className="h-64" /> : !data.period ? (
        <div className="rounded-lg border border-border bg-card p-8 text-center text-muted">{vnMonth(month)} chưa chốt công. <Link className="text-primary underline" href={`/bang-cong?month=${month}`}>Mở bảng công</Link></div>
      ) : (
        <>
          {data.unconfirmed > 0 && <p className="mb-3 text-sm text-warning">Còn {data.unconfirmed} người chưa được xác nhận công. <Link className="underline" href={`/bang-cong?month=${month}`}>Xem bảng công</Link></p>}
          {data.noProfile.length > 0 && <p className="mb-3 text-sm text-warning">Chưa có hồ sơ lương: {data.noProfile.map((p) => p.name).join(', ')}. <Link className="underline" href="/ho-so-luong">Lập hồ sơ lương</Link></p>}
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Số người" value={String(slips.length)} icon={Users} tone="info" />
            <StatCard label="Tổng thu nhập" value={formatMoney(total((s) => s.gross))} icon={Banknote} tone="info" />
            <StatCard label="Thực lĩnh" value={formatMoney(total((s) => s.net))} icon={Wallet} tone="success" />
            <StatCard label="Bảo hiểm, KPCĐ công ty đóng" value={formatMoney(total((s) => s.employer))} icon={Landmark} tone="neutral" />
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={slips} paging="local" rowKey={(s) => s.userId} onRowClick={setSlip} emptyText={status === 'CONFIRMING' ? 'Chưa tính lương' : 'Không có phiếu lương'} />
          <div className="mb-2 mt-6 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-navy">Thưởng, hoa hồng, khấu trừ trong tháng</h2>
            {editable && <Button size="sm" onClick={() => setAdding(true)}><Plus />Thêm khoản</Button>}
          </div>
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={adjCols} rows={data.adjustments} paging="local" rowKey={(a) => a.id} emptyText="Không có khoản nào" />
        </>
      )}
      <Dialog open={!!slip} onOpenChange={(v) => !v && setSlip(null)}>
        {slip && <DialogContent title={`Phiếu lương ${vnMonth(month).toLowerCase()}`} description={`${slip.name} · ${slip.position}`}><SlipLines lines={slip.lines} /></DialogContent>}
      </Dialog>
      <Dialog open={adding} onOpenChange={setAdding}>
        {adding && <AdjustmentForm month={month} onDone={() => { setAdding(false); reload(); }} />}
      </Dialog>
    </>
  );
}

const loadPeople = (q: string) => api<Option[]>(`/api/meetings/people?q=${encodeURIComponent(q)}`);

function AdjustmentForm({ month, onDone }: { month: string; onDone: () => void }) {
  const [person, setPerson] = useState({ id: '', label: '' });
  const [label, setLabel] = useState('');
  const [amount, setAmount] = useState<number | null>(null);
  const [deduct, setDeduct] = useState(false);
  const [taxable, setTaxable] = useState(true);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/payroll/${month}/adjustments`, { method: 'POST', body: { userId: person.id, label, amount: deduct ? -(amount ?? 0) : amount, taxable } });
      toast.success('Đã thêm khoản');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Thêm khoản trong tháng" footer={<Button variant="primary" disabled={busy || !person.id || label.trim().length < 2 || !amount} onClick={save}>Thêm</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Người" htmlFor="who"><SearchSelect id="who" value={person.id} label={person.label} load={loadPeople} onChange={(v, o) => setPerson({ id: v ?? '', label: o?.label ?? '' })} /></Field>
        <Field label="Khoản" htmlFor="label"><Input id="label" placeholder="Thưởng mốc dự án, hoa hồng, lương tháng 13, trừ tạm ứng…" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
        <Field label="Số tiền" htmlFor="amount"><MoneyInput id="amount" value={amount} onChange={setAmount} /></Field>
        <Checkbox checked={deduct} onChange={setDeduct}>Là khoản khấu trừ</Checkbox>
        {!deduct && <Checkbox checked={taxable} onChange={setTaxable}>Chịu thuế thu nhập cá nhân</Checkbox>}
      </div>
    </DialogContent>
  );
}
