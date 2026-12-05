'use client';

import { api, apiUpload, Badge, Button, DataTable, Dialog, DialogContent, Field, formatDate, formatDateTime, MoneyInput, RecordSheet, RowAction, RowActions, SearchSelect, Sheet, SheetContent, Skeleton, Textarea, toast, useData, type Column, type Tone } from '@home/ui';
import { CheckCheck, FileUp, Pencil, Plus, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { customerOptions, dong } from '@/lib/sales';

interface Check { id: string; code: string; asOf: string; status: string; lineCount: number; note: string; financeNote: string; createdAt: string }
interface CheckDetail extends Check {
  diffs: { unitCode: string; kind: string; ledgerCost: string | null; systemCost: string | null }[]; matched: number; systemCount: number; lines: { unitCode: string; cost: number }[];
  can: { edit: boolean; send: boolean; confirm: boolean };
}
interface Bulk { id: string; code: string; customer: string; customerCode: string; units: { unitId: string; code: string; price: number }[]; total: number; terms: string; reason: string; status: string; validUntil: string | null; by: string }
interface Change { id: string; at: string; field: string; before: string | null; after: string | null; by: string }

const fail = (e: unknown) => toast.error((e as Error).message);
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
const CHECK: Record<string, { label: string; tone: Tone }> = { DRAFT: { label: 'Đang lập', tone: 'neutral' }, SENT: { label: 'Chờ Tài chính xác nhận', tone: 'warning' }, CONFIRMED: { label: 'Tài chính đã xác nhận', tone: 'success' } };
const DIFF: Record<string, string> = { COST: 'Giá vốn khác sổ', NOT_IN_SYSTEM: 'Có trong sổ, không có trên bảng hàng', NOT_IN_LEDGER: 'Có trên bảng hàng, không có trong sổ' };
const BULK: Record<string, { label: string; tone: Tone }> = { DRAFT: { label: 'Đang lập', tone: 'neutral' }, IN_APPROVAL: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Không duyệt', tone: 'danger' } };

/** QT-01 step 2: the stock against the accounting ledger, the differences confirmed by finance. */
export function Reconcile({ project, openId }: { project: string; openId: string | null }) {
  const { data, reload } = useData<{ items: Check[] }>(`/api/sale/ban-stock/checks?project=${project}`);
  const [open, setOpen] = useState<string | null>(openId);
  const add = async () => { try { const c = await api<{ id: string }>('/api/sale/ban-stock/checks', { method: 'POST', body: { projectCode: project, asOf: today() } }); reload(); setOpen(c.id); } catch (e) { fail(e); } };
  if (!data) return <Skeleton className="h-64" />;
  const cols: Column<Check>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (c) => c.code },
    { id: 'asOf', header: 'Số liệu đến ngày', kind: 'date', value: (c) => c.asOf },
    { id: 'n', header: 'Dòng sổ kế toán', kind: 'number', value: (c) => c.lineCount },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (c) => <Badge tone={CHECK[c.status]?.tone}>{CHECK[c.status]?.label}</Badge> },
  ];
  return (
    <>
      <DataTable columns={cols} rows={data.items} rowKey={(c) => c.id} paging="local" onRowClick={(c) => setOpen(c.id)} actions={<Button size="sm" variant="primary" onClick={add}><Plus />Lập bảng đối chiếu</Button>} emptyText="Chưa đối chiếu với sổ kế toán" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <CheckSheet id={open} onChanged={reload} />}</Sheet>
    </>
  );
}

function CheckSheet({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data, reload } = useData<CheckDetail>(`/api/sale/ban-stock/checks/${id}`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data) return <SheetContent title="Đối chiếu tồn kho" size="lg"><Skeleton className="h-64" /></SheetContent>;
  const done = () => { reload(); onChanged(); };
  const upload = async (f: File | undefined) => { if (!f) return; setBusy(true); try { const form = new FormData(); form.append('file', f); const r = await apiUpload<{ lines: number }>(`/api/sale/ban-stock/checks/${id}/import`, form, () => undefined); toast.success(`Đã nạp ${r.lines} dòng`); done(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const post = async (path: string, ok: string, body: object = {}) => { setBusy(true); try { await api(path, { method: 'POST', body }); toast.success(ok); done(); } catch (e) { fail(e); } finally { setBusy(false); } };
  const remove = async () => { try { await api(`/api/sale/ban-stock/checks/${id}`, { method: 'DELETE' }); toast.success('Đã xoá'); onChanged(); } catch (e) { fail(e); } };
  const cols: Column<CheckDetail['diffs'][number]>[] = [
    { id: 'u', header: 'Mã căn', kind: 'code', value: (d) => d.unitCode },
    { id: 'k', header: 'Chênh lệch', value: (d) => DIFF[d.kind] },
    { id: 'l', header: 'Giá vốn trong sổ', kind: 'money', value: (d) => (d.ledgerCost === null ? null : Number(d.ledgerCost)) },
    { id: 's', header: 'Giá vốn trên hệ thống', kind: 'money', value: (d) => (d.systemCost === null ? null : Number(d.systemCost)) },
  ];
  return (
    <SheetContent title={`Đối chiếu ${data.code} · số liệu đến ${formatDate(data.asOf)}`} size="lg">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={CHECK[data.status]?.tone}>{CHECK[data.status]?.label}</Badge>
          <span className="text-sm text-muted">{data.lines.length} dòng sổ · {data.systemCount} căn trên bảng hàng · {data.matched} khớp · {data.diffs.length} chênh lệch</span>
        </div>
        {data.can.edit && (
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border-strong px-3 py-1.5 text-sm"><FileUp className="size-4" />Nạp tệp sổ kế toán (cột «Mã căn», «Giá vốn»)<input type="file" accept=".xlsx" className="hidden" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} /></label>
            {data.can.send && <Button size="sm" variant="primary" loading={busy} disabled={!data.lines.length} onClick={() => post(`/api/sale/ban-stock/checks/${id}/send`, 'Đã gửi Tài chính')}><Send />Gửi Tài chính</Button>}
            <Button size="sm" variant="ghost" onClick={remove}><Trash2 />Xoá bảng</Button>
          </div>
        )}
        {/* short list: only the differences of one reconciliation */}
        <DataTable columns={cols} rows={data.diffs} rowKey={(d) => `${d.unitCode}-${d.kind}`} emptyText={data.lines.length ? 'Khớp toàn bộ với sổ kế toán' : 'Chưa có số liệu sổ kế toán'} />
        {data.financeNote && <p className="text-sm text-text-2">Tài chính: {data.financeNote}</p>}
        {data.can.confirm && (
          <>
            <Field label="Ý kiến xác nhận của Tài chính" htmlFor="fn"><Textarea id="fn" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <div><Button variant="primary" loading={busy} disabled={note.trim().length < 2} onClick={() => post(`/api/sale/ban-stock/checks/${id}/confirm`, 'Đã xác nhận', { note })}><CheckCheck />Xác nhận chênh lệch</Button></div>
          </>
        )}
      </div>
    </SheetContent>
  );
}

/** QT-02 (a): a price of its own for one customer buying several units, to the CEO. */
export function BulkDeals({ project }: { project: string }) {
  const { data, reload } = useData<{ items: Bulk[]; canEdit: boolean; bulkUnits: number }>(`/api/sale/ban-stock/bulk?project=${project}`);
  const [open, setOpen] = useState<Bulk | 'new' | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  const post = async (path: string, ok: string) => { try { await api(path, { method: 'POST' }); toast.success(ok); reload(); } catch (e) { fail(e); } };
  const remove = async (b: Bulk) => { try { await api(`/api/sale/ban-stock/bulk/${b.id}`, { method: 'DELETE' }); toast.success('Đã xoá'); reload(); } catch (e) { fail(e); } };
  const cols: Column<Bulk>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (b) => b.code },
    { id: 'c', header: 'Khách hàng', value: (b) => b.customer },
    { id: 'u', header: 'Sản phẩm', value: (b) => b.units.map((u) => u.code).join(', ') },
    { id: 't', header: 'Tổng trước thuế', kind: 'money', value: (b) => b.total },
    { id: 'v', header: 'Hiệu lực đến', kind: 'date', value: (b) => b.validUntil },
    { id: 's', header: 'Trạng thái', kind: 'status', cell: (b) => <Badge tone={BULK[b.status]?.tone}>{BULK[b.status]?.label}</Badge> },
    { id: 'a', header: '', kind: 'actions', cell: (b) => (data.canEdit && b.status === 'DRAFT' ? (
      <RowActions>
        <RowAction label="Trình Tổng giám đốc" icon={<Send />} onClick={() => post(`/api/sale/ban-stock/bulk/${b.id}/submit`, 'Đã trình duyệt')} />
        <RowAction label="Sửa" icon={<Pencil />} onClick={() => setOpen(b)} />
        <RowAction label="Xoá" icon={<Trash2 />} onClick={() => remove(b)} />
      </RowActions>
    ) : null) },
  ];
  return (
    <>
      <DataTable columns={cols} rows={data.items} rowKey={(b) => b.id} paging="local" onRowClick={data.canEdit ? (b) => b.status === 'DRAFT' && setOpen(b) : undefined}
        actions={data.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Lập phương án giá</Button>} emptyText={`Khách mua từ ${data.bulkUnits} sản phẩm có phương án giá riêng, không theo khung chiết khấu lẻ`} />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <BulkForm project={project} row={open === 'new' ? null : open} min={data.bulkUnits} onDone={() => { setOpen(null); reload(); }} />}</Sheet>
    </>
  );
}

function BulkForm({ project, row, min, onDone }: { project: string; row: Bulk | null; min: number; onDone: () => void }) {
  const [customerId, setCustomerId] = useState('');
  const [customer, setCustomer] = useState(row?.customer ?? '');
  const [items, setItems] = useState<{ unitId: string; code: string; price: number | null }[]>(row?.units.map((u) => ({ ...u })) ?? []);
  const [terms, setTerms] = useState(row?.terms ?? '');
  const [reason, setReason] = useState(row?.reason ?? '');
  const units = async (q: string) => (await api<{ items: { id: string; code: string }[] }>(`/api/sale/stock/units?project=${project}&q=${encodeURIComponent(q)}&size=20`)).items.map((u) => ({ value: u.id, label: u.code }));
  const body = { items: items.map((i) => ({ unitId: i.unitId, price: i.price ?? 0 })), terms, reason };
  return (
    <RecordSheet title={row ? `Phương án ${row.code}` : 'Phương án giá khi một khách mua nhiều sản phẩm'} canSave={(!!row || !!customerId) && items.length >= min && items.every((i) => (i.price ?? 0) > 0) && reason.trim().length >= 5}
      onSave={() => (row ? api(`/api/sale/ban-stock/bulk/${row.id}`, { method: 'PATCH', body }) : api('/api/sale/ban-stock/bulk', { method: 'POST', body: { ...body, projectCode: project, customerId } }))} saved="Đã lưu phương án" onDone={onDone}>
      {row ? <p className="text-sm text-text-2">Khách hàng: {customer}</p> : <Field label="Khách hàng" htmlFor="c"><SearchSelect id="c" value={customerId} label={customer} load={customerOptions} onChange={(v, o) => { setCustomerId(v ?? ''); setCustomer(o?.label ?? ''); }} placeholder="Tìm tên, điện thoại, mã khách" /></Field>}
      <Field label="Thêm sản phẩm" htmlFor="u"><SearchSelect id="u" value={null} load={units} onChange={(v, o) => v && !items.some((i) => i.unitId === v) && setItems([...items, { unitId: v, code: o?.label ?? '', price: null }])} placeholder="Tìm mã căn" /></Field>
      {items.map((it, i) => (
        <div key={it.unitId} className="grid grid-cols-[6rem_1fr_auto] items-end gap-2">
          <span className="pb-2 text-sm font-medium text-navy">{it.code}</span>
          <Field label="Giá trước thuế" htmlFor={`p${i}`}><MoneyInput id={`p${i}`} value={it.price} onChange={(v) => setItems(items.map((x, k) => (k === i ? { ...x, price: v } : x)))} /></Field>
          <Button size="icon" variant="ghost" title="Bỏ" onClick={() => setItems(items.filter((_, k) => k !== i))}><Trash2 /></Button>
        </div>
      ))}
      <p className="text-sm text-muted">{items.length} sản phẩm · tổng {dong(items.reduce((s, i) => s + (i.price ?? 0), 0))} (tối thiểu {min} sản phẩm)</p>
      <Field label="Điều kiện thanh toán" htmlFor="t"><Textarea id="t" rows={2} value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
      <Field label="Lý do, căn cứ" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </RecordSheet>
  );
}

/** Quy chế Ban Điều 23.4: price, status and debt before and after on a unit or a contract. */
export function ChangeLog({ unit, contract }: { unit?: string; contract?: string }) {
  const { data } = useData<{ items: Change[] }>(`/api/sale/ban-data/changes?${unit ? `unit=${unit}` : `contract=${contract}`}`);
  const show = (v: string | null) => (v === null ? '—' : /^\d{4,}$/.test(v) ? dong(v) : /^\d{4}-\d{2}-\d{2}$/.test(v) ? formatDate(v) : v);
  const cols: Column<Change>[] = [
    { id: 'at', header: 'Lúc', value: (c) => formatDateTime(c.at) },
    { id: 'f', header: 'Nội dung', value: (c) => c.field },
    { id: 'b', header: 'Trước', value: (c) => show(c.before) },
    { id: 'a', header: 'Sau', value: (c) => show(c.after) },
    { id: 'by', header: 'Người thực hiện', value: (c) => c.by },
  ];
  if (!data) return <Skeleton className="h-32" />;
  return <DataTable columns={cols} rows={data.items} rowKey={(c) => c.id} paging="local" emptyText="Chưa có thay đổi giá, trạng thái hay công nợ" />;
}

export function ChangeLogDialog({ unit, title, onClose }: { unit: string; title: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={`Lịch sử thay đổi · ${title}`} size="lg"><ChangeLog unit={unit} /></DialogContent>
    </Dialog>
  );
}

