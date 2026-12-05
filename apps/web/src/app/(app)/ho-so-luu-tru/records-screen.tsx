'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, DialogContent, downloadXlsx, Field, Input, PageHeader, RowAction, Select, Skeleton, toast, useData, type Column } from '@home/ui';
import { Copy, FileDown, Lock, LockOpen, Pencil, Plus, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { keepLabel, RECORD_STATE, type RecordRow } from '@/lib/records';

type Row = RecordRow & { letters: number };
interface Data { canEdit: boolean; year: number; years: number[]; departments: { code: string; name: string }[]; records: Row[] }

/** QC-10 Điều 4: the year's list of record files, by project or department, with how long each is kept. */
export function RecordsScreen() {
  const router = useRouter();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const { data, reload } = useData<Data>(`/api/office/records?year=${year}`);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  if (!data) return <><PageHeader title="Hồ sơ lưu trữ" /><Skeleton className="h-96" /></>;
  const dept = new Map(data.departments.map((d) => [d.code, d.name]));
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã hồ sơ', kind: 'code', value: (r) => r.code },
    { id: 'title', header: 'Tên hồ sơ', value: (r) => r.title },
    { id: 'owner', header: 'Dự án, bộ phận', value: (r) => (r.projectCode ? `Dự án ${r.projectCode}` : dept.get(r.department) ?? r.department) },
    { id: 'keep', header: 'Thời hạn lưu', value: (r) => keepLabel(r) },
    { id: 'place', header: 'Nơi lưu bản giấy', value: (r) => r.place },
    { id: 'letters', header: 'Văn bản', kind: 'number', value: (r) => String(r.letters) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={RECORD_STATE[r.state].tone}>{RECORD_STATE[r.state].label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (data.canEdit && r.state !== 'DESTROYED' && r.state !== 'DESTROYING' ? (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label={r.closedOn ? 'Mở lại' : 'Đóng hồ sơ'} icon={r.closedOn ? <LockOpen /> : <Lock />} onClick={() => api(`/api/office/records/${r.id}/close`, { method: 'POST' }).then(() => { toast.success(r.closedOn ? 'Đã mở lại hồ sơ' : 'Đã đóng hồ sơ'); reload(); }, (e: Error) => toast.error(e.message))} />
        <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(r)} />
        {r.state === 'OPEN' && r.letters === 0 && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => {
          if (!(await confirm(`Xoá hồ sơ ${r.code} khỏi danh mục?`, { danger: true, confirmLabel: 'Xoá' }))) return;
          await api(`/api/office/records/${r.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, (e: Error) => toast.error(e.message));
        }} />}
      </span>
    ) : null) },
  ];
  const copy = async () => {
    const from = Number(year) - 1;
    try { const r = await api<{ added: number }>('/api/office/records/copy', { method: 'POST', body: { from, to: Number(year) } }); toast.success(r.added ? `Đã thêm ${r.added} hồ sơ từ danh mục năm ${from}` : `Danh mục năm ${from} không có hồ sơ nào mới`); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <>
      <PageHeader
        title="Hồ sơ lưu trữ"
        actions={
          <div className="flex flex-wrap gap-2">
            <div className="w-32"><Select id="year" value={year} options={data.years.map((y) => ({ value: String(y), label: `Năm ${y}` }))} onChange={setYear} /></div>
            <Button size="sm" disabled={!data.records.length} onClick={() => downloadXlsx(`Danh-muc-ho-so-${year}`, ['Mã hồ sơ', 'Tên hồ sơ', 'Dự án, bộ phận', 'Thời hạn lưu', 'Nơi lưu', 'Số văn bản', 'Trạng thái'], data.records.map((r) => [r.code, r.title, r.projectCode ? `Dự án ${r.projectCode}` : dept.get(r.department) ?? r.department, keepLabel(r), r.place, r.letters, RECORD_STATE[r.state].label]))}><FileDown />Xuất danh mục</Button>
            {data.canEdit && <Button size="sm" onClick={copy}><Copy />Lấy danh mục năm {Number(year) - 1}</Button>}
            {data.canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Lập hồ sơ</Button>}
          </div>
        }
      />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data.records} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/ho-so-luu-tru/${r.id}`)} emptyText={`Chưa có danh mục hồ sơ năm ${year}`} />
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <RecordForm year={editing.year} departments={data.departments} record={editing} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <RecordForm year={Number(year)} departments={data.departments} onDone={(id) => { setAdding(false); router.push(`/ho-so-luu-tru/${id}`); }} />}</Dialog>
    </>
  );
}

export function RecordForm({ year, departments, record, onDone }: { year: number; departments: { code: string; name: string }[]; record?: RecordRow; onDone: (id: string) => void }) {
  const { data: projects } = useData<{ code: string; name: string; displayName?: string | null }[]>('/api/schedule/projects?all=1');
  const [f, setF] = useState({ title: record?.title ?? '', department: record?.department ?? 'ADM', projectCode: record?.projectCode ?? '', retention: record ? (record.retentionYears === null ? 'forever' : String(record.retentionYears)) : '10', place: record?.place ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { year, title: f.title, department: f.department, projectCode: f.projectCode || null, retentionYears: f.retention === 'forever' ? null : Number(f.retention), place: f.place };
      const id = record ? (await api(`/api/office/records/${record.id}`, { method: 'PUT', body }), record.id) : (await api<{ id: string }>('/api/office/records', { method: 'POST', body })).id;
      toast.success('Đã lưu');
      onDone(id);
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  // QC-10 Điều 4: project files are kept for good; the common legal terms for the rest.
  const terms = [{ value: 'forever', label: 'Vĩnh viễn' }, ...[2, 5, 10, 20, 50].map((n) => ({ value: String(n), label: `${n} năm` }))];
  return (
    <DialogContent title={record ? `Sửa hồ sơ ${record.code}` : `Lập hồ sơ năm ${year}`} footer={<Button variant="primary" disabled={busy || f.title.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Tên hồ sơ" htmlFor="tt"><Input id="tt" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
        <Field label="Bộ phận" htmlFor="dp"><Select id="dp" value={f.department} options={departments.map((d) => ({ value: d.code, label: d.name }))} onChange={(v) => set({ department: v })} /></Field>
        <Field label="Dự án" htmlFor="pj"><Select id="pj" value={f.projectCode} options={[{ value: '', label: 'Không thuộc dự án' }, ...(projects ?? []).map((p) => ({ value: p.code, label: p.displayName ?? p.name, hint: p.code }))]} onChange={(v) => set({ projectCode: v, ...(v && { retention: 'forever' }) })} /></Field>
        <Field label="Thời hạn lưu" htmlFor="rt"><Select id="rt" value={f.retention} options={terms} onChange={(v) => set({ retention: v })} /></Field>
        <Field label="Nơi lưu bản giấy" htmlFor="pl"><Input id="pl" placeholder="Tủ, kệ, hộp số…" value={f.place} onChange={(e) => set({ place: e.target.value })} /></Field>
      </div>
    </DialogContent>
  );
}
