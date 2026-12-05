'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, formatDateTime, formatMoney, Input, MoneyInput, PageHeader, RecordSheet, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, Textarea, toast, useData, useList, type Column, type Tone } from '@home/ui';
import { FileSearch, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attachments, PendingFiles, uploadPending } from '@/components/attachments';
import { today, useSaleProject } from '@/lib/sales';

interface Repair {
  id: string; code: string; unit: string; requester: string; phone: string; sourceLabel: string; description: string; receivedAt: string; respondBy: string; respondedAt: string | null; priority: string | null; priorityLabel: string | null;
  payer: string | null; payerLabel: string | null; estimate: string; status: string; statusLabel: string; dueBy: string | null; doneAt: string | null; cost: string | null; respondLate: boolean; doneLate: boolean;
}
interface Quote { supplier: string; amount: number }
interface Item { item: string; contractor?: string; estimate: number; quotes?: Quote[] }
interface Detail extends Omit<Repair, 'unit'> {
  unit: { code: string; kind: string }; unitId: string; lease: { id: string; code: string; tenantName: string } | null; items: Item[]; note: string; approvalRequestId: string | null; photos: number; tenantConfirm: string; acceptedAt: string | null;
  rules: { quoteAbove: number; quotes: number; repairPhotos: number };
  can: { edit: boolean; respond: boolean; estimate: boolean; submit: boolean; done: boolean; accept: boolean; files: boolean };
}

const TONE: Record<string, Tone> = { OPEN: 'warning', ESTIMATED: 'info', IN_APPROVAL: 'warning', APPROVED: 'info', DONE: 'warning', ACCEPTED: 'success', REJECTED: 'danger', CLOSED: 'neutral' };
const STATUS = Object.entries({ OPEN: 'Mới tiếp nhận', ESTIMATED: 'Đã dự toán', IN_APPROVAL: 'Chờ duyệt chi phí', APPROVED: 'Đang thi công', DONE: 'Chờ nghiệm thu', ACCEPTED: 'Đã nghiệm thu', REJECTED: 'Không được duyệt', CLOSED: 'Chuyển bên khác xử lý' }).map(([value, label]) => ({ value, label }));
const SOURCES = [{ value: 'TENANT', label: 'Người thuê yêu cầu' }, { value: 'CHECK', label: 'Kiểm tra định kỳ' }, { value: 'SALE', label: 'Chuẩn bị bán, cho thuê' }];
const PRIORITY = [{ value: 'URGENT', label: 'Khẩn cấp (an toàn, rò nước, mất điện)' }, { value: 'NORMAL', label: 'Thông thường' }, { value: 'UPGRADE', label: 'Nâng cấp' }];
const PAYER = [{ value: 'BAN', label: 'Ban chịu' }, { value: 'TENANT', label: 'Người thuê chịu' }, { value: 'WARRANTY', label: 'Bảo hành nhà thầu' }, { value: 'BUILDING', label: 'Phần chung toà nhà' }];

/** QT-10 (BM-12): repairs answered within working hours, estimated with quotes, approved per the matrix, accepted with photos. */
export function RepairsScreen() {
  const { project, picker } = useSaleProject(true, 'BAN');
  const router = useRouter();
  const openId = useSearchParams().get('id');
  const list = useList<Repair, { items: Repair[]; total: number; canEdit: boolean }>('/api/sale/repairs', { id: 'receivedAt', dir: 'desc' }, { project });
  const [adding, setAdding] = useState(false);
  const cols: Column<Repair>[] = [
    { id: 'code', header: 'Số phiếu', kind: 'code', sortable: true, value: (t) => t.code },
    { id: 'unit', header: 'Căn', kind: 'code', value: (t) => t.unit },
    { id: 'description', header: 'Sự việc', cell: (t) => <div><div>{t.description}</div><div className="text-xs text-muted">{t.requester} · {t.sourceLabel}</div></div> },
    { id: 'priority', header: 'Mức', value: (t) => t.priorityLabel },
    { id: 'due', header: 'Hạn', cell: (t) => (!t.respondedAt ? <span className={t.respondLate ? 'font-medium text-danger' : ''}>Phản hồi {formatDateTime(t.respondBy)}</span> : t.dueBy && !t.doneAt ? <span className={t.doneLate ? 'font-medium text-danger' : ''}>Xong {formatDateTime(t.dueBy)}</span> : '—') },
    { id: 'estimate', header: 'Dự toán', kind: 'money', sortable: true, value: (t) => (Number(t.estimate) ? Number(t.estimate) : null) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (t) => <Badge tone={TONE[t.status]}>{t.statusLabel}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (t) => <RowAction label="Mở phiếu" icon={<FileSearch />} onClick={() => router.push(`/bao-tri?id=${t.id}`)} /> },
  ];
  return (
    <>
      <PageHeader title="Bảo trì, sửa chữa" description="Phản hồi trong giờ làm việc, khẩn cấp 24 giờ, thông thường 7 ngày" actions={picker} />
      <DataTable columns={cols} rows={list.rows} rowKey={(t) => t.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm số phiếu, mã căn, người yêu cầu…' }}
        filters={[{ id: 'status', label: 'Trạng thái', options: STATUS, ...list.filter('status') }, { id: 'late', label: 'Hạn', options: [{ value: 'true', label: 'Quá hạn' }], ...list.filter('late') }]}
        actions={list.data?.canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Tiếp nhận yêu cầu</Button>}
        onRowClick={(t) => router.push(`/bao-tri?id=${t.id}`)} emptyText="Chưa có phiếu bảo trì" />
      <Sheet open={adding} onOpenChange={setAdding}>{adding && project && <RepairForm project={project} onDone={() => { setAdding(false); list.reload(); }} />}</Sheet>
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/bao-tri')}>{openId && <RepairSheet id={openId} onChanged={list.reload} />}</Sheet>
    </>
  );
}

function RepairForm({ project, row, onDone }: { project: string; row?: Detail; onDone: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [f, setF] = useState({ unitId: row?.unitId ?? '', requester: row?.requester ?? '', phone: row?.phone ?? '', source: 'TENANT', description: row?.description ?? '' });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = () => (row ? api(`/api/sale/repairs/${row.id}`, { method: 'PATCH', body: f }) : api<{ id: string }>('/api/sale/repairs', { method: 'POST', body: f }).then((r) => uploadPending('salerepair', r.id, files)));
  return (
    <RecordSheet title={row ? `Sửa phiếu ${row.code}` : 'Tiếp nhận yêu cầu bảo trì'} canSave={!!f.unitId && f.requester.trim().length >= 2 && f.description.trim().length >= 5} onSave={save} saved="Đã lưu phiếu bảo trì"
      onDelete={row ? () => api(`/api/sale/repairs/${row.id}`, { method: 'DELETE' }) : undefined} onDone={onDone}>
      {!row && <Field label="Căn" htmlFor="ru"><SearchSelect id="ru" value={f.unitId} onChange={(v) => set({ unitId: v ?? '' })} load={(q) => api<{ items: { id: string; code: string; kind: string }[] }>(`/api/sale/units?project=${project}&size=20&q=${encodeURIComponent(q)}`).then((r) => r.items.map((u) => ({ value: u.id, label: `${u.code} · ${u.kind}` })))} placeholder="Tìm mã căn" /></Field>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Người yêu cầu" htmlFor="rr"><Input id="rr" value={f.requester} onChange={(e) => set({ requester: e.target.value })} /></Field>
        <Field label="Số điện thoại" htmlFor="rp"><Input id="rp" inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Nguồn" htmlFor="rs"><Select id="rs" value={f.source} options={SOURCES} onChange={(v) => set({ source: v })} /></Field>
      </div>
      <Field label="Mô tả sự việc" htmlFor="rd"><Textarea id="rd" rows={4} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
      {!row && <Field label="Tệp đính kèm" htmlFor="files"><PendingFiles id="files" files={files} onChange={setFiles} /></Field>}
    </RecordSheet>
  );
}

type Step = 'respond' | 'estimate' | 'done' | 'accept' | 'edit';

function RepairSheet({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data: t, reload } = useData<Detail>(`/api/sale/repairs/${id}`);
  const [step, setStep] = useState<Step | null>(null);
  const [busy, setBusy] = useState(false);
  if (!t) return <SheetContent title="Phiếu bảo trì"><Skeleton className="h-64" /></SheetContent>;
  const done = () => { setStep(null); reload(); onChanged(); };
  const submit = async () => {
    setBusy(true);
    try { await api(`/api/sale/repairs/${id}/submit`, { method: 'POST' }); toast.success('Đã trình duyệt chi phí'); done(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  if (step === 'edit') return <RepairForm project="" row={t} onDone={done} />;
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value}</span></div>;
  return (
    <SheetContent title={`Phiếu bảo trì ${t.code}`} description={t.statusLabel} size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {t.can.respond && <Button variant="primary" onClick={() => setStep('respond')}>Phản hồi, phân loại</Button>}
          {t.can.estimate && <Button onClick={() => setStep('estimate')}>Dự toán, báo giá</Button>}
          {t.can.submit && <Button variant="primary" disabled={busy} onClick={submit}>Trình duyệt chi phí</Button>}
          {t.can.done && <Button variant="primary" onClick={() => setStep('done')}>Ghi hoàn thành</Button>}
          {t.can.accept && <Button variant="primary" onClick={() => setStep('accept')}>Nghiệm thu</Button>}
          {t.can.edit && <Button onClick={() => setStep('edit')}>Sửa phiếu</Button>}
        </div>
      }>
      <div className="flex flex-col gap-4">
        <div>
          {row('Căn', `${t.unit.code} · ${t.unit.kind}`)}
          {t.lease && row('Hợp đồng thuê', <Link className="text-link underline" href={`/cho-thue/${t.lease.id}`}>{t.lease.code} · {t.lease.tenantName}</Link>)}
          {row('Người yêu cầu', `${t.requester}${t.phone ? ` · ${t.phone}` : ''} · ${t.sourceLabel}`)}
          {row('Tiếp nhận', formatDateTime(t.receivedAt))}
          {row('Phản hồi', t.respondedAt ? formatDateTime(t.respondedAt) : <span className={t.respondLate ? 'text-danger' : ''}>trước {formatDateTime(t.respondBy)}</span>)}
          {t.priorityLabel && row('Mức ưu tiên, bên chịu chi phí', `${t.priorityLabel} · ${t.payerLabel}`)}
          {t.dueBy && row('Hạn hoàn thành', <span className={t.doneLate ? 'text-danger' : ''}>{formatDateTime(t.dueBy)}</span>)}
          {t.doneAt && row('Hoàn thành, chi phí thực tế', `${formatDate(t.doneAt)} · ${formatMoney(t.cost)}`)}
          {t.acceptedAt && row('Nghiệm thu', `${formatDate(t.acceptedAt)}${t.tenantConfirm ? ` · người thuê ${t.tenantConfirm} xác nhận` : ''}`)}
          {t.approvalRequestId && row('Phê duyệt', <Link className="text-link underline" href={`/phe-duyet/${t.approvalRequestId}`}>Xem hồ sơ duyệt</Link>)}
        </div>
        <p className="whitespace-pre-wrap text-sm">{t.description}</p>
        {t.items.length > 0 && (
          <div>
            <h3 className="mb-1 text-base font-semibold text-navy">Dự toán {formatMoney(t.estimate)}</h3>
            {t.items.map((x, i) => <div key={i}>{row(`${x.item}${x.contractor ? ` · ${x.contractor}` : ''}`, `${formatMoney(x.estimate)}${x.quotes?.length ? ` · ${x.quotes.length} báo giá` : ''}`)}</div>)}
          </div>
        )}
        <div>
          <h3 className="mb-1 text-base font-semibold text-navy">Ảnh trước và sau, báo giá ({t.photos} tệp; nghiệm thu cần tối thiểu {t.rules.repairPhotos} ảnh)</h3>
          <Attachments ownerType="salerepair" ownerId={id} canEdit={t.can.files} onChange={reload} />
        </div>
      </div>
      <Dialog open={!!step} onOpenChange={(v) => !v && setStep(null)}>{step && <RepairStep t={t} step={step} onDone={done} />}</Dialog>
    </SheetContent>
  );
}

function RepairStep({ t, step, onDone }: { t: Detail; step: Step; onDone: () => void }) {
  const [f, setF] = useState({ priority: t.priority ?? '', payer: t.payer ?? '', note: '', doneOn: today(), cost: Number(t.estimate) || null as number | null, tenantConfirm: t.lease?.tenantName ?? '' });
  const [items, setItems] = useState<Item[]>(t.items.length ? t.items : [{ item: '', contractor: '', estimate: 0, quotes: [] }]);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const setItem = (i: number, patch: Partial<Item>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const needQuotes = (x: Item) => x.estimate > t.rules.quoteAbove;
  const spec: Record<Exclude<Step, 'edit'>, [string, Record<string, unknown>, boolean]> = {
    respond: ['Phản hồi và phân loại', { priority: f.priority, payer: f.payer, note: f.note }, !!f.priority && !!f.payer],
    estimate: ['Dự toán và báo giá', { items: items.map((x) => ({ ...x, quotes: (x.quotes ?? []).filter((q) => q.supplier.trim() && q.amount > 0) })) }, items.every((x) => x.item.trim().length >= 2 && (!needQuotes(x) || (x.quotes ?? []).filter((q) => q.supplier.trim() && q.amount > 0).length >= t.rules.quotes))],
    done: ['Ghi hoàn thành', { doneOn: f.doneOn, cost: f.cost }, f.cost !== null],
    accept: ['Nghiệm thu', { tenantConfirm: f.tenantConfirm, note: f.note }, !t.lease || f.tenantConfirm.trim().length >= 2],
  };
  const [title, payload, ok] = spec[step as Exclude<Step, 'edit'>];
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/repairs/${t.id}/${step}`, { method: 'POST', body: payload }); toast.success('Đã lưu'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={title} size={step === 'estimate' ? 'lg' : 'md'} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {step === 'respond' && <>
          <Field label="Mức ưu tiên" htmlFor="sp"><Select id="sp" value={f.priority} options={PRIORITY} onChange={(v) => set({ priority: v })} /></Field>
          <Field label="Bên chịu chi phí (theo hợp đồng thuê)" htmlFor="sy"><Select id="sy" value={f.payer} options={PAYER} onChange={(v) => set({ payer: v })} /></Field>
          <Field label="Nội dung đã phản hồi" htmlFor="sn"><Textarea id="sn" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
        </>}
        {step === 'estimate' && <>
          {items.map((x, i) => (
            <div key={i} className="flex flex-col gap-2 rounded-lg border border-border p-3">
              <div className="grid gap-2 sm:grid-cols-3">
                <Field label="Hạng mục" htmlFor={`ei${i}`}><Input id={`ei${i}`} value={x.item} onChange={(e) => setItem(i, { item: e.target.value })} /></Field>
                <Field label="Đơn vị thực hiện" htmlFor={`ec${i}`}><Input id={`ec${i}`} value={x.contractor ?? ''} onChange={(e) => setItem(i, { contractor: e.target.value })} /></Field>
                <Field label="Dự toán (đồng)" htmlFor={`ee${i}`}><MoneyInput id={`ee${i}`} value={x.estimate || null} onChange={(v) => setItem(i, { estimate: v ?? 0 })} /></Field>
              </div>
              {needQuotes(x) && Array.from({ length: Math.max(t.rules.quotes, x.quotes?.length ?? 0) }, (_, q) => (
                <div key={q} className="grid gap-2 sm:grid-cols-2">
                  <Field label={`Báo giá ${q + 1}: nhà cung cấp`} htmlFor={`qs${i}${q}`}><Input id={`qs${i}${q}`} value={x.quotes?.[q]?.supplier ?? ''} onChange={(e) => setItem(i, { quotes: Array.from({ length: Math.max(t.rules.quotes, x.quotes?.length ?? 0) }, (_, k) => (k === q ? { supplier: e.target.value, amount: x.quotes?.[k]?.amount ?? 0 } : x.quotes?.[k] ?? { supplier: '', amount: 0 })) })} /></Field>
                  <Field label="Số tiền (đồng)" htmlFor={`qa${i}${q}`}><MoneyInput id={`qa${i}${q}`} value={x.quotes?.[q]?.amount || null} onChange={(v) => setItem(i, { quotes: Array.from({ length: Math.max(t.rules.quotes, x.quotes?.length ?? 0) }, (_, k) => (k === q ? { supplier: x.quotes?.[k]?.supplier ?? '', amount: v ?? 0 } : x.quotes?.[k] ?? { supplier: '', amount: 0 })) })} /></Field>
                </div>
              ))}
              {items.length > 1 && <Button size="sm" variant="ghost" onClick={() => setItems((xs) => xs.filter((_, j) => j !== i))}><Trash2 />Bỏ hạng mục</Button>}
            </div>
          ))}
          <Button size="sm" onClick={() => setItems((xs) => [...xs, { item: '', contractor: '', estimate: 0, quotes: [] }])}><Plus />Thêm hạng mục</Button>
          <p className="text-sm text-muted">Hạng mục trên {formatMoney(t.rules.quoteAbove)} cần tối thiểu {t.rules.quotes} báo giá (đính kèm bản báo giá vào phiếu).</p>
        </>}
        {step === 'done' && <>
          <Field label="Ngày hoàn thành" htmlFor="dd"><DatePicker id="dd" value={f.doneOn} onChange={(v) => set({ doneOn: v })} /></Field>
          <Field label="Chi phí thực tế (đồng)" htmlFor="dc"><MoneyInput id="dc" value={f.cost} onChange={(v) => set({ cost: v })} /></Field>
        </>}
        {step === 'accept' && <>
          {t.lease && <Field label="Người thuê xác nhận nghiệm thu" htmlFor="at"><Input id="at" value={f.tenantConfirm} onChange={(e) => set({ tenantConfirm: e.target.value })} /></Field>}
          <Field label="Kết quả nghiệm thu" htmlFor="an"><Textarea id="an" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
          <p className="text-sm text-muted">Phiếu có {t.photos} tệp; cần tối thiểu {t.rules.repairPhotos} ảnh trước và sau khi sửa.</p>
        </>}
      </div>
    </DialogContent>
  );
}
