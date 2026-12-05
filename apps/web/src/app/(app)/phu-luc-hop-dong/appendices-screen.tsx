'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, MoneyInput, PageHeader, RowAction, SearchSelect, Select, Tabs, Textarea, toast, useList, type Column, type Page } from '@home/ui';
import { FileDown, FileSearch, PenLine, Plus, Printer, Send, Stamp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SALE_APPENDIX_STATUS, useSalePlace, type AppendixStatus } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { Attachments } from '@/components/attachments';
import { ProcessButtons } from '@/components/process-button';
import { SaleRecordSheet, UnitRecordLinks } from '@/components/sale-record';

interface Row {
  id: string; no: number; title: string; signedOn: string | null; createdAt: string;
  requestNo: string; reason: string; valueBefore: number | null; valueAfter: number | null; newSchedule: string; approvalLevelLabel: string; status: AppendixStatus; approvalRequestId: string | null;
  contractId: string; contract: string; project: string; unit: string; customer: string }
type State = 'SIGNED' | 'UNSIGNED';
interface Data extends Page<Row> { counts: Record<State, number>; statuses: Partial<Record<AppendixStatus, number>>; canSign: boolean }
// Their «Nội dung điều chỉnh» choices; the pick becomes the appendix title.
const KINDS = ['Tiến độ thanh toán', 'Giá trị hợp đồng', 'Thông tin khách hàng', 'Danh mục nội thất', 'Khác'];
const LEVELS = [{ value: 'HEAD_SALES', label: 'Trưởng phòng Kinh doanh' }, { value: 'BLOCK_DIRECTOR', label: 'Giám đốc Khối' }, { value: 'CHAIRMAN', label: 'Chủ tịch HĐQT' }];

const STEPS = ['Lập phụ lục trên hợp đồng đã ký', 'Trình duyệt theo cấp phê duyệt', 'Đính kèm bản phụ lục đã ký', 'Ký phụ lục – cho hiệu lực'];

/** HD-02 «Điều chỉnh – phụ lục hợp đồng» of the Khối's app: every appendix in one list; each is drawn on its contract and takes effect when signed. */
export function AppendicesScreen() {
  const place = useSalePlace();
  const [tab, setTab] = useState<AppendixStatus | 'all'>('all');
  const [creating, setCreating] = useState(false);
  const list = useList<Row, Data>('/api/sale/appendices', { id: 'createdAt', dir: 'desc' }, { ...place.params, status: tab === 'all' ? undefined : tab });
  const router = useRouter();
  const [signing, setSigning] = useState<Row | null>(null);
  const open = (r: Row) => router.push(`/hop-dong-ban/${r.contractId}`);
  const [shown, setShown] = useState<Row | null>(null);
  const c = list.data?.counts;
  const submit = (r: Row) => api(`/api/sale/appendices/${r.id}/submit`, { method: 'POST' }).then(() => { toast.success('Đã trình duyệt phụ lục'); setShown(null); list.reload(); }, (e: Error) => toast.error(e.message));
  const cols: Column<Row>[] = [
    { id: 'requestNo', header: 'Mã đề nghị', kind: 'code', value: (r) => r.requestNo || null },
    { id: 'contract', header: 'Hợp đồng gốc', kind: 'code', value: (r) => r.contract },
    { id: 'unit', header: 'Mã căn hộ', value: (r) => r.unit },
    { id: 'customer', header: 'Khách hàng', value: (r) => r.customer },
    { id: 'title', header: 'Nội dung điều chỉnh', value: (r) => r.title },
    { id: 'reason', header: 'Lý do', value: (r) => r.reason || null },
    { id: 'valueBefore', header: 'Giá trị trước', kind: 'money', value: (r) => r.valueBefore },
    { id: 'valueAfter', header: 'Giá trị sau', kind: 'money', value: (r) => r.valueAfter },
    { id: 'newSchedule', header: 'Tiến độ thanh toán mới', value: (r) => r.newSchedule || null },
    { id: 'approvalLevel', header: 'Cấp phê duyệt', value: (r) => r.approvalLevelLabel || null },
    { id: 'no', header: 'Số phụ lục', kind: 'number', value: (r) => r.no },
    { id: 'createdAt', header: 'Ngày lập', kind: 'date', value: (r) => vnDate(r.createdAt.slice(0, 10)), sortable: true },
    { id: 'signedOn', header: 'Ngày ký phụ lục', kind: 'date', value: (r) => vnDate(r.signedOn), sortable: true },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={SALE_APPENDIX_STATUS[r.status].tone}>{SALE_APPENDIX_STATUS[r.status].label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {list.data?.canSign && (r.status === 'DRAFT' || r.status === 'REJECTED') && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => submit(r)} />}
        {r.approvalRequestId && <RowAction label="Xem hồ sơ duyệt" icon={<Stamp />} onClick={() => router.push(`/phe-duyet/${r.approvalRequestId}`)} />}
        {r.status === 'APPROVED' && list.data?.canSign && <RowAction label="Ký phụ lục – cho hiệu lực" icon={<PenLine />} onClick={() => setSigning(r)} />}
        <RowAction label="Mở hợp đồng" icon={<FileSearch />} onClick={() => open(r)} />
      </span>
    ) },
  ];
  const exportRows = () => list.all().then((rows) => downloadXlsx('Phu-luc-hop-dong', ['Hợp đồng gốc', 'Mã căn hộ', 'Khách hàng', 'Mã đề nghị', 'Nội dung điều chỉnh', 'Giá trị trước', 'Giá trị sau', 'Tiến độ thanh toán mới', 'Cấp phê duyệt', 'Số phụ lục', 'Ngày lập', 'Ngày ký phụ lục', 'Trạng thái'],
    rows.map((r) => [r.contract, r.unit, r.customer, r.requestNo, r.title, r.valueBefore, r.valueAfter, r.newSchedule, r.approvalLevelLabel, r.no, vnDate(r.createdAt.slice(0, 10)), vnDate(r.signedOn), SALE_APPENDIX_STATUS[r.status].label])), (e: Error) => toast.error(e.message));
  return (
    <>
      <PageHeader title="Điều chỉnh – phụ lục hợp đồng" description={list.data ? `${list.data.total} phụ lục · lập phụ lục trên từng hợp đồng` : undefined} actions={<div className="flex flex-wrap gap-2"><ProcessButtons title="Điều chỉnh – phụ lục hợp đồng" steps={STEPS} />{list.data?.canSign && <Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus />Tạo đề nghị</Button>}<Button size="sm" disabled={!list.data?.total} onClick={exportRows}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></div>} />
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'all' as const, label: 'Tất cả', count: c ? c.SIGNED + c.UNSIGNED : undefined },
        ...(['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'SIGNED'] as const).map((k) => ({ value: k, label: SALE_APPENDIX_STATUS[k].label, count: list.data?.statuses?.[k] ?? 0 })),
      ]} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange} onRowClick={setShown} wide
        actions={<div className="flex flex-wrap items-center gap-2">{place.bar}</div>}
        search={{ ...list.search, placeholder: 'Tìm số hợp đồng, căn, khách, nội dung…' }} emptyText="Chưa có phụ lục nào. Lập phụ lục ở màn hợp đồng." />
      {shown && (
        <SaleRecordSheet open onClose={() => setShown(null)} title={`Phụ lục số ${shown.no} · ${shown.contract}`} description={SALE_APPENDIX_STATUS[shown.status].label}
          entity="appendix" id={shown.id} ownerType="saleappendix" canAttach={!!list.data?.canSign}
          actions={<>
            {list.data?.canSign && (shown.status === 'DRAFT' || shown.status === 'REJECTED') && <Button variant="primary" onClick={() => submit(shown)}><Send />Trình duyệt</Button>}
            {shown.approvalRequestId && <Button onClick={() => router.push(`/phe-duyet/${shown.approvalRequestId}`)}><Stamp />Xem hồ sơ duyệt</Button>}
            {shown.status === 'APPROVED' && list.data?.canSign && <Button variant="primary" onClick={() => { setSigning(shown); setShown(null); }}><PenLine />Ký phụ lục – cho hiệu lực</Button>}
            <Button onClick={() => open(shown)}><FileSearch />Mở hợp đồng</Button>
            <UnitRecordLinks unit={{ code: shown.unit }} />
          </>}>
          <div>
            {([['Mã đề nghị', shown.requestNo], ['Hợp đồng gốc', shown.contract], ['Mã căn hộ', shown.unit], ['Khách hàng', shown.customer], ['Nội dung điều chỉnh', shown.title],
              ['Giá trị trước', shown.valueBefore === null ? '' : `${shown.valueBefore.toLocaleString('vi-VN')} đ`], ['Giá trị sau', shown.valueAfter === null ? '' : `${shown.valueAfter.toLocaleString('vi-VN')} đ`],
              ['Lý do', shown.reason], ['Tiến độ thanh toán mới', shown.newSchedule], ['Cấp phê duyệt', shown.approvalLevelLabel], ['Số phụ lục', String(shown.no)], ['Ngày lập', vnDate(shown.createdAt.slice(0, 10))], ['Ngày ký phụ lục', vnDate(shown.signedOn)]] as [string, string][]).map(([l, v]) => (
              <div key={l} className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{l}</span><span className="text-right">{v || '—'}</span></div>
            ))}
          </div>
        </SaleRecordSheet>
      )}
      <Dialog open={creating} onOpenChange={setCreating}>{creating && <RequestForm onDone={() => { setCreating(false); list.reload(); }} />}</Dialog>
      <Dialog open={!!signing} onOpenChange={(v) => !v && setSigning(null)}>{signing && <SignForm row={signing} onDone={() => { setSigning(null); list.reload(); }} />}</Dialog>
    </>
  );
}

const loadSigned = (q: string) => api<Page<{ id: string; code: string; contractNo: string | null; unit: { code: string }; customer: { name: string } }>>(`/api/sale/contracts?size=20&status=SIGNED&q=${encodeURIComponent(q)}`)
  .then((r) => r.items.map((k) => ({ value: k.id, label: `${k.customer.name} · căn ${k.unit.code}`, hint: k.contractNo ?? k.code })));

/** Their «Tạo đề nghị» on this list: the change request on a signed contract, drawn as an unsigned appendix. */
function RequestForm({ onDone }: { onDone: () => void }) {
  const [contract, setContract] = useState<{ id: string | null; label: string | null }>({ id: null, label: null });
  const [kind, setKind] = useState('');
  const [content, setContent] = useState('');
  const [reason, setReason] = useState('');
  const [valueAfter, setValueAfter] = useState<number | null>(null);
  const [newSchedule, setSchedule] = useState('');
  const [level, setLevel] = useState('HEAD_SALES');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/sale/contracts/${contract.id}/appendices`, { method: 'POST', body: { title: kind, body: content, reason, valueAfter, newSchedule, approvalLevel: level } });
      toast.success('Đã lập đề nghị điều chỉnh');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Tạo đề nghị điều chỉnh – phụ lục" footer={<Button variant="primary" disabled={busy || !contract.id || !kind || content.trim().length < 3 || reason.trim().length < 3} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Hợp đồng gốc" htmlFor="ac"><SearchSelect id="ac" value={contract.id} label={contract.label} load={loadSigned} onChange={(v, o) => setContract({ id: v, label: o?.label ?? null })} placeholder="Tìm số hợp đồng, căn, khách…" /></Field>
        <Field label="Nội dung điều chỉnh" htmlFor="ak"><Select id="ak" value={kind} placeholder="Chọn nội dung" options={KINDS.map((v) => ({ value: v, label: v }))} onChange={setKind} /></Field>
        <Field label="Nội dung đề nghị" htmlFor="ab"><Textarea id="ab" rows={3} value={content} onChange={(e) => setContent(e.target.value)} /></Field>
        <Field label="Lý do" htmlFor="ar"><Textarea id="ar" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <Field label="Giá trị sau (đồng)" htmlFor="av"><MoneyInput id="av" value={valueAfter} placeholder="Để trống nếu không đổi giá trị" onChange={setValueAfter} /></Field>
        {(kind === 'Tiến độ thanh toán' || kind === 'Giá trị hợp đồng') && <Field label="Tiến độ thanh toán mới" htmlFor="as"><Textarea id="as" rows={3} value={newSchedule} onChange={(e) => setSchedule(e.target.value)} /></Field>}
        <Field label="Cấp phê duyệt" htmlFor="al"><Select id="al" value={level} options={LEVELS} onChange={setLevel} /></Field>
      </div>
    </DialogContent>
  );
}

function SignForm({ row, onDone }: { row: Row; onDone: () => void }) {
  const [on, setOn] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/appendices/${row.id}/sign`, { method: 'POST', body: { signedOn: on } }); toast.success('Phụ lục đã có hiệu lực'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Ký phụ lục số ${row.no} · ${row.contract}`} description={row.title} footer={<Button variant="primary" disabled={busy || !on} onClick={save}>Cho hiệu lực</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Ngày ký phụ lục" htmlFor="so"><DatePicker id="so" value={on} onChange={setOn} /></Field>
        <div><p className="mb-1.5 text-sm font-medium">Bản phụ lục đã ký</p><Attachments ownerType="saleappendix" ownerId={row.id} canEdit /></div>
      </div>
    </DialogContent>
  );
}
