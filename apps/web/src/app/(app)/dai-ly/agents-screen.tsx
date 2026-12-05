'use client';

import { ACTIVE_OPTIONS, api, Badge, Button, Checkbox, confirm, CopyButton, DataTable, downloadXlsx, DatePicker, Dialog, DialogContent, Field, formatAgo, formatMoney, generatePassword, Input, MultiSelect, PageHeader, QuantityInput, RecordSheet, RowAction, SearchSelect, Select, Sheet, Skeleton, Tabs, TempPasswordInput, Textarea, toast, useData, useList, type Column } from '@home/ui';
import { Ban, CheckCircle2, FileDown, FilePlus2, Lock, LockOpen, Pencil, Plus, Printer, Scale, Send, Undo2, UserPlus } from 'lucide-react';
import { Attachments } from '@/components/attachments';
import { SaleRecordTabs } from '@/components/sale-record';
import { useSaleProject } from '@/lib/sales';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { loadPeople, suggestUsername } from '@/lib/people';
import { BANK_OPTIONS } from '@/lib/banks';
import { COMMISSION_STATUS, recentMonths } from '@/lib/sale';
import { vnDate } from '@/lib/schedule';
import { ProcessButtons } from '@/components/process-button';

interface Agent {
  id: string; code: string; name: string; taxCode: string; contractNo: string; contractFrom: string | null; contractTo: string | null; commissionRate: number;
  contact: string; phone: string; active: boolean; note: string; leads: number; contracts: number; accounts: number; expired: boolean;
  idNo: string; email: string; address: string; bankAccount: string; bankName: string; bankHolder: string; staffId: string | null; staff: string | null; pitRate: number;
  owner: 'BLOCK' | 'BAN'; projects: string[]; groups: string[]; appraisal: Partial<Appraisal>; approvedAt: string | null; approvalRequestId: string | null; endRequestId: string | null;
}
interface Appraisal { kind: string; legal: string; license: string; area: string; staff: number; results: string }
interface Review { id: string; code: string; name: string; active: boolean; leads: number; deals: number; cancelled: number; lastDeal: string | null; idleQuarters: number; flagged: boolean; ending: boolean }
const KIND_LABEL: Record<string, string> = { COMPANY: 'Đại lý', EXCHANGE: 'Sàn giao dịch', PERSON: 'Cộng tác viên' };
const GROUP_OPTIONS = [{ value: 'A', label: 'Nhóm A' }, { value: 'B', label: 'Nhóm B' }, { value: 'C', label: 'Nhóm C' }, { value: 'D', label: 'Nhóm D' }];
interface Account { id: string; username: string; fullName: string; phone: string | null; email: string | null; status: 'ACTIVE' | 'DISABLED'; lastLoginAt: string | null }
interface Line { contractId: string; contractCode: string; customer: string; unit: string; projectCode: string; payee: 'AGENT' | 'STAFF'; name: string; base: string; rate: number; amount: string }
interface Sheet_ { id: string; month: string; status: string; total: string; count: number; lines: Line[]; paidOn: string | null; createdAt: string }
type Tab = 'agents' | 'review' | 'commissions';

/** SL-06 «Đại lý, hoa hồng»: distribution contracts with portal accounts, and the monthly commission sheet. */
export function AgentsScreen({ canEdit, canPay, canBanFile = false, tab: first }: { canEdit: boolean; canPay: boolean; canBanFile?: boolean; tab?: Tab }) {
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(first ?? (params.get('tab') as Tab) ?? 'agents');
  return (
    <>
      <PageHeader title={first === 'commissions' ? 'Đối soát hoa hồng' : 'Đại lý – cộng tác viên'} actions={<><ProcessButtons title={first === 'commissions' ? 'Đối soát hoa hồng' : 'Đại lý – cộng tác viên'} steps={first === 'commissions' ? ['Tính hoa hồng theo hợp đồng đủ điều kiện (đã ký, đã thu đủ tỷ lệ)', 'Lập bảng đối soát theo tháng và theo đối tác', 'Trình duyệt', 'Kế toán xác nhận đã chi', 'Đối tác ký xác nhận đối soát'] : ['Tạo hồ sơ đối tác: mã, tên, hợp đồng hợp tác, thời hạn, tỷ lệ hoa hồng', 'Mở dự án / nhóm hàng được phân phối', 'Cấp tài khoản cổng đại lý nếu cần', 'Đối soát hoa hồng theo đối tác']} /><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></>} />
      <Tabs className="mb-3" tabs={[{ value: 'agents', label: 'Đại lý' }, { value: 'review', label: 'Đánh giá quý (Ban)' }, { value: 'commissions', label: 'Bảng hoa hồng Khối' }]} value={tab} onChange={setTab} />
      {tab === 'agents' && <Agents canEdit={canEdit} canBanFile={canBanFile} />}
      {tab === 'review' && <Reviews canEnd={canBanFile} />}
      {tab === 'commissions' && <Commissions canEdit={canEdit} canPay={canPay} />}
    </>
  );
}

/** QT-05 step 8: each Ban agent's quarter; no deal over the quarters set flags it for termination. */
function Reviews({ canEnd }: { canEnd: boolean }) {
  const { data, reload } = useData<{ quarter: string; items: Review[] }>('/api/sale/agents/review');
  const [ending, setEnding] = useState<Review | null>(null);
  const cols: Column<Review>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Đại lý', value: (r) => r.name },
    { id: 'leads', header: 'Khách đăng ký', kind: 'number', value: (r) => r.leads },
    { id: 'deals', header: 'Giao dịch', kind: 'number', value: (r) => r.deals },
    { id: 'cancelled', header: 'Hủy', kind: 'number', value: (r) => r.cancelled },
    { id: 'lastDeal', header: 'Giao dịch gần nhất', kind: 'date', value: (r) => r.lastDeal },
    { id: 'flag', header: 'Đánh giá', kind: 'status', cell: (r) => (!r.active ? <Badge>Đã chấm dứt</Badge> : r.ending ? <Badge tone="warning">Đang trình chấm dứt</Badge> : r.flagged ? <Badge tone="danger">{`${r.idleQuarters} quý không giao dịch`}</Badge> : <Badge tone="success">Đạt</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => (canEnd && r.active && !r.ending ? <RowAction label="Đề xuất chấm dứt" icon={<Ban />} onClick={() => setEnding(r)} /> : null) },
  ];
  return (
    <>
      <p className="mb-2 text-sm text-text-2">{data ? `Quý ${data.quarter.slice(6)}/${data.quarter.slice(0, 4)}` : ''}</p>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data?.items} rowKey={(r) => r.id} loading={!data} paging="local" emptyText="Chưa có đại lý nào của Ban được duyệt" />
      <Dialog open={!!ending} onOpenChange={(v) => !v && setEnding(null)}>{ending && <EndForm agent={ending} onDone={() => { setEnding(null); reload(); }} />}</Dialog>
    </>
  );
}

function EndForm({ agent, onDone }: { agent: { id: string; name: string }; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/agents/${agent.id}/end`, { method: 'POST', body: { reason } }); toast.success('Đã trình Giám đốc Ban'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Đề xuất chấm dứt · ${agent.name}`} footer={<Button variant="danger" loading={busy} disabled={reason.trim().length < 5} onClick={save}>Trình chấm dứt</Button>}>
      <Field label="Lý do" htmlFor="er"><Textarea id="er" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Hai quý liền không có giao dịch, vi phạm điều cấm…" /></Field>
    </DialogContent>
  );
}

function Agents({ canEdit, canBanFile }: { canEdit: boolean; canBanFile: boolean }) {
  const list = useList<Agent>('/api/sale/agents', { id: 'name', dir: 'asc' }, {}, { active: ['true'] });
  const [open, setOpen] = useState<Agent | 'new' | null>(null);
  const status = (a: Agent) => (a.owner === 'BAN' && !a.approvedAt ? <Badge tone="warning">Ban · chờ duyệt</Badge> : !a.active ? <Badge>Tạm dừng</Badge> : a.expired ? <Badge tone="danger">Hết hạn</Badge> : <Badge tone="success">{a.owner === 'BAN' ? 'Ban · đang hoạt động' : 'Đang hoạt động'}</Badge>);
  const columns: Column<Agent>[] = [
    { id: 'code', header: 'Mã đối tác', kind: 'code', sortable: true, value: (a) => a.code },
    { id: 'name', header: 'Tên đối tác', sortable: true, cell: (a) => <span className="font-medium text-navy">{a.name}</span> },
    { id: 'kind', header: 'Loại', value: (a) => KIND_LABEL[a.appraisal?.kind ?? ''] ?? null },
    { id: 'contact', header: 'Người đại diện', value: (a) => a.contact || null },
    { id: 'phone', header: 'Điện thoại', value: (a) => a.phone || null },
    { id: 'contractNo', header: 'Số hợp đồng hợp tác', value: (a) => a.contractNo || null },
    { id: 'contractFrom', header: 'Hợp tác từ', kind: 'date', value: (a) => (a.contractFrom ? vnDate(a.contractFrom) : null) },
    { id: 'contractTo', header: 'Đến', kind: 'date', sortable: true, cell: (a) => <span className={a.expired ? 'font-medium text-danger' : ''}>{vnDate(a.contractTo)}</span> },
    { id: 'staff', header: 'Nhân viên phụ trách', value: (a) => a.staff },
    { id: 'bank', header: 'Tài khoản nhận hoa hồng', value: (a) => (a.bankAccount ? `${a.bankAccount} · ${a.bankName}` : null) },
    { id: 'pitRate', header: 'Thuế TNCN', kind: 'number', value: (a) => `${a.pitRate.toLocaleString('vi-VN')} %` },
    { id: 'commissionRate', header: 'Tỷ lệ hoa hồng', kind: 'number', sortable: true, value: (a) => `${a.commissionRate.toLocaleString('vi-VN')} %` },
    { id: 'leads', header: 'Khách giới thiệu', kind: 'number', value: (a) => a.leads },
    { id: 'contracts', header: 'Hợp đồng', kind: 'number', value: (a) => a.contracts },
    { id: 'accounts', header: 'Tài khoản cổng', kind: 'status', value: (a) => (a.accounts ? 'Đã cấp' : 'Chưa cấp') },
    { id: 'active', header: 'Trạng thái', kind: 'status', cell: status },
    { id: 'act', header: '', kind: 'actions', cell: (a) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label={canEdit ? 'Sửa' : 'Xem'} icon={<Pencil />} onClick={() => setOpen(a)} />
        <RowAction label="Đối soát hoa hồng theo đối tác" icon={<Scale />} onClick={() => reconcile(a)} />
      </span>
    ) },
  ];
  const exportRows = () => list.all().then((rows) => downloadXlsx('Dai-ly-cong-tac-vien', ['Mã đối tác', 'Tên đối tác', 'Người đại diện', 'Điện thoại', 'Số hợp đồng hợp tác', 'Hợp tác từ', 'Đến', 'Tỷ lệ hoa hồng (%)', 'Khách giới thiệu', 'Hợp đồng', 'Trạng thái'],
    rows.map((a) => [a.code, a.name, a.contact, a.phone, a.contractNo, a.contractFrom ? vnDate(a.contractFrom) : '', a.contractTo ? vnDate(a.contractTo) : '', a.commissionRate, a.leads, a.contracts, !a.active ? 'Tạm dừng' : a.expired ? 'Hết hạn' : 'Đang hoạt động'])), (e: Error) => toast.error(e.message));
  return (
    <>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns}
        rows={list.rows}
        rowKey={(a) => a.id}
        loading={list.loading}
        onRowClick={setOpen} wide
        search={{ ...list.search, placeholder: 'Tìm tên, mã, mã số thuế…' }}
        filters={[{ id: 'active', label: 'Trạng thái', options: ACTIVE_OPTIONS, ...list.filter('active') }]}
        actions={<div className="flex gap-2"><Button size="sm" disabled={!list.data?.total} onClick={exportRows}><FileDown />Xuất file</Button>{canBanFile && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm đại lý</Button>}</div>}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có đại lý nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <AgentSheet agent={open === 'new' ? null : open} readOnly={!canEdit && !(canBanFile && (open === 'new' || open.owner === 'BAN'))} khoi={canEdit} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

/** Their «Biên bản đối soát theo đối tác»: every commission line this partner earned on the monthly sheets, in one file. */
async function reconcile(a: Agent) {
  try {
    const sheets = await api<Sheet_[]>('/api/sale/commissions');
    const lines = sheets.flatMap((s) => s.lines.filter((l) => l.payee === 'AGENT' && l.name === a.name).map((l) => ({ s, l })));
    if (!lines.length) { toast.info(`${a.name} chưa có dòng hoa hồng nào trên các bảng tháng`); return; }
    downloadXlsx(`Doi-soat-hoa-hong-${a.code}`, ['Tháng', 'Hợp đồng', 'Khách hàng', 'Mã căn', 'Dự án', 'Giá trị hợp đồng', 'Tỷ lệ (%)', 'Hoa hồng', 'Trạng thái bảng', 'Ngày chi'],
      lines.map(({ s, l }) => [`${s.month.slice(5)}/${s.month.slice(0, 4)}`, l.contractCode, l.customer, l.unit, l.projectCode, Number(l.base), l.rate, Number(l.amount), COMMISSION_STATUS[s.status] ?? s.status, s.paidOn ? vnDate(s.paidOn) : '']));
  } catch (e) { toast.error((e as Error).message); }
}

function AgentSheet({ agent, readOnly, khoi, onDone }: { agent: Agent | null; readOnly: boolean; khoi: boolean; onDone: () => void }) {
  const [adding, setAdding] = useState(false);
  if (agent && adding) return <AccountForm agent={agent} onDone={() => setAdding(false)} />;
  return <AgentForm agent={agent} readOnly={readOnly} khoi={khoi} onAddAccount={() => setAdding(true)} onDone={onDone} />;
}

function AgentForm({ agent, readOnly, khoi, onAddAccount, onDone }: { agent: Agent | null; readOnly: boolean; khoi: boolean; onAddAccount: () => void; onDone: () => void }) {
  const { projects } = useSaleProject();
  const ap = agent?.appraisal ?? {};
  const [f, setF] = useState({
    name: agent?.name ?? '', taxCode: agent?.taxCode ?? '', contractNo: agent?.contractNo ?? '', contractFrom: agent?.contractFrom ?? '', contractTo: agent?.contractTo ?? '',
    commissionRate: agent ? String(agent.commissionRate) : '2', contact: agent?.contact ?? '', phone: agent?.phone ?? '', active: agent?.active ?? true, note: agent?.note ?? '',
    idNo: agent?.idNo ?? '', email: agent?.email ?? '', address: agent?.address ?? '', bankAccount: agent?.bankAccount ?? '', bankName: agent?.bankName ?? '', bankHolder: agent?.bankHolder ?? '',
    staffId: agent?.staffId ?? null, staffName: agent?.staff ?? '', pitRate: agent ? String(agent.pitRate) : '10',
    owner: agent?.owner ?? (khoi ? 'BLOCK' : 'BAN'), projects: agent?.projects ?? [], groups: agent?.groups ?? [],
    kind: ap.kind ?? 'COMPANY', legal: ap.legal ?? '', license: ap.license ?? '', area: ap.area ?? '', staff: String(ap.staff ?? ''), results: ap.results ?? '',
  });
  const [ending, setEnding] = useState(false);
  const ban = f.owner === 'BAN';
  const submit = async () => {
    try { await api(`/api/sale/agents/${agent!.id}/submit`, { method: 'POST' }); toast.success('Đã trình duyệt đại lý và mức phí'); onDone(); } catch (e) { toast.error((e as Error).message); }
  };
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const rate = Number(f.commissionRate.replace(',', '.'));
  const pit = Number(f.pitRate.replace(',', '.'));
  const accounts = useData<Account[]>(agent && !readOnly ? `/api/sale/agents/${agent.id}/accounts` : null);
  const save = () => {
    const { kind, legal, license, area, staff, results, owner, staffName, ...rest } = f;
    const body = {
      ...rest, commissionRate: rate, pitRate: pit, contractFrom: f.contractFrom || null, contractTo: f.contractTo || null, ...(!agent && { owner }),
      // Every agent keeps its «Loại» (đại lý / CTV) in the appraisal; only a Ban agent fills the rest of it.
      appraisal: { kind, legal, license, area, staff: Number(staff) || 0, results }, ...(!ban && { projects: [], groups: [] }),
    };
    return agent ? api(`/api/sale/agents/${agent.id}`, { method: 'PATCH', body }) : api('/api/sale/agents', { method: 'POST', body });
  };
  async function setStatus(a: Account, status: Account['status']) {
    if (status === 'DISABLED' && !(await confirm(`Khoá tài khoản ${a.username}?`, { danger: true, confirmLabel: 'Khoá' }))) return;
    try {
      await api(`/api/sale/agents/${agent!.id}/accounts/${a.id}`, { method: 'PATCH', body: { status } });
      accounts.reload();
    } catch (e) { toast.error((e as Error).message); }
  }
  const fields = (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Mã đối tác" htmlFor="acode"><Input id="acode" disabled value={agent?.code ?? 'Tự động khi lưu'} /></Field>
        <Field label="Tên đối tác" htmlFor="an"><Input id="an" autoFocus={!agent} value={f.name} disabled={readOnly} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Loại" htmlFor="ak"><Select id="ak" value={f.kind} options={Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label }))} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Mã số thuế" htmlFor="at"><Input id="at" value={f.taxCode} disabled={readOnly} onChange={(e) => set({ taxCode: e.target.value })} /></Field>
        <Field label="Số hợp đồng hợp tác" htmlFor="ac"><Input id="ac" value={f.contractNo} disabled={readOnly} onChange={(e) => set({ contractNo: e.target.value })} /></Field>
        <Field label="Hợp tác từ" htmlFor="af"><DatePicker id="af" value={f.contractFrom} disabled={readOnly} clearable onChange={(v) => set({ contractFrom: v })} /></Field>
        <Field label="Đến" htmlFor="ato"><DatePicker id="ato" value={f.contractTo} disabled={readOnly} clearable onChange={(v) => set({ contractTo: v })} /></Field>
        <Field label="Hoa hồng (% giá trị hợp đồng)" htmlFor="ar"><QuantityInput id="ar" value={f.commissionRate} disabled={readOnly} onChange={(v) => set({ commissionRate: v })} /></Field>
        {f.kind !== 'PERSON' && <Field label="Người đại diện" htmlFor="ap"><Input id="ap" value={f.contact} disabled={readOnly} onChange={(e) => set({ contact: e.target.value })} /></Field>}
        <Field label="Điện thoại" htmlFor="aph"><Input id="aph" inputMode="tel" value={f.phone} disabled={readOnly} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Email" htmlFor="aem"><Input id="aem" type="email" value={f.email} disabled={readOnly} onChange={(e) => set({ email: e.target.value })} /></Field>
        {f.kind === 'PERSON' && <Field label="Số CCCD" htmlFor="aid"><Input id="aid" inputMode="numeric" value={f.idNo} disabled={readOnly} onChange={(e) => set({ idNo: e.target.value })} /></Field>}
        <div className="sm:col-span-2"><Field label="Địa chỉ" htmlFor="aad"><Input id="aad" value={f.address} disabled={readOnly} onChange={(e) => set({ address: e.target.value })} /></Field></div>
        <Field label="Nhân viên phụ trách" htmlFor="ast"><SearchSelect id="ast" value={f.staffId} label={f.staffName} load={loadPeople} disabled={readOnly} clearable placeholder="Gõ tên nhân viên" onChange={(v, o) => set({ staffId: v, staffName: o?.label ?? '' })} /></Field>
        <Field label="Số tài khoản nhận hoa hồng" htmlFor="aba"><Input id="aba" inputMode="numeric" value={f.bankAccount} disabled={readOnly} onChange={(e) => set({ bankAccount: e.target.value })} /></Field>
        <Field label="Ngân hàng" htmlFor="abn">{readOnly ? <Input id="abn" disabled value={f.bankName} /> : <Select id="abn" value={f.bankName || undefined} onChange={(v) => set({ bankName: v })} options={BANK_OPTIONS} placeholder="Chọn ngân hàng" />}</Field>
        <Field label="Chủ tài khoản" htmlFor="abh"><Input id="abh" value={f.bankHolder} disabled={readOnly} onChange={(e) => set({ bankHolder: e.target.value })} /></Field>
        <Field label="Thuế TNCN khấu trừ (%)" htmlFor="apit"><QuantityInput id="apit" value={f.pitRate} disabled={readOnly} onChange={(v) => set({ pitRate: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="ano"><Textarea id="ano" rows={2} value={f.note} disabled={readOnly} onChange={(e) => set({ note: e.target.value })} /></Field></div>
        {!agent && khoi && <Field label="Đơn vị quản lý" htmlFor="aow"><Select id="aow" value={f.owner} options={[{ value: 'BLOCK', label: 'Phòng Kinh doanh Khối' }, { value: 'BAN', label: 'Ban Dự án Kinh doanh' }]} onChange={(v) => set({ owner: v as 'BLOCK' | 'BAN' })} /></Field>}
      </div>
      {ban && (
        <div className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-navy">Hồ sơ thẩm định và phạm vi bán (Ban)</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Dự án được mở" htmlFor="apj"><MultiSelect id="apj" value={f.projects} disabled={readOnly} options={(projects ?? []).filter((p) => p.owner === 'BAN')} onChange={(v) => set({ projects: v })} /></Field>
            <Field label="Nhóm hàng được mở" htmlFor="agr"><MultiSelect id="agr" value={f.groups} disabled={readOnly} placeholder="Mọi nhóm" options={GROUP_OPTIONS} onChange={(v) => set({ groups: v })} /></Field>
            <Field label={f.kind === 'PERSON' ? 'Giấy tờ nhân thân' : 'Đăng ký kinh doanh'} htmlFor="al"><Input id="al" value={f.legal} disabled={readOnly} onChange={(e) => set({ legal: e.target.value })} /></Field>
            <Field label="Điều kiện hành nghề môi giới" htmlFor="alc"><Input id="alc" value={f.license} disabled={readOnly} onChange={(e) => set({ license: e.target.value })} /></Field>
            <Field label="Địa bàn" htmlFor="aa"><Input id="aa" value={f.area} disabled={readOnly} onChange={(e) => set({ area: e.target.value })} /></Field>
            <Field label="Số nhân viên" htmlFor="as"><Input id="as" inputMode="numeric" value={f.staff} disabled={readOnly} onChange={(e) => set({ staff: e.target.value.replace(/\D/g, '') })} /></Field>
          </div>
          <Field label="Kết quả bán dự án tương tự" htmlFor="ars"><Textarea id="ars" rows={2} value={f.results} disabled={readOnly} onChange={(e) => set({ results: e.target.value })} /></Field>
          {agent && <Attachments ownerType="saleagent" ownerId={agent.id} canEdit={!readOnly} />}
        </div>
      )}
      {agent && <Field label="Trạng thái" htmlFor="ast2"><Select id="ast2" value={f.active ? (agent.expired ? 'expired' : 'on') : 'off'} options={[{ value: 'on', label: 'Đang hoạt động' }, { value: 'off', label: 'Tạm dừng' }, ...(agent.expired ? [{ value: 'expired', label: 'Hết hạn' }] : [])]} onChange={(v) => !readOnly && set({ active: v !== 'off' })} /></Field>}
      {agent && !readOnly && (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-navy">Tài khoản cổng đối tác</h3>
          {!accounts.data ? <Skeleton className="h-16" /> : accounts.data.length ? (
            <ul className="flex flex-col gap-2">
              {accounts.data.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                  <div><div className="font-medium text-navy">{a.fullName}</div><div className="text-xs text-muted">{a.username} · {a.lastLoginAt ? `đăng nhập ${formatAgo(a.lastLoginAt)}` : 'chưa đăng nhập'}</div></div>
                  <div className="flex items-center gap-2">
                    {a.status === 'DISABLED' && <Badge>Đã khoá</Badge>}
                    <RowAction label={a.status === 'ACTIVE' ? 'Khoá' : 'Mở khoá'} icon={a.status === 'ACTIVE' ? <Lock /> : <LockOpen />} onClick={() => setStatus(a, a.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE')} />
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">Chưa cấp tài khoản</p>}
        </div>
      )}
    </>
  );
  return (
    <RecordSheet
      title={agent ? `${agent.code} · ${agent.name}` : 'Thêm đại lý'}
      size="lg"
      readOnly={readOnly}
      canSave={f.name.trim().length >= 2 && rate >= 0 && rate <= 20 && pit >= 0 && pit <= 35}
      onSave={save}
      saved={agent ? 'Đã lưu đại lý' : 'Đã thêm đại lý'}
      onDelete={agent && !agent.leads && !agent.contracts && !agent.accounts ? () => api(`/api/sale/agents/${agent.id}`, { method: 'DELETE' }) : undefined}
      deleteQuestion={agent ? `Xoá đại lý ${agent.name}?` : undefined}
      actions={!readOnly && (agent && (
        <>
          {agent.active && <Button onClick={onAddAccount}><UserPlus />Cấp tài khoản</Button>}
          {!readOnly && agent.owner === 'BAN' && !agent.approvedAt && <Button variant="primary" onClick={submit}><Send />Trình duyệt</Button>}
          {!readOnly && agent.owner === 'BAN' && agent.active && <Button onClick={() => setEnding(true)}><Ban />Đề xuất chấm dứt</Button>}
          <Dialog open={ending} onOpenChange={setEnding}>{ending && <EndForm agent={agent} onDone={() => { setEnding(false); onDone(); }} />}</Dialog>
        </>
      ))}
      onDone={onDone}
    >
      {agent ? <SaleRecordTabs entity="agent" id={agent.id}><div className="flex flex-col gap-4">{fields}</div></SaleRecordTabs> : fields}
    </RecordSheet>
  );
}

function AccountForm({ agent, onDone }: { agent: Agent; onDone: () => void }) {
  const [f, setF] = useState({ fullName: '', username: '', phone: '', password: generatePassword() });
  const [own, setOwn] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const note = `Địa chỉ: ${typeof window === 'undefined' ? '' : window.location.origin}\nTên đăng nhập: ${f.username}\nMật khẩu tạm: ${f.password}\nLần đầu đăng nhập hệ thống sẽ yêu cầu đổi mật khẩu.`;
  return (
    <RecordSheet
      title={`Cấp tài khoản · ${agent.name}`}
      canSave={!!f.fullName.trim() && f.username.length >= 3 && f.password.length >= 8}
      onSave={() => api(`/api/sale/agents/${agent.id}/accounts`, { method: 'POST', body: { ...f, phone: f.phone || undefined } })}
      saved="Đã cấp tài khoản"
      actions={<CopyButton size="md" label="Sao chép thông tin đăng nhập" copied="Đã sao chép tên đăng nhập và mật khẩu" text={note} />}
      onDone={onDone}
    >
      <Field label="Họ tên nhân viên sàn" htmlFor="pf"><Input id="pf" autoFocus value={f.fullName} onChange={(e) => set({ fullName: e.target.value, ...(!own && { username: suggestUsername(e.target.value) }) })} /></Field>
      <Field label="Tên đăng nhập" htmlFor="pu"><Input id="pu" autoComplete="off" value={f.username} onChange={(e) => { setOwn(true); set({ username: e.target.value.toLowerCase() }); }} /></Field>
      <Field label="Điện thoại" htmlFor="pp"><Input id="pp" inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
      <Field label="Mật khẩu tạm" htmlFor="pw"><TempPasswordInput id="pw" value={f.password} onChange={(v) => set({ password: v })} /></Field>
    </RecordSheet>
  );
}

function Commissions({ canEdit, canPay }: { canEdit: boolean; canPay: boolean }) {
  const months = recentMonths();
  const { data: sheets, reload } = useData<Sheet_[]>('/api/sale/commissions');
  const [month, setMonth] = useState(months[1]!.value);
  const { data: draft, loading } = useData<{ lines: Line[]; total: string }>(canEdit ? `/api/sale/commissions/draft?month=${month}` : null);
  const [viewing, setViewing] = useState<Sheet_ | null>(null);
  const [paying, setPaying] = useState<Sheet_ | null>(null);
  const [busy, setBusy] = useState(false);
  const existing = sheets?.find((s) => s.month === month);

  async function act(path: string, done: string, method = 'POST', body?: object) {
    setBusy(true);
    try { await api(path, { method, body }); toast.success(done); reload(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  }

  const lineColumns: Column<Line>[] = [
    { id: 'contract', header: 'Hợp đồng', kind: 'code', value: (l) => l.contractCode },
    { id: 'customer', header: 'Khách hàng', cell: (l) => <div><div>{l.customer}</div><div className="text-xs text-muted">{l.projectCode} · {l.unit}</div></div> },
    { id: 'payee', header: 'Người hưởng', cell: (l) => <div><div>{l.name}</div><div className="text-xs text-muted">{l.payee === 'AGENT' ? 'Đại lý' : 'Nhân viên Kinh doanh'}</div></div> },
    { id: 'base', header: 'Giá trị hợp đồng', kind: 'money', value: (l) => Number(l.base) },
    { id: 'rate', header: 'Tỷ lệ', kind: 'number', value: (l) => `${l.rate.toLocaleString('vi-VN')} %` },
    { id: 'amount', header: 'Hoa hồng', kind: 'money', value: (l) => Number(l.amount) },
  ];
  const sheetColumns: Column<Sheet_>[] = [
    { id: 'month', header: 'Tháng', kind: 'code', value: (s) => `${s.month.slice(5)}/${s.month.slice(0, 4)}` },
    { id: 'count', header: 'Số hợp đồng', kind: 'number', value: (s) => s.count },
    { id: 'total', header: 'Tổng hoa hồng', kind: 'money', value: (s) => Number(s.total) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (s) => <Badge>{COMMISSION_STATUS[s.status]}{s.paidOn ? ` ${vnDate(s.paidOn)}` : ''}</Badge> },
    {
      id: 'actions', header: '', kind: 'actions', cell: (s) => (
        <div className="flex justify-end">
          {canEdit && s.status === 'DRAFT' && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => act(`/api/sale/commissions/${s.id}/submit`, 'Đã trình duyệt bảng hoa hồng')} />}
          {canEdit && s.status === 'DRAFT' && <RowAction label="Xoá để lập lại" icon={<Ban />} danger onClick={async () => { if (await confirm(`Xoá bảng hoa hồng tháng ${s.month}?`, { danger: true, confirmLabel: 'Xoá' })) await act(`/api/sale/commissions/${s.id}`, 'Đã xoá', 'DELETE'); }} />}
          {canEdit && s.status === 'IN_APPROVAL' && <RowAction label="Rút lại" icon={<Undo2 />} onClick={() => act(`/api/sale/commissions/${s.id}/withdraw`, 'Đã rút lại')} />}
          {canPay && s.status === 'APPROVED' && <RowAction label="Ghi đã chi" icon={<CheckCircle2 />} onClick={() => setPaying(s)} />}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {canEdit && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-48"><Select value={month} options={months} onChange={setMonth} /></div>
            {draft && !existing && <Button variant="primary" size="sm" loading={busy} disabled={!draft.lines.length} onClick={() => act('/api/sale/commissions', `Đã lập bảng hoa hồng tháng ${month}`, 'POST', { month })}><FilePlus2 />Lập bảng tháng này</Button>}
            {draft && <span className="text-sm text-muted">Đủ điều kiện: <span className="font-semibold text-navy">{draft.lines.length} hợp đồng · {formatMoney(Number(draft.total))}</span></span>}
          </div>
          {/* short list: the contracts that earned commission in one month. */}
          {!existing && <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={lineColumns} rows={draft?.lines} rowKey={(l) => l.contractId} loading={loading} emptyText="Chưa có hợp đồng đủ điều kiện trong tháng" />}
        </div>
      )}
      {/* short list: one sheet a month, the last three years. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={sheetColumns} rows={sheets} rowKey={(s) => s.id} loading={!sheets} onRowClick={setViewing} emptyText="Chưa có bảng hoa hồng" />
      <Dialog open={!!viewing} onOpenChange={(v) => !v && setViewing(null)}>
        {viewing && (
          <DialogContent title={`Bảng hoa hồng tháng ${viewing.month.slice(5)}/${viewing.month.slice(0, 4)}`} description={`${viewing.count} hợp đồng · ${formatMoney(Number(viewing.total))}`} size="xl">
            <DataTable
              // no export: the screen has its own Excel button
              noExport
              columns={lineColumns} rows={viewing.lines} rowKey={(l) => l.contractId} />
          </DialogContent>
        )}
      </Dialog>
      <Dialog open={!!paying} onOpenChange={(v) => !v && setPaying(null)}>
        {paying && <PaidForm sheet={paying} onDone={() => { setPaying(null); reload(); }} />}
      </Dialog>
    </div>
  );
}

function PaidForm({ sheet, onDone }: { sheet: Sheet_; onDone: () => void }) {
  const [paidOn, setPaidOn] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/commissions/${sheet.id}/paid`, { method: 'POST', body: { paidOn } }); toast.success('Đã ghi chi hoa hồng'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title={`Chi hoa hồng tháng ${sheet.month.slice(5)}/${sheet.month.slice(0, 4)}`} footer={<Button variant="primary" loading={busy} disabled={!paidOn} onClick={save}>Lưu</Button>}>
      <Field label="Ngày chi" htmlFor="po"><DatePicker id="po" value={paidOn} onChange={setPaidOn} /></Field>
    </DialogContent>
  );
}
