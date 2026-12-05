'use client';

import { api, Button, Card, CardContent, CardHeader, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, PageHeader, RowAction, Select, Textarea, toast, useData, type Column } from '@home/ui';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useSaleProject } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

interface Agent { code: string; name: string; owner: 'BLOCK' | 'BAN'; commissionRate: number }
interface Project { project: string; name: string; consultant: number; support: number; head: number; agentFeeMin: number; agentFeeMax: number; firstShare: number }
const pct = (v: number) => `${v.toLocaleString('vi-VN')}%`;

/** «Chính sách hoa hồng» of the Khối's app: the rate of each agent and the commission rules of each Ban project. */
export function CommissionPoliciesScreen() {
  const { data } = useData<{ agents: Agent[]; projects: Project[] }>('/api/sale/commission-policies');
  // short list: a handful of agents and projects
  const agentCols: Column<Agent>[] = [
    { id: 'code', header: 'Mã đối tác', kind: 'code', value: (a) => a.code },
    { id: 'name', header: 'Đại lý – cộng tác viên', value: (a) => a.name },
    { id: 'owner', header: 'Đơn vị', value: (a) => (a.owner === 'BAN' ? 'Ban Dự án Kinh doanh' : 'Phòng Kinh doanh Khối') },
    { id: 'rate', header: 'Tỷ lệ hoa hồng', kind: 'number', value: (a) => pct(a.commissionRate) },
  ];
  const projectCols: Column<Project>[] = [
    { id: 'project', header: 'Dự án', value: (p) => `${p.project} · ${p.name}` },
    { id: 'consultant', header: 'Tư vấn trực tiếp', kind: 'number', value: (p) => pct(p.consultant) },
    { id: 'support', header: 'Quỹ hỗ trợ', kind: 'number', value: (p) => pct(p.support) },
    { id: 'head', header: 'Giám đốc Ban', kind: 'number', value: (p) => pct(p.head) },
    { id: 'agent', header: 'Phí đại lý (khung)', kind: 'number', value: (p) => `${pct(p.agentFeeMin)} – ${pct(p.agentFeeMax)}` },
    { id: 'first', header: 'Chi lần đầu', kind: 'number', value: (p) => pct(p.firstShare) },
  ];
  return (
    <>
      <PageHeader title="Chính sách hoa hồng" />
      <div className="flex flex-col gap-4">
        <Schemes />
        <Card><CardHeader title="Theo đại lý – cộng tác viên" /><CardContent><DataTable columns={agentCols} rows={data?.agents} rowKey={(a) => a.code} loading={!data} emptyText="Chưa có đại lý đang hoạt động" /></CardContent></Card>
        <Card><CardHeader title="Theo dự án (Ban Dự án Kinh doanh)" description="% giá trị hợp đồng trước VAT" /><CardContent><DataTable columns={projectCols} rows={data?.projects} rowKey={(p) => p.project} loading={!data} emptyText="Chưa có dự án do Ban phụ trách" /></CardContent></Card>
      </div>
    </>
  );
}

interface Scheme { id: string; code: string; name: string; projectCode: string | null; rate: number | null; fixedAmount: number | null; minPaidPct: number | null; advancePct: number | null; conditions: string; referralBonus: string; fromOn: string | null; toOn: string | null }

/** Their «Chính sách hoa hồng» records, with their columns. */
function Schemes() {
  const { data, reload } = useData<{ items: Scheme[]; canEdit: boolean }>('/api/sale/commission-schemes');
  const [editing, setEditing] = useState<Scheme | 'new' | null>(null);
  const remove = async (x: Scheme) => { if (await confirm(`Xoá chính sách ${x.code}?`, { danger: true })) api(`/api/sale/commission-schemes/${x.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); reload(); }, (e: Error) => toast.error(e.message)); };
  const cols: Column<Scheme>[] = [
    { id: 'code', header: 'Mã chính sách', kind: 'code', value: (x) => x.code },
    { id: 'name', header: 'Tên', value: (x) => x.name },
    { id: 'project', header: 'Dự án áp dụng', value: (x) => x.projectCode ?? 'Tất cả dự án' },
    { id: 'rate', header: 'Tỷ lệ (%)', kind: 'number', value: (x) => x.rate },
    { id: 'fixed', header: 'Mức cố định / giao dịch', kind: 'money', value: (x) => x.fixedAmount },
    { id: 'min', header: 'Điều kiện: khách đã thanh toán tối thiểu (%)', kind: 'number', value: (x) => x.minPaidPct },
    { id: 'adv', header: 'Chi trước khi đủ tỷ lệ thanh toán (% hoa hồng)', kind: 'number', value: (x) => x.advancePct },
    { id: 'from', header: 'Từ ngày', kind: 'date', value: (x) => (x.fromOn ? vnDate(x.fromOn) : null) },
    { id: 'to', header: 'Đến ngày', kind: 'date', expires: true, value: (x) => (x.toOn ? vnDate(x.toOn) : null) },
    { id: 'act', header: '', kind: 'actions', cell: (x) => data?.canEdit && <span className="flex justify-end"><RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(x)} /><RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(x)} /></span> },
  ];
  return (
    <Card>
      <CardHeader title="Chính sách" actions={data?.canEdit && <Button size="sm" variant="primary" onClick={() => setEditing('new')}><Plus />Tạo chính sách</Button>} />
      <CardContent>
        <DataTable columns={cols} rows={data?.items} rowKey={(x) => x.id} onRowClick={(x) => data?.canEdit && setEditing(x)} loading={!data} emptyText="Chưa có chính sách nào. Bấm «Tạo chính sách» để bắt đầu." />
      </CardContent>
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <SchemeForm scheme={editing === 'new' ? null : editing} onDone={() => { setEditing(null); reload(); }} />}</Dialog>
    </Card>
  );
}

function SchemeForm({ scheme, onDone }: { scheme: Scheme | null; onDone: () => void }) {
  const { projects } = useSaleProject();
  const [f, setF] = useState({ code: scheme?.code ?? '', name: scheme?.name ?? '', projectCode: scheme?.projectCode ?? '', rate: scheme?.rate?.toString() ?? '', fixedAmount: scheme?.fixedAmount ?? null as number | null, minPaidPct: scheme?.minPaidPct?.toString() ?? '', advancePct: scheme?.advancePct?.toString() ?? '', conditions: scheme?.conditions ?? '', referralBonus: scheme?.referralBonus ?? '', fromOn: scheme?.fromOn ?? '', toOn: scheme?.toOn ?? '' });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const num = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null);
  const save = async () => {
    setBusy(true);
    const body = { ...f, projectCode: f.projectCode || null, rate: num(f.rate), minPaidPct: num(f.minPaidPct), advancePct: num(f.advancePct), fromOn: f.fromOn || null, toOn: f.toOn || null };
    try { await api(scheme ? `/api/sale/commission-schemes/${scheme.id}` : '/api/sale/commission-schemes', { method: scheme ? 'PUT' : 'POST', body }); toast.success('Đã lưu chính sách'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={scheme ? `Sửa ${scheme.code}` : 'Tạo chính sách hoa hồng'} size="lg" footer={<Button variant="primary" disabled={busy || f.code.trim().length < 2 || f.name.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mã chính sách" htmlFor="sc"><Input id="sc" value={f.code} onChange={(e) => set({ code: e.target.value })} /></Field>
        <Field label="Tên" htmlFor="sn"><Input id="sn" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Dự án áp dụng" htmlFor="sp"><Select id="sp" value={f.projectCode} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} onChange={(v) => set({ projectCode: v })} /></Field>
        <Field label="Tỷ lệ (%)" htmlFor="sr"><Input id="sr" inputMode="decimal" value={f.rate} onChange={(e) => set({ rate: e.target.value })} /></Field>
        <Field label="Mức cố định / giao dịch (đồng)" htmlFor="sf"><MoneyInput id="sf" value={f.fixedAmount} onChange={(v) => set({ fixedAmount: v })} /></Field>
        <Field label="Điều kiện: khách đã thanh toán tối thiểu (%)" htmlFor="sm"><Input id="sm" inputMode="decimal" value={f.minPaidPct} onChange={(e) => set({ minPaidPct: e.target.value })} /></Field>
        <Field label="Chi trước khi đủ tỷ lệ thanh toán (% hoa hồng)" htmlFor="sa"><Input id="sa" inputMode="decimal" value={f.advancePct} onChange={(e) => set({ advancePct: e.target.value })} /></Field>
        <Field label="Từ ngày" htmlFor="s1"><DatePicker id="s1" clearable value={f.fromOn} onChange={(v) => set({ fromOn: v })} /></Field>
        <Field label="Đến ngày" htmlFor="s2"><DatePicker id="s2" clearable value={f.toOn} onChange={(v) => set({ toOn: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Điều kiện hưởng khác" htmlFor="so"><Textarea id="so" rows={2} value={f.conditions} onChange={(e) => set({ conditions: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Chương trình thưởng giới thiệu" htmlFor="sb"><Textarea id="sb" rows={2} value={f.referralBonus} onChange={(e) => set({ referralBonus: e.target.value })} /></Field></div>
      </div>
    </DialogContent>
  );
}
