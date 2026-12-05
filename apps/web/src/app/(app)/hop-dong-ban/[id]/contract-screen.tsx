'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, Input, MoneyInput, PageHeader, prompt, RowAction, SearchSelect, Select, Skeleton, Tabs, Textarea, toast, useData } from '@home/ui';
import { ArrowLeft, Ban, Building2, Check, FilePlus, Files, PenLine, PhoneCall, Printer, RotateCcw, Send, Trash2, Undo2, UserRoundCog, Users, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { SaleApprovals, SaleCreated, SaleNotes } from '@/components/sale-record';
import { CONTRACT_STATUS, SALE_APPENDIX_STATUS, type AppendixStatus, customerOptions, dong, dueText, RECEIPT_KIND, type ContractStatus } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { TerminationRequest } from '../../huy-coc-thanh-ly/terminations-screen';
import { ChangeLog } from '../../ton-kho-ban/stock-extra';
import { DebtCallForm } from '../../tien-do-thanh-toan/schedule-screen';

interface Installment { id: string; no: number; title: string; percent: number | null; amount: string; dueOn: string; paidAmount: string; paidOn: string | null; invoiceNo: string }
interface Detail {
  id: string; code: string; contractNo: string | null; status: ContractStatus; statusLabel: string; body: string; edited: boolean; price: string; discount: string; vatAmount: string; total: string; value: string; prev: { id: string; no: string } | null;
  paid: string; outstanding: string; signedOn: string | null; signMethod: string | null; reviewNote: string; lateRatePerDay: number; graceDays: number; eligible: boolean; approvalRequestId: string | null;
  liquidation: { reason: string; refund: string; offTerms: boolean } | null; liquidatedOn: string | null; projectCode: string;
  unit: { id: string; code: string; kind: string; block: string; floorArea: number | null; landArea: number | null }; customer: { id: string; name: string; phone: string; email?: string; idNo: string; address: string };
  agent: string | null; booking: { code: string; depositOn: string | null; depositAmount: string } | null;
  appendices: { id: string; no: number; title: string; body: string; signedOn: string | null; requestNo: string; valueBefore: number | null; valueAfter: number | null; newSchedule: string; approvalLevelLabel: string; status: AppendixStatus; approvalRequestId: string | null }[];
  transfers: { id: string; from: string; to: string; fee: string; status: string; doneOn: string | null; createdAt: string }[];
  installments: Installment[];
  receipts: { id: string; code: string; kind: string; amount: string; paidOn: string; method: string; bankRef: string; installmentId: string | null }[];
  can: { edit: boolean; review: boolean; sign: boolean; after: boolean; submit: boolean; approve: boolean };
  signing: { waitingOn: string } | null;
  ban: boolean;
  shares: { userId: string; percent: number }[];
  checklist: { key: string; label: string; checker: string; auto: boolean; required: boolean; done: boolean; by: string | null; at: string | null; canTick: boolean }[] | null;
  terms: Terms;
  plan: Step[];
}
interface Step { title: string; percent: number; amount?: number | null; days: number | null; dueOn?: string | null }
type Tab = 'terms' | 'body' | 'schedule' | 'receipts' | 'appendix' | 'transfer' | 'files' | 'history' | 'notes' | 'approvals';

/** SL-04 one contract: the text from Pháp chế's template, review when edited, signing, schedule, appendices, transfer and liquidation. */
export function ContractScreen({ id, canReceive, canBan = false, canCall = false }: { id: string; canReceive: boolean; canBan?: boolean; canCall?: boolean }) {
  const { data: c, reload } = useData<Detail>(`/api/sale/contracts/${id}`);
  const [tab, setTab] = useState<Tab>('terms');
  const [body, setBody] = useState('');
  const [dialog, setDialog] = useState<'sign' | 'approve' | 'review' | 'appendix' | 'transfer' | 'liquidate' | 'call' | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  useEffect(() => { if (c) { setBody(c.body); if (c.status === 'SIGNED' && tab === 'terms') setTab('schedule'); } }, [c]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <><PageHeader title="Hợp đồng mua bán" /><Skeleton className="h-96" /></>;
  const run = async (path: string, ok: string, method = 'POST', payload?: object) => {
    setBusy(true);
    try { await api(`/api/sale/contracts/${id}${path}`, { method, body: payload }); toast.success(ok); if (method === 'DELETE') router.push('/hop-dong-ban'); else reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.title = c.contractNo ?? c.code;
    w.document.body.innerHTML = `<pre style="font: 14px/1.6 'Times New Roman', serif; white-space: pre-wrap; max-width: 760px; margin: 40px auto">${c.body.replace(/[&<>]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[x]!)}</pre>`;
    w.print();
  };
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value}</span></div>;
  const tabs: { value: Tab; label: string }[] = [
    { value: 'terms', label: 'Thông tin chi tiết' }, { value: 'body', label: 'Nội dung' }, { value: 'schedule', label: `Lịch thanh toán (${c.installments.length})` }, { value: 'receipts', label: `Phiếu thu (${c.receipts.length})` },
    { value: 'appendix', label: `Phụ lục (${c.appendices.length})` }, { value: 'transfer', label: `Chuyển nhượng (${c.transfers.length})` }, { value: 'files', label: 'Tệp đính kèm' }, { value: 'notes', label: 'Trao đổi' }, { value: 'approvals', label: 'Phê duyệt' }, { value: 'history', label: 'Lịch sử giá, công nợ' },
  ];
  return (
    <>
      <PageHeader title={c.contractNo ?? c.code} description={<>{c.unit.code} · {c.customer.name} · <SaleCreated entity="contract" id={c.id} /></>}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => router.push('/hop-dong-ban')}><ArrowLeft />Danh sách</Button>
            <Button size="sm" onClick={print}><Printer />In</Button>
            <Button size="sm" onClick={() => router.push(`/ho-so-can?unit=${c.unit.id}&contract=${c.id}`)}><Files />In theo mẫu</Button>
            <Button size="sm" onClick={() => router.push(`/ho-so-360?q=${encodeURIComponent(c.unit.code)}`)}><Building2 />Hồ sơ căn 360°</Button>
            {c.status === 'SIGNED' && canCall && Number(c.outstanding) > 0 && <Button size="sm" onClick={() => setDialog('call')}><PhoneCall />Ghi nhắc nợ</Button>}
            {c.can.edit && <Button size="sm" variant="primary" disabled={busy} onClick={() => run('/ready', c.edited ? 'Đã gửi Pháp chế rà soát' : 'Hợp đồng sẵn sàng ký')}><Send />{c.edited ? 'Gửi Pháp chế' : 'Sẵn sàng ký'}</Button>}
            {c.can.review && <Button size="sm" variant="primary" onClick={() => setDialog('review')}><Check />Rà soát</Button>}
            {c.can.submit && <Button size="sm" variant="primary" disabled={busy} onClick={() => run('/ready', 'Đã trình duyệt ký')}><Send />Trình duyệt ký</Button>}
            {c.can.approve && <Button size="sm" variant="primary" onClick={() => setDialog('approve')}><PenLine />Duyệt & chuyển Đã ký</Button>}
            {c.can.approve && <Button size="sm" disabled={busy} onClick={async () => { const note = await prompt('Lý do trả lại hợp đồng'); if (note) await run('/return-sign', 'Đã trả lại người soạn', 'POST', { note }); }}><Undo2 />Trả lại</Button>}
            {c.can.sign && (() => {
              const left = c.checklist?.filter((x) => x.required && !x.done).length ?? 0;
              return <Button size="sm" variant="primary" disabled={left > 0} title={left ? `Còn ${left} mục kiểm tra trước ký chưa đạt` : undefined} onClick={() => setDialog('sign')}><PenLine />{left ? `Ký hợp đồng (còn ${left} mục kiểm tra)` : 'Ký hợp đồng'}</Button>;
            })()}
            {c.can.after && canReceive && <Button size="sm" variant="primary" asChild><Link href={`/thu-tien?contract=${c.id}`}><Wallet />Ghi thu</Link></Button>}
            {c.can.after && <Button size="sm" onClick={() => setDialog('appendix')}><FilePlus />Phụ lục</Button>}
            {c.can.after && <Button size="sm" onClick={() => setDialog('transfer')}><UserRoundCog />Chuyển nhượng</Button>}
            {c.can.after && <Button size="sm" variant="danger" onClick={() => setDialog('liquidate')}><Ban />{c.ban ? 'Đề nghị thanh lý' : 'Thanh lý'}</Button>}
            {c.can.edit && <Button size="sm" variant="danger" disabled={busy} onClick={async () => (await confirm('Xoá bản hợp đồng đang soạn? Giữ chỗ trở lại trạng thái đã cọc.')) && run('', 'Đã xoá', 'DELETE')}><Trash2 />Xoá</Button>}
          </div>
        } />
      <div className="grid gap-4 xl:grid-cols-[22rem_1fr]">
        <Card>
          <CardHeader title="Thông tin hợp đồng" actions={<Badge tone={CONTRACT_STATUS[c.status].tone}>{c.statusLabel}</Badge>} />
          <CardContent>
            {row('Khách hàng', <span>{c.customer.name}<span className="block text-xs text-muted">{c.customer.phone}</span></span>)}
            {row('Sản phẩm', `${c.unit.code} · ${c.unit.kind}`)}
            {row('Giá bán trước thuế', dong(c.price))}
            {Number(c.discount) > 0 && row('Chiết khấu', `− ${dong(c.discount)}`)}
            {row('Thuế GTGT', dong(c.vatAmount))}
            {row('Tiền sau thuế', dong(c.total))}
            {c.value !== c.total && row('Phí bảo trì', dong(String(Number(c.value) - Number(c.total))))}
            {row('Giá trị hợp đồng', <span className="font-semibold text-navy">{dong(c.value)}</span>)}
            {c.prev && row('Chuyển tiếp từ hợp đồng', <Link className="text-link hover:underline" href={`/hop-dong-ban/${c.prev.id}`}>{c.prev.no}</Link>)}
            {row('Đã thu', dong(c.paid))}
            {row('Còn phải thu', dong(c.outstanding))}
            {c.booking && row('Đặt cọc', `${dong(c.booking.depositAmount)} · ${vnDate(c.booking.depositOn)}`)}
            {c.signedOn && row('Ngày ký', `${vnDate(c.signedOn)} · ${c.signMethod === 'DIGITAL' ? 'chữ ký số' : 'ký giấy'}`)}
            {c.ban ? row('Phạt chậm', `quá ${c.graceDays} ngày · ${c.lateRatePerDay}%/ngày`) : row('Lãi chậm trả', c.terms.lateInterestPct != null ? `${c.terms.lateInterestPct.toLocaleString('vi-VN')}%/năm · miễn lãi 90 ngày chậm` : 'Chưa đủ thông tin tính lãi')}
            {c.agent && row('Đại lý', c.agent)}
            {c.reviewNote && row('Ý kiến Pháp chế', c.reviewNote)}
            {c.liquidation && row('Thanh lý', <span>{c.liquidation.reason}<span className="block text-xs text-muted">hoàn {dong(c.liquidation.refund)}{c.liquidatedOn ? ` · ${vnDate(c.liquidatedOn)}` : ''}</span></span>)}
            {c.status === 'READY' && !c.eligible && <p className="mt-3 rounded-md bg-danger-soft p-2 text-sm text-danger">Dự án chưa đủ điều kiện mở bán. <Link className="underline" href="/dieu-kien-mo-ban">Điều kiện mở bán</Link></p>}
            {c.approvalRequestId && c.status === 'LIQUIDATING' && <p className="mt-3 text-sm"><Link className="text-link underline" href={`/phe-duyet/${c.approvalRequestId}`}>Hồ sơ duyệt thanh lý</Link></p>}
          </CardContent>
          {c.ban && <Shares contract={c} canEdit={canBan && ['DRAFT', 'LEGAL_REVIEW', 'READY'].includes(c.status)} onSaved={reload} />}
          {c.checklist && (
            <>
              <CardHeader title="Kiểm tra trước khi ký" />
              <CardContent>
                <div className="flex flex-col gap-2">
                  {c.checklist.filter((x) => x.required).map((x) => (
                    <div key={x.key} className="flex flex-col">
                      <Checkbox checked={x.done} disabled={x.auto || !x.canTick || busy} onChange={(done) => run('/checklist', done ? 'Đã đánh dấu đạt' : 'Đã bỏ đánh dấu', 'POST', { key: x.key, done })}>{x.label}</Checkbox>
                      <span className="pl-6 text-xs text-muted">{x.checker}{x.done && x.by ? ` · ${x.by}` : ''}{x.done && x.at ? ` · ${formatDate(x.at)}` : ''}{x.auto && !x.done ? ' · tự đánh dấu khi có dữ liệu' : ''}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </>
          )}
        </Card>
        <div className="min-w-0">
          <Tabs className="mb-3" tabs={tabs} value={tab} onChange={setTab} />
          {tab === 'terms' && <TermsForm c={c} onSaved={reload} />}
          {tab === 'body' && (
            <div className="flex flex-col gap-2">
              {c.edited && <Badge tone="warning">Đã sửa khác mẫu</Badge>}
              <Textarea aria-label="Nội dung hợp đồng" rows={26} className="font-mono text-sm" value={body} disabled={!c.can.edit} onChange={(e) => setBody(e.target.value)} />
              {c.can.edit && (
                <div className="flex gap-2">
                  <Button variant="primary" disabled={busy || body === c.body} onClick={() => run('/body', 'Đã lưu nội dung', 'PUT', { body })}>Lưu nội dung</Button>
                  <Button disabled={busy} onClick={async () => (await confirm('Soạn lại từ mẫu? Các chỗ đã sửa sẽ mất.')) && run('/redraw', 'Đã soạn lại từ mẫu')}><RotateCcw />Soạn lại từ mẫu</Button>
                </div>
              )}
            </div>
          )}
          {tab === 'schedule' && (c.status === 'SIGNED' || c.installments.length ? <Schedule c={c} canReceive={canReceive} reload={reload} /> : <PlanEditor c={c} onSaved={reload} />)}
          {/* short list: one contract's instalments, receipts and appendices. */}
          {tab === 'receipts' && (
            <DataTable columns={[
              { id: 'c', header: 'Phiếu thu', kind: 'code', value: (r) => r.code },
              { id: 'k', header: 'Nội dung', value: (r) => `${RECEIPT_KIND[r.kind] ?? r.kind}${r.installmentId ? ` · đợt ${c.installments.find((i) => i.id === r.installmentId)?.no ?? ''}` : ''}` },
              { id: 'd', header: 'Ngày', kind: 'date', value: (r) => vnDate(r.paidOn) },
              { id: 'm', header: 'Hình thức', value: (r) => (r.method === 'CASH' ? 'Tiền mặt' : 'Chuyển khoản') },
              { id: 'r', header: 'Mã giao dịch', value: (r) => r.bankRef },
              { id: 'a', header: 'Số tiền', kind: 'money', value: (r) => Number(r.amount) },
            ]} rows={c.receipts} rowKey={(r) => r.id} emptyText="Chưa có phiếu thu" />
          )}
          {tab === 'appendix' && (
            <DataTable columns={[
              { id: 'n', header: 'Số', kind: 'number', value: (a) => a.no },
              { id: 't', header: 'Nội dung', wrap: true, cell: (a) => <div><div className="font-medium text-navy">{a.title}</div><div className="whitespace-pre-wrap text-xs text-muted">{a.body}</div></div> },
              { id: 'r', header: 'Mã đề nghị', kind: 'code', value: (a) => a.requestNo || null },
              { id: 'vb', header: 'Giá trị trước', kind: 'money', value: (a) => a.valueBefore },
              { id: 'va', header: 'Giá trị sau', kind: 'money', value: (a) => a.valueAfter },
              { id: 'ns', header: 'Tiến độ thanh toán mới', value: (a) => a.newSchedule || null },
              { id: 'l', header: 'Cấp phê duyệt', value: (a) => a.approvalLevelLabel || null },
              { id: 's', header: 'Ngày ký', kind: 'date', value: (a) => vnDate(a.signedOn) },
              { id: 'st', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone={SALE_APPENDIX_STATUS[a.status].tone}>{SALE_APPENDIX_STATUS[a.status].label}</Badge> },
              { id: 'act', header: '', kind: 'actions', cell: (a) => (
                <span className="flex justify-end">
                  {c.can.after && (a.status === 'DRAFT' || a.status === 'REJECTED') && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => api(`/api/sale/appendices/${a.id}/submit`, { method: 'POST' }).then(() => { toast.success('Đã trình duyệt phụ lục'); reload(); }, (e: Error) => toast.error(e.message))} />}
                  {a.approvalRequestId && <RowAction label="Xem hồ sơ duyệt" icon={<Files />} onClick={() => router.push(`/phe-duyet/${a.approvalRequestId}`)} />}
                </span>
              ) },
            ]} rows={c.appendices} rowKey={(a) => a.id} emptyText="Chưa có phụ lục" />
          )}
          {tab === 'transfer' && (
            <DataTable columns={[
              { id: 'f', header: 'Bên chuyển', value: (t) => t.from },
              { id: 't', header: 'Bên nhận', value: (t) => t.to },
              { id: 'p', header: 'Phí', kind: 'money', value: (t) => Number(t.fee) },
              { id: 's', header: 'Trạng thái', cell: (t) => <Badge tone={t.status === 'DONE' ? 'success' : t.status === 'IN_APPROVAL' ? 'warning' : 'neutral'}>{t.status === 'DONE' ? `Đã chuyển ${vnDate(t.doneOn)}` : t.status === 'IN_APPROVAL' ? 'Chờ duyệt' : t.status === 'REJECTED' ? 'Bị từ chối' : 'Đã rút'}</Badge> },
            ]} rows={c.transfers} rowKey={(t) => t.id} emptyText="Chưa có chuyển nhượng" />
          )}
          {tab === 'files' && <Attachments ownerType="salecontract" ownerId={c.id} canEdit={c.can.edit || c.can.sign || c.can.after} />}
          {tab === 'notes' && <SaleNotes entity="contract" id={c.id} />}
          {tab === 'approvals' && <SaleApprovals entity="contract" id={c.id} />}
          {tab === 'history' && <ChangeLog contract={c.id} />}
        </div>
      </div>
      <Dialog open={!!dialog} onOpenChange={(v) => !v && setDialog(null)}>
        {dialog === 'sign' && <SignForm c={c} today={today} onDone={() => { setDialog(null); reload(); }} />}
        {dialog === 'approve' && <ApproveSignForm c={c} today={today} onDone={() => { setDialog(null); reload(); }} />}
        {dialog === 'review' && <ReviewForm id={id} onDone={() => { setDialog(null); reload(); }} />}
        {dialog === 'appendix' && <AppendixForm id={id} total={Number(c.total)} onDone={() => { setDialog(null); reload(); setTab('appendix'); }} />}
        {dialog === 'transfer' && <TransferForm c={c} onDone={() => { setDialog(null); reload(); setTab('transfer'); }} />}
        {dialog === 'liquidate' && (c.ban
          ? <TerminationRequest contractId={c.id} title={`Đề nghị thanh lý ${c.contractNo ?? c.code}`} onDone={(t) => { setDialog(null); if (t) router.push(`/huy-coc-thanh-ly?id=${t}`); }} />
          : <LiquidateForm c={c} onDone={() => { setDialog(null); reload(); }} />)}
        {dialog === 'call' && <DebtCallForm projectCode={c.projectCode} unit={c.unit.code} description={`${c.customer.name} · còn phải thu ${dong(c.outstanding)}`} onDone={() => setDialog(null)} />}
      </Dialog>
    </>
  );
}

function Schedule({ c, canReceive, reload }: { c: Detail; canReceive: boolean; reload: () => void }) {
  const { data } = useData<{ items: { id: string; fine: string; late: number; interestNote: string }[] }>(c.status === 'SIGNED' ? `/api/sale/schedule?state=all&q=${encodeURIComponent(c.code)}` : null);
  // BR-KD-79: a Khối HĐMB earns interest at its own %/year after 90 free days; a Ban contract keeps the Điều 13 fine.
  const { data: li } = useData<{ rate: number | null; lateDays: number; freeMax: number; freeUsed: number; freeLeft: number; paidDays: number; total: string | null; label: string }>(c.status === 'SIGNED' && !c.ban ? `/api/sale/contracts/${c.id}/late-interest` : null);
  const [waiving, setWaiving] = useState<Installment | null>(null);
  const fine = new Map((data?.items ?? []).map((r) => [r.id, r]));
  const word = c.ban ? 'phạt' : 'lãi';
  return (
    <>
      {li && (
        <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 rounded-lg border border-border p-3 text-sm">
          <span>Lãi suất quá hạn <b>{li.rate === null ? '—' : `${li.rate.toLocaleString('vi-VN')}%/năm`}</b></span>
          <span>Ngày chậm lũy kế <b>{li.lateDays}</b></span>
          <span>Ngày miễn lãi đã dùng <b>{li.freeUsed}/{li.freeMax}</b> · còn <b>{li.freeLeft}</b></span>
          <span>Ngày chịu lãi <b>{li.paidDays}</b></span>
          <span>Tổng lãi chậm trả {li.total === null ? <b className="text-warning">{li.label}</b> : <b className="text-danger">{dong(li.total)}</b>}</span>
        </div>
      )}
      <DataTable columns={[
        { id: 'n', header: 'Đợt', kind: 'number', value: (i) => i.no },
        { id: 't', header: 'Nội dung', cell: (i) => <div>{i.title}{i.percent !== null && <span className="text-xs text-muted"> · {i.percent}%</span>}</div> },
        { id: 'd', header: 'Hạn', kind: 'date', cell: (i) => <span className={(fine.get(i.id)?.late ?? 0) > 0 ? 'font-medium text-danger' : ''}>{dueText(i.dueOn)}</span> },
        { id: 'a', header: 'Phải thu', kind: 'money', value: (i) => Number(i.amount) },
        { id: 'p', header: 'Đã thu', kind: 'money', value: (i) => Number(i.paidAmount) },
        { id: 'f', header: c.ban ? 'Phạt chậm' : 'Lãi chậm trả', kind: 'money', cell: (i) => (Number(fine.get(i.id)?.fine ?? 0) > 0 ? <span className="text-danger">{Number(fine.get(i.id)!.fine).toLocaleString('vi-VN')}</span> : fine.get(i.id)?.interestNote ? <span className="text-xs text-muted">{fine.get(i.id)!.interestNote}</span> : null) },
        { id: 'i', header: 'Hóa đơn', value: (i) => i.invoiceNo },
        ...(canReceive || c.can.after ? [{ id: 'w', header: '', kind: 'actions' as const, cell: (i: Installment) => (Number(fine.get(i.id)?.fine ?? 0) > 0 ? <Button size="sm" onClick={() => setWaiving(i)}>Miễn giảm {word}</Button> : null) }] : []),
      ]} rows={c.installments} rowKey={(i) => i.id} emptyText={c.status === 'SIGNED' ? 'Chưa có lịch thanh toán' : 'Lịch thanh toán lập khi ký hợp đồng'} />
      <Dialog open={!!waiving} onOpenChange={(v) => !v && setWaiving(null)}>{waiving && <WaiverForm inst={waiving} max={Number(fine.get(waiving.id)?.fine ?? 0)} onDone={() => { setWaiving(null); reload(); }} />}</Dialog>
    </>
  );
}

function WaiverForm({ inst, max, onDone }: { inst: Installment; max: number; onDone: () => void }) {
  const [amount, setAmount] = useState<number | null>(max);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/installments/${inst.id}/waive`, { method: 'POST', body: { amount, reason } }); toast.success('Đã trình miễn giảm phạt'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Miễn giảm phạt · đợt ${inst.no}`} description={`Tiền phạt còn lại ${dong(max)}`} footer={<Button variant="primary" disabled={busy || !amount || reason.trim().length < 5} onClick={save}>Trình duyệt</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số miễn giảm (đồng)" htmlFor="a"><MoneyInput id="a" value={amount} onChange={setAmount} /></Field>
        <Field label="Lý do" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function SignForm({ c, today, onDone }: { c: Detail; today: string; onDone: () => void }) {
  const [no, setNo] = useState('');
  const [on, setOn] = useState(today);
  const [method, setMethod] = useState('PAPER');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/contracts/${c.id}/sign`, { method: 'POST', body: { contractNo: no, signedOn: on, method } }); toast.success('Đã ký; lịch thanh toán đã lập'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Ký hợp đồng ${c.code}`} footer={<Button variant="primary" disabled={busy || no.trim().length < 3 || !on} onClick={save}>Ký</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số hợp đồng" htmlFor="n"><Input id="n" value={no} placeholder="01/2026/HĐMB-DHP" onChange={(e) => setNo(e.target.value)} /></Field>
        <Field label="Ngày ký" htmlFor="d"><DatePicker id="d" value={on} onChange={setOn} /></Field>
        <Field label="Hình thức ký" htmlFor="m"><Select id="m" value={method} options={[{ value: 'PAPER', label: 'Ký giấy' }, { value: 'DIGITAL', label: 'Chữ ký số' }]} onChange={setMethod} /></Field>
      </div>
    </DialogContent>
  );
}

/** BR-KD-55: the confirmation names what approving does; an empty number is issued as HDCH/HDLK.YYMM-xxxx. */
function ApproveSignForm({ c, today, onDone }: { c: Detail; today: string; onDone: () => void }) {
  const [no, setNo] = useState(c.contractNo ?? '');
  const [method, setMethod] = useState(c.signMethod ?? 'PAPER');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/contracts/${c.id}/approve-sign`, { method: 'POST', body: { contractNo: no.trim() || undefined, method } }); toast.success('Hợp đồng đã chuyển Đã ký; lịch thanh toán đã lập'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Duyệt & chuyển Đã ký ${c.contractNo ?? c.code}`} description={`Ngày ký là hôm nay ${vnDate(today)}; hạn các đợt thanh toán tính lại từ ngày này, căn chuyển «Đã ký hợp đồng». Hợp đồng đã ký chỉ thay đổi bằng phụ lục.`}
      footer={<Button variant="primary" disabled={busy} onClick={save}><PenLine />Duyệt & chuyển Đã ký</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Số hợp đồng" htmlFor="an"><Input id="an" value={no} placeholder="Để trống: hệ thống tự cấp" onChange={(e) => setNo(e.target.value)} /></Field>
        <Field label="Hình thức ký" htmlFor="am"><Select id="am" value={method} options={[{ value: 'PAPER', label: 'Ký giấy' }, { value: 'DIGITAL', label: 'Chữ ký số' }]} onChange={setMethod} /></Field>
      </div>
    </DialogContent>
  );
}

function ReviewForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async (ok: boolean) => {
    setBusy(true);
    try { await api(`/api/sale/contracts/${id}/review`, { method: 'POST', body: { ok, note } }); toast.success(ok ? 'Đã thông qua' : 'Đã trả lại'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Rà soát hợp đồng sửa khác mẫu" footer={<div className="flex gap-2"><Button disabled={busy || !note.trim()} onClick={() => send(false)}><Undo2 />Trả lại</Button><Button variant="primary" disabled={busy} onClick={() => send(true)}><Check />Thông qua</Button></div>}>
      <Field label="Ý kiến" htmlFor="n"><Textarea id="n" rows={4} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}

const APPENDIX_LEVELS = [{ value: 'HEAD_SALES', label: 'Trưởng phòng Kinh doanh' }, { value: 'BLOCK_DIRECTOR', label: 'Giám đốc Khối' }, { value: 'CHAIRMAN', label: 'Chủ tịch HĐQT' }];

function AppendixForm({ id, total, onDone }: { id: string; total: number; onDone: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [f, setF] = useState({ requestNo: '', valueBefore: total as number | null, valueAfter: null as number | null, newSchedule: '', approvalLevel: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/contracts/${id}/appendices`, { method: 'POST', body: { title, body, ...f } }); toast.success('Đã lập phụ lục, trình duyệt ở tab Phụ lục'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Phụ lục hợp đồng" size="lg" footer={<Button variant="primary" disabled={busy || title.trim().length < 3 || !f.approvalLevel} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Mã đề nghị" htmlFor="rq"><Input id="rq" value={f.requestNo} onChange={(e) => setF({ ...f, requestNo: e.target.value })} /></Field>
          <Field label="Cấp phê duyệt" htmlFor="lv"><Select id="lv" value={f.approvalLevel} onChange={(v) => setF({ ...f, approvalLevel: v })} placeholder="Chọn cấp duyệt" options={APPENDIX_LEVELS} /></Field>
          <Field label="Giá trị trước điều chỉnh" htmlFor="vb"><MoneyInput id="vb" value={f.valueBefore} onChange={(v) => setF({ ...f, valueBefore: v })} /></Field>
          <Field label="Giá trị sau điều chỉnh" htmlFor="va"><MoneyInput id="va" value={f.valueAfter} onChange={(v) => setF({ ...f, valueAfter: v })} /></Field>
        </div>
        <Field label="Tiêu đề" htmlFor="t"><Input id="t" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Tiến độ thanh toán mới" htmlFor="ns"><Textarea id="ns" rows={3} value={f.newSchedule} onChange={(e) => setF({ ...f, newSchedule: e.target.value })} placeholder="Đợt 3: 30 % khi nhận bàn giao…" /></Field>
        <Field label="Nội dung sửa đổi, bổ sung" htmlFor="b"><Textarea id="b" rows={8} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function TransferForm({ c, onDone }: { c: Detail; onDone: () => void }) {
  const [to, setTo] = useState<string | null>(null);
  const [fee, setFee] = useState<number | null>(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/contracts/${c.id}/transfer`, { method: 'POST', body: { toCustomerId: to, fee: fee ?? 0, note } }); toast.success('Đã trình Pháp chế và Giám đốc Khối'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Chuyển nhượng hợp đồng" description={`Bên chuyển: ${c.customer.name}`} footer={<Button variant="primary" disabled={busy || !to} onClick={save}>Trình duyệt</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Bên nhận chuyển nhượng" htmlFor="c"><SearchSelect id="c" value={to} load={customerOptions} onChange={(v) => setTo(v)} placeholder="Tìm khách hàng" /></Field>
        <Link href="/khach-hang?new=1" className="-mt-2 text-xs text-link underline">Thêm khách hàng mới</Link>
        <Field label="Phí chuyển nhượng (đồng)" htmlFor="f"><MoneyInput id="f" value={fee} onChange={setFee} /></Field>
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function LiquidateForm({ c, onDone }: { c: Detail; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState<number | null>(null);
  const [off, setOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/contracts/${c.id}/liquidate`, { method: 'POST', body: { reason, refund: refund ?? 0, offTerms: off } }); toast.success('Đã trình duyệt thanh lý'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Thanh lý ${c.contractNo ?? c.code}`} description={`Đã thu ${dong(c.paid)}`} footer={<Button variant="danger" disabled={busy || reason.trim().length < 5} onClick={save}>Trình duyệt</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Lý do" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field label="Số tiền hoàn trả (đồng)" htmlFor="m"><MoneyInput id="m" value={refund} onChange={setRefund} /></Field>
        <Checkbox checked={off} onChange={setOff}>Thanh lý ngoài điều khoản hợp đồng</Checkbox>
      </div>
    </DialogContent>
  );
}

/** QT-12 (a): the consultants sharing the deal, confirmed by the Giám đốc Ban before signing. */
function Shares({ contract, canEdit, onSaved }: { contract: Detail; canEdit: boolean; onSaved: () => void }) {
  const { data: people } = useData<{ userId: string; name: string }[]>(`/api/sale/ban/portfolio/${contract.projectCode}`);
  const [rows, setRows] = useState<{ userId: string; percent: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const name = (u: string) => people?.find((p) => p.userId === u)?.name ?? '—';
  const options = (people ?? []).map((p) => ({ value: p.userId, label: p.name }));
  const total = (rows ?? []).reduce((s, r) => s + (Number(r.percent.replace(',', '.')) || 0), 0);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/ban-commissions/shares/${contract.id}`, { method: 'PUT', body: { shares: rows!.map((r) => ({ userId: r.userId, percent: Number(r.percent.replace(',', '.')) })) } }); toast.success('Đã xác nhận tỷ lệ chia'); setRows(null); onSaved(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <CardHeader title="Chia hoa hồng" actions={canEdit && !rows && <Button size="sm" onClick={() => setRows(contract.shares.length ? contract.shares.map((x) => ({ userId: x.userId, percent: String(x.percent) })) : [{ userId: '', percent: '100' }])}><Users />Xác nhận tỷ lệ</Button>} />
      <CardContent>
        {!rows ? (
          <p className="text-sm">{contract.shares.length ? contract.shares.map((x) => `${name(x.userId)} ${x.percent.toLocaleString('vi-VN')} %`).join(' · ') : 'Người lập giao dịch hưởng toàn bộ'}</p>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_6rem] gap-2">
                <Select id={`sh${i}`} value={r.userId} options={options} onChange={(v) => setRows(rows.map((x, j) => (j === i ? { ...x, userId: v } : x)))} />
                <Input aria-label={`Tỷ lệ ${i + 1}`} inputMode="decimal" value={r.percent} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))} />
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={() => setRows([...rows, { userId: '', percent: '0' }])}>Thêm người</Button>
              <span className={Math.abs(total - 100) > 0.001 ? 'text-sm text-danger' : 'text-sm text-muted'}>Cộng {total.toLocaleString('vi-VN')} %</span>
              <Button size="sm" variant="primary" loading={busy} disabled={Math.abs(total - 100) > 0.001 || rows.some((r) => !r.userId)} onClick={save}>Lưu</Button>
              <Button size="sm" variant="ghost" onClick={() => setRows(null)}>Huỷ</Button>
            </div>
          </div>
        )}
      </CardContent>
    </>
  );
}

interface Terms {
  permanentAddress?: string; tempAddress?: string; requestOn?: string; coSpouse?: boolean; coName?: string; coIdNo?: string; coIdOn?: string; coIdBy?: string; jointDocNo?: string; jointDocOn?: string;
  sellerName?: string; sellerAddress?: string; sellerPhone?: string; sellerTaxCode?: string; sellerBankAccount?: string; sellerBank?: string; sellerRep?: string; sellerRepTitle?: string; sellerProxyNo?: string;
  buyerBankAccount?: string; buyerBank?: string; buyerTaxCode?: string; commissionAmount?: number; commissionPct?: number; allSigned?: boolean; lateMaint?: boolean; payMethod?: string;
  areaLand?: number; landPrice?: number; landAmount?: number; areaBuild?: number; buildPrice?: number; buildAmount?: number;
  basePricePerM2?: number; areaNet?: number; areaFloor?: number; cornerPct?: number; cornerAmount?: number; maintFee?: number; finishValue?: number; fireInsurance?: number; commonArea?: number; lateInterestPct?: number;
  planSignOn?: string; signPlace?: string; signStatus?: string;
}
const SIGN_STATUS = [{ value: 'NOT_CONTACTED', label: 'Chưa liên hệ' }, { value: 'CONTACTED', label: 'Đã liên hệ' }, { value: 'BOOKED', label: 'Đã hẹn' }, { value: 'NEED_PAPERS', label: 'Cần bổ sung hồ sơ' }, { value: 'SIGNED', label: 'Đã ký' }];
type TextKey = { [K in keyof Terms]-?: Terms[K] extends string | undefined ? K : never }[keyof Terms];
type NumKey = { [K in keyof Terms]-?: Terms[K] extends number | undefined ? K : never }[keyof Terms];

/** Their contract record: «Bên mua nhà ở», «Bên bán nhà ở», «Thông tin chi tiết» and the signing appointment, in their order. */
function TermsForm({ c, onSaved }: { c: Detail; onSaved: () => void }) {
  const [t, setT] = useState<Terms>(c.terms ?? {});
  const [busy, setBusy] = useState(false);
  // Read first, as the Khối's record opens; «Sửa» unlocks what this person may change.
  const [editing, setEditing] = useState(false);
  const mayEdit = c.can.edit || c.can.sign || (c.status === 'SIGNED' && c.can.after);
  const open = editing && (c.can.edit || c.can.sign);
  const late = editing && c.status === 'SIGNED' && c.can.after;
  const set = (p: Terms) => setT((x) => ({ ...x, ...p }));
  const txt = (k: TextKey, label: string, locked = !open) => <Field label={label} htmlFor={`t-${k}`}><Input id={`t-${k}`} disabled={locked} value={t[k] ?? ''} onChange={(e) => set({ [k]: e.target.value })} /></Field>;
  const day = (k: TextKey, label: string, locked = !open) => <Field label={label} htmlFor={`t-${k}`}><DatePicker id={`t-${k}`} disabled={locked} clearable value={t[k] ?? ''} onChange={(v) => set({ [k]: v || undefined })} /></Field>;
  const amt = (k: NumKey, label: string) => <Field label={label} htmlFor={`t-${k}`}><MoneyInput id={`t-${k}`} disabled={!open} value={t[k] ?? null} onChange={(v) => set({ [k]: v ?? undefined })} /></Field>;
  const num = (k: NumKey, label: string) => <Field label={label} htmlFor={`t-${k}`}><Input id={`t-${k}`} type="number" min={0} step="0.01" disabled={!open} value={t[k] ?? ''} onChange={(e) => set({ [k]: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>;
  const save = async () => {
    setBusy(true);
    // The payment steps live beside the terms but are saved by their own form.
    const { schedule: _, ...body } = t as Terms & { schedule?: unknown };
    try { await api(`/api/sale/contracts/${c.id}/terms`, { method: 'PUT', body }); toast.success('Đã lưu thông tin hợp đồng'); setEditing(false); onSaved(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const section = (title: string, children: React.ReactNode) => <Card><CardHeader title={title} /><CardContent><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div></CardContent></Card>;
  return (
    <div className="flex flex-col gap-4">
      {section('Bên mua nhà ở', <>
        <Field label="Khách hàng (chủ hợp đồng)" htmlFor="t-cust"><Input id="t-cust" disabled value={`${c.customer.name} · ${c.customer.phone}`} /></Field>
        <Field label="Số CCCD" htmlFor="t-cid"><Input id="t-cid" disabled value={c.customer.idNo} /></Field>
        <Field label="Địa chỉ liên hệ" htmlFor="t-caddr"><Input id="t-caddr" disabled value={c.customer.address} /></Field>
        {txt('permanentAddress', 'Hộ khẩu thường trú')}{txt('tempAddress', 'Hộ khẩu tạm trú')}{day('requestOn', 'Ngày đề nghị mua')}
        <div className="flex items-end pb-2"><Checkbox checked={!!t.coSpouse} disabled={!open} onChange={(v) => set({ coSpouse: v })}>Đồng sở hữu là vợ / chồng</Checkbox></div>
        {txt('coName', 'Đồng sở hữu')}{txt('coIdNo', 'Số CCCD người đồng sở hữu')}{day('coIdOn', 'Ngày cấp (người đồng sở hữu)')}{txt('coIdBy', 'Nơi cấp (người đồng sở hữu)')}
        {txt('jointDocNo', 'Số văn bản thỏa thuận sở hữu chung')}{day('jointDocOn', 'Ngày văn bản thỏa thuận sở hữu chung')}
        <Field label="Email" htmlFor="t-cmail"><Input id="t-cmail" disabled value={c.customer.email ?? ''} /></Field>
        {txt('buyerBankAccount', 'TK ngân hàng')}{txt('buyerBank', 'Tên ngân hàng')}{txt('buyerTaxCode', 'MST')}
      </>)}
      {section('Bên bán nhà ở', <>
        {txt('sellerName', 'Bên A')}{txt('sellerAddress', 'Địa chỉ liên hệ (bên bán)')}{txt('sellerPhone', 'Điện thoại (bên bán)')}{txt('sellerTaxCode', 'MST')}
        {txt('sellerBankAccount', 'TK ngân hàng (bên bán)')}{txt('sellerBank', 'Tên ngân hàng (bên bán)')}{txt('sellerRep', 'Người đại diện')}{txt('sellerRepTitle', 'Chức vụ')}{txt('sellerProxyNo', 'Giấy UQ số')}
      </>)}
      {section('Thông tin chi tiết', <>
        {amt('basePricePerM2', 'Giá nền (chưa VAT) đ/m²')}{num('areaNet', 'Diện tích nền (thông thủy) m²')}{num('areaFloor', 'Diện tích sàn m²')}
        {num('cornerPct', 'Hệ số góc %')}{amt('cornerAmount', 'Tiền hệ số góc')}{amt('maintFee', 'Phí bảo trì')}{amt('finishValue', 'Giá trị hoàn thiện')}
        {c.unit.kind === 'ROW_HOUSE' && <>{num('areaLand', 'Diện tích đất m²')}{amt('landPrice', 'Đơn giá đất đ/m²')}{amt('landAmount', 'Tiền sử dụng đất')}{num('areaBuild', 'Diện tích xây dựng m²')}{amt('buildPrice', 'Đơn giá xây dựng đ/m²')}{amt('buildAmount', 'Giá trị xây dựng')}</>}
        <div className="flex items-end pb-2"><Checkbox checked={!!t.lateMaint} disabled={!open && !late} onChange={(v) => set({ lateMaint: v })}>Tính lãi chậm trả cả phí bảo trì</Checkbox></div>
        {amt('commissionAmount', 'Tiền hoa hồng')}{num('commissionPct', 'Tỷ lệ hoa hồng (%)')}{txt('payMethod', 'Phương thức thanh toán')}
        <div className="flex items-end pb-2"><Checkbox checked={!!t.allSigned} disabled={!open && !late} onChange={(v) => set({ allSigned: v })}>Các bên đã ký</Checkbox></div>
        {amt('fireInsurance', 'Tiền bảo hiểm cháy nổ')}{amt('commonArea', 'Tiền diện tích chung')}{num('lateInterestPct', 'Lãi suất quá hạn (%/năm)')}
        <Field label="Tiền trước thuế" htmlFor="t-pre"><Input id="t-pre" disabled value={dong(String(Number(c.price) - Number(c.discount)))} /></Field>
        <Field label="Tiền thuế" htmlFor="t-vat"><Input id="t-vat" disabled value={dong(c.vatAmount)} /></Field>
        <Field label="Tổng tiền (giá trị hợp đồng)" htmlFor="t-tot"><Input id="t-tot" disabled value={dong(c.value)} /></Field>
      </>)}
      {section('Ký hợp đồng', <>
        {day('planSignOn', 'Ngày dự kiến ký', !open && !late)}{txt('signPlace', 'Địa điểm ký', !open && !late)}
        <Field label="Tình trạng lịch ký" htmlFor="t-ss">{open || late ? <Select id="t-ss" value={t.signStatus ?? ''} options={[{ value: '', label: 'Chưa ghi' }, ...SIGN_STATUS]} onChange={(v) => set({ signStatus: v || undefined })} /> : <Input id="t-ss" disabled value={SIGN_STATUS.find((x) => x.value === t.signStatus)?.label ?? ''} />}</Field>
      </>)}
      {mayEdit && (editing
        ? <div className="flex gap-2"><Button variant="primary" disabled={busy} onClick={save}>Lưu thông tin hợp đồng</Button><Button onClick={() => { setT(c.terms ?? {}); setEditing(false); }}>Hủy</Button></div>
        : <div><Button onClick={() => setEditing(true)}>Sửa</Button></div>)}
    </div>
  );
}

/** Their «Lập lịch thanh toán» before signing: each step a share of the total, due some days after signing or on a set date. */
function PlanEditor({ c, onSaved }: { c: Detail; onSaved: () => void }) {
  const [rows, setRows] = useState<Step[]>(c.plan.length ? c.plan : [{ title: 'Đợt 1', percent: 100, days: 0 }]);
  const [busy, setBusy] = useState(false);
  const can = c.can.edit || c.can.sign;
  // Rows set by amount are taken first; the percent rows share the rest (AC-KD-18).
  const pctRows = rows.filter((r) => !r.amount);
  const total = pctRows.reduce((t, r) => t + (Number(r.percent) || 0), 0);
  const amountSum = rows.reduce((t, r) => t + (r.amount ?? 0), 0);
  const valid = pctRows.length ? Math.abs(total - 100) <= 0.001 : Math.abs(Number(c.total) - amountSum) <= 2500;
  const set = (i: number, p: Partial<Step>) => setRows((xs) => xs.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/contracts/${c.id}/schedule`, { method: 'PUT', body: { rows: rows.map((r) => ({ title: r.title, percent: Number(r.percent), amount: r.amount || undefined, days: r.dueOn ? null : r.days ?? 0, dueOn: r.dueOn || null })) } }); toast.success('Đã lưu lịch thanh toán'); onSaved(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  // short list: the few payment steps of one contract.
  return (
    <div className="flex flex-col gap-3">
      <DataTable columns={[
        { id: 'n', header: 'Đợt', kind: 'number', value: (r) => rows.indexOf(r) + 1 },
        { id: 't', header: 'Nội dung', cell: (r) => <Input aria-label="Nội dung đợt" disabled={!can} value={r.title} onChange={(e) => set(rows.indexOf(r), { title: e.target.value })} /> },
        { id: 'p', header: '%', cell: (r) => <Input aria-label="Tỷ lệ" className="w-24" type="number" min={0} max={100} step="0.01" disabled={!can || !!r.amount} value={r.percent} onChange={(e) => set(rows.indexOf(r), { percent: Number(e.target.value) })} /> },
        { id: 'v', header: 'Giá trị (đồng)', kind: 'money', cell: (r) => (can ? <MoneyInput aria-label="Số tiền đợt" value={r.amount ?? Math.round(((Number(c.total) - amountSum) * (Number(r.percent) || 0)) / 100)} onChange={(v) => set(rows.indexOf(r), { amount: v || null })} /> : (r.amount ?? Math.round(((Number(c.total) - amountSum) * (Number(r.percent) || 0)) / 100)).toLocaleString('vi-VN')) },
        { id: 'd', header: 'Số ngày sau khi ký', cell: (r) => <Input aria-label="Số ngày sau khi ký" className="w-28" type="number" min={0} disabled={!can || !!r.dueOn} value={r.days ?? 0} onChange={(e) => set(rows.indexOf(r), { days: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /> },
        { id: 'o', header: 'Hoặc ngày dự kiến', cell: (r) => <DatePicker disabled={!can} clearable value={r.dueOn ?? ''} onChange={(v) => set(rows.indexOf(r), { dueOn: v || null })} /> },
        { id: 'x', header: '', kind: 'actions', cell: (r) => can && rows.length > 1 && <Button size="sm" variant="ghost" aria-label="Xoá đợt" onClick={() => setRows((xs) => xs.filter((x) => x !== r))}><Trash2 /></Button> },
      ]} rows={rows} rowKey={(r) => String(rows.indexOf(r))} />
      <div className="flex items-center gap-3">
        {can && <Button size="sm" onClick={() => setRows((xs) => [...xs, { title: `Đợt ${xs.length + 1}`, percent: Math.max(0, 100 - total), days: 0 }])}><FilePlus />Thêm đợt</Button>}
        <span className={valid ? 'text-sm text-muted' : 'text-sm text-danger'}>{pctRows.length ? `Tổng ${total.toLocaleString('vi-VN')}%` : `Tổng ${amountSum.toLocaleString('vi-VN')} đ, hợp đồng ${Number(c.total).toLocaleString('vi-VN')} đ`}</span>
        {can && <Button size="sm" variant="primary" disabled={busy || !valid} onClick={save}>Lưu lịch thanh toán</Button>}
      </div>
    </div>
  );
}
