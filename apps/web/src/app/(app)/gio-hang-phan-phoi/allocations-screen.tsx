'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MultiSelect, PageHeader, RowAction, SearchSelect, Select, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { FileDown, Handshake, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { vnDate } from '@/lib/schedule';
import { agentOptions, exportTable, useSaleProject } from '@/lib/sales';
import { useRouter } from 'next/navigation';

interface Row { id: string; code: string; name: string; owner: 'BLOCK' | 'BAN'; active: boolean; projects: string[]; groups: string[]; commissionRate: number; units: number }

/** «Giỏ hàng phân phối» of the Khối's app: the projects and unit groups each agent may sell, with the units still free there. */
export function AllocationsScreen() {
  const { data } = useData<Row[]>('/api/sale/agent-allocations');
  const router = useRouter();
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã đối tác', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Đại lý – cộng tác viên', value: (r) => r.name },
    { id: 'owner', header: 'Đơn vị', value: (r) => (r.owner === 'BAN' ? 'Ban Dự án Kinh doanh' : 'Phòng Kinh doanh Khối') },
    { id: 'projects', header: 'Dự án được phân phối', value: (r) => r.projects.join(', ') },
    { id: 'groups', header: 'Nhóm hàng', value: (r) => (r.groups.length ? r.groups.join(', ') : 'Tất cả') },
    { id: 'units', header: 'Căn còn trống', kind: 'number', value: (r) => r.units },
    { id: 'active', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Đang hoạt động' : 'Tạm dừng'}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: () => <RowAction label="Mở đại lý" icon={<Handshake />} onClick={() => router.push('/dai-ly')} /> },
  ];
  return (
    <>
      <PageHeader title="Giỏ hàng phân phối" actions={<div className="flex flex-wrap gap-2"><Button size="sm" disabled={!data?.length} onClick={() => exportTable('Gio-hang-phan-phoi', cols, data ?? [])}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></div>} />
      <Allocations />
      <Card className="mt-4">
        <CardHeader title="Dự án và nhóm hàng mở cho từng đại lý" />
        <CardContent><DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={cols} rows={data} rowKey={(r) => r.id} paging="local" loading={!data} onRowClick={() => router.push('/dai-ly')} emptyText="Chưa có đại lý nào" /></CardContent>
      </Card>
    </>
  );
}

interface Alloc { id: string; agentId: string; projectCode: string; unitIds: string[]; units: string[]; scope: string; quantity: number | null; fromOn: string | null; toOn: string | null; schemeId: string | null; scheme: string | null; agent: { code: string; name: string } | null }

/** Their «Giỏ hàng phân phối» records: agent, project, units or a quantity, scope, period and commission scheme. */
function Allocations() {
  const { data, reload } = useData<{ items: Alloc[]; canEdit: boolean }>('/api/sale/commission-schemes/allocations');
  const [editing, setEditing] = useState<Alloc | 'new' | null>(null);
  const remove = async (a: Alloc) => { if (await confirm('Xoá phân bổ này?', { danger: true })) api(`/api/sale/commission-schemes/allocations/${a.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, (e: Error) => toast.error(e.message)); };
  const cols: Column<Alloc>[] = [
    { id: 'agent', header: 'Đại lý / CTV', value: (a) => (a.agent ? `${a.agent.code} · ${a.agent.name}` : '') },
    { id: 'project', header: 'Dự án', value: (a) => a.projectCode },
    { id: 'scope', header: 'Ghi chú phạm vi', value: (a) => [a.units.slice(0, 6).join(', ') + (a.units.length > 6 ? ` +${a.units.length - 6}` : ''), a.scope].filter(Boolean).join(' · ') },
    { id: 'qty', header: 'Số lượng', kind: 'number', value: (a) => a.quantity },
    { id: 'from', header: 'Hiệu lực từ', kind: 'date', value: (a) => (a.fromOn ? vnDate(a.fromOn) : null) },
    { id: 'to', header: 'Đến', kind: 'date', value: (a) => (a.toOn ? vnDate(a.toOn) : null) },
    { id: 'scheme', header: 'Chính sách hoa hồng', value: (a) => a.scheme },
    { id: 'act', header: '', kind: 'actions', cell: (a) => data?.canEdit && <span className="flex justify-end"><RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(a)} /><RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(a)} /></span> },
  ];
  return (
    <Card>
      <CardHeader title="Phân bổ" actions={data?.canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Tạo phân bổ</Button>} />
      {/* short list: a few allocations per agent. */}
      <CardContent><DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data?.items} rowKey={(a) => a.id} loading={!data} emptyText="Chưa có phân bổ nào. Bấm «Tạo phân bổ» để bắt đầu." /></CardContent>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <AllocForm alloc={editing === 'new' ? null : editing} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
    </Card>
  );
}

function AllocForm({ alloc, onDone }: { alloc: Alloc | null; onDone: () => void }) {
  const { projects } = useSaleProject();
  const { data: schemes } = useData<{ items: { id: string; code: string; name: string }[] }>('/api/sale/commission-schemes');
  const [f, setF] = useState({ agentId: alloc?.agentId ?? null as string | null, projectCode: alloc?.projectCode ?? '', unitIds: alloc?.unitIds ?? [] as string[], scope: alloc?.scope ?? '', quantity: alloc?.quantity?.toString() ?? '', fromOn: alloc?.fromOn ?? '', toOn: alloc?.toOn ?? '', schemeId: alloc?.schemeId ?? '' });
  const [units, setUnits] = useState<Option[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  useEffect(() => {
    if (!f.projectCode) { setUnits([]); return; }
    api<{ items: { id: string; code: string; status: string }[] }>(`/api/sale/units?project=${f.projectCode}&size=100&sort=code:asc&status=AVAILABLE`).then((r) => setUnits(r.items.map((u) => ({ value: u.id, label: u.code }))), () => setUnits([]));
  }, [f.projectCode]);
  const save = async () => {
    setBusy(true);
    const body = { ...f, quantity: f.quantity ? Number(f.quantity) : null, fromOn: f.fromOn || null, toOn: f.toOn || null, schemeId: f.schemeId || null };
    try { await api(alloc ? `/api/sale/commission-schemes/allocations/${alloc.id}` : '/api/sale/commission-schemes/allocations', { method: alloc ? 'PUT' : 'POST', body }); toast.success('Đã lưu phân bổ'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={alloc ? 'Sửa phân bổ' : 'Tạo phân bổ'} size="lg" footer={<Button variant="primary" disabled={busy || !f.agentId || !f.projectCode} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Đại lý / CTV" htmlFor="aa"><SearchSelect id="aa" value={f.agentId} label={alloc?.agent ? `${alloc.agent.code} · ${alloc.agent.name}` : undefined} load={agentOptions} onChange={(v) => set({ agentId: v })} placeholder="Tìm tên, mã đơn vị" /></Field>
        <Field label="Dự án" htmlFor="ap"><Select id="ap" value={f.projectCode} options={projects ?? []} placeholder="Chọn dự án" onChange={(v) => set({ projectCode: v, unitIds: [] })} /></Field>
        <div className="sm:col-span-2"><Field label="Căn phân bổ" htmlFor="au"><MultiSelect id="au" value={f.unitIds} options={units} onChange={(v) => set({ unitIds: v })} placeholder="Chọn căn còn trống (để trống nếu phân bổ theo số lượng)" /></Field></div>
        <Field label="Số lượng" htmlFor="aq"><Input id="aq" type="number" min={1} value={f.quantity} onChange={(e) => set({ quantity: e.target.value })} /></Field>
        <Field label="Chính sách hoa hồng" htmlFor="as"><Select id="as" value={f.schemeId} options={[{ value: '', label: 'Chưa chọn' }, ...(schemes?.items ?? []).map((x) => ({ value: x.id, label: x.name, hint: x.code }))]} onChange={(v) => set({ schemeId: v })} /></Field>
        <Field label="Hiệu lực từ" htmlFor="af"><DatePicker id="af" clearable value={f.fromOn} onChange={(v) => set({ fromOn: v })} /></Field>
        <Field label="Đến" htmlFor="at"><DatePicker id="at" clearable value={f.toOn} onChange={(v) => set({ toOn: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Ghi chú phạm vi" htmlFor="ac"><Textarea id="ac" rows={2} value={f.scope} onChange={(e) => set({ scope: e.target.value })} /></Field></div>
      </div>
    </DialogContent>
  );
}
