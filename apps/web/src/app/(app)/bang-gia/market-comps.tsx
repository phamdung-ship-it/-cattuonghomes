'use client';

import { api, Badge, Button, DataTable, DatePicker, Field, Input, MoneyInput, RowAction, Select, Sheet, SheetContent, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { dong } from '@/lib/sales';

interface Comp { group: string; source: string; place: string; area: number; price: number; on: string; note: string }
interface Data { comps: Comp[]; groups: { group: string; comps: number; enough: boolean; market: number | null; proposed: number | null }[]; need: number; canEdit: boolean }
const GROUPS = ['A', 'B', 'C', 'D'].map((g) => ({ value: g, label: `Nhóm ${g}` }));

/** QT-02 step 1: comparable market prices per product group beside the round's own price per m², before the round goes to the CEO. */
export function MarketComps({ listId }: { listId: string }) {
  const { data, reload } = useData<Data>(`/api/sale/ban-stock/comps/${listId}`);
  const [open, setOpen] = useState<number | 'new' | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  const save = async (comps: Comp[]) => { try { await api(`/api/sale/ban-stock/comps/${listId}`, { method: 'PUT', body: { comps } }); toast.success('Đã lưu bảng so sánh'); setOpen(null); reload(); } catch (e) { toast.error((e as Error).message); } };
  const cols: Column<Comp & { i: number }>[] = [
    { id: 'g', header: 'Nhóm', kind: 'code', value: (c) => c.group },
    { id: 's', header: 'Nguồn', value: (c) => c.source },
    { id: 'p', header: 'Vị trí', value: (c) => c.place },
    { id: 'a', header: 'Diện tích (m²)', kind: 'number', value: (c) => c.area },
    { id: 'm', header: 'Giá / m² trước thuế', kind: 'money', value: (c) => c.price },
    { id: 'd', header: 'Ngày', kind: 'date', value: (c) => c.on },
    { id: 'x', header: '', kind: 'actions', cell: (c) => (data.canEdit ? <><RowAction label="Sửa" icon={<Pencil />} onClick={() => setOpen(c.i)} /><RowAction label="Bỏ" icon={<Trash2 />} onClick={() => save(data.comps.filter((_, k) => k !== c.i))} /></> : null) },
  ];
  return (
    <div className="flex flex-col gap-4">
      {/* short list: one row per product group of the round */}
      <DataTable rows={data.groups} rowKey={(g) => g.group} columns={[
        { id: 'g', header: 'Nhóm', kind: 'code', value: (g) => g.group },
        { id: 'n', header: 'Số giao dịch so sánh', kind: 'status', cell: (g) => <Badge tone={g.enough ? 'success' : 'warning'}>{g.comps}/{data.need}</Badge> },
        { id: 'm', header: 'Giá thị trường bình quân / m²', kind: 'money', value: (g) => g.market },
        { id: 'p', header: 'Giá niêm yết đề xuất / m²', kind: 'money', value: (g) => g.proposed },
        { id: 'd', header: 'Chênh lệch', kind: 'number', value: (g) => (g.market && g.proposed ? `${(((g.proposed - g.market) / g.market) * 100).toFixed(1)} %` : null) },
      ]} emptyText="Chưa có giá đề xuất hay giao dịch so sánh" />
      <DataTable columns={cols} rows={data.comps.map((c, i) => ({ ...c, i }))} rowKey={(c) => String(c.i)} paging="local"
        actions={data.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm giao dịch so sánh</Button>} emptyText={`Cần tối thiểu ${data.need} giao dịch hoặc tin rao cho mỗi nhóm`} />
      <Sheet open={open !== null} onOpenChange={(v) => !v && setOpen(null)}>
        {open !== null && <CompForm row={open === 'new' ? null : data.comps[open]!} onSave={(c) => save(open === 'new' ? [...data.comps, c] : data.comps.map((x, k) => (k === open ? c : x)))} />}
      </Sheet>
    </div>
  );
}

function CompForm({ row, onSave }: { row: Comp | null; onSave: (c: Comp) => void }) {
  const [c, setC] = useState<Comp>(row ?? { group: 'C', source: '', place: '', area: 0, price: 0, on: new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }), note: '' });
  return (
    <SheetContent title={row ? 'Sửa giao dịch so sánh' : 'Thêm giao dịch so sánh'} size="md">
      <div className="flex flex-col gap-4">
        <Field label="Nhóm sản phẩm" htmlFor="g"><Select id="g" value={c.group} options={GROUPS} onChange={(v) => setC({ ...c, group: v })} /></Field>
        <Field label="Nguồn (giao dịch, tin rao)" htmlFor="s"><Input id="s" value={c.source} onChange={(e) => setC({ ...c, source: e.target.value })} /></Field>
        <Field label="Vị trí" htmlFor="p"><Input id="p" value={c.place} onChange={(e) => setC({ ...c, place: e.target.value })} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Diện tích (m²)" htmlFor="a"><Input id="a" inputMode="decimal" value={c.area ? String(c.area) : ''} onChange={(e) => setC({ ...c, area: Number(e.target.value.replace(',', '.')) || 0 })} /></Field>
          <Field label="Giá / m² trước thuế" htmlFor="m"><MoneyInput id="m" value={c.price || null} onChange={(v) => setC({ ...c, price: v ?? 0 })} /></Field>
        </div>
        <Field label="Ngày" htmlFor="d"><DatePicker id="d" value={c.on} onChange={(v) => setC({ ...c, on: v })} /></Field>
        <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={c.note} onChange={(e) => setC({ ...c, note: e.target.value })} /></Field>
        <div className="flex justify-end"><Button variant="primary" disabled={c.source.trim().length < 2 || c.place.trim().length < 2 || !c.area || !c.price} onClick={() => onSave(c)}>Lưu</Button></div>
        <p className="text-xs text-muted">Giá thị trường tính bình quân theo nhóm: {dong(c.price)} / m².</p>
      </div>
    </SheetContent>
  );
}
