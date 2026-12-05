'use client';

import { api, Button, confirm, DataTable, Dialog, DialogContent, downloadXlsx, Field, Input, MoneyInput, PageHeader, RowAction, Select, toast, useData, type Column, type Option } from '@home/ui';
import { FileDown, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

interface Target {
  id: string; month: string; projectCode: string | null; userId: string | null; user: string | null; note: string; units: number; signedValue: number; collected: number;
  actual: { units: number; signedValue: number; collected: number };
}
const THIS_MONTH = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
const pct = (a: number, t: number) => (t ? `${Math.round((a / t) * 100)}%` : '');

/** Their «Chỉ tiêu kinh doanh – KPI»: a month's targets per project and salesperson, set against signed contracts and receipts. */
export function TargetsScreen() {
  const [year, setYear] = useState(THIS_MONTH.slice(0, 4));
  const [mon, setMon] = useState(THIS_MONTH.slice(5));
  const month = `${year}-${mon}`;
  const { data, reload } = useData<{ items: Target[]; canEdit: boolean }>(`/api/sale/targets?month=${month}`);
  const { data: meta } = useData<{ projects: Option[]; staff: Option[] }>('/api/sale/leads/meta');
  const [editing, setEditing] = useState<Target | 'new' | null>(null);
  const remove = async (t: Target) => {
    if (!(await confirm('Xoá chỉ tiêu này?', { danger: true, confirmLabel: 'Xoá' }))) return;
    api(`/api/sale/targets/${t.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, (e: Error) => toast.error(e.message));
  };
  const cols: Column<Target>[] = [
    { id: 'month', header: 'Tháng', value: (t) => `${t.month.slice(5)}/${t.month.slice(0, 4)}` },
    { id: 'project', header: 'Dự án', value: (t) => t.projectCode ?? 'Tất cả dự án' },
    { id: 'user', header: 'Nhân viên', value: (t) => t.user ?? 'Cả phòng' },
    { id: 'units', header: 'Số căn bán', kind: 'number', value: (t) => t.units },
    { id: 'aUnits', header: 'Đã bán', kind: 'number', cell: (t) => <span>{t.actual.units} <span className="text-xs text-muted">{pct(t.actual.units, t.units)}</span></span> },
    { id: 'signed', header: 'Doanh số ký HĐ', kind: 'money', value: (t) => t.signedValue },
    { id: 'aSigned', header: 'Doanh số thực tế', kind: 'money', cell: (t) => <span>{t.actual.signedValue.toLocaleString('vi-VN')} <span className="text-xs text-muted">{pct(t.actual.signedValue, t.signedValue)}</span></span> },
    { id: 'collected', header: 'Số tiền thu', kind: 'money', value: (t) => t.collected },
    { id: 'aCollected', header: 'Thực thu', kind: 'money', cell: (t) => <span>{t.actual.collected.toLocaleString('vi-VN')} <span className="text-xs text-muted">{pct(t.actual.collected, t.collected)}</span></span> },
    { id: 'note', header: 'Ghi chú', optional: true, value: (t) => t.note },
    { id: 'act', header: '', kind: 'actions', cell: (t) => data?.canEdit && <span className="flex justify-end"><RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(t)} /><RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(t)} /></span> },
  ];
  return (
    <>
      <PageHeader title="Chỉ tiêu kinh doanh – KPI" actions={<div className="flex flex-wrap gap-2">
        <div className="w-32"><Select value={year} options={[-1, 0, 1].map((d) => String(Number(THIS_MONTH.slice(0, 4)) + d)).map((y) => ({ value: y, label: `Năm ${y}` }))} onChange={setYear} /></div>
        <div className="w-32"><Select value={mon} options={Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0')).map((m) => ({ value: m, label: `Tháng ${Number(m)}` }))} onChange={setMon} /></div>
        <Button size="sm" disabled={!data?.items.length} onClick={() => data && downloadXlsx(`Chi-tieu-${month}`, ['Tháng', 'Dự án', 'Nhân viên', 'Số căn bán', 'Đã bán', 'Doanh số ký HĐ', 'Doanh số thực tế', 'Số tiền thu', 'Thực thu', 'Ghi chú'], data.items.map((t) => [t.month, t.projectCode ?? '', t.user ?? '', t.units, t.actual.units, t.signedValue, t.actual.signedValue, t.collected, t.actual.collected, t.note]))}><FileDown />Xuất file</Button>
        {data?.canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Thêm chỉ tiêu</Button>}
      </div>} />
      {/* short list: one row per project and salesperson for the month picked */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data?.items} rowKey={(t) => t.id} loading={!data} emptyText="Chưa đặt chỉ tiêu cho tháng này" />
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        {editing && meta && <TargetForm target={editing === 'new' ? null : editing} month={month} projects={meta.projects} staff={meta.staff} onDone={() => { setEditing(null); reload(); }} />}
      </Dialog>
    </>
  );
}

function TargetForm({ target, month, projects, staff, onDone }: { target: Target | null; month: string; projects: Option[]; staff: Option[]; onDone: () => void }) {
  const [f, setF] = useState({ projectCode: target?.projectCode ?? '', userId: target?.userId ?? '', units: target?.units ?? 0, signedValue: target?.signedValue ?? null as number | null, collected: target?.collected ?? null as number | null, note: target?.note ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = async () => {
    setBusy(true);
    const body = { month: target?.month ?? month, projectCode: f.projectCode || null, userId: f.userId || null, units: f.units, signedValue: f.signedValue ?? 0, collected: f.collected ?? 0, note: f.note };
    try {
      await api(target ? `/api/sale/targets/${target.id}` : '/api/sale/targets', { method: target ? 'PUT' : 'POST', body });
      toast.success('Đã lưu chỉ tiêu');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Chỉ tiêu tháng ${(target?.month ?? month).slice(5)}/${(target?.month ?? month).slice(0, 4)}`} footer={<Button variant="primary" disabled={busy} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Dự án" htmlFor="tp"><Select id="tp" value={f.projectCode} options={[{ value: '', label: 'Tất cả dự án' }, ...projects]} onChange={(v) => set({ projectCode: v })} /></Field>
        <Field label="Nhân viên" htmlFor="tu"><Select id="tu" value={f.userId} options={[{ value: '', label: 'Cả phòng' }, ...staff]} onChange={(v) => set({ userId: v })} /></Field>
        <Field label="Số căn bán" htmlFor="tn"><Input id="tn" type="number" min={0} value={f.units} onChange={(e) => set({ units: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} /></Field>
        <Field label="Doanh số ký HĐ (đồng)" htmlFor="ts"><MoneyInput id="ts" value={f.signedValue} onChange={(v) => set({ signedValue: v })} /></Field>
        <Field label="Số tiền thu (đồng)" htmlFor="tc"><MoneyInput id="tc" value={f.collected} onChange={(v) => set({ collected: v })} /></Field>
        <Field label="Ghi chú" htmlFor="tt"><Input id="tt" value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
      </div>
    </DialogContent>
  );
}
