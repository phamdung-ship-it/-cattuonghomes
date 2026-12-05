'use client';

import { Ago, api, Badge, Button, RowAction, DataTable, DatePicker, Field, Input, MoneyInput, PageHeader, Select, Sheet, SheetContent, Tabs, Textarea, toast, useData, useList, type Column } from '@home/ui';
import { Eye, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { labelOf } from '@/lib/catalog';
import { REQUEST_STATUSES, STATUS_TONE } from '@/lib/approvals';
import { personLabel } from '@/lib/people';

interface Request {
  id: string; title: string; docRef: string; amount: string; status: keyof typeof STATUS_TONE; createdAt: string;
  createdBy: { fullName: string; employeeCode: string | null }; steps: { label: string }[];
}
interface Approver { seat: string; title: string; department: string; names: string[] }
type Box = 'mine' | 'waiting';

const COLUMNS: Column<Request>[] = [
  { id: 'docRef', header: 'Số', kind: 'code', value: (r) => r.docRef },
  { id: 'title', header: 'Nội dung', sortable: true, value: (r) => r.title.replace(/^Đề xuất: /, '') },
  { id: 'amount', header: 'Số tiền', kind: 'money', sortable: true, value: (r) => (Number(r.amount) ? Number(r.amount) : null) },
  { id: 'createdBy', header: 'Người lập', value: (r) => personLabel(r.createdBy) },
  { id: 'approver', header: 'Người phê duyệt', value: (r) => r.steps[0]?.label ?? null },
  { id: 'createdAt', header: 'Ngày lập', sortable: true, cell: (r) => <Ago value={r.createdAt} /> },
  { id: 'status', header: 'Trạng thái', kind: 'status', value: (r) => labelOf(REQUEST_STATUSES, r.status), cell: (r) => <Badge tone={STATUS_TONE[r.status]}>{labelOf(REQUEST_STATUSES, r.status)}</Badge> },
];

/** Bàn làm việc «Đề xuất phê duyệt»: a policy or one-off matter put to the person who decides it (bug log L49). */
export function ProposalsScreen() {
  const router = useRouter();
  const [box, setBox] = useState<Box>('mine');
  const [creating, setCreating] = useState(false);
  const list = useList<Request>('/api/approvals', { id: 'createdAt', dir: 'desc' }, { box, rule: 'PROPOSAL' });
  return (
    <>
      <PageHeader title="Đề xuất phê duyệt" actions={<Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus />Lập đề xuất</Button>} />
      <Tabs className="mb-4" value={box} onChange={(v) => setBox(v as Box)} tabs={[{ value: 'mine', label: 'Của tôi' }, { value: 'waiting', label: 'Chờ tôi duyệt' }]} />
      <DataTable columns={[...COLUMNS, { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label={box === 'waiting' ? 'Xem và duyệt' : 'Mở hồ sơ'} icon={<Eye />} onClick={() => router.push(`/phe-duyet/${r.id}`)} /></span> }]} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => router.push(`/phe-duyet/${r.id}`)}
        search={{ ...list.search, placeholder: 'Tìm số, nội dung…' }} sort={list.sort} onSortChange={list.onSortChange} paging={list.paging}
        emptyText={box === 'mine' ? 'Bạn chưa lập đề xuất nào' : 'Không có đề xuất chờ bạn duyệt'} />
      <Sheet open={creating} onOpenChange={(o) => { setCreating(o); if (!o) list.reload(); }}>
        {creating && <NewProposal onDone={() => { setCreating(false); setBox('mine'); list.reload(); }} />}
      </Sheet>
    </>
  );
}

function NewProposal({ onDone }: { onDone: () => void }) {
  const { data: approvers } = useData<Approver[]>('/api/proposals/approvers');
  const { data: departments } = useData<{ code: string; name: string }[]>('/api/departments/options');
  const [f, setF] = useState({ department: '', approverSeat: '', content: '', executor: '', plannedOn: '', note: '', url: '' });
  const [amount, setAmount] = useState<number | null>(null);
  const [sent, setSent] = useState<{ id: string; docRef: string } | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const ready = !!f.department && !!f.approverSeat && f.content.trim().length >= 5;
  const send = () => api<{ id: string; docRef: string }>('/api/proposals', { method: 'POST', body: { ...f, amount: amount ?? undefined, plannedOn: f.plannedOn || undefined } })
    .then((r) => { toast.success(`Đã gửi đề xuất ${r.docRef}`); setSent(r); }, (e: Error) => toast.error(e.message));
  if (sent) {
    return (
      <SheetContent title={`Đề xuất ${sent.docRef} đã gửi`} description="Đính kèm tờ trình, báo giá, ảnh nếu có; người phê duyệt xem được ngay." footer={<Button variant="primary" onClick={onDone}>Xong</Button>}>
        <Attachments ownerType="proposal" ownerId={sent.id} canEdit />
      </SheetContent>
    );
  }
  return (
    <SheetContent title="Lập đề xuất phê duyệt" size="lg" footer={<Button variant="primary" disabled={!ready} onClick={send}>Gửi phê duyệt</Button>}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Bộ phận đề xuất" htmlFor="department"><Select id="department" value={f.department || undefined} options={(departments ?? []).map((d) => ({ value: d.name, label: d.name }))} onChange={set('department')} /></Field>
        <Field label="Người phê duyệt" htmlFor="approver">
          <Select id="approver" value={f.approverSeat || undefined} options={(approvers ?? []).map((a) => ({ value: a.seat, label: a.title, hint: a.names.join(', ') }))} onChange={set('approverSeat')} placeholder="Chọn người phê duyệt" />
        </Field>
        <div className="md:col-span-2"><Field label="Nội dung đề xuất" htmlFor="content"><Textarea id="content" rows={4} value={f.content} onChange={(e) => set('content')(e.target.value)} /></Field></div>
        <Field label="Đơn vị thực hiện" htmlFor="executor"><Input id="executor" value={f.executor} onChange={(e) => set('executor')(e.target.value)} placeholder="Phòng, nhà thầu hoặc cá nhân" /></Field>
        <Field label="Số tiền (đ)" htmlFor="amount"><MoneyInput id="amount" value={amount} onChange={setAmount} /></Field>
        <Field label="Ngày dự kiến thực hiện" htmlFor="plannedOn"><DatePicker id="plannedOn" value={f.plannedOn} onChange={set('plannedOn')} /></Field>
        <Field label="Đường dẫn" htmlFor="url"><Input id="url" value={f.url} onChange={(e) => set('url')(e.target.value)} placeholder="Đường dẫn tài liệu liên quan" /></Field>
        <div className="md:col-span-2"><Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} value={f.note} onChange={(e) => set('note')(e.target.value)} /></Field></div>
      </div>
      <p className="mt-3 text-sm text-muted">Tệp đính kèm thêm ở bước sau khi gửi.</p>
    </SheetContent>
  );
}
