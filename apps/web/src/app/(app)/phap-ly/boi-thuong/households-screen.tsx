'use client';

import { api, Badge, Button, DataTable, DatePicker, downloadXlsx, Field, formatMoney, formatMoneyShort, Input, MoneyInput, PageHeader, RecordSheet, Select, Sheet, StatCard, useData, withRowActions, type Column } from '@home/ui';
import { Download, FileWarning, HandCoins, LandPlot, Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';

interface Household {
  id: string; householdNo: number; isOrganization: boolean; name: string | null; decisionRef: string; mapSheet: string; parcelNo: string; landType: string; areaM2: string | null;
  planAmount: string; paidAmount: string; paidOn: string | null; voucherNo: string; papers: string; note: string; state: string;
}
interface Data { named: boolean; canEdit: boolean; items: Household[]; cards: { households: number; area: number; plan: number; paid: number; unpaid: number; missingPapers: number } }
const STATE_TONE: Record<string, 'success' | 'warning' | 'neutral'> = { 'Đã chi đủ': 'success', 'Chi một phần': 'warning', 'Chưa chi': 'neutral' };
const PAPERS = ['Đủ', 'Thiếu', 'Chưa có'].map((v) => ({ value: v, label: v }));
const m2 = (n: number) => `${n.toLocaleString('vi-VN', { maximumFractionDigits: 2 })} m²`;

/** MN-72 «Bồi thường từng hộ»: what each household of the compensation plan is owed and was paid. */
export function HouseholdsScreen() {
  const project = useProject();
  const path = project.code ? `/api/projects/${project.code}/households` : null;
  const { data, loading, reload } = useData<Data>(path);
  const [q, setQ] = useState('');
  const [states, setStates] = useState<string[]>([]);
  const [open, setOpen] = useState<Household | 'new' | null>(null);
  const needle = q.trim().toLowerCase();
  const rows = data?.items.filter((h) => (!states.length || states.includes(h.state)) && (!needle || `${h.householdNo} ${h.name ?? ''} ${h.mapSheet} ${h.parcelNo} ${h.voucherNo}`.toLowerCase().includes(needle)));
  const columns: Column<Household>[] = [
    { id: 'no', header: 'Hộ số', kind: 'code', value: (h) => h.householdNo },
    // Names reach only the GPMB owner seats and leadership; others get the row without it.
    { id: 'name', header: 'Hộ, tổ chức nhận tiền', cell: (h) => (h.name ?? <span className="text-muted">Ẩn — dữ liệu cá nhân</span>), value: (h) => h.name },
    { id: 'parcel', header: 'Tờ bản đồ · thửa', value: (h) => [h.mapSheet && `Tờ ${h.mapSheet}`, h.parcelNo && `thửa ${h.parcelNo}`].filter(Boolean).join(' · ') || null },
    { id: 'land', header: 'Loại đất', value: (h) => h.landType || null },
    { id: 'area', header: 'Diện tích thu hồi', kind: 'number', value: (h) => (h.areaM2 ? m2(Number(h.areaM2)) : null) },
    { id: 'plan', header: 'Phải chi theo phương án', kind: 'money', value: (h) => formatMoney(Number(h.planAmount)) },
    { id: 'paid', header: 'Đã chi', kind: 'money', value: (h) => formatMoney(Number(h.paidAmount)) },
    { id: 'paidOn', header: 'Ngày chi', kind: 'date', value: (h) => vnDate(h.paidOn) },
    { id: 'voucher', header: 'Số phiếu chi', kind: 'code', value: (h) => h.voucherNo || null },
    { id: 'papers', header: 'Tình trạng chứng từ', kind: 'status', value: (h) => h.papers, cell: (h) => <Badge tone={h.papers === 'Đủ' ? 'success' : h.papers === 'Thiếu' ? 'warning' : 'neutral'}>{h.papers}</Badge> },
    { id: 'state', header: 'Trạng thái', kind: 'status', value: (h) => h.state, cell: (h) => <Badge tone={STATE_TONE[h.state] ?? 'neutral'}>{h.state}</Badge> },
  ];
  const c = data?.cards;
  return (
    <>
      <PageHeader
        title="Bồi thường từng hộ"
        description="Số phải chi theo phương án, số đã chi và chứng từ của từng hộ, tổ chức. Tên hộ chỉ hiện với người được giao giải phóng mặt bằng và lãnh đạo; mỗi lần xem được ghi vào nhật ký truy cập dữ liệu cá nhân."
        actions={<>
          {/* The export never carries names: a file leaves the access log behind. */}
          <Button disabled={!rows?.length} onClick={() => downloadXlsx('boi-thuong-tung-ho', ['Hộ số', 'Tờ bản đồ', 'Số thửa', 'Loại đất', 'Diện tích thu hồi (m²)', 'Phải chi theo phương án', 'Đã chi', 'Ngày chi', 'Số phiếu chi', 'Tình trạng chứng từ', 'Trạng thái'], rows!.map((h) => [h.householdNo, h.mapSheet, h.parcelNo, h.landType, h.areaM2 ? Number(h.areaM2) : null, Number(h.planAmount), Number(h.paidAmount), h.paidOn, h.voucherNo, h.papers, h.state]))}><Download />Xuất Excel</Button>
          {data?.canEdit && <Button variant="primary" onClick={() => setOpen('new')}><Plus />Thêm hộ</Button>}
        </>}
      />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Số hộ, tổ chức" value={c ? String(c.households) : undefined} hint={c ? `${c.unpaid} chưa chi đủ` : undefined} icon={Users} tone="info" />
        <StatCard label="Diện tích thu hồi" value={c ? m2(c.area) : undefined} icon={LandPlot} tone="violet" />
        <StatCard label="Đã chi / phải chi" value={c ? formatMoneyShort(c.paid) : undefined} hint={c ? `Phải chi theo phương án ${formatMoneyShort(c.plan)}` : undefined} icon={HandCoins} tone="success" />
        <StatCard label="Chứng từ chưa đủ" value={c ? String(c.missingPapers) : undefined} hint="Hộ thiếu hoặc chưa có chứng từ chi" icon={FileWarning} tone={c?.missingPapers ? 'warning' : 'success'} />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={withRowActions(columns, !!data?.canEdit, { onEdit: setOpen, onDelete: (h) => api(`/api/households/${h.id}`, { method: 'DELETE' }), deleteQuestion: (h) => `Xoá hộ số ${h.householdNo}?`, onDeleted: reload })}
        rows={rows}
        rowKey={(h) => h.id}
        loading={loading}
        onRowClick={data?.canEdit ? setOpen : undefined}
        search={{ value: q, onChange: setQ, placeholder: 'Tìm hộ số, tên, thửa, số phiếu chi…' }}
        filters={[{ id: 'state', label: 'Trạng thái', options: ['Chưa chi', 'Chi một phần', 'Đã chi đủ'].map((v) => ({ value: v, label: v })), value: states, onChange: setStates }]}
        paging="local"
        emptyText="Chưa có hộ nào trong sổ bồi thường của dự án."
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && path && <HouseholdForm path={path} row={open === 'new' ? null : open} next={(data?.items.at(-1)?.householdNo ?? 0) + 1} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function HouseholdForm({ path, row, next, onDone }: { path: string; row: Household | null; next: number; onDone: () => void }) {
  const [f, setF] = useState({
    householdNo: String(row?.householdNo ?? next), name: row?.name ?? '', decisionRef: row?.decisionRef ?? '', mapSheet: row?.mapSheet ?? '', parcelNo: row?.parcelNo ?? '', landType: row?.landType ?? '',
    areaM2: row?.areaM2 ?? '', planAmount: row ? Number(row.planAmount) : null as number | null, paidAmount: row ? Number(row.paidAmount) : null as number | null,
    paidOn: row?.paidOn ?? '', voucherNo: row?.voucherNo ?? '', papers: row?.papers ?? 'Chưa có', note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = {
    ...(f.name.trim() && { name: f.name }), decisionRef: f.decisionRef, mapSheet: f.mapSheet, parcelNo: f.parcelNo, landType: f.landType, areaM2: f.areaM2.trim() ? f.areaM2.replace(',', '.') : null,
    planAmount: String(Math.round(f.planAmount ?? 0)), paidAmount: String(Math.round(f.paidAmount ?? 0)), paidOn: f.paidOn || null, voucherNo: f.voucherNo, papers: f.papers, note: f.note,
  };
  return (
    <RecordSheet
      title={row ? `Hộ số ${row.householdNo}` : 'Thêm hộ'}
      canSave={row ? true : !!f.name.trim() && Number(f.householdNo) > 0}
      onSave={() => (row ? api(`/api/households/${row.id}`, { method: 'PATCH', body }) : api(path, { method: 'POST', body: { ...body, householdNo: Number(f.householdNo) } }))}
      saved="Đã lưu"
      onDone={onDone}
    >
      <div className="grid grid-cols-2 gap-3">
        {!row && <Field label="Hộ số" htmlFor="h-no"><Input id="h-no" inputMode="numeric" value={f.householdNo} onChange={(e) => set('householdNo', e.target.value.replace(/\D/g, ''))} /></Field>}
        <Field label="Hộ, tổ chức nhận tiền" htmlFor="h-name"><Input id="h-name" value={f.name} onChange={(e) => set('name', e.target.value)} placeholder={row && row.name === null ? 'Ẩn — để trống nếu không đổi' : 'Họ tên chủ hộ hoặc tên tổ chức'} /></Field>
        <Field label="Quyết định phê duyệt chi tiết" htmlFor="h-dec"><Input id="h-dec" value={f.decisionRef} onChange={(e) => set('decisionRef', e.target.value)} /></Field>
        <Field label="Tờ bản đồ" htmlFor="h-sheet"><Input id="h-sheet" value={f.mapSheet} onChange={(e) => set('mapSheet', e.target.value)} /></Field>
        <Field label="Số thửa" htmlFor="h-parcel"><Input id="h-parcel" value={f.parcelNo} onChange={(e) => set('parcelNo', e.target.value)} /></Field>
        <Field label="Loại đất" htmlFor="h-land"><Input id="h-land" value={f.landType} onChange={(e) => set('landType', e.target.value)} placeholder="VD: LUC" /></Field>
        <Field label="Diện tích thu hồi (m²)" htmlFor="h-area"><Input id="h-area" inputMode="decimal" value={f.areaM2} onChange={(e) => set('areaM2', e.target.value)} /></Field>
        <Field label="Phải chi theo phương án" htmlFor="h-plan"><MoneyInput id="h-plan" value={f.planAmount} onChange={(v) => set('planAmount', v)} /></Field>
        <Field label="Đã chi" htmlFor="h-paid"><MoneyInput id="h-paid" value={f.paidAmount} onChange={(v) => set('paidAmount', v)} /></Field>
        <Field label="Ngày chi" htmlFor="h-on"><DatePicker id="h-on" value={f.paidOn} onChange={(v) => set('paidOn', v)} /></Field>
        <Field label="Số phiếu chi" htmlFor="h-voucher"><Input id="h-voucher" value={f.voucherNo} onChange={(e) => set('voucherNo', e.target.value)} /></Field>
        <Field label="Tình trạng chứng từ" htmlFor="h-papers"><Select id="h-papers" value={f.papers} options={PAPERS} onChange={(v) => set('papers', v)} /></Field>
      </div>
      <Field label="Ghi chú" htmlFor="h-note"><Input id="h-note" value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}
