'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, formatMoney, Input, MoneyInput, PageHeader, RowAction, Select, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { Banknote, CalendarPlus, Handshake, Pencil, Printer, Send, Store, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { printText, today } from '@/lib/sales';
import { LeaseForm, type LeaseTerms } from '../lease-form';
import { LEASE_TONE } from '../leases-screen';

interface Line { id: string; unitId: string; code: string; kind: string; group: string | null; rent: string; deposit: string; endedOn: string | null; term: number }
interface Period { id: string; no: number; fromOn: string; toOn: string; dueOn: string; amount: string; paidAmount: string; paidOn: string | null; bankRef: string; debt: boolean; late: number }
interface Item { item: string; state?: string; deduction?: number }
interface Detail extends Omit<LeaseTerms, 'lines'> {
  id: string; code: string; status: string; statusLabel: string; legacy: boolean; edited: boolean; option: string | null; optionLabel: string | null; optionNote: string; depositOn: string | null; depositRef: string; moneyBy: string | null;
  approvalRequestId: string | null; signedOn: string | null; createdBy: string | null; body: string; handover: { on: string; items: Item[]; electricity: number | null; water: number | null; note?: string } | null;
  extensions: { no: number; toOn: string; percent: number; status: string; requestId: string; signedOn: string | null }[];
  ending: { reason: string; returnedOn: string; signedOn: string; deductions: string; refund: string; requestId: string; refundOn?: string; refundRef?: string } | null;
  lines: Line[]; periods: Period[]; rules: { alertDays: number; extendDays: number };
  can: { edit: boolean; money: boolean; submit: boolean; withdraw: boolean; handover: boolean; receipt: boolean; option: boolean; extend: boolean; end: boolean; refund: boolean; files: boolean };
}
type Form = 'money' | 'handover' | 'option' | 'extend' | 'end' | 'refund' | { receipt: Period };
const ITEMS = ['Cửa, khóa, chìa khóa', 'Tường, trần, sàn', 'Hệ thống điện', 'Cấp thoát nước, thiết bị vệ sinh', 'Nội thất, thiết bị kèm theo', 'Vệ sinh'];
const OPTIONS = [{ value: 'RENEW', label: 'Gia hạn' }, { value: 'END', label: 'Thu hồi khi hết hạn' }, { value: 'SELL', label: 'Chào bán cho người thuê' }];

/** One lease (QT-08, QT-09): money confirmed, signed, handed over, rent per period, option, extension, liquidation. */
export function LeaseScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: l, reload } = useData<Detail>(`/api/sale/leases/${id}`);
  const [form, setForm] = useState<Form | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!l) return <Skeleton className="h-96" />;
  const done = () => { setForm(null); reload(); };
  const act = async (path: string, ok: string, method = 'POST') => {
    setBusy(true);
    try { await api(`/api/sale/leases/${id}${path}`, { method }); toast.success(ok); if (method === 'DELETE') router.push('/cho-thue'); else reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const sell = async (line: Line) => {
    try { const o = await api<{ id: string }>('/api/sale/lease-offers', { method: 'POST', body: { unitId: line.unitId } }); router.push(`/cho-thue?tab=offers&id=${o.id}`); } catch (e) { toast.error((e as Error).message); }
  };
  const print = (path: string) => printText(path).catch((e: Error) => toast.error(e.message));
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value}</span></div>;
  const lineCols: Column<Line>[] = [
    { id: 'code', header: 'Căn', kind: 'code', value: (x) => x.code },
    { id: 'kind', header: 'Loại', value: (x) => `${x.kind}${x.group ? ` · nhóm ${x.group}${x.term ? ` (tối đa ${x.term} tháng)` : ''}` : ''}` },
    { id: 'rent', header: 'Giá thuê / tháng', kind: 'money', value: (x) => Number(x.rent) },
    { id: 'deposit', header: 'Tiền cọc', kind: 'money', value: (x) => Number(x.deposit) },
    { id: 'ended', header: 'Rời hợp đồng', kind: 'date', value: (x) => x.endedOn },
    { id: 'act', header: '', kind: 'actions', cell: (x) => (l.status === 'ACTIVE' && !x.endedOn ? <RowAction label="Bán căn này" icon={<Store />} onClick={() => sell(x)} /> : null) },
  ];
  const periodCols: Column<Period>[] = [
    { id: 'no', header: 'Kỳ', kind: 'number', value: (p) => p.no },
    { id: 'range', header: 'Thời gian', value: (p) => `${formatDate(p.fromOn)} – ${formatDate(p.toOn)}` },
    { id: 'due', header: 'Hạn', kind: 'date', value: (p) => p.dueOn },
    { id: 'amount', header: 'Phải thu', kind: 'money', value: (p) => Number(p.amount) },
    { id: 'paid', header: 'Đã thu', kind: 'money', value: (p) => Number(p.paidAmount) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (p) => (p.paidOn ? <Badge tone="success">Đã thu {formatDate(p.paidOn)}</Badge> : p.debt ? <Badge tone="danger">Chuyển xử lý nợ</Badge> : p.late ? <Badge tone="danger">Quá hạn {p.late} ngày</Badge> : <Badge tone="neutral">Chưa đến hạn</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (p) => (
      <span className="flex justify-end">
        {!p.paidOn && <RowAction label="In thông báo thu tiền" icon={<Printer />} onClick={() => print(`/api/sale/leases/periods/${p.id}/notice`)} />}
        {!p.paidOn && l.can.receipt && <RowAction label="Ghi tiền về" icon={<Banknote />} onClick={() => setForm({ receipt: p })} />}
      </span>
    ) },
  ];
  if (editing) return (
    <>
      <PageHeader title={`Sửa hợp đồng thuê ${l.code}`} actions={<Button onClick={() => setEditing(false)}>Quay lại</Button>} />
      <LeaseForm lease={{ ...l, lines: l.lines.filter((x) => !x.endedOn) }} onDone={() => { setEditing(false); reload(); }} />
    </>
  );
  return (
    <>
      <PageHeader title={`Hợp đồng thuê ${l.code}`} description={`${l.tenantName} · ${l.statusLabel}`}
        actions={
          <div className="flex flex-wrap gap-2">
            {l.can.money && <Button variant="primary" onClick={() => setForm('money')}><Banknote />Xác nhận tiền cọc, kỳ đầu</Button>}
            {l.can.submit && <Button variant="primary" disabled={busy || !l.depositOn} onClick={() => act('/submit', l.edited ? 'Đã trình Pháp chế và Tổng giám đốc' : 'Đã trình Giám đốc Ban ký')}><Send />Trình ký</Button>}
            {l.can.withdraw && <Button disabled={busy} onClick={() => act('/withdraw', 'Đã rút về')}><Undo2 />Rút về</Button>}
            {l.can.handover && <Button variant="primary" onClick={() => setForm('handover')}><Handshake />Biên bản bàn giao</Button>}
            {l.can.option && <Button onClick={() => setForm('option')}>Phương án khi hết hạn</Button>}
            {l.can.extend && <Button onClick={() => setForm('extend')}><CalendarPlus />Gia hạn</Button>}
            {l.can.end && <Button onClick={() => setForm('end')}>Thanh lý</Button>}
            {l.can.refund && <Button variant="primary" onClick={() => setForm('refund')}><Banknote />Ghi hoàn cọc</Button>}
            {l.handover && <Button onClick={() => print(`/api/sale/leases/${id}/record`)}><Printer />In biên bản</Button>}
            {['ACTIVE', 'ENDING', 'ENDED'].includes(l.status) && <Button onClick={() => print(`/api/sale/leases/${id}/liquidation`)}><Printer />In biên bản thanh lý (BM-21)</Button>}
            {l.can.edit && <Button onClick={() => setEditing(true)}><Pencil />{l.legacy ? 'Cập nhật điều khoản' : 'Sửa'}</Button>}
            {l.can.edit && l.status === 'DRAFT' && <Button variant="ghost" disabled={busy} onClick={async () => { if (await confirm('Xoá hợp đồng thuê đang soạn?', { danger: true, confirmLabel: 'Xoá' })) await act('', 'Đã xoá', 'DELETE'); }}><Trash2 />Xoá</Button>}
          </div>
        } />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader title="Thông tin" />
          <CardContent>
            {row('Trạng thái', <Badge tone={LEASE_TONE[l.status]}>{l.statusLabel}</Badge>)}
            {l.legacy && row('Điều khoản bán', <Badge tone="warning">Hợp đồng cũ chưa có, bổ sung khi gia hạn</Badge>)}
            {l.edited && row('Nội dung', <Badge tone="warning">Khác mẫu</Badge>)}
            {row('Người thuê', `${l.tenantName}${l.tenantPhone ? ` · ${l.tenantPhone}` : ''}`)}
            {l.purpose && row('Mục đích', l.purpose)}
            {row('Thời hạn', `${formatDate(l.fromOn)} – ${l.toOn ? formatDate(l.toOn) : 'chưa rõ'}`)}
            {row('Kỳ thanh toán', l.payMonths === 1 ? 'Hằng tháng' : `${l.payMonths} tháng một lần`)}
            {l.depositOn && row('Tiền cọc về', `${formatDate(l.depositOn)} · ${l.depositRef} · ${l.moneyBy}`)}
            {l.signedOn && row('Ngày ký', formatDate(l.signedOn))}
            {l.optionLabel && row('Phương án khi hết hạn', `${l.optionLabel}${l.optionNote ? ` · ${l.optionNote}` : ''}`)}
            {l.extensions.map((e) => <div key={e.no}>{row(`Phụ lục gia hạn ${e.no}`, `đến ${formatDate(e.toOn)} · ${e.percent >= 0 ? '+' : ''}${e.percent} % · ${e.status === 'SIGNED' ? `ký ${formatDate(e.signedOn)}` : 'chờ duyệt'}`)}</div>)}
            {l.approvalRequestId && row('Phê duyệt', <Link className="text-link underline" href={`/phe-duyet/${l.approvalRequestId}`}>Xem hồ sơ duyệt</Link>)}
            {l.ending && row('Thanh lý', `${formatDate(l.ending.returnedOn)} · hoàn cọc ${formatMoney(l.ending.refund)}${l.ending.refundOn ? ` · đã hoàn ${formatDate(l.ending.refundOn)}` : ''}`)}
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4 lg:col-span-2">
          <Card>
            <CardHeader title={`Sản phẩm thuê (${l.lines.filter((x) => !x.endedOn).length} căn)`} />
            <DataTable columns={lineCols} rows={l.lines} rowKey={(x) => x.id} paging="local" emptyText="Chưa có căn" />
          </Card>
          <Card>
            <CardHeader title="Lịch thu tiền thuê" />
            <DataTable columns={periodCols} rows={l.periods} rowKey={(p) => p.id} paging="local" emptyText={l.toOn ? 'Chưa có kỳ thu' : 'Cập nhật ngày hết hạn và giá thuê để lập lịch thu'} />
          </Card>
          <Card>
            <CardHeader title="Hồ sơ: hợp đồng đã ký, ảnh hiện trạng khi bàn giao, chứng từ cọc, biên bản thanh lý đã ký" />
            <CardContent><Attachments ownerType="salelease" ownerId={id} canEdit={l.can.files} /></CardContent>
          </Card>
          {l.body && <Card><CardHeader title="Nội dung hợp đồng" /><CardContent><pre className="whitespace-pre-wrap text-sm">{l.body}</pre></CardContent></Card>}
        </div>
      </div>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>{form && <LeaseStep l={l} form={form} onDone={done} />}</Dialog>
    </>
  );
}

function LeaseStep({ l, form, onDone }: { l: Detail; form: Form; onDone: () => void }) {
  const [f, setF] = useState<Record<string, unknown>>({
    depositOn: today(), depositRef: '', firstRef: '', on: today(), electricity: null, water: null, note: '', option: l.option ?? '', toOn: '', percent: '0', saleClause: true,
    reason: '', returnedOn: today(), signedOn: '', refund: null, refundOn: today(), refundRef: '', amount: typeof form === 'object' ? Number(form.receipt.amount) - Number(form.receipt.paidAmount) : null, paidOn: today(), bankRef: '',
  });
  const [items, setItems] = useState<Item[]>(ITEMS.map((item) => ({ item, state: l.handover?.items.find((x) => x.item === item)?.state && form !== 'end' ? l.handover.items.find((x) => x.item === item)!.state : '', deduction: 0 })));
  const [busy, setBusy] = useState(false);
  const set = (patch: Record<string, unknown>) => setF((x) => ({ ...x, ...patch }));
  const s = (k: string) => String(f[k] ?? '');
  const n = (k: string) => (f[k] as number | null) ?? null;
  const deposit = l.lines.reduce((t, x) => t + Number(x.deposit), 0);
  const deductions = items.reduce((t, x) => t + (x.deduction ?? 0), 0);
  const spec: [string, string, Record<string, unknown>, boolean] =
    typeof form === 'object' ? [`Ghi tiền thuê kỳ ${form.receipt.no}`, `/periods/${form.receipt.id}/receipt`, { amount: f.amount, paidOn: f.paidOn, bankRef: f.bankRef }, !!f.amount && s('bankRef').trim().length >= 2]
      : form === 'money' ? ['Tiền cọc và kỳ thuê đầu đã về tài khoản', '/money', { depositOn: f.depositOn, depositRef: f.depositRef, firstRef: f.firstRef }, s('depositRef').trim().length >= 2 && s('firstRef').trim().length >= 2]
        : form === 'handover' ? ['Biên bản bàn giao cho người thuê', '/handover', { on: f.on, items, electricity: f.electricity, water: f.water, note: f.note }, !!f.on]
          : form === 'option' ? ['Phương án khi hết hạn', '/option', { option: f.option, note: f.note }, !!f.option]
            : form === 'extend' ? ['Phụ lục gia hạn', '/extend', { toOn: f.toOn, percent: Number(String(f.percent).replace(',', '.')) || 0, saleClause: f.saleClause }, !!f.toOn && !!f.saleClause]
              : form === 'end' ? ['Thanh lý hợp đồng thuê', '/end', { reason: f.reason, returnedOn: f.returnedOn, signedOn: f.signedOn, items, electricity: f.electricity, water: f.water, refund: f.refund }, s('reason').trim().length >= 5 && !!f.signedOn && f.refund !== null]
                : ['Ghi hoàn cọc', '/refund', { refundOn: f.refundOn, refundRef: f.refundRef }, !!f.refundOn];
  const [title, path, payload, ok] = spec;
  const save = async () => {
    setBusy(true);
    // A rent period's receipt lives under /leases/periods, not under the lease's own id.
    try { await api(typeof form === 'object' ? `/api/sale/leases${path}` : `/api/sale/leases/${l.id}${path}`, { method: 'POST', body: payload }); toast.success('Đã lưu'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const meters = (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Chỉ số điện" htmlFor="me"><MoneyInput id="me" value={n('electricity')} onChange={(v) => set({ electricity: v })} /></Field>
      <Field label="Chỉ số nước" htmlFor="mw"><MoneyInput id="mw" value={n('water')} onChange={(v) => set({ water: v })} /></Field>
    </div>
  );
  const rows = (withDeduction: boolean) => items.map((x, i) => (
    <div key={x.item} className="grid gap-2 sm:grid-cols-3">
      <Field label={x.item} htmlFor={`it${i}`}><Input id={`it${i}`} value={x.state ?? ''} placeholder="Tình trạng" onChange={(e) => setItems((xs) => xs.map((y, j) => (j === i ? { ...y, state: e.target.value } : y)))} /></Field>
      {withDeduction && <Field label="Khấu trừ (đồng)" htmlFor={`de${i}`}><MoneyInput id={`de${i}`} value={x.deduction || null} onChange={(v) => setItems((xs) => xs.map((y, j) => (j === i ? { ...y, deduction: v ?? 0 } : y)))} /></Field>}
    </div>
  ));
  return (
    <DialogContent title={title} size={form === 'handover' || form === 'end' ? 'lg' : 'md'} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {typeof form === 'object' && <>
          <Field label="Số tiền (đồng)" htmlFor="ra"><MoneyInput id="ra" value={n('amount')} onChange={(v) => set({ amount: v })} /></Field>
          <Field label="Ngày tiền về" htmlFor="rd"><DatePicker id="rd" value={s('paidOn')} onChange={(v) => set({ paidOn: v })} /></Field>
          <Field label="Mã giao dịch chuyển khoản" htmlFor="rb"><Input id="rb" value={s('bankRef')} onChange={(e) => set({ bankRef: e.target.value })} /></Field>
        </>}
        {form === 'money' && <>
          <p className="text-sm text-muted">Tiền cọc {formatMoney(deposit)} và kỳ 1 {formatMoney(l.periods[0]?.amount ?? 0)} chuyển khoản vào tài khoản công ty.</p>
          <Field label="Ngày tiền về" htmlFor="md"><DatePicker id="md" value={s('depositOn')} onChange={(v) => set({ depositOn: v })} /></Field>
          <Field label="Mã giao dịch tiền cọc" htmlFor="mr"><Input id="mr" value={s('depositRef')} onChange={(e) => set({ depositRef: e.target.value })} /></Field>
          <Field label="Mã giao dịch kỳ thuê đầu" htmlFor="mf"><Input id="mf" value={s('firstRef')} onChange={(e) => set({ firstRef: e.target.value })} /></Field>
        </>}
        {form === 'handover' && <>
          <Field label="Ngày bàn giao" htmlFor="ho"><DatePicker id="ho" value={s('on')} onChange={(v) => set({ on: v })} /></Field>
          {rows(false)}{meters}
          <Field label="Ghi chú" htmlFor="hn"><Textarea id="hn" rows={2} value={s('note')} onChange={(e) => set({ note: e.target.value })} /></Field>
          <p className="text-sm text-muted">Đính kèm ảnh hiện trạng vào hồ sơ hợp đồng trước khi lưu.</p>
        </>}
        {form === 'option' && <>
          <Field label="Phương án" htmlFor="op"><Select id="op" value={s('option')} options={OPTIONS} onChange={(v) => set({ option: v })} /></Field>
          <Field label="Ghi chú, đã báo người thuê" htmlFor="on"><Textarea id="on" rows={2} value={s('note')} onChange={(e) => set({ note: e.target.value })} /></Field>
        </>}
        {form === 'extend' && <>
          <Field label="Hết hạn mới" htmlFor="et"><DatePicker id="et" value={s('toOn')} onChange={(v) => set({ toOn: v })} /></Field>
          <Field label="Điều chỉnh giá thuê theo giá hiện hành (%)" htmlFor="ep"><Input id="ep" inputMode="decimal" value={s('percent')} onChange={(e) => set({ percent: e.target.value })} /></Field>
          <Checkbox checked={!!f.saleClause} onChange={(v) => set({ saleClause: v })}>Phụ lục giữ điều khoản bán{l.legacy ? ' (bổ sung cho hợp đồng cũ)' : ''}</Checkbox>
        </>}
        {form === 'end' && <>
          <Field label="Lý do" htmlFor="er"><Textarea id="er" rows={2} value={s('reason')} onChange={(e) => set({ reason: e.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ngày nhận lại" htmlFor="eo"><DatePicker id="eo" value={s('returnedOn')} onChange={(v) => set({ returnedOn: v })} /></Field>
            <Field label="Ngày ký biên bản thanh lý" htmlFor="es"><DatePicker id="es" value={s('signedOn')} onChange={(v) => set({ signedOn: v })} /></Field>
          </div>
          {rows(true)}{meters}
          <p className="text-sm text-muted">Tiền cọc {formatMoney(deposit)} · khấu trừ {formatMoney(deductions)}</p>
          <Field label="Hoàn lại người thuê (đồng)" htmlFor="ef"><MoneyInput id="ef" value={n('refund')} onChange={(v) => set({ refund: v })} /></Field>
          <Button size="sm" onClick={() => set({ refund: Math.max(0, deposit - deductions) })}>Tính: tiền cọc trừ khấu trừ</Button>
          <p className="text-sm text-muted">Đính kèm biên bản thanh lý đã ký vào hồ sơ; Giám đốc Ban duyệt trước khi hoàn cọc.</p>
        </>}
        {form === 'refund' && <>
          <p className="text-sm text-muted">Hoàn cọc {formatMoney(l.ending?.refund ?? 0)}</p>
          <Field label="Ngày hoàn" htmlFor="fo"><DatePicker id="fo" value={s('refundOn')} onChange={(v) => set({ refundOn: v })} /></Field>
          <Field label="Mã giao dịch chuyển khoản" htmlFor="fr"><Input id="fr" value={s('refundRef')} onChange={(e) => set({ refundRef: e.target.value })} /></Field>
        </>}
      </div>
    </DialogContent>
  );
}
