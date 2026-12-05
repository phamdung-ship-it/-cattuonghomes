'use client';

import { api, Button, DatePicker, DialogContent, Field, formatMoney, Input, MoneyInput, Select, SheetContent, toast, useData } from '@home/ui';
import { Banknote } from 'lucide-react';
import { useState } from 'react';

interface Account { id: string; bank: string; number: string; entity: { code: string; name: string } | null }
interface Loans { limits: { id: string; label: string }[]; terms: { id: string; label: string }[] }

/** The registered bank accounts to pay from: the request's legal entity's own when it has one; picked, not typed. */
function useAccounts(entity: string | null | undefined) {
  return (useData<Account[]>('/api/finance/cash/accounts').data ?? []).filter((a) => !entity || a.entity?.code === entity).map((a) => ({ value: `${a.bank} ${a.number}`, label: `${a.entity?.code ?? 'Chưa gắn pháp nhân'} · ${a.bank} ${a.number}` }));
}

/** «Thanh toán»: what left the bank, from which account; a part payment leaves the rest payable; a loan repayment names its loan. */
export function PayForm({ spend, onDone }: { spend: { id: string; code: string; amount: string; paidAmount: string }; onDone: () => void }) {
  const left = Number(spend.amount) - Number(spend.paidAmount);
  const detail = useData<{ loanRepay: boolean; entityCode: string | null }>(`/api/finance/spends/${spend.id}`).data;
  const accounts = useAccounts(detail?.entityCode);
  const loan = !!detail?.loanRepay;
  const loans = useData<Loans>(loan ? '/api/finance/receipts/options' : null).data;
  const [f, setF] = useState({ paidOn: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }), amount: left as number | null, voucherNo: '', account: '', counterparty: '', loanKind: 'limit' as 'limit' | 'term', loanId: '', drawdownNo: '' });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await api(`/api/finance/spends/${spend.id}/pay`, { method: 'POST', body: { paidOn: f.paidOn, amount: String(f.amount ?? 0), voucherNo: f.voucherNo, account: f.account, counterparty: f.counterparty || undefined, ...(loan && { [f.loanKind === 'limit' ? 'creditLimitId' : 'termLoanId']: f.loanId, drawdownNo: f.drawdownNo }) } });
      toast.success('Đã ghi chi');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const ready = !!f.amount && !!f.account && (!loan || (!!f.loanId && (f.loanKind === 'term' || !!f.drawdownNo.trim())));
  return (
    <SheetContent title={`Ghi đã chi · ${spend.code}`} description={`Còn lại ${formatMoney(left)}`} size="md">
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Ngày chi" htmlFor="on"><DatePicker id="on" value={f.paidOn} onChange={(v) => set('paidOn', v)} /></Field>
          <Field label="Số tiền" htmlFor="amt"><MoneyInput id="amt" value={f.amount} onChange={(v) => set('amount', v)} /></Field>
        </div>
        <Field label="Tài khoản chi" htmlFor="account"><Select id="account" value={f.account || undefined} options={accounts} onChange={(v) => set('account', v)} placeholder={detail && !accounts.length ? 'Pháp nhân chưa có tài khoản trong danh mục' : 'Chọn tài khoản chi'} /></Field>
        <Field label="Số chứng từ, ủy nhiệm chi" htmlFor="voucher"><Input id="voucher" value={f.voucherNo} onChange={(e) => set('voucherNo', e.target.value)} /></Field>
        <Field label="Người nhận tiền (nếu khác đề xuất)" htmlFor="cp"><Input id="cp" value={f.counterparty} onChange={(e) => set('counterparty', e.target.value)} /></Field>
        {loan && (
          <div className="grid gap-4 rounded-md border border-border p-3 sm:grid-cols-2">
            <Field label="Loại hợp đồng vay" htmlFor="loanKind"><Select id="loanKind" value={f.loanKind} options={[{ value: 'limit', label: 'Hợp đồng hạn mức' }, { value: 'term', label: 'Hợp đồng vay trung dài hạn' }]} onChange={(v) => setF((x) => ({ ...x, loanKind: v as 'limit' | 'term', loanId: '' }))} /></Field>
            <Field label="Hợp đồng vay" htmlFor="loan"><Select id="loan" value={f.loanId || undefined} placeholder="Chọn hợp đồng" options={((f.loanKind === 'limit' ? loans?.limits : loans?.terms) ?? []).map((x) => ({ value: x.id, label: x.label }))} onChange={(v) => set('loanId', v)} /></Field>
            <Field label="Số khế ước" htmlFor="drawdown"><Input id="drawdown" value={f.drawdownNo} onChange={(e) => set('drawdownNo', e.target.value)} /></Field>
          </div>
        )}
        <div className="flex justify-end"><Button variant="primary" disabled={busy || !ready} onClick={save}><Banknote />Ghi chi</Button></div>
      </div>
    </SheetContent>
  );
}

interface Payable { id: string; code: string; payee: string; amount: string; paidAmount: string; entityCode?: string | null }

/** Several approved requests paid the same day from the same account, each for what is still left on it. */
export function PayManyDialog({ rows, onDone }: { rows: Payable[]; onDone: () => void }) {
  const [paidOn, setPaidOn] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const [account, setAccount] = useState('');
  // One account pays them all, so it is one legal entity's only when every request is that entity's.
  const entities = [...new Set(rows.map((r) => r.entityCode ?? ''))];
  const accounts = useAccounts(entities.length === 1 ? entities[0] : null);
  const [voucherNo, setVoucherNo] = useState('');
  const left = (s: Payable) => Number(s.amount) - Number(s.paidAmount);
  async function pay() {
    const failed: string[] = [];
    for (const s of rows) await api(`/api/finance/spends/${s.id}/pay`, { method: 'POST', body: { paidOn, account, voucherNo, amount: String(left(s)) } }).catch((e: Error) => failed.push(`${s.code}: ${e.message}`));
    if (failed.length) toast.error(`${failed.length}/${rows.length} phiếu chưa ghi chi được. ${failed[0]}`);
    else toast.success(`Đã ghi chi ${rows.length} phiếu`);
    onDone();
  }
  return (
    <DialogContent title={`Ghi đã chi ${rows.length} phiếu`} description={`Tổng ${formatMoney(rows.reduce((t, s) => t + left(s), 0))}, mỗi phiếu chi đủ phần còn lại`} footer={<Button variant="primary" disabled={!account} onClick={pay}><Banknote />Ghi đã chi</Button>}>
      <div className="grid gap-4 md:grid-cols-3">
        <Field label="Ngày chi" htmlFor="many-on"><DatePicker id="many-on" value={paidOn} onChange={setPaidOn} /></Field>
        <Field label="Tài khoản chi" htmlFor="many-acc"><Select id="many-acc" value={account || undefined} options={accounts} onChange={setAccount} placeholder="Chọn tài khoản chi" /></Field>
        <Field label="Số chứng từ" htmlFor="many-v"><Input id="many-v" value={voucherNo} onChange={(e) => setVoucherNo(e.target.value)} placeholder="UNC-…" /></Field>
      </div>
      <ul className="mt-3 max-h-60 overflow-y-auto text-base">{rows.map((s) => <li key={s.id} className="flex justify-between gap-3 border-b border-border py-1.5"><span>{s.code} · {s.payee}</span><b>{formatMoney(left(s))}</b></li>)}</ul>
    </DialogContent>
  );
}
