'use client';

import { api, Button, confirm, DatePicker, Field, formatMoney, Input, MoneyInput, PageHeader, QuantityInput, Select, Skeleton, SuggestInput, Textarea, toast, useData } from '@home/ui';
import { Plus, Save, Send, Trash2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { PendingFiles, uploadPending } from '@/components/attachments';
import { BudgetPanel } from '../../de-nghi-chi/spends-screen';

interface Line { item: string; unit: string; qty: string; price: number | null; note: string }
interface Detail { id: string; code: string; budgetLineId: string | null; reason: string; neededBy: string; lines: { item: string; unit: string; qty: number; price: number; note: string }[] }
/** Units office purchases are counted in; any other can still be typed. */
const UNITS = ['Cái', 'Chiếc', 'Bộ', 'Hộp', 'Thùng', 'Ram', 'Cuộn', 'Chai', 'Lít', 'Kg', 'Mét', 'm²', 'Tháng', 'Năm', 'Gói', 'Lần', 'Người'];
const blank = (): Line => ({ item: '', unit: '', qty: '1', price: null, note: '' });

/** QT-HC-02 step 1: what is needed, how much it should cost, by when, and which operating budget line pays for it. */
export function PurchaseForm() {
  const [files, setFiles] = useState<File[]>([]);
  const router = useRouter();
  const id = useSearchParams().get('id');
  const { data: cur } = useData<Detail>(id ? `/api/purchases/${id}` : null);
  const { data: opts } = useData<{ lines: { id: string; label: string; scope: string }[] }>('/api/finance/spends/options');
  const [f, setF] = useState({ budgetLineId: '', reason: '', neededBy: '' });
  const [rows, setRows] = useState<Line[]>([blank()]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!cur) return;
    setF({ budgetLineId: cur.budgetLineId ?? '', reason: cur.reason, neededBy: cur.neededBy });
    setRows(cur.lines.map((l) => ({ item: l.item, unit: l.unit, qty: String(l.qty), price: l.price, note: l.note })));
  }, [cur]);
  const total = rows.reduce((s, r) => s + Math.round(Number(r.qty || 0) * (r.price ?? 0)), 0);
  const ok = f.reason.trim().length >= 5 && !!f.neededBy && rows.length > 0 && rows.every((r) => r.item.trim().length >= 2 && r.unit.trim() && Number(r.qty) > 0 && r.price !== null);
  const setRow = (i: number, patch: Partial<Line>) => setRows((x) => x.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const save = async (submit: boolean) => {
    setBusy(true);
    try {
      const body = { ...f, budgetLineId: f.budgetLineId || null, lines: rows.map((r) => ({ item: r.item, unit: r.unit, qty: Number(r.qty), price: r.price ?? 0, note: r.note })) };
      const target = id ? (await api(`/api/purchases/${id}`, { method: 'PUT', body }), id) : (await api<{ id: string }>('/api/purchases', { method: 'POST', body })).id;
      if (!id) await uploadPending('purchase', target, files);
      if (submit) await api(`/api/purchases/${target}/submit`, { method: 'POST' });
      toast.success(submit ? 'Đã trình trưởng bộ phận duyệt' : 'Đã lưu nháp');
      router.push(submit ? `/mua-sam/${target}` : '/mua-sam');
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  const remove = async () => {
    if (!id || !(await confirm('Xoá đề nghị nháp này?', { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/purchases/${id}`, { method: 'DELETE' }); toast.success('Đã xoá'); router.push('/mua-sam'); } catch (e) { toast.error((e as Error).message); }
  };
  if (id && !cur) return <><PageHeader title="Đề nghị mua" /><Skeleton className="h-96" /></>;
  return (
    <>
      <PageHeader
        title={cur ? `Sửa ${cur.code}` : 'Đề nghị mua sắm'}
        actions={
          <div className="flex flex-wrap gap-2">
            {id && <Button size="sm" onClick={remove}><Trash2 />Xoá</Button>}
            <Button size="sm" disabled={busy || !ok} onClick={() => save(false)}><Save />Lưu nháp</Button>
            <Button size="sm" variant="primary" disabled={busy || !ok} onClick={() => save(true)}><Send />Trình duyệt</Button>
          </div>
        }
      />
      <div className="flex max-w-5xl flex-col gap-4">
        <section className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Nhu cầu, lý do mua" htmlFor="rs"><Textarea id="rs" rows={3} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field></div>
          <Field label="Cần trước ngày" htmlFor="nb"><DatePicker id="nb" value={f.neededBy} onChange={(v) => setF((x) => ({ ...x, neededBy: v }))} /></Field>
          <Field label="Dòng ngân sách" htmlFor="bl"><Select id="bl" value={f.budgetLineId || undefined} placeholder="Chọn dòng ngân sách hoạt động" options={(opts?.lines ?? []).filter((l) => l.scope === 'OPERATING').map((l) => ({ value: l.id, label: l.label }))} onChange={(v) => setF((x) => ({ ...x, budgetLineId: v }))} /></Field>
          {!id && <div className="sm:col-span-2"><Field label="Tệp đính kèm (báo giá, hình ảnh)" htmlFor="files"><PendingFiles id="files" files={files} onChange={setFiles} /></Field></div>}
          {f.budgetLineId && <div className="sm:col-span-2"><BudgetPanel line={f.budgetLineId} amount={String(total)} /></div>}
        </section>
        <section className="rounded-lg border border-border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-navy">Hàng hoá, dịch vụ</h3>
            <span className="text-sm text-muted">Tổng dự kiến <span className="font-semibold text-navy">{formatMoney(total)}</span></span>
          </div>
          <div className="flex flex-col gap-3">
            {rows.map((r, i) => (
              <div key={i} className="grid items-end gap-2 border-b border-border pb-3 last:border-0 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto]">
                <Field label="Tên hàng, dịch vụ" htmlFor={`it${i}`}><Input id={`it${i}`} value={r.item} onChange={(e) => setRow(i, { item: e.target.value })} /></Field>
                <Field label="Đơn vị" htmlFor={`un${i}`}><SuggestInput id={`un${i}`} value={r.unit} options={UNITS} onChange={(v) => setRow(i, { unit: v })} /></Field>
                <Field label="Số lượng" htmlFor={`qt${i}`}><QuantityInput id={`qt${i}`} value={r.qty} onChange={(v) => setRow(i, { qty: v })} /></Field>
                <Field label="Đơn giá dự kiến" htmlFor={`pr${i}`}><MoneyInput id={`pr${i}`} value={r.price} onChange={(v) => setRow(i, { price: v })} /></Field>
                <Button size="sm" aria-label="Bỏ dòng" disabled={rows.length === 1} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}><X /></Button>
              </div>
            ))}
          </div>
          <Button className="mt-3" size="sm" onClick={() => setRows((x) => [...x, blank()])}><Plus />Thêm dòng</Button>
        </section>
      </div>
    </>
  );
}
