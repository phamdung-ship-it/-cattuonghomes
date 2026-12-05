'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, downloadXlsx, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, Select, Sheet, SuggestInput, Textarea, toast, useList, type Column, type Option } from '@home/ui';
import { ChevronDown, ChevronRight, FileDown, Files, FileSpreadsheet, FileText, Lock, LockOpen, Pencil, Plus, Printer, Rocket, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { dong, tally, UNIT_STATUS, useLedgerSource, useSaleProject, type UnitStatus } from '@/lib/sales';
import { remember } from '@/lib/schedule';
import { UnitSheet } from '../bang-hang/unit-history';

interface Unit {
  id: string; projectCode: string; workCode: string | null; block: string; floor: number | null; code: string; kind: string; bedrooms: number | null; landArea: number | null; floorArea: number | null;
  direction: string; view: string; listPrice: number | null; status: UnitStatus; note: string;
  basePrice: number | null; pretax: number | null; vatPct: number | null; taxAmount: number | null; priceNet: number | null; maintFee: number | null; finishValue: number | null; totalPrice: number | null;
  position: string; doorDir: string; balconyDir: string; handoverPlan: string;
}
/** The API prints at most this many units into one file. */
const MAX_BATCH = 100;
interface Data { items: Unit[]; total: number; ledgerCount: number; blocks: string[]; byBlock: { block: string; units: number; landArea: number; floorArea: number; value: number }[]; kinds: string[]; statuses: Option[]; totals: Record<'landArea' | 'floorArea' | 'pretax' | 'taxAmount' | 'priceNet' | 'maintFee' | 'finishValue' | 'totalPrice', string> }

/** MD07: the units and lots of a project, put on sale from here once the round in force prices them. */
export function ProductsScreen({ canEdit, canBook, canLease }: { canEdit: boolean; canBook: boolean; canLease: boolean }) {
  const { project: picked0, projects } = useSaleProject(false);
  // Their catalogue opens on every project.
  const [all, setAll] = useState(true);
  const project = all ? '' : picked0;
  const ledger = useLedgerSource();
  const list = useList<Unit, Data>('/api/sale/units', { id: 'code', dir: 'asc' }, { project, source: ledger.source });
  const [editing, setEditing] = useState<Unit | 'new' | null>(null);
  const [opened, setOpened] = useState<Unit | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const router = useRouter();
  const d = list.data;
  const launch = async () => {
    try { const r = await api<{ launched: number }>('/api/sale/units/launch', { method: 'POST', body: { unitIds: [...picked] } }); toast.success(`Đã mở bán ${r.launched} sản phẩm`); setPicked(new Set()); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const block = async (u: Unit, blocked: boolean) => {
    try { await api(`/api/sale/units/${u.id}/block`, { method: 'POST', body: { blocked } }); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const remove = async (u: Unit) => {
    if (!(await confirm(`Xoá sản phẩm ${u.code}?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/sale/units/${u.id}`, { method: 'DELETE' }); toast.success('Đã xoá'); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Unit>[] = [
    { id: 'code', header: 'Mã căn hộ', kind: 'code', value: (u) => u.code, sortable: true, footer: d ? `Tổng ${d.total} căn` : undefined },
    { id: 'block', header: 'Tòa', value: (u) => u.block, sortable: true },
    { id: 'floor', header: 'Tầng', kind: 'number', value: (u) => u.floor, sortable: true },
    { id: 'land', header: 'Diện tích xây dựng', kind: 'number', value: (u) => u.landArea, footer: tally(d?.totals.landArea) },
    { id: 'area', header: 'Diện tích thông thủy', kind: 'number', value: (u) => u.floorArea, footer: tally(d?.totals.floorArea) },
    { id: 'base', header: 'Đơn giá nền', kind: 'money', value: (u) => u.basePrice },
    { id: 'pretax', header: 'Tổng tiền trước thuế', kind: 'money', value: (u) => u.pretax, footer: tally(d?.totals.pretax) },
    { id: 'vat', header: '% thuế', kind: 'number', value: (u) => u.vatPct },
    { id: 'tax', header: 'Tổng tiền thuế', kind: 'money', value: (u) => u.taxAmount, footer: tally(d?.totals.taxAmount) },
    { id: 'net', header: 'Tổng giá trị sau thuế', kind: 'money', value: (u) => u.priceNet, footer: tally(d?.totals.priceNet) },
    { id: 'maint', header: 'Phí bảo trì 2%', kind: 'money', value: (u) => u.maintFee, footer: tally(d?.totals.maintFee) },
    { id: 'finish', header: 'Giá trị hoàn thiện căn hộ', kind: 'money', value: (u) => u.finishValue, footer: tally(d?.totals.finishValue) },
    { id: 'listPrice', header: 'Tổng cộng', kind: 'money', value: (u) => u.totalPrice ?? u.listPrice, sortable: true, footer: tally(d?.totals.totalPrice) },
    { id: 'project', header: 'Dự án', value: (u) => projects?.find((x) => x.value === u.projectCode)?.label ?? u.projectCode },
    { id: 'dir', header: 'Hướng cửa chính', value: (u) => u.doorDir || u.direction },
    { id: 'balcony', header: 'Hướng ban công', value: (u) => u.balconyDir },
    { id: 'kind', header: 'Loại căn hộ', value: (u) => u.kind },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (u) => <Badge tone={UNIT_STATUS[u.status].tone}>{UNIT_STATUS[u.status].label}</Badge> },
    { id: 'a', header: '', kind: 'actions', cell: (u: Unit) => (
      <>
        <RowAction label="In bộ hồ sơ" icon={<Files />} onClick={() => router.push(`/ho-so-can?unit=${u.id}`)} />
        {canEdit && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(u)} />}
        {canEdit && (u.status === 'AVAILABLE' || u.status === 'NOT_LAUNCHED') && <RowAction label="Khóa" icon={<Lock />} onClick={() => block(u, true)} />}
        {canEdit && u.status === 'BLOCKED' && <RowAction label="Mở khóa" icon={<LockOpen />} onClick={() => block(u, false)} />}
        {canEdit && u.status === 'NOT_LAUNCHED' && <RowAction label="Xoá" icon={<Trash2 />} onClick={() => remove(u)} />}
      </>
    ) },
  ];
  return (
    <>
      <PageHeader title="Danh mục sản phẩm/căn hộ" description={d ? `${d.total} căn${d.blocks?.length ? ` · ${d.blocks.length} tòa` : ''}` : undefined} actions={
        <div className="flex flex-wrap gap-2">
          {ledger.picker(d?.ledgerCount ?? 0)}
          <Button size="sm" asChild><Link href="/thu-vien-mau?group=A"><FileText />Mẫu biểu</Link></Button>
          {canEdit && <Button size="sm" asChild><Link href="/nap-du-lieu"><FileSpreadsheet />Nhập file</Link></Button>}
          <Button size="sm" disabled={!d?.total} onClick={() => list.all().then((rows) => downloadXlsx('Danh-muc-san-pham', ['Mã căn hộ', 'Tòa', 'Tầng', 'Diện tích xây dựng', 'Diện tích thông thủy', 'Đơn giá nền', 'Tổng tiền trước thuế', '% thuế', 'Tổng tiền thuế', 'Tổng giá trị sau thuế', 'Phí bảo trì 2%', 'Giá trị hoàn thiện căn hộ', 'Tổng cộng', 'Mã dự án', 'Hướng cửa chính', 'Hướng ban công', 'Loại căn hộ', 'Trạng thái'], rows.map((u) => [u.code, u.block, u.floor, u.landArea, u.floorArea, u.basePrice, u.pretax, u.vatPct, u.taxAmount, u.priceNet, u.maintFee, u.finishValue, u.totalPrice ?? u.listPrice, u.projectCode, u.doorDir || u.direction, u.balconyDir, u.kind, UNIT_STATUS[u.status].label])), (e: Error) => toast.error(e.message))}><FileDown />Xuất file</Button>
          <Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button>
          {picked.size > 0 && <Button size="sm" disabled={picked.size > MAX_BATCH} title={picked.size > MAX_BATCH ? `In hàng loạt tối đa ${MAX_BATCH} căn` : undefined} onClick={() => router.push(`/ho-so-can?units=${[...picked].join(',')}`)}><Files />In bộ hồ sơ {picked.size} căn</Button>}
          {canEdit && picked.size > 0 && <Button size="sm" onClick={launch}><Rocket />Mở bán {picked.size} sản phẩm</Button>}
          {canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Tạo căn</Button>}
        </div>
      } />
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
        <div className="self-start rounded-lg border border-border bg-card p-3 shadow-card">
          <p className="mb-2 text-sm font-semibold text-navy">Nhóm dữ liệu</p>
          <button type="button" onClick={() => setAll(true)} className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm ${all ? 'bg-primary-soft font-medium text-primary' : 'text-text-2 hover:bg-surface-2'}`}>
            <span className="truncate">Tất cả dự án</span><span>{(projects ?? []).filter((x) => x.owner === 'BLOCK').reduce((t, x) => t + x.units, 0) || ''}</span>
          </button>
          {(projects ?? []).map((x) => (
            <button key={x.value} type="button" onClick={() => { setAll(false); remember(x.value); }} className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm ${x.value === project ? 'bg-primary-soft font-medium text-primary' : 'text-text-2 hover:bg-surface-2'}`}>
              <span className="truncate">{x.label}</span><span>{x.units || ''}</span>
            </button>
          ))}
        </div>
        <div className="min-w-0">
          {!!d?.byBlock.length && (
            <div className="mb-3 overflow-hidden rounded-lg border border-border">
              {d.byBlock.map((b) => {
                const open = list.filter('block').value.join() === b.block;
                return (
                  <button key={b.block} type="button" onClick={() => list.filter('block').onChange(open ? [] : [b.block])} className={`grid w-full grid-cols-[1.5rem_1fr_repeat(3,8rem)] items-center gap-2 border-b border-border px-3 py-2 text-left text-sm last:border-b-0 ${open ? 'bg-primary-soft' : 'bg-card hover:bg-surface-2'}`}>
                    {open ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                    <span className="font-semibold text-navy">Tòa {b.block || 'chưa xếp'} · {b.units} căn</span>
                    <span className="text-right tabular-nums">{b.landArea.toLocaleString('vi-VN')} m²</span>
                    <span className="text-right tabular-nums">{b.floorArea.toLocaleString('vi-VN')} m²</span>
                    <span className="text-right tabular-nums">{b.value ? b.value.toLocaleString('vi-VN') : ''}</span>
                  </button>
                );
              })}
            </div>
          )}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={list.rows} rowKey={(u) => u.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
            wide onRowClick={setOpened}
            search={{ ...list.search, placeholder: 'Tìm mã căn, hướng, tòa…' }}
            filters={d ? [
              { id: 'status', label: 'Mọi trạng thái', options: d.statuses, ...list.filter('status') },
              ...((d.blocks?.length ?? 0) > 1 ? [{ id: 'block', label: 'Tòa', options: d.blocks.map((b) => ({ value: b, label: b || 'Chưa xếp tòa' })), ...list.filter('block') }] : []),
              { id: 'kind', label: 'Loại căn hộ', options: d.kinds.map((k) => ({ value: k, label: k })), ...list.filter('kind') },
            ] : undefined}
            selection={{ selected: picked, onChange: setPicked }}
            emptyText="Không có căn nào" />
        </div>
      </div>
      <Sheet open={!!opened} onOpenChange={(v) => !v && setOpened(null)}>
        {opened && <UnitSheet unit={opened} canView canLease={canLease && opened.status === 'LEASED'}
          onBook={canBook && opened.status === 'AVAILABLE' ? () => router.push(`/bang-hang?project=${opened.projectCode}&unit=${opened.id}`) : undefined}
          onEdit={canEdit ? () => { setEditing(opened); setOpened(null); } : undefined} />}
      </Sheet>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && d && <UnitForm project={editing === 'new' ? picked0 : editing.projectCode} projectName={projects?.find((x) => x.value === (editing === 'new' ? picked0 : editing.projectCode))?.label} unit={editing === 'new' ? null : editing} kinds={d.kinds} blocks={d.blocks ?? []} onDone={() => { setEditing(null); list.reload(); }} />}
      </Dialog>
    </>
  );
}

function UnitForm({ project, projectName, unit, kinds, blocks, onDone }: { project: string; projectName?: string; unit: Unit | null; kinds: string[]; blocks: string[]; onDone: () => void }) {
  const [f, setF] = useState({ code: unit?.code ?? '', kind: unit?.kind ?? kinds[0]!, block: unit?.block ?? '', floor: unit?.floor?.toString() ?? '', bedrooms: unit?.bedrooms?.toString() ?? '', landArea: unit?.landArea?.toString() ?? '', floorArea: unit?.floorArea?.toString() ?? '', direction: unit?.direction ?? '', view: unit?.view ?? '', note: unit?.note ?? '' });
  const [price, setPrice] = useState<number | null>(unit?.listPrice ?? null);
  const [p, setP] = useState({ basePrice: unit?.basePrice ?? null, vatPct: unit?.vatPct?.toString() ?? '5', maintFee: unit?.maintFee ?? null, finishValue: unit?.finishValue ?? null, position: unit?.position ?? '', doorDir: unit?.doorDir ?? '', balconyDir: unit?.balconyDir ?? '', handoverPlan: unit?.handoverPlan ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const n = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null);
  const save = async () => {
    setBusy(true);
    const body = { projectCode: project, code: f.code, kind: f.kind, block: f.block, floor: n(f.floor), bedrooms: n(f.bedrooms), landArea: n(f.landArea), floorArea: n(f.floorArea), direction: f.direction, view: f.view, listPrice: price, note: f.note,
      ...(p.basePrice ? { basePrice: p.basePrice, vatPct: n(p.vatPct) ?? 5, maintFee: p.maintFee, finishValue: p.finishValue } : {}), position: p.position, doorDir: p.doorDir, balconyDir: p.balconyDir, handoverPlan: p.handoverPlan };
    try { await api(unit ? `/api/sale/units/${unit.id}` : '/api/sale/units', { method: unit ? 'PUT' : 'POST', body }); toast.success('Đã lưu'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={unit ? `Sửa ${unit.code}` : 'Tạo căn'} size="lg" footer={<Button variant="primary" disabled={busy || !f.code.trim()} onClick={save}>Lưu</Button>}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Dự án" htmlFor="pj"><Input id="pj" disabled value={projectName ?? project} /></Field>
        <Field label="Tòa / khu" htmlFor="b"><SuggestInput id="b" value={f.block} options={blocks} onChange={(v) => setF({ ...f, block: v })} /></Field>
        <Field label="Mã căn" htmlFor="c"><Input id="c" value={f.code} placeholder="CTS-P-0201" onChange={set('code')} /></Field>
        <Field label="Tầng" htmlFor="fl"><Input id="fl" inputMode="numeric" value={f.floor} onChange={set('floor')} /></Field>
        <Field label="Loại sản phẩm" htmlFor="k"><Select id="k" value={f.kind} options={kinds.map((k) => ({ value: k, label: k }))} onChange={(v) => setF({ ...f, kind: v })} /></Field>
        <Field label="Số phòng ngủ" htmlFor="bd"><Input id="bd" inputMode="numeric" value={f.bedrooms} onChange={set('bedrooms')} /></Field>
        <Field label="Diện tích thông thủy (m²)" htmlFor="fa"><Input id="fa" inputMode="decimal" value={f.floorArea} onChange={set('floorArea')} /></Field>
        <Field label="Diện tích xây dựng (m²)" htmlFor="la"><Input id="la" inputMode="decimal" value={f.landArea} onChange={set('landArea')} /></Field>
        <Field label="Hướng (cửa chính – ban công)" htmlFor="d"><Input id="d" value={f.direction} placeholder="TN-ĐB, ĐB-TN…" onChange={set('direction')} /></Field>
        <Field label="View" htmlFor="v"><Input id="v" value={f.view} onChange={set('view')} /></Field>
        <Field label="Vị trí" htmlFor="ps"><Select id="ps" value={p.position} options={[{ value: '', label: 'Chưa chọn' }, { value: 'Thường', label: 'Thường' }, { value: 'Căn góc', label: 'Căn góc' }, { value: 'Cạnh thang', label: 'Cạnh thang' }]} onChange={(v) => setP({ ...p, position: v })} /></Field>
        <Field label="Hướng cửa chính" htmlFor="dd"><Input id="dd" value={p.doorDir} onChange={(e) => setP({ ...p, doorDir: e.target.value })} /></Field>
        <Field label="Hướng ban công" htmlFor="bc"><Input id="bc" value={p.balconyDir} onChange={(e) => setP({ ...p, balconyDir: e.target.value })} /></Field>
        <Field label="Dự kiến bàn giao" htmlFor="hp"><Input id="hp" placeholder="tháng 3/2028" value={p.handoverPlan} onChange={(e) => setP({ ...p, handoverPlan: e.target.value })} /></Field>
        <Field label="Đơn giá nền (đ/m²)" htmlFor="bp"><MoneyInput id="bp" value={p.basePrice} onChange={(v) => setP({ ...p, basePrice: v })} /></Field>
        <Field label="% thuế" htmlFor="vp"><Input id="vp" inputMode="decimal" value={p.vatPct} onChange={(e) => setP({ ...p, vatPct: e.target.value })} /></Field>
        <Field label="Phí bảo trì (2%)" htmlFor="mf"><MoneyInput id="mf" value={p.maintFee} onChange={(v) => setP({ ...p, maintFee: v })} /></Field>
        <Field label="Giá trị hoàn thiện căn hộ" htmlFor="fv"><MoneyInput id="fv" value={p.finishValue} onChange={(v) => setP({ ...p, finishValue: v })} /></Field>
        <Field label="Giá niêm yết (trước thuế)" htmlFor="p"><MoneyInput id="p" value={price} onChange={setPrice} /></Field>
        {unit && <Field label="Giá căn hộ sau thuế" htmlFor="pn"><Input id="pn" disabled value={formatMoney(unit.priceNet)} /></Field>}
        {unit && <Field label="Tổng giá căn hộ" htmlFor="tp"><Input id="tp" disabled value={formatMoney(unit.totalPrice ?? unit.listPrice)} /></Field>}
        {unit && <Field label="Trạng thái" htmlFor="st"><Input id="st" disabled value={UNIT_STATUS[unit.status].label} /></Field>}
        <div className="col-span-2 sm:col-span-3"><Field label="Đặc điểm sản phẩm" htmlFor="o"><Textarea id="o" rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field></div>
      </div>
      {price ? <p className="mt-2 text-xs text-muted">{dong(price)}</p> : null}
    </DialogContent>
  );
}
