'use client';

import { api, ApiError, Badge, Button, Card, CardContent, CardHeader, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, Sheet, SheetContent, Skeleton, Textarea, toast, useData } from '@home/ui';
import { Banknote, Check, CornerUpLeft, PhoneCall, Pencil, Send, Trash2, Undo2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Attachments } from '@/components/attachments';
import { InvoiceCheck } from '@/components/invoice-check';
import { NotFoundCard } from '@/components/not-found-card';
import { ProjectName } from '@/components/project-name';
import { PayForm } from '@/components/pay-form';
import { BUDGET_STATE, pct, SPEND_KIND, SPEND_STATUS, submitSpend } from '@/lib/finance';
import { vnDate } from '@/lib/schedule';
import { SpendForm, type Spend } from '../spends-screen';

interface Detail extends Spend {
  planLineId: string | null; planLine: { month: string; category: string; note: string } | null; loanRepay: boolean; entityName: string | null;
  budgetLineId: string | null; bankAccount: string; contractId: string | null; paymentClaimId: string | null; advanceId: string | null; overReason: string | null; files: number; urgent: boolean; phoneApprovedOn: string | null; papersDue: string | null;
  line: { name: string; scope: string; amount: string; committed: string; spent: string; used: number; state: 'ok' | 'warn' | 'over' | 'empty' } | null;
  advance: { code: string; amount: string; paid: string } | null;
  approval: { id: string; status: string; steps: { label: string; status: string; decidedAt: string | null; note: string | null }[] } | null;
  payments: Payment[];
  canEdit: boolean; canCancel: boolean; canPay: boolean; canDecide: boolean; canDelete: boolean; canEditPayments: boolean;
  category: string | null; approvedAmount: string | null; returnReason: string | null; invoiceNo: string; priority: string; autoApproved: boolean;
}

interface Payment { id: string; paidOn: string; amount: string; voucherNo: string; account: string; counterparty: string }
type Decision = { action: 'APPROVE' | 'RETURN' | 'REJECT'; approvedAmount: string; note: string };
const DECISION = { APPROVE: 'Duyệt', RETURN: 'Trả lại để sửa', REJECT: 'Từ chối' } as const;

const STEP: Record<string, string> = { WAITING: 'Chưa đến lượt', PENDING: 'Đang chờ', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối' };

/** One spend request: its papers, budget line, approval steps and what was paid. */
export function SpendScreen({ id, canContract }: { id: string; canContract: boolean }) {
  const router = useRouter();
  const { data: s, loading, reload } = useData<Detail>(`/api/finance/spends/${id}`);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [overReason, setOverReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState(0);
  const [phone, setPhone] = useState<string | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);

  async function act(run: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      if ((await run()) === false) return;
      toast.success(ok);
      reload();
    } catch (e) {
      // Past its budget line the request needs a reason before it can go to the over-budget approval.
      if (e instanceof ApiError && e.status === 409 && e.message.includes('ngoài ngân sách')) { setOverReason(''); toast.error(e.message); }
      else toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const submit = (reason?: string) => act(() => submitSpend(id, reason ? { overReason: reason } : {}), 'Đã trình duyệt').then(() => reason && setOverReason(null));

  if (!s) return loading ? <><PageHeader title="Đề nghị chi" /><Skeleton className="h-96" /></> : <NotFoundCard />;
  const target = s.approvedAmount ?? s.amount;
  const left = Number(target) - Number(s.paidAmount);
  const facts: [string, ReactNode][] = [
    ['Loại', SPEND_KIND[s.kind]], ['Nhóm chi', s.category ?? '—'], ['Pháp nhân', s.entityName ?? '—'], ['Người nhận', s.payee], ...(s.bankAccount ? [['Tài khoản nhận', s.bankAccount] as [string, string]] : []),
    ...(s.contractId ? [['Hợp đồng', <Link key="c" href={`/so-hop-dong?contract=${s.contractId}`} className="text-primary hover:underline">Mở hợp đồng</Link>] as [string, ReactNode]] : []),
    ['Số tiền', formatMoney(s.amount)], ...(s.approvedAmount && s.approvedAmount !== s.amount ? [['Số duyệt', <b key="ap">{formatMoney(s.approvedAmount)}</b>] as [string, ReactNode]] : []),
    ...(s.invoiceNo ? [['Số hóa đơn', s.invoiceNo] as [string, string]] : []), ...(s.autoApproved ? [['Duyệt', 'Chi thẳng theo kế hoạch đã duyệt'] as [string, string]] : []),
    ...(s.returnReason && s.status === 'DRAFT' ? [['Lý do bị trả lại', <span key="rr" className="text-warning">{s.returnReason}</span>] as [string, ReactNode]] : []), ...(Number(s.paidAmount) > 0 && left > 0 ? [['Còn phải chi', <b key="l" className="text-warning">{formatMoney(left)}</b>] as [string, ReactNode]] : []), [s.kind === 'ADVANCE' ? 'Ngày xong việc' : 'Ngày cần chi', vnDate(s.dueOn)],
    ...(s.settleBy ? [['Hạn hoàn ứng', vnDate(s.settleBy)] as [string, string]] : []),
    ...(s.advance ? [['Hoàn ứng cho', `${s.advance.code} · đã tạm ứng ${formatMoney(s.advance.amount)}`] as [string, string]] : []),
    ['Dự án', s.projectCode ? <ProjectName code={s.projectCode} /> : 'Chi phí chung của Khối'], ['Người lập', s.createdBy],
    ...(s.slaDue ? [['Hạn xử lý', vnDate(s.slaDue)] as [string, string]] : []),
    ...(s.overReason ? [['Lý do ngoài ngân sách', s.overReason] as [string, string]] : []),
    ...(s.urgent ? [['Duyệt khẩn qua điện thoại', `${vnDate(s.phoneApprovedOn)} · hoàn thiện chứng từ trước ${vnDate(s.papersDue)}`] as [string, string]] : []),
  ];
  return (
    <>
      <PageHeader
        title={`${s.code} · ${s.purpose}`}
        description={Number(s.paidAmount) > 0 && left > 0 ? `${SPEND_STATUS[s.status].label} · còn phải chi ${formatMoney(left)}` : SPEND_STATUS[s.status].label}
        actions={<div className="flex flex-wrap gap-2">
          {s.canEdit && <Button size="sm" onClick={() => setEditing(true)}><Pencil />Sửa</Button>}
          {s.canDelete && <Button size="sm" disabled={busy} onClick={async () => { if (await confirm(`Xoá ${s.code}?`, { danger: true, confirmLabel: 'Xoá' })) await act(() => api(`/api/finance/spends/${id}`, { method: 'DELETE' }).then(() => router.push('/de-nghi-chi')), 'Đã xoá'); }}><Trash2 />Xoá</Button>}
          {s.canDecide && <Button size="sm" disabled={busy} onClick={() => setDecision({ action: 'REJECT', approvedAmount: '', note: '' })}><X />Từ chối</Button>}
          {s.canDecide && <Button size="sm" disabled={busy} onClick={() => setDecision({ action: 'RETURN', approvedAmount: '', note: '' })}><CornerUpLeft />Trả lại</Button>}
          {s.canDecide && <Button size="sm" variant="primary" disabled={busy} onClick={() => setDecision({ action: 'APPROVE', approvedAmount: s.approvedAmount ?? s.amount, note: '' })}><Check />Duyệt</Button>}
          {s.canCancel && s.status !== 'DRAFT' && <Button size="sm" disabled={busy} onClick={() => act(() => api(`/api/finance/spends/${id}/cancel`, { method: 'POST' }), 'Đã rút đề nghị')}><Undo2 />Rút về</Button>}
          {s.canEdit && s.line?.scope === 'BAN' && <Button size="sm" disabled={busy} onClick={() => setPhone(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }))}><PhoneCall />Trình khẩn</Button>}
          {s.canEdit && s.status === 'DRAFT' && <Button size="sm" variant="primary" disabled={busy} onClick={() => submit()}><Send />Trình duyệt</Button>}
          {s.canPay && <Button size="sm" variant="primary" onClick={() => setPaying(true)}><Banknote />Ghi đã chi</Button>}
        </div>}
      />
      <div className="grid gap-5 2xl:grid-cols-[1fr_24rem]">
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Thông tin" />
            <CardContent>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
                {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Chứng từ" />
            <CardContent className="flex flex-col gap-4">
              <Attachments ownerType="spend" ownerId={s.id} canEdit={s.status === 'DRAFT' || s.canPay} onChange={() => { reload(); setFiles((n) => n + 1); }} />
              <InvoiceCheck spendId={s.id} version={files} />
            </CardContent>
          </Card>
          {s.payments.length > 0 && (
            <Card>
              <CardHeader title={`Đã chi ${formatMoney(s.paidAmount)}`} />
              <CardContent>
                {/* short list: a request is paid in one to a few parts */}
                <DataTable
                  columns={[
                    { id: 'on', header: 'Ngày chi', kind: 'date', value: (p) => vnDate(p.paidOn) }, { id: 'v', header: 'Số chứng từ', value: (p) => p.voucherNo || null }, { id: 'acc', header: 'Tài khoản chi', value: (p) => p.account || null },
                    { id: 'cp', header: 'Người nhận', value: (p) => p.counterparty || null }, { id: 'a', header: 'Số tiền', kind: 'number', value: (p) => formatMoney(p.amount) },
                    ...(s.canEditPayments ? [{ id: 'act', header: '', kind: 'actions' as const, cell: (p: Payment) => <RowAction icon={<Pencil />} label="Sửa phiếu chi" onClick={() => setPayment({ ...p })} /> }] : []),
                  ]}
                  rows={s.payments} rowKey={(p) => p.id}
                />
              </CardContent>
            </Card>
          )}
        </div>
        <div className="flex flex-col gap-5">
          {s.planLine && (
            <Card>
              <CardHeader title="Khoản kế hoạch chi" />
              <CardContent><p className="font-medium text-navy">Tháng {s.planLine.month.slice(5, 7)}/{s.planLine.month.slice(0, 4)} · {s.planLine.category}{s.planLine.note ? ` · ${s.planLine.note}` : ''}</p></CardContent>
            </Card>
          )}
          {s.line && (
            <Card>
              <CardHeader title="Ngân sách" />
              <CardContent>
                <p className="mb-2 font-medium text-navy">{s.line.name}</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                  <dt className="text-muted">Ngân sách</dt><dd className="text-right tabular-nums">{formatMoney(s.line.amount)}</dd>
                  <dt className="text-muted">Đã cam kết</dt><dd className="text-right tabular-nums">{formatMoney(s.line.committed)}</dd>
                  <dt className="text-muted">Đã chi</dt><dd className="text-right tabular-nums">{formatMoney(s.line.spent)}</dd>
                </dl>
                <div className="mt-2 flex justify-end"><Badge tone={BUDGET_STATE[s.line.state].tone}>{pct(s.line.used)} · {BUDGET_STATE[s.line.state].label}</Badge></div>
              </CardContent>
            </Card>
          )}
          {s.approval && (
            <Card>
              <CardHeader title="Phê duyệt" actions={<Link href={`/phe-duyet/${s.approval.id}`} className="text-sm text-primary hover:underline">Mở hồ sơ duyệt</Link>} />
              <CardContent>
                <ol className="flex flex-col gap-2 text-sm">
                  {s.approval.steps.map((st, i) => (
                    <li key={i} className="flex items-start justify-between gap-3">
                      <span>{st.label}{st.note && <span className="block text-muted">{st.note}</span>}</span>
                      <Badge tone={st.status === 'APPROVED' ? 'success' : st.status === 'REJECTED' ? 'danger' : st.status === 'PENDING' ? 'warning' : 'neutral'}>{STEP[st.status] ?? st.status}{st.decidedAt ? ` · ${vnDate(st.decidedAt.slice(0, 10))}` : ''}</Badge>
                    </li>
                  ))}
                </ol>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
      <Sheet open={editing} onOpenChange={setEditing}>{editing && <SpendForm canContract={canContract} row={s} onDone={() => { setEditing(false); reload(); }} />}</Sheet>
      <Sheet open={paying} onOpenChange={setPaying}>{paying && <PayForm spend={{ ...s, amount: target }} onDone={() => { setPaying(false); reload(); }} />}</Sheet>
      <Sheet open={decision !== null} onOpenChange={(v) => !v && setDecision(null)}>
        {decision && (
          <SheetContent title={`${DECISION[decision.action]} ${s.code}`} size="md">
            <div className="flex flex-col gap-4">
              {decision.action === 'APPROVE' && <Field label={`Số duyệt (đề xuất ${formatMoney(s.amount)})`} htmlFor="ap"><MoneyInput id="ap" value={decision.approvedAmount ? Number(decision.approvedAmount) : null} onChange={(v) => setDecision({ ...decision, approvedAmount: v === null ? '' : String(v) })} /></Field>}
              <Field label={decision.action === 'APPROVE' ? 'Ý kiến' : decision.action === 'RETURN' ? 'Cần sửa gì' : 'Lý do từ chối'} htmlFor="dn"><Textarea id="dn" rows={3} value={decision.note} onChange={(e) => setDecision({ ...decision, note: e.target.value })} autoFocus={decision.action !== 'APPROVE'} /></Field>
              <div className="flex justify-end">
                <Button variant={decision.action === 'REJECT' ? 'danger' : 'primary'} disabled={busy || (decision.action !== 'APPROVE' && !decision.note.trim()) || (decision.action === 'APPROVE' && !Number(decision.approvedAmount))}
                  onClick={() => act(() => api(`/api/finance/spends/${id}/decide`, { method: 'POST', body: { action: decision.action, note: decision.note.trim() || undefined, ...(decision.action === 'APPROVE' && { approvedAmount: decision.approvedAmount }) } }), decision.action === 'APPROVE' ? 'Đã duyệt' : decision.action === 'RETURN' ? 'Đã trả lại người lập' : 'Đã từ chối').then(() => setDecision(null))}>
                  {DECISION[decision.action]}
                </Button>
              </div>
            </div>
          </SheetContent>
        )}
      </Sheet>
      <Sheet open={payment !== null} onOpenChange={(v) => !v && setPayment(null)}>
        {payment && (
          <SheetContent title="Sửa phiếu chi" size="md">
            <div className="flex flex-col gap-4">
              <Field label="Ngày chi" htmlFor="pd"><DatePicker id="pd" value={payment.paidOn} onChange={(v) => setPayment({ ...payment, paidOn: v ?? payment.paidOn })} /></Field>
              <Field label="Số tiền" htmlFor="pa"><MoneyInput id="pa" value={payment.amount ? Number(payment.amount) : null} onChange={(v) => setPayment({ ...payment, amount: v === null ? '' : String(v) })} /></Field>
              <Field label="Số chứng từ" htmlFor="pv"><Input id="pv" value={payment.voucherNo} onChange={(e) => setPayment({ ...payment, voucherNo: e.target.value })} /></Field>
              <Field label="Người nhận" htmlFor="pc"><Input id="pc" value={payment.counterparty} placeholder={s.payee} onChange={(e) => setPayment({ ...payment, counterparty: e.target.value })} /></Field>
              <div className="flex justify-end">
                <Button variant="primary" disabled={busy || !Number(payment.amount)} onClick={() => act(() => api(`/api/finance/spends/payments/${payment.id}`, { method: 'PATCH', body: { paidOn: payment.paidOn, amount: payment.amount, voucherNo: payment.voucherNo, counterparty: payment.counterparty } }), 'Đã sửa phiếu chi').then(() => setPayment(null))}>Lưu</Button>
              </div>
            </div>
          </SheetContent>
        )}
      </Sheet>
      <Dialog open={phone !== null} onOpenChange={(v) => !v && setPhone(null)}>
        {phone !== null && (
          <DialogContent title="Chi khẩn đã được Giám đốc Ban duyệt qua điện thoại" footer={<Button variant="primary" disabled={busy || !phone} onClick={() => act(() => api(`/api/finance/spends/${id}/submit`, { method: 'POST', body: { urgent: true, phoneApprovedOn: phone } }), 'Đã trình; bổ sung chứng từ đúng hạn').then(() => setPhone(null))}><Send />Trình khẩn</Button>}>
            <Field label="Ngày duyệt qua điện thoại" htmlFor="ph"><DatePicker id="ph" value={phone} onChange={setPhone} /></Field>
          </DialogContent>
        )}
      </Dialog>
      <Sheet open={overReason !== null} onOpenChange={(v) => !v && setOverReason(null)}>
        {overReason !== null && (
          <SheetContent title="Trình duyệt ngoài ngân sách" size="md">
            <div className="flex flex-col gap-4">
              <Field label="Lý do" htmlFor="why"><Textarea id="why" rows={3} value={overReason} onChange={(e) => setOverReason(e.target.value)} autoFocus /></Field>
              <div className="flex justify-end"><Button variant="primary" disabled={busy || !overReason.trim()} onClick={() => submit(overReason.trim())}><Send />Trình duyệt</Button></div>
            </div>
          </SheetContent>
        )}
      </Sheet>
    </>
  );
}
