'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, downloadXlsx, Field, formatDate, Input, MoneyInput, PageHeader, RecordSheet, SearchSelect, Select, Sheet, Textarea, useData, useList, withRowActions, type Column, type Option, type Page, SuggestInput, toast } from '@home/ui';
import { agentOptions } from '@/lib/sales';
import { FileDown, FileText, FileUp, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { CUSTOMER_KIND, CUSTOMER_KIND_OPTIONS, CUSTOMER_STAGE, CUSTOMER_STAGE_OPTIONS, LEAD_SOURCE, NOXH_GROUP, SOURCE_OPTIONS } from '@/lib/sale';
import { ID_ISSUERS } from '@/lib/banks';

export interface Customer {
  id: string; code: string; kind: string; name: string; phone: string; email: string; idNo: string; idIssuedOn: string | null; idIssuedBy: string;
  birthDate: string | null; address: string; source: string; consent: boolean; consentAt: string | null; note: string; createdAt: string; agent: string | null;
  phone2: string; taxCode: string; bankAccount: string; agentId: string | null;
  interestProject: string | null; needs: string; budget: number | null; noxhGroup: string; ownerId: string | null; stage: string; owner?: string | null;
}
type Row = Customer & { contracts: number; bookings: number };
type CustomerPage = Page<Row> & { kpi: { total: number; person: number; organization: number; consent: number }; groups: { code: string; name: string; customers: number }[]; ledgerOnly: number };

/** MD08 «Khách hàng 360»: the customer book; a row opens the customer's 360 page. */
export function CustomersScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const list = useList<Row, CustomerPage>('/api/sale/customers', { id: 'createdAt', dir: 'desc' }, { book: 'sale' });
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Row | null>(null);
  const project = list.filter('project');
  const ledger = list.filter('ledger');
  const kpi = list.data?.kpi;

  const columns: Column<Row>[] = withRowActions<Row>([
    { id: 'code', header: 'Mã khách hàng', kind: 'code', sortable: true, value: (c) => c.code },
    { id: 'kind', header: 'Phân loại', kind: 'status', cell: (c) => <Badge tone={c.bookings || c.contracts ? 'success' : 'warning'}>{c.bookings || c.contracts ? 'Đã giao dịch' : 'Tiềm năng'}</Badge> },
    { id: 'name', header: 'Họ tên', sortable: true, cell: (c) => <span className="font-medium text-navy">{c.name}</span>, value: (c) => c.name },
    { id: 'phone', header: 'Điện thoại', value: (c) => c.phone },
    { id: 'phone2', header: 'Điện thoại khác', value: (c) => c.phone2 },
    { id: 'email', header: 'Email', value: (c) => c.email },
    { id: 'taxCode', header: 'Mã số thuế', value: (c) => c.taxCode },
    { id: 'bankAccount', header: 'Tài khoản ngân hàng', value: (c) => c.bankAccount },
    { id: 'idNo', header: 'Số CCCD / hộ chiếu', kind: 'code', value: (c) => c.idNo },
    { id: 'idIssuedOn', header: 'Ngày cấp', kind: 'date', value: (c) => (c.idIssuedOn ? formatDate(c.idIssuedOn) : null) },
    { id: 'idIssuedBy', header: 'Nơi cấp', value: (c) => c.idIssuedBy },
    { id: 'birthDate', header: 'Ngày sinh', kind: 'date', value: (c) => (c.birthDate ? formatDate(c.birthDate) : null) },
    { id: 'address', header: 'Địa chỉ liên hệ', value: (c) => c.address },
    { id: 'source', header: 'Nguồn khách', value: (c) => LEAD_SOURCE[c.source] ?? c.source },
    { id: 'agent', header: 'Đại lý / CTV giới thiệu', value: (c) => c.agent ?? '' },
    { id: 'interest', header: 'Dự án quan tâm', value: (c) => (c.interestProject ? list.data?.groups.find((g) => g.code === c.interestProject)?.name ?? c.interestProject : '') },
    { id: 'note', header: 'Ghi chú', value: (c) => c.note },
    { id: 'stage', header: 'Tình trạng', kind: 'status', cell: (c) => <Badge tone={c.bookings || c.contracts ? 'success' : 'neutral'}>{CUSTOMER_STAGE[c.stage] ?? c.stage}</Badge> },
    { id: 'owner', header: 'Nhân viên phụ trách', value: (c) => c.owner ?? '' },
  ], canEdit, {
    onEdit: setEditing,
    onDelete: (c) => api(`/api/sale/customers/${c.id}`, { method: 'DELETE' }),
    deleteQuestion: (c) => `Xoá khách hàng ${c.code}?`,
    // Tickets are not counted on the row; the server refuses those deletes with its own message.
    deleteBlocked: (c) => (c.bookings || c.contracts ? 'Khách đã có giữ chỗ hoặc hợp đồng nên không xoá được' : undefined),
    onDeleted: list.reload,
  });

  return (
    <>
      <PageHeader title="Danh mục khách hàng" description={kpi ? `${list.data?.total ?? 0} khách hàng` : undefined} actions={<>
        <Button size="sm" asChild><Link href="/thu-vien-mau?group=A"><FileText />Mẫu biểu</Link></Button>
        {canEdit && <Button size="sm" asChild><Link href="/nap-du-lieu"><FileUp />Nhập file</Link></Button>}
        <Button size="sm" disabled={!list.data?.total} onClick={() => list.all().then((rows) => downloadXlsx('Danh-muc-khach-hang', ['Mã khách hàng', 'Họ tên', 'Điện thoại', 'Điện thoại khác', 'Email', 'Mã số thuế', 'Tài khoản ngân hàng', 'Số CCCD / hộ chiếu', 'Ngày cấp', 'Nơi cấp', 'Ngày sinh', 'Địa chỉ liên hệ', 'Nguồn khách', 'Đại lý / CTV giới thiệu', 'Tình trạng', 'Dự án quan tâm', 'Nhân viên phụ trách', 'Ghi chú'], rows.map((c) => [c.code, c.name, c.phone, c.phone2, c.email, c.taxCode, c.bankAccount, c.idNo, c.idIssuedOn, c.idIssuedBy, c.birthDate, c.address, LEAD_SOURCE[c.source], c.agent, CUSTOMER_STAGE[c.stage] ?? '', c.interestProject ?? '', c.owner ?? '', c.note])), (e: Error) => toast.error(e.message))}><FileDown />Xuất file</Button>
        {canEdit && <Button variant="primary" size="sm" onClick={() => setAdding(true)}><Plus />Tạo khách hàng</Button>}
      </>} />
      <div className="grid gap-4 lg:grid-cols-[15rem_1fr]">
        <div className="self-start rounded-lg border border-border bg-card p-3 shadow-card">
          <p className="mb-2 text-sm font-semibold text-navy">Nhóm dữ liệu</p>
          {[{ v: '', l: 'Tất cả khách hàng', n: kpi?.total }, ...(list.data?.groups ?? []).map((g) => ({ v: g.code, l: g.name, n: g.customers }))].map((g) => (
            <button key={g.v} type="button" onClick={() => { ledger.onChange([]); project.onChange(g.v ? [g.v] : []); }} className={`flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm ${!ledger.value.length && project.value.join() === g.v ? 'bg-primary-soft font-medium text-primary' : 'text-text-2 hover:bg-surface-2'}`}>
              <span className="min-w-0 truncate">{g.l}</span><span className="tabular-nums">{g.n || ''}</span>
            </button>
          ))}
          {!!list.data?.ledgerOnly && (
            <button type="button" onClick={() => { project.onChange([]); ledger.onChange(['1']); }} className={`mt-2 flex w-full items-center justify-between gap-2 rounded-md border-t border-border px-2 py-1.5 text-left text-sm ${ledger.value.length ? 'bg-primary-soft font-medium text-primary' : 'text-text-2 hover:bg-surface-2'}`}>
              <span className="min-w-0">Khách theo sổ công nợ (trước khi có app)</span><span className="tabular-nums">{list.data.ledgerOnly}</span>
            </button>
          )}
        </div>
        <div className="min-w-0">
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns}
            rows={list.rows}
            rowKey={(c) => c.id}
            loading={list.loading}
            wide
            onRowClick={(c) => router.push(`/khach-hang/${c.id}`)}
            search={{ ...list.search, placeholder: 'Tìm tên, mã, số điện thoại, CCCD, mã căn, số hợp đồng…' }}
            filters={[
              { id: 'stage', label: 'Tình trạng', options: CUSTOMER_STAGE_OPTIONS, ...list.filter('stage') },
              { id: 'source', label: 'Nguồn', options: SOURCE_OPTIONS, ...list.filter('source') },
            ]}
            sort={list.sort}
            onSortChange={list.onSortChange}
            paging={list.paging}
            emptyText="Chưa có khách hàng nào"
          />
        </div>
      </div>
      <Sheet open={adding} onOpenChange={setAdding}>
        {adding && <CustomerForm customer={null} onDone={() => { setAdding(false); list.reload(); }} />}
      </Sheet>
      <Sheet open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && <CustomerForm customer={editing} deletable={!editing.bookings && !editing.contracts} onDone={() => { setEditing(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

export function CustomerForm({ customer, deletable = true, onDone }: { customer: Customer | null; deletable?: boolean; onDone: (deleted: boolean) => void }) {
  const gone = useRef(false);
  const [f, setF] = useState({
    kind: customer?.kind ?? 'PERSON', name: customer?.name ?? '', phone: customer?.phone ?? '', email: customer?.email ?? '', idNo: customer?.idNo ?? '',
    idIssuedOn: customer?.idIssuedOn ?? '', idIssuedBy: customer?.idIssuedBy ?? '', birthDate: customer?.birthDate ?? '', address: customer?.address ?? '',
    source: customer?.source ?? 'WALK_IN', consent: customer?.consent ?? false, note: customer?.note ?? '',
    phone2: customer?.phone2 ?? '', taxCode: customer?.taxCode ?? '', bankAccount: customer?.bankAccount ?? '',
    interestProject: customer?.interestProject ?? '', needs: customer?.needs ?? '', budget: customer?.budget ?? null, noxhGroup: customer?.noxhGroup ?? '', ownerId: customer?.ownerId ?? '', stage: customer?.stage ?? 'NEW',
    agentId: customer?.agentId ?? null,
  });
  const { data: meta } = useData<{ projects: Option[]; staff: Option[] }>('/api/sale/leads/meta');
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const person = f.kind === 'PERSON';
  const referred = f.source === 'AGENT' || f.source === 'REFERRAL';
  const save = () => {
    // A masked account (the reader may not see it whole) is left as stored.
    const body = { ...f, bankAccount: f.bankAccount.includes('•') ? undefined : f.bankAccount, email: f.email || undefined, idIssuedOn: f.idIssuedOn || null, birthDate: person ? f.birthDate || null : null, interestProject: f.interestProject || null, ownerId: f.ownerId || null, agentId: referred ? f.agentId : null };
    // AC-KD-31: a shared phone saves, with a word on whose it is.
    return (customer ? api<{ warning: string | null }>(`/api/sale/customers/${customer.id}`, { method: 'PATCH', body }) : api<{ warning: string | null }>('/api/sale/customers', { method: 'POST', body }))
      .then((r) => { if (r.warning) toast.warning(r.warning); return r; });
  };
  return (
    <RecordSheet
      title={customer ? `${customer.code} · ${customer.name}` : 'Thêm khách hàng'}
      size="lg"
      canSave={f.name.trim().length >= 2 && f.phone.replace(/\D/g, '').length >= 9}
      onSave={save}
      saved={customer ? 'Đã lưu khách hàng' : 'Đã thêm khách hàng'}
      onDelete={customer && deletable ? () => api(`/api/sale/customers/${customer.id}`, { method: 'DELETE' }).then(() => { gone.current = true; }) : undefined}
      deleteQuestion={customer ? `Xoá khách hàng ${customer.code}?` : undefined}
      onDone={() => onDone(gone.current)}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại khách" htmlFor="ck"><Select id="ck" value={f.kind} options={CUSTOMER_KIND_OPTIONS} onChange={(v) => set({ kind: v })} /></Field>
        <Field label={person ? 'Họ tên' : 'Tên tổ chức'} htmlFor="cn"><Input id="cn" autoFocus={!customer} value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Điện thoại" htmlFor="cp"><Input id="cp" inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Điện thoại khác" htmlFor="cp2"><Input id="cp2" inputMode="tel" value={f.phone2} onChange={(e) => set({ phone2: e.target.value })} /></Field>
        <Field label="Mã số thuế" htmlFor="ctx"><Input id="ctx" inputMode="numeric" value={f.taxCode} onChange={(e) => set({ taxCode: e.target.value })} /></Field>
        <Field label="Tài khoản ngân hàng" htmlFor="cba"><Input id="cba" value={f.bankAccount} onChange={(e) => set({ bankAccount: e.target.value })} /></Field>
        <Field label="Email" htmlFor="ce"><Input id="ce" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label={person ? 'Số CCCD / hộ chiếu' : 'Mã số thuế'} htmlFor="ci"><Input id="ci" inputMode="numeric" value={f.idNo} onChange={(e) => set({ idNo: e.target.value })} /></Field>
        <Field label="Ngày cấp" htmlFor="cio"><DatePicker id="cio" value={f.idIssuedOn} clearable onChange={(v) => set({ idIssuedOn: v })} /></Field>
        <Field label="Nơi cấp" htmlFor="cib"><SuggestInput id="cib" value={f.idIssuedBy} options={ID_ISSUERS} onChange={(v) => set({ idIssuedBy: v })} /></Field>
        {person && <Field label="Ngày sinh" htmlFor="cb"><DatePicker id="cb" value={f.birthDate} clearable onChange={(v) => set({ birthDate: v })} /></Field>}
        <Field label="Nguồn khách" htmlFor="cs"><Select id="cs" value={f.source} options={SOURCE_OPTIONS} onChange={(v) => set({ source: v })} /></Field>
        {referred && <Field label="Đại lý / CTV giới thiệu" htmlFor="cag"><SearchSelect id="cag" value={f.agentId} label={customer?.agent} load={agentOptions} clearable onChange={(v) => set({ agentId: v })} placeholder="Tìm tên, mã đơn vị" /></Field>}
        <Field label="Tình trạng" htmlFor="cst"><Select id="cst" value={f.stage} options={CUSTOMER_STAGE_OPTIONS} onChange={(v) => set({ stage: v })} /></Field>
        <Field label="Dự án quan tâm" htmlFor="cip"><Select id="cip" value={f.interestProject} options={[{ value: '', label: 'Chưa chọn' }, ...(meta?.projects ?? [])]} onChange={(v) => set({ interestProject: v })} /></Field>
        <Field label="Nhân viên phụ trách" htmlFor="cow"><Select id="cow" value={f.ownerId} options={[{ value: '', label: 'Chưa phân' }, ...(meta?.staff ?? [])]} onChange={(v) => set({ ownerId: v })} /></Field>
        <Field label="Khả năng tài chính (đồng)" htmlFor="cbu"><MoneyInput id="cbu" value={f.budget} onChange={(v) => set({ budget: v })} /></Field>
        {person && <Field label="Nhóm đối tượng NOXH" htmlFor="cng"><Select id="cng" value={f.noxhGroup} options={[{ value: '', label: 'Không thuộc / chưa xác định' }, ...Object.entries(NOXH_GROUP).map(([value, label]) => ({ value, label }))]} onChange={(v) => set({ noxhGroup: v })} /></Field>}
        <div className="sm:col-span-2"><Field label="Nhu cầu" htmlFor="cnd"><Textarea id="cnd" rows={2} value={f.needs} onChange={(e) => set({ needs: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Địa chỉ liên hệ" htmlFor="ca"><Input id="ca" value={f.address} onChange={(e) => set({ address: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="cno"><Textarea id="cno" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
      <Checkbox checked={f.consent} onChange={(v) => set({ consent: v })}>Khách đồng ý cho xử lý dữ liệu cá nhân và nhận tin</Checkbox>
    </RecordSheet>
  );
}
