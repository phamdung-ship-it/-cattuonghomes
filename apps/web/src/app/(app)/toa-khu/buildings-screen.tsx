'use client';

import { api, Badge, Button, DataTable, Field, Input, PageHeader, RowAction, Select, SheetContent, Sheet, Textarea, toast, useData, type Column } from '@home/ui';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import type { SaleProject } from '@/lib/sales';
import { SaleRecordTabs } from '@/components/sale-record';

interface Building {
  id: string | null; projectCode: string; code: string; name: string; kind: 'APARTMENT' | 'ROW_HOUSE'; floors: number | null; unitsTotal: number | null; note: string;
  units: number; available: number; holding: number; sold: number; leased: number;
}
const KINDS = [{ value: 'APARTMENT', label: 'Chung cư' }, { value: 'ROW_HOUSE', label: 'Liền kề, shophouse' }];

/** «Tòa / khu» of the Khối's sales app: the blocks of a project with their unit counts; name, kind and floors are kept here. */
export function BuildingsScreen() {
  const { data: projects } = useData<SaleProject[]>('/api/sale/projects');
  // Every project's blocks, as their list opens; the picker narrows to one.
  const [project, setProject] = useState('');
  const { data, reload } = useData<{ canEdit: boolean; items: Building[] }>(`/api/sale/buildings${project ? `?project=${project}` : ''}`);
  const name = (code: string) => projects?.find((p) => p.value === code)?.label ?? code;
  const picker = <div className="w-64"><Select aria-label="Dự án" value={project} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? []).filter((p) => p.units > 0)]} onChange={setProject} /></div>;
  const [open, setOpen] = useState<Building | null>(null);
  const cols: Column<Building>[] = [
    { id: 'project', header: 'Dự án', value: (b) => name(b.projectCode) },
    { id: 'code', header: 'Mã tòa / khu', kind: 'code', value: (b) => b.code },
    { id: 'name', header: 'Tên tòa', value: (b) => b.name },
    { id: 'kind', header: 'Loại', value: (b) => KINDS.find((k) => k.value === b.kind)!.label },
    { id: 'floors', header: 'Số tầng', kind: 'number', value: (b) => b.floors },
    { id: 'units', header: 'Số căn', kind: 'number', value: (b) => b.units },
    { id: 'available', header: 'Đang mở bán', kind: 'number', value: (b) => b.available || null },
    { id: 'holding', header: 'Giữ chỗ, cọc', kind: 'number', value: (b) => b.holding || null },
    { id: 'sold', header: 'Đã ký HĐ', kind: 'number', value: (b) => b.sold || null },
    { id: 'leased', header: 'Cho thuê', kind: 'number', value: (b) => b.leased || null },
    { id: 'saved', header: 'Danh mục', kind: 'status', value: (b) => (b.id ? 'Đã khai' : 'Từ dữ liệu căn'), cell: (b) => <Badge tone={b.id ? 'success' : 'neutral'}>{b.id ? 'Đã khai' : 'Từ dữ liệu căn'}</Badge> },
    { id: 'row', header: '', kind: 'actions', cell: (b) => data?.canEdit && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setOpen(b)} /> },
  ];
  return (
    <>
      <PageHeader title="Tòa / khu" actions={picker} />
      <DataTable columns={cols} rows={data?.items} loading={!data} paging="local" rowKey={(b) => `${b.projectCode}|${b.code}`} onRowClick={setOpen} emptyText="Dự án chưa có tòa / khu" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <BuildingSheet row={open} project={name(open.projectCode)} canEdit={!!data?.canEdit} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
    </>
  );
}

function BuildingSheet({ row, project, canEdit, onDone }: { row: Building; project: string; canEdit: boolean; onDone: () => void }) {
  const [f, setF] = useState({ name: row.name, kind: row.kind, floors: row.floors ? String(row.floors) : '', unitsTotal: row.unitsTotal ? String(row.unitsTotal) : '', note: row.note });
  const [busy, setBusy] = useState(false);
  const int = (v: string) => (v.trim() ? Number(v) : null);
  async function save() {
    setBusy(true);
    try {
      await api('/api/sale/buildings', { method: 'PUT', body: { projectCode: row.projectCode, code: row.code, name: f.name, kind: f.kind, floors: int(f.floors), unitsTotal: int(f.unitsTotal), note: f.note } });
      toast.success(`Đã lưu tòa ${row.code}`);
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  }
  const form = (
    <div className="flex flex-col gap-3">
      <Field label="Dự án" htmlFor="bp"><Input id="bp" disabled value={project} /></Field>
      <Field label="Mã tòa / khu" htmlFor="bc"><Input id="bc" disabled value={row.code} /></Field>
      <Field label="Tên tòa" htmlFor="bn"><Input id="bn" disabled={!canEdit} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Loại" htmlFor="bk">{canEdit ? <Select id="bk" value={f.kind} options={KINDS} onChange={(v) => setF({ ...f, kind: v as Building['kind'] })} /> : <Input id="bk" disabled value={KINDS.find((k) => k.value === f.kind)!.label} />}</Field>
      <Field label="Số tầng" htmlFor="bf"><Input id="bf" inputMode="numeric" disabled={!canEdit} value={f.floors} onChange={(e) => setF({ ...f, floors: e.target.value.replace(/\D/g, '') })} /></Field>
      <Field label="Số căn" htmlFor="bu"><Input id="bu" inputMode="numeric" disabled={!canEdit} value={f.unitsTotal} placeholder={String(row.units)} onChange={(e) => setF({ ...f, unitsTotal: e.target.value.replace(/\D/g, '') })} /></Field>
      <Field label="Ghi chú" htmlFor="bo"><Textarea id="bo" rows={3} disabled={!canEdit} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
    </div>
  );
  return (
    <SheetContent title={`Tòa / khu ${row.code}`} description={`${row.units} căn trên hệ thống`} size="lg" footer={canEdit && <Button variant="primary" disabled={busy} onClick={save}>Lưu</Button>}>
      {row.id ? <SaleRecordTabs entity="building" id={row.id}>{form}</SaleRecordTabs> : form}
    </SheetContent>
  );
}
