'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, DateTimePicker, Dialog, DialogContent, EMPTY, Field, formatDate, formatDateTime, formatMoney, Input, PageHeader, Select, Sheet, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { MessageSquarePlus, Pencil } from 'lucide-react';
import { SaleRecordTabs, UnitRecordLinks } from '@/components/sale-record';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BOOKING_STATUS, CONTRACT_STATUS, CUSTOMER_KIND, CUSTOMER_STAGE, INTERACTION_KIND, INTERACTION_OPTIONS, LEAD_SOURCE, LEAD_STATUS, NOXH_GROUP, TICKET_KIND, TICKET_STATUS } from '@/lib/sale';
import { vnDate } from '@/lib/schedule';
import { CustomerForm, type Customer } from '../customers-screen';

interface Booking { id: string; code: string; status: string; unit: string; unitId: string; projectCode: string; netPrice: string; expiresAt: string; createdAt: string }
interface Contract { id: string; code: string; contractNo: string | null; status: string; unit: string; unitId: string; projectCode: string; signedOn: string | null; total: string; paid: string; outstanding: string }
interface Ticket { id: string; code: string; title: string; kind: string; status: string; resolveBy: string; createdAt: string }
interface Lead { id: string; code: string; status: string; score: number; projectCode: string | null; assignee: string | null; createdAt: string }
type View = Customer & {
  interactions: { id: string; kind: string; content: string; outcome: string; at: string; by: string }[];
  leads: Lead[]; bookings: Booking[]; contracts: Contract[]; tickets: Ticket[];
};

// short list: one customer's bookings, contracts and tickets fit on one screen.
const BOOKINGS: Column<Booking>[] = [
  { id: 'code', header: 'Mã', kind: 'code', value: (b) => b.code },
  { id: 'unit', header: 'Căn', value: (b) => `${b.projectCode} · ${b.unit}` },
  { id: 'price', header: 'Giá sau chiết khấu', kind: 'money', value: (b) => Number(b.netPrice) },
  { id: 'status', header: 'Trạng thái', kind: 'status', cell: (b) => <Badge>{BOOKING_STATUS[b.status] ?? b.status}</Badge> },
  { id: 'createdAt', header: 'Ngày tạo', kind: 'date', value: (b) => formatDate(b.createdAt) },
];
const CONTRACTS: Column<Contract>[] = [
  { id: 'code', header: 'Số hợp đồng', kind: 'code', value: (k) => k.contractNo ?? k.code },
  { id: 'unit', header: 'Căn', value: (k) => `${k.projectCode} · ${k.unit}` },
  { id: 'signedOn', header: 'Ngày ký', kind: 'date', value: (k) => vnDate(k.signedOn) },
  { id: 'total', header: 'Giá trị', kind: 'money', value: (k) => Number(k.total) },
  { id: 'paid', header: 'Đã thu', kind: 'money', value: (k) => Number(k.paid) },
  { id: 'outstanding', header: 'Còn phải thu', kind: 'money', value: (k) => Number(k.outstanding) },
  { id: 'status', header: 'Trạng thái', kind: 'status', cell: (k) => <Badge>{CONTRACT_STATUS[k.status] ?? k.status}</Badge> },
];
const TICKETS: Column<Ticket>[] = [
  { id: 'code', header: 'Mã', kind: 'code', value: (t) => t.code },
  { id: 'title', header: 'Nội dung', cell: (t) => <Link className="text-link" href={`/cham-soc-khach-hang?id=${t.id}`}>{t.title}</Link> },
  { id: 'kind', header: 'Loại', value: (t) => TICKET_KIND[t.kind] },
  { id: 'resolveBy', header: 'Hạn giải quyết', kind: 'date', cell: (t) => <span className={t.status !== 'CLOSED' && new Date(t.resolveBy) < new Date() ? 'font-medium text-danger' : ''}>{formatDate(t.resolveBy)}</span> },
  { id: 'status', header: 'Trạng thái', kind: 'status', cell: (t) => <Badge>{TICKET_STATUS[t.status]}</Badge> },
];

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><div className="text-xs text-muted">{label}</div><div className="text-sm text-navy">{value || EMPTY}</div></div>;
}

/** The customer's 360 page: profile, contact history, bookings, contracts with what is still owed, open requests. */
export function CustomerView({ id, canEdit }: { id: string; canEdit: boolean }) {
  const { data: c, reload } = useData<View>(`/api/sale/customers/${id}`);
  const [editing, setEditing] = useState(false);
  const [logging, setLogging] = useState(false);
  const router = useRouter();
  if (!c) return <><PageHeader title="Khách hàng 360" /><Skeleton className="h-96" /></>;
  const open = c.tickets.filter((t) => t.status !== 'CLOSED');
  // «In theo mẫu» fills the templates of the customer's latest deal.
  const deal = c.contracts[0] ? { id: c.contracts[0].unitId, code: c.contracts[0].unit, contract: c.contracts[0].id } : c.bookings[0] ? { id: c.bookings[0].unitId, code: c.bookings[0].unit, contract: null } : null;
  return (
    <>
      <PageHeader title={c.name} description={`${c.code} · ${CUSTOMER_KIND[c.kind]}`} actions={
        <div className="flex flex-wrap gap-2">
          {canEdit && <Button size="sm" variant="primary" onClick={() => setLogging(true)}><MessageSquarePlus />Ghi tư vấn</Button>}
          {deal && <UnitRecordLinks size="sm" unit={deal} contract={deal.contract} />}
          {canEdit && <Button size="sm" onClick={() => setEditing(true)}><Pencil />Sửa</Button>}
        </div>
      } />
      <SaleRecordTabs entity="customer" id={c.id} ownerType="salecustomer" canAttach={canEdit}>
      <Card className="mb-4">
        <CardHeader title="Thông tin khách hàng" />
        <CardContent className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Info label="Điện thoại" value={c.phone} />
          <Info label="Email" value={c.email} />
          <Info label={c.kind === 'PERSON' ? 'Số CCCD' : 'Mã số thuế'} value={c.idNo} />
          <Info label="Ngày cấp, nơi cấp" value={[vnDate(c.idIssuedOn), c.idIssuedBy].filter((x) => x && x !== EMPTY).join(' · ')} />
          {c.kind === 'PERSON' && <Info label="Ngày sinh" value={vnDate(c.birthDate)} />}
          <Info label="Địa chỉ" value={c.address} />
          <Info label="Nguồn" value={c.agent ?? LEAD_SOURCE[c.source]} />
          <Info label="Nhận tin" value={c.consent ? `Đồng ý${c.consentAt ? ` từ ${formatDate(c.consentAt)}` : ''}` : 'Chưa đồng ý'} />
          <Info label="Ngày tạo hồ sơ" value={formatDate(c.createdAt)} />
          <Info label="Khách tiềm năng" value={c.leads.map((l) => `${l.code} · ${LEAD_STATUS[l.status]}${l.assignee ? ` · ${l.assignee}` : ''}`).join(', ')} />
          <Info label="Điện thoại khác" value={c.phone2} />
          <Info label="Mã số thuế" value={c.taxCode} />
          <Info label="Tài khoản ngân hàng" value={c.bankAccount} />
          <Info label="Tình trạng" value={CUSTOMER_STAGE[c.stage] ?? c.stage} />
          <Info label="Dự án quan tâm" value={c.interestProject} />
          <Info label="Nhu cầu" value={c.needs} />
          <Info label="Khả năng tài chính" value={c.budget ? formatMoney(c.budget) : ''} />
          <Info label="Nhóm đối tượng NOXH" value={NOXH_GROUP[c.noxhGroup] ?? c.noxhGroup} />
          <Info label="Nhân viên phụ trách" value={c.owner} />
          <Info label="Ghi chú" value={c.note} />
        </CardContent>
      </Card>
      <Card className="mb-4">
        <CardHeader title="Bán hàng · Giữ chỗ" description={`${c.bookings.length} giữ chỗ · ${c.contracts.length} hợp đồng bán`} />
        <CardContent className="flex flex-col gap-4">
          <DataTable columns={BOOKINGS} rows={c.bookings} rowKey={(b) => b.id} emptyText="Chưa có giữ chỗ" />
          <DataTable columns={CONTRACTS} rows={c.contracts} rowKey={(k) => k.id} emptyText="Chưa có hợp đồng" />
          {c.contracts.length > 0 && <p className="text-right text-sm text-muted">Còn phải thu: <span className="font-semibold text-navy">{formatMoney(c.contracts.reduce((s, k) => s + Number(k.outstanding), 0))}</span></p>}
        </CardContent>
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Lịch sử tương tác" description={`${c.interactions.length} lượt gần nhất`} />
          <CardContent>
            {c.interactions.length ? (
              <ul className="flex flex-col gap-2">
                {c.interactions.map((i) => (
                  <li key={i.id} className="rounded-md border border-border px-3 py-2 text-sm">
                    <div className="flex justify-between gap-2 text-xs text-muted"><span>{INTERACTION_KIND[i.kind]} · {i.by}</span><span>{formatDateTime(i.at)}</span></div>
                    <div className="whitespace-pre-line">{i.content}</div>
                    {i.outcome && <div className="text-xs text-muted">{i.outcome}</div>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted">Chưa có tương tác</p>}
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="Yêu cầu, khiếu nại" description={`${c.tickets.length} phiếu · ${open.length} đang mở`} />
          <CardContent><DataTable columns={TICKETS} rows={open} rowKey={(t) => t.id} emptyText="Không có phiếu đang mở" /></CardContent>
        </Card>
      </div>
      </SaleRecordTabs>
      <Dialog open={logging} onOpenChange={setLogging}>{logging && <ContactForm customerId={c.id} onDone={() => { setLogging(false); reload(); }} />}</Dialog>
      <Sheet open={editing} onOpenChange={setEditing}>
        {editing && <CustomerForm customer={c} deletable={!c.bookings.length && !c.contracts.length && !c.tickets.length} onDone={(deleted) => (deleted ? router.replace('/khach-hang') : (setEditing(false), reload()))} />}
      </Sheet>
    </>
  );
}

/** Their «Ghi tư vấn»: one contact with the customer and when to call back, into the consultation log. */
function ContactForm({ customerId, onDone }: { customerId: string; onDone: () => void }) {
  const [kind, setKind] = useState('CALL');
  const [content, setContent] = useState('');
  const [nextAt, setNextAt] = useState('');
  const [commitment, setCommitment] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api(`/api/sale/customers/${customerId}/interactions`, { method: 'POST', body: { kind, content, commitment, nextAt: nextAt ? new Date(nextAt).toISOString() : null } });
      toast.success('Đã ghi tư vấn');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Ghi tư vấn" footer={<Button variant="primary" disabled={busy || content.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Hình thức" htmlFor="ck"><Select id="ck" value={kind} options={INTERACTION_OPTIONS} onChange={setKind} /></Field>
        <Field label="Nội dung tư vấn" htmlFor="cc"><Textarea id="cc" rows={4} value={content} onChange={(e) => setContent(e.target.value)} /></Field>
        <Field label="Khách cam kết" htmlFor="cm"><Input id="cm" value={commitment} onChange={(e) => setCommitment(e.target.value)} /></Field>
        <Field label="Hẹn liên hệ lại" htmlFor="cn"><DateTimePicker id="cn" value={nextAt} onChange={setNextAt} /></Field>
      </div>
    </DialogContent>
  );
}
