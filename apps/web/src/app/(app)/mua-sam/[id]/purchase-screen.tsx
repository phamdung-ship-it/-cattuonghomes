'use client';

import { api, Badge, Button, buttonVariants, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, Select, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { Boxes, PackageCheck, Receipt, Send, Star, Truck, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Attachments } from '@/components/attachments';
import { PURCHASE_STATE, type PurchaseRow } from '@/lib/purchase';
import { vnDate } from '@/lib/schedule';
import { SendTo } from '../purchases-screen';

interface Line { item: string; unit: string; qty: number; price: number; note: string }
interface Detail extends PurchaseRow {
  late: boolean; lines: Line[]; budget: string | null; createdBy: string; sentBy: string | null; orderedBy: string | null; receivedBy: string | null; quotesNeeded: number; split: number | null;
  rating: { quality: number; delivery: number; price: number; note: string } | null; spend: { id: string; code: string; status: string } | null;
  can: Record<'edit' | 'submit' | 'cancel' | 'send' | 'order' | 'receive' | 'bill' | 'rate', boolean>;
  canAsset: boolean;
  waiting?: { label: string; canDecide: boolean } | null;
}
type Open = 'send' | 'order' | 'receive' | 'rate' | null;
const today = () => new Date().toISOString().slice(0, 10);

/** One purchase from the need to the payment, with the next step for whoever is looking. */
export function PurchaseScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: p, reload } = useData<Detail>(`/api/purchases/${id}`);
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  if (!p) return <><PageHeader title="Mua sắm hành chính" /><Skeleton className="h-96" /></>;
  const done = () => { setOpen(null); reload(); };
  const cancel = async () => {
    if (!(await confirm(`Huỷ đề nghị ${p.code}?`, { danger: true, confirmLabel: 'Huỷ đề nghị' }))) return;
    try { await api(`/api/purchases/${id}/cancel`, { method: 'POST' }); toast.success('Đã huỷ'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const bill = async () => {
    setBusy(true);
    try { const r = await api<{ spendId: string; code: string }>(`/api/purchases/${id}/bill`, { method: 'POST' }); toast.success(`Đã lập ${r.code}, đính kèm hoá đơn rồi trình`); router.push(`/de-nghi-chi/${r.spendId}`); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  const cols: Column<Line>[] = [
    { id: 'item', header: 'Hàng hoá, dịch vụ', value: (l) => l.item },
    { id: 'unit', header: 'Đơn vị', value: (l) => l.unit },
    { id: 'qty', header: 'Số lượng', kind: 'number', value: (l) => l.qty.toLocaleString('vi-VN') },
    { id: 'price', header: 'Đơn giá dự kiến', kind: 'money', value: (l) => l.price },
    { id: 'total', header: 'Thành tiền', kind: 'money', value: (l) => Math.round(l.qty * l.price) },
  ];
  return (
    <>
      <PageHeader
        title={p.code}
        description={p.reason.split('\n')[0]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={PURCHASE_STATE[p.state].tone}>{PURCHASE_STATE[p.state].label}</Badge>
            {p.late && <Badge tone="danger">Trễ hạn</Badge>}
            {p.can.cancel && <Button size="sm" onClick={cancel}><XCircle />Huỷ đề nghị</Button>}
            {p.can.send && <Button size="sm" variant="primary" onClick={() => setOpen('send')}><Send />Chuyển phòng Mua hàng</Button>}
            {p.can.order && <Button size="sm" variant="primary" onClick={() => setOpen('order')}><Truck />Nhận đơn hàng</Button>}
            {p.can.receive && <Button size="sm" variant="primary" onClick={() => setOpen('receive')}><PackageCheck />Nghiệm thu</Button>}
            {p.can.bill && <Button size="sm" variant="primary" disabled={busy} onClick={bill}><Receipt />Lập đề nghị thanh toán</Button>}
            {p.can.rate && <Button size="sm" onClick={() => setOpen('rate')}><Star />Đánh giá nhà cung cấp</Button>}
            {p.canAsset && ['RECEIVED', 'BILLED'].includes(p.state) && <Button size="sm" onClick={() => router.push(`/tai-san?from=${id}`)}><Boxes />Ghi sổ tài sản</Button>}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          {p.split && <div className="rounded-lg border border-warning/40 bg-warning/5 p-4 text-sm">Bộ phận đã đề nghị {formatMoney(p.split)} trong 30 ngày, vượt ngưỡng 50 triệu một báo giá.</div>}
          {/* short list: the lines of one purchase request. */}
          <DataTable columns={cols} rows={p.lines} rowKey={(l) => `${l.item}|${l.unit}|${l.price}`} />
          {p.receiptNote && <section className="rounded-lg border border-border bg-card p-4 text-sm"><h3 className="mb-1 font-semibold text-navy">Nghiệm thu</h3><p className="whitespace-pre-line">{p.receiptNote}</p></section>}
          <section className="rounded-lg border border-border bg-card p-4">
            <h3 className="mb-2 text-sm font-semibold text-navy">Báo giá, đơn hàng, biên bản nhận hàng</h3>
            <Attachments ownerType="purchase" ownerId={id} canEdit={p.state !== 'CANCELLED'} />
          </section>
        </div>
        <aside className="flex flex-col gap-2 self-start rounded-lg border border-border bg-card p-4 text-sm">
          <Info label="Người đề nghị">{p.createdBy}</Info>
          <Info label="Dự kiến">{formatMoney(p.amount)} · cần trước {vnDate(p.neededBy)}</Info>
          {p.budget && <Info label="Dòng ngân sách">{p.budget}</Info>}
          {p.requestId && <Info label="Duyệt"><span className="flex flex-wrap items-center gap-2">{p.waiting && <Badge tone="warning">Chờ {p.waiting.label} duyệt</Badge>}<Link className={p.waiting?.canDecide ? buttonVariants({ variant: 'primary', size: 'sm' }) : 'text-primary underline'} href={`/phe-duyet/${p.requestId}`}>{p.waiting?.canDecide ? 'Duyệt hoặc từ chối' : 'Xem các bước duyệt'}</Link></span></Info>}
          {p.procureRef && <Info label="Số đề xuất mua hàng">{p.procureRef}{p.sentBy ? ` · ${p.sentBy}` : ''}</Info>}
          {p.orderNo && <Info label="Đơn hàng">{p.orderNo} · {vnDate(p.orderedOn)}</Info>}
          {p.supplier && <Info label="Nhà cung cấp">{p.supplier}{p.supplierTaxCode ? ` · MST ${p.supplierTaxCode}` : ''}</Info>}
          {p.orderAmount !== null && <Info label="Giá trị đơn hàng">{formatMoney(p.orderAmount)} · {p.quotes} báo giá</Info>}
          {p.receivedOn && <Info label="Đã nhận hàng">{vnDate(p.receivedOn)}{p.receivedBy ? ` · ${p.receivedBy}` : ''}</Info>}
          {p.spend && <Info label="Đề nghị thanh toán"><Link className="text-primary underline" href={`/de-nghi-chi/${p.spend.id}`}>{p.spend.code}</Link></Info>}
          {p.rating && <Info label="Đánh giá nhà cung cấp">Chất lượng {p.rating.quality} · giao hàng {p.rating.delivery} · giá {p.rating.price}</Info>}
        </aside>
      </div>
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open === 'send' && <SendTo rows={[p]} onDone={done} />}
        {open === 'order' && <Order p={p} onDone={done} />}
        {open === 'receive' && <Receive id={id} onDone={done} />}
        {open === 'rate' && <Rate id={id} onDone={done} />}
      </Dialog>
    </>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return <div><div className="text-xs text-muted">{label}</div><div className="text-navy">{children}</div></div>;
}

/** Steps 3–4: the order CTG-PROCURE approved. */
function Order({ p, onDone }: { p: Detail; onDone: () => void }) {
  const [f, setF] = useState({ orderNo: '', supplier: '', supplierTaxCode: '', amount: p.amount as number | null, quotes: '1', orderedOn: today() });
  const [busy, setBusy] = useState(false);
  const need = (f.amount ?? 0) > 50_000_000 ? 3 : 1;
  const save = async () => {
    setBusy(true);
    try { await api(`/api/purchases/${p.id}/order`, { method: 'POST', body: { ...f, quotes: Number(f.quotes) } }); toast.success('Đã ghi đơn hàng, người đề nghị đã có thông báo'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Nhận đơn hàng từ phòng Mua hàng" footer={<Button variant="primary" disabled={busy || f.orderNo.trim().length < 2 || f.supplier.trim().length < 2 || !f.amount} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Số đơn hàng" htmlFor="on"><Input id="on" value={f.orderNo} onChange={(e) => setF((x) => ({ ...x, orderNo: e.target.value }))} /></Field>
        <Field label="Ngày đặt hàng" htmlFor="od"><DatePicker id="od" value={f.orderedOn} onChange={(v) => setF((x) => ({ ...x, orderedOn: v }))} /></Field>
        <div className="sm:col-span-2"><Field label="Nhà cung cấp" htmlFor="sp"><Input id="sp" value={f.supplier} onChange={(e) => setF((x) => ({ ...x, supplier: e.target.value }))} /></Field></div>
        <Field label="Mã số thuế" htmlFor="tx"><Input id="tx" value={f.supplierTaxCode} onChange={(e) => setF((x) => ({ ...x, supplierTaxCode: e.target.value }))} /></Field>
        <Field label="Giá trị đơn hàng (gồm VAT)" htmlFor="am"><MoneyInput id="am" value={f.amount} onChange={(v) => setF((x) => ({ ...x, amount: v }))} /></Field>
        <Field label={`Số báo giá (cần ít nhất ${need})`} htmlFor="qu"><Select id="qu" value={f.quotes} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${n} báo giá` }))} onChange={(v) => setF((x) => ({ ...x, quotes: v }))} invalid={Number(f.quotes) < need} /></Field>
      </div>
    </DialogContent>
  );
}

function Receive({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ receivedOn: today(), ok: 'yes', note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/purchases/${id}/receive`, { method: 'POST', body: { receivedOn: f.receivedOn, ok: f.ok === 'yes', note: f.note } }); toast.success(f.ok === 'yes' ? 'Đã nghiệm thu' : 'Đã báo người mua'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Nghiệm thu hàng, dịch vụ" footer={<Button variant="primary" disabled={busy || (f.ok === 'no' && f.note.trim().length < 2)} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Ngày nhận" htmlFor="rv"><DatePicker id="rv" value={f.receivedOn} onChange={(v) => setF((x) => ({ ...x, receivedOn: v }))} /></Field>
          <Field label="Kết quả" htmlFor="ok"><Select id="ok" value={f.ok} options={[{ value: 'yes', label: 'Đạt, đủ hàng' }, { value: 'no', label: 'Chưa đạt' }]} onChange={(v) => setF((x) => ({ ...x, ok: v }))} /></Field>
        </div>
        <Field label="Ghi chú" htmlFor="nt"><Textarea id="nt" rows={3} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}

function Rate({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ quality: '4', delivery: '4', price: '4', note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ belowBar: boolean }>(`/api/purchases/${id}/rate`, { method: 'POST', body: { quality: Number(f.quality), delivery: Number(f.delivery), price: Number(f.price), note: f.note } });
      toast.success(r.belowBar ? 'Đã đánh giá; nhà cung cấp dưới chuẩn, loại 12 tháng' : 'Đã đánh giá');
      onDone();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  const scale = [5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${n} điểm` }));
  return (
    <DialogContent title="Đánh giá nhà cung cấp" footer={<Button variant="primary" disabled={busy} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Chất lượng" htmlFor="q"><Select id="q" value={f.quality} options={scale} onChange={(v) => setF((x) => ({ ...x, quality: v }))} /></Field>
        <Field label="Tiến độ giao" htmlFor="d"><Select id="d" value={f.delivery} options={scale} onChange={(v) => setF((x) => ({ ...x, delivery: v }))} /></Field>
        <Field label="Giá" htmlFor="p"><Select id="p" value={f.price} options={scale} onChange={(v) => setF((x) => ({ ...x, price: v }))} /></Field>
        <div className="sm:col-span-3"><Field label="Nhận xét" htmlFor="n"><Textarea id="n" rows={2} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field></div>
      </div>
    </DialogContent>
  );
}
