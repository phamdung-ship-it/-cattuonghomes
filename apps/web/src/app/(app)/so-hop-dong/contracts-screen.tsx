'use client';

import { api, Badge, Button, Checkbox, cn, confirm, DataTable, downloadXlsx, DatePicker, Field, formatMoney, formatMoneyShort, Input, MoneyInput, PageHeader, RecordSheet, RowAction, SearchSelect, Select, Sheet, StatCard, SuggestInput, Tabs, Textarea, toast, useData, useList, withRowActions, type Column, type Option } from '@home/ui';
import { AlertTriangle, CheckCheck, Download, FilePlus, FileSignature, Hourglass, Plus, RefreshCw, ScanLine, Trash2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Appendices } from '@/components/appendices';
import { ContractLegal } from '@/components/contract-legal';
import { TracePanel } from '@/components/trace';
import { CONTRACT_STATUS as STATUS, costCodeOptions, fetchAll, FLAGS, flagTone, options, STAGE, STORED_FLAGS, type ContractStatus as Status } from '@/lib/contracts';
import { useProject, vnDate } from '@/lib/schedule';
import { LotForm, type Lot } from '../goi-thau/lots-screen';
import { GroupRegister } from './group-register';
import { HANDLING, STEP, type Step } from '@/components/voucher-checks';

type Kind = 'CONSTRUCTION' | 'CONSULTING' | 'INSPECTION' | 'OTHER';
type BondKind = 'PERFORMANCE' | 'ADVANCE' | 'WARRANTY' | 'INSURANCE';
interface Bond { id?: string; kind: BondKind; number: string; issuer: string; amount: string | null; expiresOn: string; state?: 'expired' | 'soon' | 'ok' }
export interface Contract {
  id: string; projectCode: string; lot: { code: string; name: string } | null; number: string | null; name: string; kind: Kind; contractor: string; value: string;
  priceType: string; advanceRate: number | null; recoveryRate: number | null; retentionRate: number | null; maxPayRate: number | null; advance: string | null;
  paymentTerms: string; latePenalty: string; signedOn: string | null; startsOn: string | null; endsOn: string | null; status: Status; note: string;
  bonds: Bond[]; watch: Bond | null;
  appendixValue: string | null; settledValue: string | null; paid: string; remaining: string | null; issues: string[]; disputed: string | null; resolveBy: string | null; sourceDocumentId: string | null;
  costCode: string | null; packageId: string | null; partyA: string; valueBeforeTax: string | null; vatRate: number | null; taxAmount: string | null; advanceMax: string | null; paymentTermDays: number | null;
  storedFlags: string[]; flags: { code: string; label: string }[]; taxMismatch: boolean;
}
interface Row extends Contract {
  costName: string | null; stage: { code: string; label: string }; effective: string; accepted: string; acceptancePercent: number | null;
  lastAcceptance: { number: number; minutesOn: string } | null; toAccept: string; advanceBalance: string; paidCount: number; pending: number; approvedSpend: string | null;
}
interface Summary {
  count: number; active: number; value: string; bondsSoon: number; bondsExpired: number; lotsWithout: string[]; committed: string; remaining: string; suspended: number; issues: number;
  effective: string; approvedSpend: string; advanceBalance: string; withAdvance: number; pending: number; pendingAmount: string;
}

const KIND: Record<Kind, string> = { CONSTRUCTION: 'Thi công', CONSULTING: 'Tư vấn', INSPECTION: 'Kiểm định, thí nghiệm', OTHER: 'Khác' };
const PRICE: Record<string, string> = { LUMP_SUM: 'Trọn gói', FIXED_UNIT: 'Đơn giá cố định', ADJUSTED_UNIT: 'Đơn giá điều chỉnh', TIME_BASED: 'Theo thời gian' };
const BOND: Record<BondKind, string> = { PERFORMANCE: 'Bảo lãnh thực hiện', ADVANCE: 'Bảo lãnh tạm ứng', WARRANTY: 'Bảo lãnh bảo hành', INSURANCE: 'Bảo hiểm công trình' };
const billions = (v: string | number) => formatMoneyShort(Number(v));
const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`);
const money = (v: string | null) => (v === null ? null : Number(v));

const numberCell = (c: Row) => (
  <span className="flex flex-col">
    <b className="text-navy">{c.number ?? 'Chưa có số'}</b>
    <span className="text-xs text-muted">{vnDate(c.signedOn)}</span>
  </span>
);
const valueOf = (c: Row) => Number(c.value) + Number(c.appendixValue ?? 0);
const stageCell = (c: Row) => <Badge tone={STAGE[c.stage.code]?.tone ?? 'neutral'}>{c.stage.label}</Badge>;
const flagCell = (c: Row) => (
  <span className="flex flex-wrap gap-1">
    {c.flags.map((f) => <Badge key={f.code} tone={flagTone(f.code)}>{f.label}</Badge>)}
    {c.taxMismatch && <Badge tone="warning" title="Giá trước thuế cộng thuế không bằng giá sau thuế">Lệch thuế</Badge>}
    {c.issues.length > 0 && <Badge tone="danger" title={c.issues.join('\n')}>Cần đối chiếu</Badge>}
  </span>
);

/** SCR-T3-04 «Tài chính»: the money columns the Khối's own list shows first. */
const FINANCE: Column<Row>[] = [
  { id: 'number', header: 'Số HĐ, ngày ký', sortable: true, cell: numberCell, value: (c) => c.number },
  { id: 'group', header: 'Nhóm HĐ', kind: 'status', filter: false, cell: (c) => <Badge tone="info">{groupOf(c.kind)}</Badge> },
  { id: 'name', header: 'Nội dung hợp đồng', value: (c) => c.name },
  { id: 'contractor', header: 'Nhà thầu', value: (c) => c.contractor },
  { id: 'costCode', header: 'Mã chi phí', kind: 'code', value: (c) => c.costCode },
  { id: 'stage', header: 'Tình trạng', kind: 'status', cell: stageCell },
  { id: 'value', header: 'Giá trị HĐ', kind: 'money', sortable: true, value: valueOf },
  { id: 'settled', header: 'Giá trị quyết toán', kind: 'money', value: (c) => money(c.settledValue) },
  { id: 'effective', header: 'Giá HĐ hiệu lực', kind: 'money', optional: true, value: (c) => Number(c.effective) },
  { id: 'approvedSpend', header: 'Đã duyệt chi', kind: 'money', value: (c) => money(c.approvedSpend) },
  { id: 'paidCount', header: 'Số đợt đã TT', kind: 'number', value: (c) => c.paidCount },
  // TT-10: worked out by the system, never typed.
  { id: 'remaining', header: 'Còn phải trả', kind: 'money', value: (c) => money(c.remaining) },
  { id: 'flags', header: 'Cờ', kind: 'status', cell: flagCell, filter: false },
  { id: 'accepted', header: 'NT lũy kế', kind: 'money', value: (c) => Number(c.accepted) },
  { id: 'advanceBalance', header: 'Dư tạm ứng', kind: 'money', value: (c) => Number(c.advanceBalance) },
  { id: 'partyA', header: 'Bên A', value: (c) => c.partyA, optional: true },
];

/** SCR-T3-04 «Nghiệm thu» (MN-10 «Biên bản nghiệm thu»): what is accepted against the effective price. */
const ACCEPTANCE: Column<Row>[] = [
  { id: 'number', header: 'Số HĐ, ngày ký', sortable: true, cell: numberCell, value: (c) => c.number },
  { id: 'group', header: 'Nhóm HĐ', kind: 'status', filter: false, cell: (c) => <Badge tone="info">{groupOf(c.kind)}</Badge> },
  { id: 'name', header: 'Nội dung hợp đồng', value: (c) => c.name },
  { id: 'contractor', header: 'Nhà thầu', value: (c) => c.contractor },
  { id: 'stage', header: 'Tình trạng', kind: 'status', cell: stageCell },
  { id: 'value', header: 'Giá HĐ hiệu lực', kind: 'money', sortable: true, value: (c) => Number(c.effective) },
  { id: 'accepted', header: 'NT lũy kế', kind: 'money', value: (c) => Number(c.accepted) },
  { id: 'percent', header: '% NT', kind: 'number', value: (c) => pct(c.acceptancePercent) },
  { id: 'last', header: 'Kỳ gần nhất', value: (c) => (c.lastAcceptance ? `Kỳ ${c.lastAcceptance.number} · BB ${vnDate(c.lastAcceptance.minutesOn)}` : 'Chưa có kỳ') },
  { id: 'pending', header: 'NT đang xử lý', kind: 'number', value: (c) => (c.pending ? `${c.pending} hồ sơ` : 'Không có') },
  { id: 'toAccept', header: 'Còn chưa NT', kind: 'money', value: (c) => Number(c.toAccept) },
];

interface LotRow {
  code: string; name: string; stage: string | null;
  contract: { id: string; number: string | null; contractor: string; value: string; status: Status; advanceRate: number | null; paid: string; remaining: string | null; bond: { expiresOn: string; days: number } | null; insurance: { expiresOn: string; days: number } | null } | null;
}
type Tab = 'danh-sach' | 'thi-cong' | 'so-du-an';
/** Their «Nhóm HĐ»: our investor contracts are A-B (construction), advisory or other; B-B' and B'-B'' live in the group register. */
const GROUPS: { value: string; label: string; kinds: Kind[] }[] = [
  { value: 'tu-van', label: 'Hợp đồng tư vấn', kinds: ['CONSULTING', 'INSPECTION'] }, { value: 'a-b', label: 'Hợp đồng A-B', kinds: ['CONSTRUCTION'] },
  { value: 'b-b1', label: "Hợp đồng B-B'", kinds: [] }, { value: 'b1-b2', label: "Hợp đồng B'-B''", kinds: [] }, { value: 'khac', label: 'Hợp đồng khác', kinds: ['OTHER'] },
];
const groupOf = (k: Kind) => (k === 'CONSTRUCTION' ? 'A-B' : k === 'OTHER' ? 'Khác' : 'Tư vấn');
interface Facets { groups: Partial<Record<Kind, number>>; stages: Record<string, number>; overpaid: number; sunk: number; history: number; contractors: string[] }
type Mode = 'tai-chinh' | 'nghiem-thu' | 'phap-ly';
const MODES: { value: Mode; label: string }[] = [{ value: 'tai-chinh', label: 'Tài chính' }, { value: 'nghiem-thu', label: 'Nghiệm thu' }, { value: 'phap-ly', label: 'Pháp lý, chứng từ' }];

interface LegalRow {
  id: string; number: string | null; name: string; contractor: string; status: Status; signedOn: string | null; costCode: string | null; partyA: string;
  steps: Record<Step, { checks: number; open: number; handling: 'BLOCK' | 'WARN' | 'NONE'; id: string } | null>;
}

/** SCR-T5-05 «Pháp lý, chứng từ»: no money, each contract with how its papers stand at each step. */
function LegalMode({ project, kinds }: { project: string; kinds: string }) {
  const router = useRouter();
  const list = useList<LegalRow>('/api/document-checks/by-contract', { id: 'number', dir: 'asc' }, { project, kind: kinds || undefined });
  const stepCell = (st: Step) => (r: LegalRow) => {
    const x = r.steps[st];
    if (!x) return null;
    return <button type="button" onClick={(e) => { e.stopPropagation(); router.push(`/chung-tu-hop-dong?phieu=${x.id}`); }}><Badge tone={HANDLING[x.handling].tone}>{x.open ? `${HANDLING[x.handling].label} · ${x.open}/${x.checks}` : 'Đạt'}</Badge></button>;
  };
  const columns: Column<LegalRow>[] = [
    { id: 'number', header: 'Số HĐ, ngày ký', cell: (c) => <span className="flex flex-col"><b className="text-navy">{c.number ?? 'Chưa có số'}</b><span className="text-xs text-muted">{vnDate(c.signedOn)}</span></span> },
    { id: 'name', header: 'Nội dung hợp đồng', value: (c) => c.name },
    { id: 'contractor', header: 'Nhà thầu', value: (c) => c.contractor },
    { id: 'partyA', header: 'Bên A', value: (c) => c.partyA, optional: true },
    { id: 'status', header: 'Trạng thái HĐ', kind: 'status', cell: (c) => <Badge tone={STATUS[c.status].tone}>{STATUS[c.status].label}</Badge> },
    ...(Object.keys(STEP) as Step[]).map((st): Column<LegalRow> => ({ id: st, header: STEP[st], kind: 'status', cell: stepCell(st), filter: false })),
    { id: 'actions', header: '', kind: 'actions', cell: (c) => <RowAction label="Mở hợp đồng" icon={<FileSignature />} onClick={() => router.push(`/so-hop-dong/${c.id}?tab=chung-tu`)} /> },
  ];
  return (
    <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={columns} rows={list.rows} rowKey={(c) => c.id} loading={list.loading} onRowClick={(c) => router.push(`/so-hop-dong/${c.id}?tab=chung-tu`)}
      search={{ ...list.search, placeholder: 'Tìm số HĐ, nội dung, nhà thầu…' }} paging={list.paging} emptyText="Không có hợp đồng nào khớp bộ lọc" />
  );
}

function Expiry({ v }: { v: { expiresOn: string; days: number } | null }) {
  if (!v) return <Badge tone="neutral">Chưa có</Badge>;
  return <Badge tone={v.days < 0 ? 'danger' : v.days <= 45 ? 'warning' : 'success'} title={vnDate(v.expiresOn)}>{v.days < 0 ? `Hết hạn ${-v.days} ngày` : `Còn ${v.days} ngày`}</Badge>;
}

/** MN-09 «Danh sách hợp đồng» (SCR-T3-04): investor contracts in two views, and the group register of the project. */
export function ContractsScreen({ canEdit, canPay }: { canEdit: boolean; canPay: boolean }) {
  const project = useProject();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab: Tab = params.get('tab') === 'thi-cong' ? 'thi-cong' : params.get('tab') === 'so-du-an' ? 'so-du-an' : 'danh-sach';
  const [groups, setGroups] = useState<string[]>([]);
  const kinds = GROUPS.filter((g) => groups.includes(g.value)).flatMap((g) => g.kinds);
  const mode: Mode = params.get('che-do') === 'nghiem-thu' ? 'nghiem-thu' : params.get('che-do') === 'phap-ly' ? 'phap-ly' : 'tai-chinh';
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const list = useList<Row>('/api/contracts', { id: 'number', dir: 'asc' }, { project: project.code ?? undefined, kind: kinds.join(',') || undefined, from: from || undefined, to: to || undefined });
  const stage = list.filter('stage');
  const flag = list.filter('flag');
  const facetQuery = new URLSearchParams(Object.entries({ project: project.code ?? '', kind: kinds.join(','), from, to, q: list.search.value, stage: stage.value.join(','), status: list.filter('status').value.join(','), costCode: list.filter('costCode').value.join(','), contractor: list.filter('contractor').value.join(','), flag: flag.value.join(',') }).filter(([, v]) => v)).toString();
  const facets = useData<Facets>(project.code && tab === 'danh-sach' ? `/api/contracts/facets?${facetQuery}` : null);
  const f = facets.data;
  const groupCount = (g: (typeof GROUPS)[number]) => g.kinds.reduce((n, k) => n + (f?.groups[k] ?? 0), 0);
  const allCount = f ? Object.values(f.groups).reduce((n, x) => n + (x ?? 0), 0) : undefined;
  const stageAll = f ? Object.values(f.stages).reduce((n, x) => n + x, 0) : undefined;
  const nothing = groups.length > 0 && !kinds.length;
  const { data: costs } = useData<{ items: { code: string; name: string }[] }>('/api/cost-codes?size=100&level=2');
  const [sum, setSum] = useState<Summary>();
  const [lots, setLots] = useState<LotRow[]>();
  const [open, setOpen] = useState<Contract | 'new' | null>(null);
  const [forLot, setForLot] = useState<string | null>(null);
  const [lotOpen, setLotOpen] = useState<Lot | 'new' | null>(null);
  const lotPath = project.code ? `/api/projects/${project.code}/lots` : null;
  const fullLots = useData<Lot[]>(tab === 'thi-cong' ? lotPath : null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!project.code || tab === 'so-du-an') return;
    api<Summary>(`/api/contracts/summary?project=${project.code}${tab === 'thi-cong' ? '&kind=CONSTRUCTION' : ''}`).then(setSum, (e: Error) => toast.error(e.message));
    if (tab === 'thi-cong') api<LotRow[]>(`/api/contracts/lots?project=${project.code}`).then(setLots, (e: Error) => toast.error(e.message));
  }, [project.code, version, tab]);
  const close = () => { setOpen(null); setForLot(null); setLotOpen(null); list.reload(); fullLots.reload(); facets.reload(); setVersion((n) => n + 1); };
  const editLot = (code: string) => setLotOpen(fullLots.data?.find((l) => l.code === code) ?? null);
  const go = (key: 'tab' | 'che-do', v: string) => { const next = new URLSearchParams(params); next.set(key, v); router.replace(`${pathname}?${next}`, { scroll: false }); };
  const detail = (id: string, extra = '') => router.push(`/so-hop-dong/${id}${extra}`);
  // A bell about an appendix opens its contract.
  const linked = params.get('contract');
  useEffect(() => { if (linked) router.replace(`/so-hop-dong/${linked}`); }, [linked, router]);
  const lotColumns: Column<LotRow>[] = [
    { id: 'code', header: 'Gói', cell: (l) => <span><b className="text-navy">{l.code}</b> <span className="text-muted">{l.name}</span></span> },
    { id: 'contractor', header: 'Nhà thầu', value: (l) => l.contract?.contractor ?? l.stage },
    { id: 'value', header: 'Giá trị', kind: 'money', value: (l) => (l.contract ? Number(l.contract.value) : null) },
    { id: 'advance', header: 'Tạm ứng', kind: 'number', value: (l) => (l.contract?.advanceRate == null ? null : pct(l.contract.advanceRate)) },
    { id: 'paid', header: 'Đã thanh toán', kind: 'money', value: (l) => (l.contract ? Number(l.contract.paid) : null) },
    { id: 'remaining', header: 'Còn lại', kind: 'money', value: (l) => (l.contract?.remaining == null ? null : Number(l.contract.remaining)) },
    { id: 'bond', header: 'Bảo lãnh thực hiện', kind: 'status', cell: (l) => (l.contract?.status === 'CLOSED' ? null : <Expiry v={l.contract?.bond ?? null} />) },
    { id: 'insurance', header: 'Bảo hiểm công trình', kind: 'status', cell: (l) => (l.contract?.status === 'CLOSED' ? null : <Expiry v={l.contract?.insurance ?? null} />) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => (l.contract ? <Badge tone={STATUS[l.contract.status].tone}>{STATUS[l.contract.status].label}</Badge> : <Badge tone="warning">Chưa có hợp đồng</Badge>) },
  ];
  const columns = mode === 'nghiem-thu' ? ACCEPTANCE : FINANCE;
  const rowActions: Column<Row> = {
    id: 'actions', header: '', kind: 'actions', cell: (c) => (
      <span className="flex justify-end">
        {mode === 'nghiem-thu' && canPay && c.status === 'ACTIVE' && <RowAction label="Kỳ mới" icon={<FilePlus />} onClick={() => detail(c.id, '?tab=nghiem-thu&them=1')} />}
        {canEdit && <RowAction label="Sửa" icon={<FileSignature />} onClick={() => setOpen(c)} />}
        {canEdit && c.status === 'DRAFT' && <RowAction label="Xoá" danger icon={<Trash2 />} onClick={async () => { if (!(await confirm(`Xoá hợp đồng ${c.number ?? c.name}?`, { danger: true, confirmLabel: 'Xoá' }))) return; await api(`/api/contracts/${c.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá hợp đồng'); close(); }, (e: Error) => toast.error(e.message)); }} />}
      </span>
    ),
  };

  return (
    <>
      <PageHeader
        title={mode === 'nghiem-thu' && tab === 'danh-sach' ? 'Biên bản nghiệm thu' : tab === 'so-du-an' ? 'Sổ hợp đồng dự án' : tab === 'thi-cong' ? 'Hợp đồng thi công theo gói' : 'Danh sách hợp đồng'}
        description={mode === 'nghiem-thu' && tab === 'danh-sach' ? 'Chế độ xem Nghiệm thu: nghiệm thu lũy kế, kỳ gần nhất, hồ sơ đang xử lý của từng hợp đồng' : 'Hợp đồng chi của dự án; chỉ số tính từ bản ghi đã duyệt'}
        actions={tab === 'danh-sach' ? <Tabs tabs={MODES} value={mode} onChange={(v) => go('che-do', v)} /> : undefined}
      />
      {tab === 'danh-sach' && <Tabs className="mb-4" tabs={[{ value: 'danh-sach', label: 'Danh sách hợp đồng' }, { value: 'chat-luong', label: 'Chất lượng dữ liệu' }]} value="danh-sach" onChange={(v) => v === 'chat-luong' && router.push('/chat-luong-du-lieu-hop-dong')} />}
      {tab === 'so-du-an' && project.code && <GroupRegister project={project.code} canEdit={canEdit} canPay={canPay} />}
      {tab !== 'so-du-an' && sum && (
        <div className="mb-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <StatCard label="Giá trị HĐ hiệu lực" value={billions(sum.effective)} hint={`Toàn dự án · ${sum.active} HĐ đang hiệu lực`} icon={FileSignature} tone="info" />
          <StatCard label="Đã duyệt chi" value={billions(sum.approvedSpend)} hint={`Σ tạm ứng và thanh toán đã duyệt · còn phải trả ${billions(sum.remaining)}`} icon={CheckCheck} tone="success" />
          <StatCard label="Dư tạm ứng" value={billions(sum.advanceBalance)} hint={`${sum.withAdvance} HĐ có dư tạm ứng`} icon={RefreshCw} tone={sum.withAdvance ? 'warning' : 'success'} />
          <StatCard label="Đề nghị chờ xử lý" value={`${sum.pending} hồ sơ`} hint={sum.pending ? billions(sum.pendingAmount) : 'Tạm ứng, thanh toán, hóa đơn chờ kiểm tra/duyệt'} icon={Hourglass} tone={sum.pending ? 'warning' : 'success'} />
        </div>
      )}
      {tab === 'danh-sach' && (
        <>
          <p className="mb-3 text-xs text-muted">Thẻ tổng: toàn dự án, không theo bộ lọc.</p>
          <div className="mb-4 grid gap-3 md:grid-cols-3">
            {([['Trả vượt', f?.overpaid, 'bg-danger', null], ['Chi phí chìm', f?.sunk, 'bg-border-strong', 'SUNK_COST'], ['Dữ liệu lịch sử cần làm sạch', f?.history, 'bg-warning', 'HISTORY']] as const).map(([label, n, dot, code]) => (
              <button key={label} type="button" disabled={!code} aria-pressed={!!code && flag.value.includes(code)} onClick={() => code && flag.onChange(flag.value.includes(code) ? flag.value.filter((x) => x !== code) : [...flag.value, code])}
                className={cn('flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left', code && 'hover:bg-surface-2', code && flag.value.includes(code) && 'border-primary')}>
                <span className={cn('size-2.5 rounded-full', dot)} /><span><b className="block text-lg text-navy">{n ?? '—'}</b><span className="text-sm text-muted">{label}</span></span>
              </button>
            ))}
          </div>
          <div className="mb-1 flex flex-wrap gap-1.5" role="group" aria-label="Nhóm hợp đồng">
            <Button size="sm" variant={groups.length ? 'secondary' : 'primary'} aria-pressed={!groups.length} onClick={() => setGroups([])}>Tất cả ({allCount ?? '…'})</Button>
            {GROUPS.map((g) => { const on = groups.includes(g.value); return <Button key={g.value} size="sm" variant={on ? 'primary' : 'secondary'} aria-pressed={on} onClick={() => setGroups((x) => (on ? x.filter((y) => y !== g.value) : [...x, g.value]))}>{g.label} ({f ? groupCount(g) : '…'})</Button>; })}
          </div>
          <p className="mb-3 text-xs text-muted">Chọn một hoặc nhiều nhóm. Số trong ngoặc tính theo các bộ lọc khác đang chọn.</p>
          <div className="mb-1 flex flex-wrap gap-1.5" role="group" aria-label="Tình trạng">
            <Button size="sm" variant={stage.value.length ? 'secondary' : 'primary'} aria-pressed={!stage.value.length} onClick={() => stage.onChange([])}>Tất cả tình trạng ({stageAll ?? '…'})</Button>
            {Object.entries(STAGE).map(([k, v]) => { const on = stage.value.includes(k); return <Button key={k} size="sm" variant={on ? 'primary' : 'secondary'} aria-pressed={on} onClick={() => stage.onChange(on ? stage.value.filter((x) => x !== k) : [...stage.value, k])}>{v.label} ({f?.stages[k] ?? 0})</Button>; })}
          </div>
          <p className="mb-3 text-xs text-muted">Chọn một hoặc nhiều tình trạng. Số trong ngoặc tính theo các bộ lọc khác đang chọn.</p>
          <div className="mb-4 flex flex-wrap items-center gap-2" role="group" aria-label="Thời gian phát sinh">
            <span className="text-sm font-medium text-navy">Thời gian phát sinh (ngày ký)</span>
            <span className="w-40"><DatePicker id="signedFrom" placeholder="Từ ngày" clearable value={from} onChange={setFrom} /></span>
            <span className="w-40"><DatePicker id="signedTo" placeholder="Đến ngày" clearable value={to} onChange={setTo} /></span>
          </div>
        </>
      )}
      {tab === 'danh-sach' && mode === 'phap-ly' && project.code && <LegalMode project={project.code} kinds={kinds.join(',')} />}
      {tab === 'danh-sach' && mode !== 'phap-ly' && (
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={[...columns, rowActions]}
          rows={nothing ? [] : list.rows}
          rowKey={(c) => c.id}
          loading={list.loading}
          onRowClick={(c) => detail(c.id)}
          search={{ ...list.search, placeholder: 'Tìm số HĐ, nội dung, nhà thầu…' }}
          filters={[
            { id: 'status', label: 'Trạng thái HĐ', options: options(STATUS), ...list.filter('status') },
            { id: 'costCode', label: 'Mã chi phí', options: (costs?.items ?? []).map((c) => ({ value: c.code, label: c.name, hint: c.code })), ...list.filter('costCode') },
            { id: 'contractor', label: 'Nhà thầu', options: (f?.contractors ?? []).map((x) => ({ value: x, label: x })), ...list.filter('contractor') },
            { id: 'flag', label: 'Cờ', options: options(FLAGS).filter((o) => o.value !== 'OVERPAID'), ...flag },
          ]}
          actions={<span className="flex items-center gap-2"><Button size="sm" onClick={() => exportContracts(mode, project.code!, kinds.join(','), { q: list.search.value, stage: stage.value, status: list.filter('status').value, costCode: list.filter('costCode').value, contractor: list.filter('contractor').value, flag: flag.value, from, to })}><Download />Xuất Excel</Button>{canEdit && <Button size="sm" onClick={() => router.push(`/hop-nap?project=${project.code}`)}><ScanLine />Nạp chứng từ từ bản scan</Button>}{canEdit && project.code && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm hợp đồng</Button>}</span>}
          sort={list.sort}
          onSortChange={list.onSortChange}
          paging={list.paging}
          emptyText="Không có hợp đồng nào khớp bộ lọc"
        />
      )}
      {tab === 'thi-cong' && (
        // short list: one row per lot, about ten
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={withRowActions(lotColumns, canEdit, { onEdit: (l) => editLot(l.code), onDelete: (l) => api(`${lotPath}/${l.code}`, { method: 'DELETE' }), deleteQuestion: (l) => `Xoá gói ${l.code} cùng các việc của gói trong kế hoạch?`, onDeleted: close })}
          rows={lots}
          rowKey={(l) => l.code}
          loading={!lots}
          // A lot without a contract opens a new one already on that lot.
          onRowClick={(l) => (l.contract ? detail(l.contract.id) : canEdit ? (setForLot(l.code), setOpen('new')) : undefined)}
          actions={canEdit && <Button size="sm" onClick={() => setLotOpen('new')}><Plus />Thêm gói thầu</Button>}
          emptyText="Dự án chưa có gói thầu"
        />
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && project.code && <ContractForm project={project.code} row={open === 'new' ? null : open} lot={forLot} readOnly={!canEdit} onDone={close} />}
      </Sheet>
      <Sheet open={!!lotOpen} onOpenChange={(v) => !v && setLotOpen(null)}>
        {lotOpen && lotPath && <LotForm path={lotPath} row={lotOpen === 'new' ? null : lotOpen} next={`G${String((fullLots.data?.length ?? 0) + 1).padStart(2, '0')}`} months={project.current?.months ?? null} readOnly={!canEdit} onDone={close} />}
      </Sheet>
    </>
  );
}

export function ContractForm({ project, row, lot, readOnly, onDone }: { project: string; row: Contract | null; lot?: string | null; readOnly: boolean; onDone: () => void }) {
  const [lots, setLots] = useState<Option[]>([]);
  useEffect(() => {
    void api<{ lots: { code: string; name: string }[] }>(`/api/schedule/${project}/board`).then((b) => setLots(b.lots.map((l) => ({ value: l.code, label: l.name, hint: l.code }))), () => setLots([]));
  }, [project]);
  const { data: partners } = useData<{ name: string }[]>(readOnly ? null : '/api/partners');
  const { data: pkgs } = useData<{ items: { id: string; code: string; name: string; costCode: string | null }[] }>(`/api/procurement/packages?project=${project}&size=100`);
  const [f, setF] = useState({
    lotCode: row?.lot?.code ?? lot ?? '', number: row?.number ?? '', name: row?.name ?? '', kind: row?.kind ?? 'CONSTRUCTION', contractor: row?.contractor ?? '',
    value: row ? Number(row.value) : null as number | null, priceType: row?.priceType ?? 'LUMP_SUM',
    advanceRate: row?.advanceRate ?? null, recoveryRate: row?.recoveryRate ?? null, retentionRate: row?.retentionRate ?? null, maxPayRate: row?.maxPayRate ?? null,
    paymentTerms: row?.paymentTerms ?? '', latePenalty: row?.latePenalty ?? '', signedOn: row?.signedOn ?? '', startsOn: row?.startsOn ?? '', endsOn: row?.endsOn ?? '',
    status: row?.status ?? 'DRAFT', note: row?.note ?? '', bonds: (row?.bonds ?? []) as Bond[],
    appendixValue: row?.appendixValue ? Number(row.appendixValue) : null as number | null, settledValue: row?.settledValue ? Number(row.settledValue) : null as number | null, paid: row ? Number(row.paid) : 0 as number | null, disputed: row?.disputed ? Number(row.disputed) : null as number | null, resolveBy: row?.resolveBy ?? '',
    costCode: row?.costCode ?? '', packageId: row?.packageId ?? '', partyA: row?.partyA ?? '', valueBeforeTax: money(row?.valueBeforeTax ?? null), vatRate: row?.vatRate ?? null, taxAmount: money(row?.taxAmount ?? null),
    advanceMax: money(row?.advanceMax ?? null), paymentTermDays: row?.paymentTermDays ?? null as number | null, flags: row?.storedFlags ?? [] as string[],
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [taken, setTaken] = useState<string | null>(null);
  // BR-316: warn while typing that the number is already in the project, spelt another way.
  useEffect(() => {
    const n = f.number.trim();
    if (!n || readOnly) { setTaken(null); return; }
    const t = setTimeout(() => {
      void api<{ taken: { id: string; number: string } | null }>(`/api/contracts/number-check?project=${project}&number=${encodeURIComponent(n)}${row ? `&except=${row.id}` : ''}`).then((r) => setTaken(r.taken?.number ?? null), () => setTaken(null));
    }, 400);
    return () => clearTimeout(t);
  }, [f.number, project, row, readOnly]);
  const rate = (k: 'advanceRate' | 'recoveryRate' | 'retentionRate' | 'maxPayRate' | 'vatRate', label: string) => (
    <Field label={label} htmlFor={k}>
      <Input id={k} inputMode="decimal" disabled={readOnly} value={f[k] ?? ''} placeholder="%" onChange={(e) => { const v = e.target.value.replace(',', '.').replace(/[^\d.]/g, ''); set(k, v === '' ? null : Math.min(100, Number(v))); }} />
    </Field>
  );
  // BR-317: the split must add up to the value; a yellow note, the server refuses nothing here.
  const split = f.valueBeforeTax !== null && f.taxAmount !== null && f.value !== null && Math.round(f.valueBeforeTax + f.taxAmount) !== Math.round(f.value);
  const whole = (v: number | null) => (v === null ? null : String(Math.round(v)));
  const body = {
    lotCode: f.lotCode || null, number: f.number, name: f.name, kind: f.kind, contractor: f.contractor, value: f.value === null ? undefined : String(Math.round(f.value)), priceType: f.priceType,
    advanceRate: f.advanceRate, recoveryRate: f.recoveryRate, retentionRate: f.retentionRate, maxPayRate: f.maxPayRate,
    paymentTerms: f.paymentTerms, latePenalty: f.latePenalty, signedOn: f.signedOn || null, startsOn: f.startsOn || null, endsOn: f.endsOn || null,
    status: f.status, note: f.note,
    appendixValue: whole(f.appendixValue), settledValue: whole(f.settledValue),
    paid: String(Math.round(f.paid ?? 0)), disputed: whole(f.disputed), resolveBy: f.resolveBy || null,
    bonds: f.bonds.filter((b) => b.expiresOn).map(({ id, kind, number, issuer, amount, expiresOn }) => ({ id, kind, number, issuer, amount: amount || null, expiresOn })),
    costCode: f.costCode || null, packageId: f.packageId || null, partyA: f.partyA, valueBeforeTax: whole(f.valueBeforeTax), vatRate: f.vatRate, taxAmount: whole(f.taxAmount), advanceMax: whole(f.advanceMax),
    paymentTermDays: f.paymentTermDays, flags: f.flags,
  };
  return (
    <RecordSheet
      title={row ? `Hợp đồng ${row.number ?? row.name}` : 'Thêm hợp đồng'}
      size="xl"
      readOnly={readOnly}
      canSave={(f.status === 'DRAFT' || !!f.number.trim()) && !!f.name.trim() && !!f.contractor.trim() && !!f.value && (f.kind !== 'CONSTRUCTION' || !!f.lotCode) && (f.status === 'DRAFT' || !!f.signedOn)}
      onSave={() => (row ? api(`/api/contracts/${row.id}`, { method: 'PATCH', body }) : api('/api/contracts', { method: 'POST', body: { ...body, projectCode: project } }))}
      saved={row ? 'Đã lưu hợp đồng' : 'Đã thêm hợp đồng'}
      onDone={onDone}
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Số hợp đồng" htmlFor="number"><Input id="number" disabled={readOnly} value={f.number} onChange={(e) => set('number', e.target.value)} placeholder="VD: 12/2026/HĐXD (để trống nếu dự kiến ký)" autoFocus={!row} /></Field>
        <Field label="Loại" htmlFor="kind"><Select id="kind" value={f.kind} options={options(KIND)} onChange={(v) => set('kind', v as Kind)} /></Field>
        <Field label="Gói thầu" htmlFor="lot"><Select id="lot" value={f.lotCode || undefined} options={lots} onChange={(v) => set('lotCode', v)} placeholder={f.kind === 'CONSTRUCTION' ? 'Chọn gói' : 'Không gắn gói'} /></Field>
      </div>
      <Field label="Gói thầu và dự toán gói" htmlFor="package"><Select id="package" value={f.packageId || undefined} options={(pkgs?.items ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.code }))} onChange={(v) => setF((x) => ({ ...x, packageId: v, costCode: x.costCode || pkgs?.items.find((p) => p.id === v)?.costCode || '' }))} placeholder="Chưa gắn gói" /></Field>
      {taken && <p className="-mt-2 flex gap-2 text-sm text-warning"><AlertTriangle className="size-4 shrink-0" />Dự án đã có hợp đồng số {taken}.</p>}
      <Field label="Nội dung" htmlFor="name"><Input id="name" disabled={readOnly} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="VD: Thi công hạ tầng kỹ thuật giai đoạn 1" /></Field>
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_16rem]">
        <Field label="Bên A" htmlFor="partyA"><SuggestInput id="partyA" disabled={readOnly} value={f.partyA} onChange={(v) => set('partyA', v)} options={partners?.map((x) => x.name)} placeholder="Để trống: chủ đầu tư của dự án" /></Field>
        <Field label="Nhà thầu" htmlFor="contractor"><SuggestInput id="contractor" disabled={readOnly} value={f.contractor} onChange={(v) => set('contractor', v)} options={partners?.map((x) => x.name)} placeholder="Gõ vài chữ tên nhà thầu trong danh mục đối tác" /></Field>
        <Field label="Mã chi phí" htmlFor="costCode"><SearchSelect id="costCode" value={f.costCode || null} label={f.costCode || null} load={costCodeOptions} onChange={(v) => set('costCode', v ?? '')} disabled={readOnly} clearable placeholder="Chọn mã chi phí" /></Field>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-[1fr_8rem_1fr_1fr_12rem]">
        <Field label="Giá trước thuế" htmlFor="before"><MoneyInput id="before" disabled={readOnly} value={f.valueBeforeTax} onChange={(v) => set('valueBeforeTax', v)} /></Field>
        {rate('vatRate', 'Thuế suất (%)')}
        <Field label="Thuế" htmlFor="tax"><MoneyInput id="tax" disabled={readOnly} value={f.taxAmount} onChange={(v) => set('taxAmount', v)} /></Field>
        <Field label="Giá sau thuế" htmlFor="value"><MoneyInput id="value" disabled={readOnly} value={f.value} onChange={(v) => set('value', v)} /></Field>
        <Field label="Hình thức giá" htmlFor="price"><Select id="price" value={f.priceType} options={options(PRICE)} onChange={(v) => set('priceType', v)} /></Field>
      </div>
      {split && <p className="-mt-2 flex gap-2 text-sm text-warning"><AlertTriangle className="size-4 shrink-0" />Giá trước thuế cộng thuế chưa bằng giá sau thuế.</p>}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-6">
        {rate('advanceRate', 'Tạm ứng (%)')}
        <Field label="Tạm ứng tối đa" htmlFor="advanceMax"><MoneyInput id="advanceMax" disabled={readOnly} value={f.advanceMax} onChange={(v) => set('advanceMax', v)} /></Field>
        {rate('recoveryRate', 'Thu hồi mỗi đợt (%)')}
        {rate('retentionRate', 'Giữ lại (%)')}
        {rate('maxPayRate', 'Trần thanh toán (%)')}
        <Field label="Hạn thanh toán (ngày làm việc)" htmlFor="termDays"><Input id="termDays" inputMode="numeric" disabled={readOnly} value={f.paymentTermDays ?? ''} onChange={(e) => { const v = e.target.value.replace(/\D/g, ''); set('paymentTermDays', v === '' ? null : Math.min(365, Number(v))); }} /></Field>
      </div>
      {row && row.issues.length > 0 && <div className="flex flex-col gap-1 rounded-md border border-danger p-3 text-sm">{row.issues.map((i) => <p key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-danger" />{i}</p>)}</div>}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Field label="Giá trị phụ lục" htmlFor="appendix"><MoneyInput id="appendix" disabled={readOnly} value={f.appendixValue} onChange={(v) => set('appendixValue', v)} /></Field>
        <Field label="Giá trị quyết toán" htmlFor="settled"><MoneyInput id="settled" disabled={readOnly} value={f.settledValue} onChange={(v) => set('settledValue', v)} /></Field>
        <Field label="Đã tạm ứng, thanh toán" htmlFor="paid"><MoneyInput id="paid" disabled={readOnly} value={f.paid} onChange={(v) => set('paid', v)} /></Field>
        <Field label="Còn phải trả" htmlFor="remaining"><Input id="remaining" disabled value={row?.remaining === null ? 'Chờ biên bản thanh lý' : row ? formatMoney(Number(row.remaining)) : ''} /></Field>
      </div>
      {f.status === 'SUSPENDED' && (
        <div className="grid grid-cols-2 gap-4">
          <Field label="Số tiền đang tranh chấp" htmlFor="disputed"><MoneyInput id="disputed" disabled={readOnly} value={f.disputed} onChange={(v) => set('disputed', v)} /></Field>
          <Field label="Hạn xử lý" htmlFor="resolveBy"><DatePicker id="resolveBy" value={f.resolveBy} disabled={readOnly} onChange={(v) => set('resolveBy', v)} /></Field>
        </div>
      )}
      {f.value !== null && f.advanceRate !== null && <p className="-mt-2 text-sm text-muted">Tạm ứng: <b className="tabular-nums text-navy">{formatMoney(Math.round((f.value * f.advanceRate) / 100))}</b></p>}
      <div className="grid gap-4 sm:grid-cols-4">
        <Field label="Ngày ký" htmlFor="signedOn"><DatePicker id="signedOn" value={f.signedOn} disabled={readOnly} onChange={(v) => set('signedOn', v)} /></Field>
        <Field label="Bắt đầu" htmlFor="startsOn"><DatePicker id="startsOn" value={f.startsOn} disabled={readOnly} onChange={(v) => set('startsOn', v)} /></Field>
        <Field label="Ngày hoàn thành theo HĐ" htmlFor="endsOn"><DatePicker id="endsOn" value={f.endsOn} disabled={readOnly} onChange={(v) => set('endsOn', v)} /></Field>
        <Field label="Trạng thái" htmlFor="status"><Select id="status" value={f.status} options={options(STATUS)} onChange={(v) => set('status', v as Status)} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Kỳ thanh toán, điều khoản thu hồi tạm ứng" htmlFor="terms"><Textarea id="terms" rows={2} disabled={readOnly} value={f.paymentTerms} onChange={(e) => set('paymentTerms', e.target.value)} placeholder="VD: theo đợt nghiệm thu, hằng tháng ngày 25" /></Field>
        <Field label="Phạt chậm" htmlFor="penalty"><Textarea id="penalty" rows={2} disabled={readOnly} value={f.latePenalty} onChange={(e) => set('latePenalty', e.target.value)} /></Field>
      </div>
      <Field label="Cờ" htmlFor="flags">
        <div id="flags" className="flex flex-wrap gap-x-4 gap-y-2">
          {STORED_FLAGS.map((k) => <Checkbox key={k} checked={f.flags.includes(k)} disabled={readOnly} onChange={(on) => set('flags', on ? [...f.flags, k] : f.flags.filter((x) => x !== k))}>{FLAGS[k]}</Checkbox>)}
        </div>
      </Field>
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-navy">Bảo lãnh, bảo hiểm</h3>
          {!readOnly && <Button size="sm" onClick={() => set('bonds', [...f.bonds, { kind: 'PERFORMANCE', number: '', issuer: '', amount: null, expiresOn: '' }])}><Plus />Thêm</Button>}
        </div>
        {f.bonds.length === 0 && <p className="text-sm text-muted">Chưa có bảo lãnh nào.</p>}
        {f.bonds.map((b, i) => {
          const patch = (p: Partial<Bond>) => set('bonds', f.bonds.map((x, j) => (j === i ? { ...x, ...p } : x)));
          return (
            <div key={i} className="grid gap-2 rounded-md border border-border p-2 sm:grid-cols-[12rem_1fr_1fr_10rem_10rem_auto] sm:items-center">
              <Select value={b.kind} options={options(BOND)} onChange={(v) => patch({ kind: v as BondKind })} />
              <Input aria-label="Số" disabled={readOnly} value={b.number} placeholder="Số" onChange={(e) => patch({ number: e.target.value })} />
              <Input aria-label="Đơn vị phát hành" disabled={readOnly} value={b.issuer} placeholder="Ngân hàng, công ty bảo hiểm" onChange={(e) => patch({ issuer: e.target.value })} />
              <MoneyInput aria-label="Số tiền" disabled={readOnly} value={b.amount ? Number(b.amount) : null} placeholder="Số tiền" onChange={(v) => patch({ amount: v === null ? null : String(Math.round(v)) })} />
              <DatePicker value={b.expiresOn} disabled={readOnly} onChange={(v) => patch({ expiresOn: v })} />
              {!readOnly && <Button size="icon" variant="ghost" aria-label="Bỏ dòng" onClick={() => set('bonds', f.bonds.filter((_, j) => j !== i))}><Trash2 /></Button>}
            </div>
          );
        })}
      </section>
      <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={2} disabled={readOnly} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      {row && <ContractLegal contractId={row.id} title={`Hợp đồng ${row.number ?? row.name}`} draft={row.status === 'DRAFT'} canEdit={!readOnly} />}
      {row && row.status !== 'DRAFT' && <Appendices contractId={row.id} canEdit={!readOnly} />}
      {row && <TracePanel owner="contract" id={row.id} />}
    </RecordSheet>
  );
}

/** «Xuất Excel» `hop-dong-tai-chinh` / `hop-dong-nghiem-thu`: the list as filtered, every page. */
async function exportContracts(mode: Mode, project: string, kinds: string, filters: Record<string, string | string[]>) {
  try {
    const rows = await fetchAll<Row>('/api/contracts', { project, kind: kinds, ...filters });
    if (mode === 'nghiem-thu') {
      await downloadXlsx('Hop-dong-nghiem-thu', ['Số HĐ', 'Ngày ký', 'Nhóm HĐ', 'Nội dung', 'Nhà thầu', 'Tình trạng', 'Giá HĐ hiệu lực', 'NT lũy kế', '% NT', 'Kỳ gần nhất', 'Còn chưa NT'],
        rows.map((c) => [c.number, vnDate(c.signedOn), groupOf(c.kind), c.name, c.contractor, c.stage.label, Number(c.effective), Number(c.accepted), c.acceptancePercent, c.lastAcceptance ? `Kỳ ${c.lastAcceptance.number} · ${vnDate(c.lastAcceptance.minutesOn)}` : null, Number(c.toAccept)]));
      return;
    }
    await downloadXlsx('Hop-dong-tai-chinh', ['Số HĐ', 'Ngày ký', 'Nội dung', 'Nhà thầu', 'Mã chi phí', 'Tình trạng', 'Giá trị HĐ', 'Giá trị quyết toán', 'Giá HĐ hiệu lực', 'Đã duyệt chi', 'Số đợt đã TT', 'Còn phải trả', 'Cờ', 'NT lũy kế', 'Dư tạm ứng', 'Bên A', 'Loại HĐ'],
      rows.map((c) => [c.number, vnDate(c.signedOn), c.name, c.contractor, c.costCode, c.stage.label, valueOf(c), money(c.settledValue), Number(c.effective), money(c.approvedSpend), c.paidCount, money(c.remaining), c.flags.map((f) => f.label).join(', '), Number(c.accepted), Number(c.advanceBalance), c.partyA, KIND[c.kind]]));
  } catch (e) {
    toast.error((e as Error).message);
  }
}
