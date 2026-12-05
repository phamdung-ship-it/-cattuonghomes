'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, formatMoney, formatMoneyShort, Input, MoneyInput, PageHeader, RecordSheet, RowAction, RowActions, SearchSelect, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, toast, useData, useList, type Column } from '@home/ui';
import { Boxes, Download, ExternalLink, Gauge, Pencil, Percent, Plus, Scale } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { costCodeOptions } from '@/lib/contracts';
import { CONSULT_KINDS, editable, FlowActions, opts, PACKAGE_STATUS, PACKAGE_TYPES, PARTS, pct, RECORD_STATUS, SELECTION_METHODS, StatusBadge, whole, type RecordStatus } from '@/lib/procurement';
import { useProject, vnDate } from '@/lib/schedule';

interface Row {
  id: string; code: string; name: string; lotCode: string | null; costCode: string | null; part: string; packageType: string; typeLabel: string; group: string; selectionMethod: string | null; methodLabel: string | null; selectionText: string;
  price: string | null; priceRef: string; control: string | null; committed: string; committedPct: number | null; contracts: number; expectedContractor: string; funding: string; status: string; statusLabel: string;
  statusReason: string; note: string; estimateStatus: RecordStatus | null; bids: number; flags: string[];
  consultKind: string | null; consultLabel: string | null; advanced: string; accepted: string; approvedSpend: string | null;
  contractList: { id: string; number: string | null; contractor: string }[];
}
interface Estimate { id: string; version: number; preparedOn: string | null; priceBasis: string; preparedBy: string; beforeTax: string; tax: string; afterTax: string; contingency: string; reviewer: string; reviewRef: string; independent: boolean; approvalRef: string; note: string; status: RecordStatus; requestId: string | null }
interface Detail extends Omit<Row, 'contracts' | 'contractList'> {
  estimates: Estimate[]; contracts: { id: string; number: string | null; name: string; contractor: string; value: string; status: string }[];
  selection: { plans: { plan: string; status: string; method: string; startOn: string | null; resultOn: string | null; signOn: string | null }[]; rfps: { id: string; status: string; issuedOn: string | null; deadline: string | null }[]; results: { id: string; winner: string; afterTax: string; status: string; signedRef: string | null }[] };
}
interface Page { items: Row[]; total: number; cards: { packages: number; withoutPrice: number; control: string; tmdt: string | null; tmdtPct: number | null; kpi6: number | null } | null }
const n = (v: string | null) => (v === null ? null : Number(v));

const contractText = (r: Row) => r.contractList.map((c) => `${c.number ?? 'Chưa có số'} · ${c.contractor}`).join('; ');

/** MN-32 «Gói thầu và nhà thầu» with MN-08 «Gói thầu và dự toán gói» (SCR-T3-03): one list since L26 02/12. */
const GROUPS: Record<string, string> = { TU_VAN: 'Tư vấn', XAY_DUNG: 'Xây dựng' };

export function PackagesScreen({ canEdit, canPay }: { canEdit: boolean; canPay: boolean }) {
  const project = useProject();
  const params = useSearchParams();
  const list = useList<Row, Page>('/api/procurement/packages', { id: 'consultKind', dir: 'asc' }, { project: project.code ?? undefined });
  const [open, setOpen] = useState<string | null>(params.get('id'));
  const [edit, setEdit] = useState<Row | 'new' | null>(null);
  const c = list.data?.cards;
  const { data: costs } = useData<{ items: { code: string; name: string }[] }>('/api/cost-codes?size=100&level=2');
  const costName = new Map((costs?.items ?? []).map((x) => [x.code, x.name]));
  const exportXlsx = async () => downloadXlsx('goi-thau-nha-thau', ['Mã gói', 'Tên gói', 'Nhóm', 'Đầu mục tư vấn', 'Loại', 'Hình thức', 'Hợp đồng và nhà thầu', 'Giá trị dự toán gói', 'Giá trị hợp đồng', 'Giá trị tạm ứng', 'Giá trị được thanh toán', 'Giá trị nghiệm thu', 'Mã chi phí', 'Phần', '% cam kết', 'Trạng thái gói', 'Trạng thái duyệt', 'Cờ'],
    (await list.all()).map((r) => [r.code, r.name, GROUPS[r.group] ?? r.group, r.consultLabel, r.typeLabel, r.methodLabel, contractText(r), n(r.control), Number(r.committed), Number(r.advanced), n(r.approvedSpend), Number(r.accepted), r.costCode, PARTS[r.part], r.committedPct, r.statusLabel, r.estimateStatus ? RECORD_STATUS[r.estimateStatus].label : 'Chưa có dự toán', r.flags.join(', ')]));
  const columns: Column<Row>[] = [
    // Two lines per row, the name first: the code and kind sit under it and the full text is the hover title (57.png: cut mid-word).
    { id: 'name', header: 'Gói thầu', sortable: true, value: (r) => r.name, cell: (r) => (
      <span className="flex min-w-0 flex-col" title={r.name}>
        <span className="truncate text-navy">{r.name}</span>
        <span className="truncate text-xs text-muted">{[r.code, GROUPS[r.group], r.consultLabel, r.methodLabel].filter(Boolean).join(' · ')}</span>
      </span>
    ) },
    { id: 'contractors', header: 'Nhà thầu và hợp đồng', optional: true, value: (r) => contractText(r) || null, cell: (r) => (r.contractList.length ? (
      <span className="flex min-w-0 flex-col" title={contractText(r)}>
        <span className="truncate">{r.contractList[0]!.contractor}{r.contractList.length > 1 && <span className="text-muted"> và {r.contractList.length - 1} hợp đồng khác</span>}</span>
        <span className="truncate text-xs text-muted">{r.contractList.map((c) => c.number ?? 'Chưa có số').join(', ')}</span>
      </span>
    ) : null) },
    { id: 'committed', header: 'Giá trị hợp đồng', kind: 'money', value: (r) => Number(r.committed) },
    { id: 'paid', header: 'Đã được thanh toán', kind: 'money', optional: true, value: (r) => n(r.approvedSpend) },
    { id: 'status', header: 'Trạng thái gói', kind: 'status', cell: (r) => <Badge tone={PACKAGE_STATUS[r.status]?.tone ?? 'neutral'}>{r.statusLabel}</Badge> },
    { id: 'flags', header: 'Cảnh báo', kind: 'status', optional: true, value: (r) => r.flags.join(', ') || null, cell: (r) => (r.flags.length ? <span className="flex flex-wrap gap-1">{r.flags.map((f) => <Badge key={f} tone={f === 'Vượt giá gói' ? 'danger' : 'warning'}>{f}</Badge>)}</span> : null), filter: false },
    { id: 'code', header: 'Mã gói', kind: 'code', sortable: true, hidden: true, value: (r) => r.code },
    { id: 'consultKind', header: 'Đầu mục tư vấn', sortable: true, hidden: true, value: (r) => r.consultLabel },
    { id: 'control', header: 'Giá trị dự toán gói', kind: 'money', optional: true, hidden: true, value: (r) => n(r.control) },
    { id: 'advanced', header: 'Giá trị tạm ứng', kind: 'money', hidden: true, value: (r) => Number(r.advanced) },
    { id: 'accepted', header: 'Giá trị nghiệm thu', kind: 'money', hidden: true, value: (r) => Number(r.accepted) },
    { id: 'costCode', header: 'Mã chi phí', optional: true, hidden: true, value: (r) => (r.costCode ? [r.costCode, costName.get(r.costCode)].filter(Boolean).join(' · ') : null) },
    { id: 'part', header: 'Phần', optional: true, hidden: true, value: (r) => PARTS[r.part] },
    { id: 'pct', header: '% cam kết', kind: 'number', optional: true, hidden: true, value: (r) => pct(r.committedPct) },
    { id: 'estimate', header: 'Trạng thái duyệt dự toán', kind: 'status', optional: true, hidden: true, cell: (r) => (r.estimateStatus ? <StatusBadge s={r.estimateStatus} /> : <Badge tone="neutral">Chưa có dự toán</Badge>) },
    { id: 'actions', header: '', kind: 'actions', cell: (r) => (canEdit ? <RowActions onEdit={() => setEdit(r)} onDelete={() => api(`/api/procurement/packages/${r.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá gói ${r.code}?`} onDeleted={list.reload} /> : null) },
  ];
  return (
    <>
      <PageHeader title="Gói thầu và nhà thầu" actions={canEdit && <Button size="sm" variant="primary" onClick={() => setEdit('new')}><Plus />Tạo gói thầu</Button>} />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Gói thầu" value={String(c?.packages ?? 0)} hint={c?.withoutPrice ? `${c.withoutPrice} gói chưa có giá` : undefined} icon={Boxes} tone="info" />
        <StatCard label="Σ giá gói kiểm soát" value={c ? formatMoneyShort(Number(c.control)) : '—'} icon={Gauge} tone="info" />
        <StatCard label="Σ giá gói / TMĐT kiểm soát" value={pct(c?.tmdtPct)} hint={c?.tmdt ? `TMĐT ${formatMoneyShort(Number(c.tmdt))}` : 'Chưa có TMĐT kiểm soát'} icon={Percent} tone="info" />
        <StatCard label="Giá HĐ so với giá gói kiểm soát" value={pct(c?.kpi6)} hint="Các gói đã ký có giá" icon={Scale} tone="success" />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => setOpen(r.id)} search={{ ...list.search, placeholder: 'Tìm mã, tên gói…' }}
        actions={<Button size="sm" disabled={!list.rows?.length} onClick={exportXlsx}><Download />Xuất Excel</Button>}
        filters={[
          { id: 'costCode', label: 'Mã chi phí', options: (costs?.items ?? []).map((x) => ({ value: x.code, label: `${x.code} · ${x.name}` })), ...list.filter('costCode') },
          { id: 'status', label: 'Trạng thái gói', options: Object.entries(PACKAGE_STATUS).map(([value, x]) => ({ value, label: x.label })), ...list.filter('status') },
          { id: 'group', label: 'Nhóm gói thầu', options: opts(GROUPS), ...list.filter('group') },
          { id: 'consult', label: 'Đầu mục tư vấn', options: opts(CONSULT_KINDS), ...list.filter('consult') },
          { id: 'part', label: 'Phần chi phí', options: opts(PARTS), ...list.filter('part') },
        ]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Dự án chưa có gói thầu" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <PackageSheet id={open} canEdit={canEdit} canPay={canPay} onChanged={list.reload} onEdit={(r) => { setOpen(null); setEdit(r); }} />}</Sheet>
      <Sheet open={!!edit} onOpenChange={(v) => !v && setEdit(null)}>
        {edit && project.code && <PackageForm project={project.code} row={edit === 'new' ? null : edit} onDone={() => { setEdit(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

type Tab = 'noi-dung' | 'du-toan' | 'lua-chon' | 'hop-dong';

function PackageSheet({ id, canEdit, canPay, onChanged, onEdit }: { id: string; canEdit: boolean; canPay: boolean; onChanged: () => void; onEdit: (r: Row) => void }) {
  const router = useRouter();
  const { data: p, reload } = useData<Detail>(`/api/procurement/packages/${id}`);
  const [tab, setTab] = useState<Tab>('noi-dung');
  const [est, setEst] = useState<Estimate | 'new' | null>(null);
  if (!p) return <SheetContent title="Gói thầu"><Skeleton className="h-64" /></SheetContent>;
  const contracts = p.contracts;
  const changed = () => { reload(); onChanged(); };
  const info: [string, string][] = [
    ['Mã gói', p.code], ['Tên gói', p.name], ['Loại gói', p.typeLabel], ['Hình thức lựa chọn', p.methodLabel ?? '—'], ['Hình thức ghi trên văn bản gốc', p.selectionText || '—'], ['Mã chi phí', p.costCode ?? '—'], ['Phần chi phí', PARTS[p.part] ?? p.part],
    ['Gói trong kế hoạch thi công', p.lotCode ?? '—'], ['Giá gói thầu (văn bản)', p.price ? formatMoney(p.price) : '—'], ['Văn bản phê duyệt giá gói', p.priceRef || '—'], ['Nhà thầu dự kiến', p.expectedContractor || '—'], ['Nguồn vốn', p.funding || '—'],
    ['Trạng thái', p.statusLabel], ['Lý do hủy, gộp, tách', p.statusReason || '—'], ['Ghi chú', p.note || '—'],
  ];
  const estColumns: Column<Estimate>[] = [
    { id: 'version', header: 'Phiên bản', kind: 'number', value: (e) => e.version },
    { id: 'preparedOn', header: 'Ngày lập', kind: 'date', value: (e) => vnDate(e.preparedOn) },
    { id: 'before', header: 'Trước thuế', kind: 'money', value: (e) => Number(e.beforeTax) },
    { id: 'tax', header: 'Thuế', kind: 'money', value: (e) => Number(e.tax) },
    { id: 'after', header: 'Sau thuế', kind: 'money', value: (e) => Number(e.afterTax) },
    { id: 'contingency', header: 'Dự phòng của gói', kind: 'money', value: (e) => Number(e.contingency) },
    { id: 'basis', header: 'Căn cứ giá · đơn vị lập', value: (e) => [e.priceBasis, e.preparedBy].filter(Boolean).join(' · ') },
    { id: 'review', header: 'Thẩm tra · phê duyệt', value: (e) => [e.reviewer, e.reviewRef, e.approvalRef].filter(Boolean).join(' · ') },
    { id: 'status', header: 'Trạng thái duyệt', kind: 'status', cell: (e) => <StatusBadge s={e.status} /> },
    {
      id: 'actions', header: '', kind: 'actions', cell: (e) => (canPay ? (
        <span className="flex justify-end">
          <FlowActions path={`/api/procurement/packages/estimates/${e.id}`} status={e.status} requestId={e.requestId} label={`dự toán phiên bản ${e.version}`} onChange={changed} />
          {editable(e.status) && <RowActions onEdit={() => setEst(e)} onDelete={() => api(`/api/procurement/packages/estimates/${e.id}`, { method: 'DELETE' })} deleteQuestion={`Xoá dự toán phiên bản ${e.version}?`} onDeleted={changed} />}
        </span>
      ) : null),
    },
  ];
  return (
    <SheetContent title={`${p.code} · ${p.name}`} description={`${p.typeLabel} · ${p.statusLabel}`} size="xl">
      <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Giá gói kiểm soát" value={p.control ? formatMoneyShort(Number(p.control)) : '—'} tone="info" />
        <StatCard label="Cam kết lũy kế" value={formatMoneyShort(Number(p.committed))} tone="success" />
        <StatCard label="% cam kết / giá gói" value={pct(p.committedPct)} tone={p.committedPct !== null && p.committedPct > 100 ? 'danger' : 'info'} />
        <StatCard label="Số HĐ của gói" value={String(contracts.length)} tone="neutral" />
      </div>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'noi-dung', label: 'Nội dung' }, { value: 'du-toan', label: 'Dự toán gói', count: p.estimates.length }, { value: 'lua-chon', label: 'Lựa chọn nhà thầu' }, { value: 'hop-dong', label: 'Hợp đồng của gói', count: contracts.length }]} />
      {tab === 'noi-dung' && (
        <>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[14rem_1fr]">{info.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd>{v}</dd></div>)}</dl>
          {canEdit && <Button className="mt-3" size="sm" onClick={() => onEdit({ ...p, contracts: contracts.length, contractList: contracts })}><Pencil />Sửa gói</Button>}
        </>
      )}
      {tab === 'du-toan' && (
        <>
          {/* short list: a package has a few estimate versions */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={estColumns} rows={p.estimates} rowKey={(e) => e.id} actions={canPay && <Button size="sm" variant="primary" onClick={() => setEst('new')}><Plus />Thêm dự toán gói</Button>} emptyText="Chưa có dự toán gói" />
          <Dialog open={!!est} onOpenChange={(v) => !v && setEst(null)}>{est && <EstimateForm packageId={p.id} row={est === 'new' ? null : est} onDone={() => { setEst(null); changed(); }} />}</Dialog>
        </>
      )}
      {tab === 'lua-chon' && (
        <div className="flex flex-col gap-3 text-sm">
          {p.selection.plans.map((l) => <p key={l.plan}>Kế hoạch <b>{l.plan}</b> · {SELECTION_METHODS[l.method] ?? l.method} · bắt đầu {vnDate(l.startOn)} · kết quả {vnDate(l.resultOn)} · ký HĐ {vnDate(l.signOn)}</p>)}
          {p.selection.results.map((r) => <p key={r.id}>Kết quả: <b>{r.winner}</b> · {formatMoney(r.afterTax)}{r.signedRef ? ` · QĐ ${r.signedRef}` : ''}</p>)}
          {!p.selection.plans.length && !p.selection.results.length && <p className="text-muted">Gói chưa vào kế hoạch lựa chọn nhà thầu.</p>}
          <Button className="self-start" size="sm" onClick={() => router.push(`/goi-dang-lua-chon?goi=${p.id}`)}><ExternalLink />Mở hồ sơ lựa chọn</Button>
        </div>
      )}
      {tab === 'hop-dong' && (
        // short list: contracts of one package
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          rows={contracts} rowKey={(c) => c.id} onRowClick={(c) => router.push(`/so-hop-dong/${c.id}`)} emptyText="Gói chưa có hợp đồng" columns={[
          { id: 'number', header: 'Số HĐ', kind: 'code', value: (c) => c.number }, { id: 'name', header: 'Nội dung', value: (c) => c.name }, { id: 'contractor', header: 'Nhà thầu', value: (c) => c.contractor },
          { id: 'value', header: 'Giá trị', kind: 'money', value: (c) => Number(c.value) },
          { id: 'actions', header: '', kind: 'actions', cell: (c) => <RowAction label="Mở hợp đồng" icon={<ExternalLink />} onClick={() => router.push(`/so-hop-dong/${c.id}`)} /> },
        ]} />
      )}
    </SheetContent>
  );
}

function PackageForm({ project, row, onDone }: { project: string; row: Row | null; onDone: () => void }) {
  const { data: lots } = useData<{ code: string; name: string }[]>(`/api/projects/${project}/lots`);
  const [f, setF] = useState({
    code: row?.code ?? '', name: row?.name ?? '', packageType: row?.packageType ?? 'LGT-XL', costCode: row?.costCode ?? '', part: row?.part ?? 'COMMON', selectionMethod: row?.selectionMethod ?? '', consultKind: row?.consultKind ?? '', selectionText: row?.selectionText ?? '',
    price: row?.price ? Number(row.price) : null as number | null, priceRef: row?.priceRef ?? '', lotCode: row?.lotCode ?? '', expectedContractor: row?.expectedContractor ?? '', funding: row?.funding ?? '',
    status: row?.status ?? 'PLANNED', statusReason: row?.statusReason ?? '', note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const body = { ...f, costCode: f.costCode || null, selectionMethod: f.selectionMethod || null, consultKind: f.packageType === 'LGT-TV' ? f.consultKind || null : null, lotCode: f.lotCode || null, price: whole(f.price) };
  return (
    <RecordSheet title={row ? `Gói ${row.code}` : 'Tạo gói thầu'} size="lg" canSave={!!f.code.trim() && !!f.name.trim()}
      onSave={() => (row ? api(`/api/procurement/packages/${row.id}`, { method: 'PATCH', body }) : api('/api/procurement/packages', { method: 'POST', body: { ...body, projectCode: project } }))} saved="Đã lưu gói thầu" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Mã gói" htmlFor="pcode"><Input id="pcode" value={f.code} onChange={(e) => set('code', e.target.value)} /></Field>
        <Field label="Loại gói" htmlFor="ptype"><Select id="ptype" value={f.packageType} options={opts(PACKAGE_TYPES)} onChange={(v) => set('packageType', v)} /></Field>
        <Field label="Phần chi phí" htmlFor="ppart"><Select id="ppart" value={f.part} options={opts(PARTS)} onChange={(v) => set('part', v)} /></Field>
      </div>
      <Field label="Tên gói" htmlFor="pname"><Input id="pname" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      {f.packageType === 'LGT-TV' && <Field label="Đầu mục tư vấn" htmlFor="pconsult"><Select id="pconsult" value={f.consultKind || undefined} options={opts(CONSULT_KINDS)} onChange={(v) => set('consultKind', v)} placeholder="Chọn đầu mục" /></Field>}
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Mã chi phí (cấp 2)" htmlFor="pcost"><SearchSelect id="pcost" value={f.costCode || null} label={f.costCode || null} load={costCodeOptions} onChange={(v) => set('costCode', v ?? '')} clearable placeholder="Chọn mã chi phí" /></Field>
        <Field label="Hình thức lựa chọn" htmlFor="psel"><Select id="psel" value={f.selectionMethod || undefined} options={opts(SELECTION_METHODS)} onChange={(v) => set('selectionMethod', v)} placeholder="Chưa xác định" /></Field>
        <Field label="Hình thức ghi trên văn bản gốc" htmlFor="pseltext"><Input id="pseltext" value={f.selectionText} onChange={(e) => set('selectionText', e.target.value)} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Giá gói thầu (sau thuế)" htmlFor="pprice"><MoneyInput id="pprice" value={f.price} onChange={(v) => set('price', v)} /></Field>
        <Field label="Văn bản phê duyệt giá gói" htmlFor="pref"><Input id="pref" value={f.priceRef} onChange={(e) => set('priceRef', e.target.value)} /></Field>
        <Field label="Gói trong kế hoạch thi công" htmlFor="plot"><Select id="plot" value={f.lotCode || undefined} options={(lots ?? []).map((l) => ({ value: l.code, label: `${l.code} · ${l.name}` }))} onChange={(v) => set('lotCode', v)} placeholder="Không gắn" /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Nhà thầu dự kiến" htmlFor="pcontractor"><Input id="pcontractor" value={f.expectedContractor} onChange={(e) => set('expectedContractor', e.target.value)} /></Field>
        <Field label="Nguồn vốn" htmlFor="pfund"><Input id="pfund" value={f.funding} onChange={(e) => set('funding', e.target.value)} /></Field>
        <Field label="Trạng thái gói" htmlFor="pstatus"><Select id="pstatus" value={f.status} options={Object.entries(PACKAGE_STATUS).map(([value, x]) => ({ value, label: x.label }))} onChange={(v) => set('status', v)} /></Field>
      </div>
      {(f.status === 'CANCELLED' || f.status === 'MERGED') && <Field label="Lý do hủy, gộp, tách" htmlFor="preason"><Textarea id="preason" rows={2} value={f.statusReason} onChange={(e) => set('statusReason', e.target.value)} /></Field>}
      <Field label="Ghi chú" htmlFor="pnote"><Textarea id="pnote" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

function EstimateForm({ packageId, row, onDone }: { packageId: string; row: Estimate | null; onDone: () => void }) {
  const [f, setF] = useState({
    preparedOn: row?.preparedOn ?? '', priceBasis: row?.priceBasis ?? '', preparedBy: row?.preparedBy ?? '', beforeTax: row ? Number(row.beforeTax) : null as number | null, tax: row ? Number(row.tax) : null as number | null,
    contingency: row ? Number(row.contingency) : null as number | null, reviewer: row?.reviewer ?? '', reviewRef: row?.reviewRef ?? '', independent: row?.independent ?? false, approvalRef: row?.approvalRef ?? '', note: row?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [busy, setBusy] = useState(false);
  const save = () => {
    setBusy(true);
    const body = { ...f, preparedOn: f.preparedOn || null, beforeTax: whole(f.beforeTax), tax: whole(f.tax) ?? '0', contingency: whole(f.contingency) ?? '0' };
    void (row ? api(`/api/procurement/packages/estimates/${row.id}`, { method: 'PATCH', body }) : api(`/api/procurement/packages/${packageId}/estimates`, { method: 'POST', body }))
      .then(() => { toast.success('Đã lưu dự toán gói'); onDone(); }, (e: Error) => toast.error(e.message)).finally(() => setBusy(false));
  };
  return (
    <DialogContent title={row ? `Dự toán phiên bản ${row.version}` : 'Thêm dự toán gói'} size="lg" footer={<Button variant="primary" loading={busy} disabled={!f.beforeTax} onClick={save}>Lưu</Button>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Ngày lập" htmlFor="edate"><DatePicker id="edate" value={f.preparedOn} onChange={(v) => set('preparedOn', v)} /></Field>
        <Field label="Mặt bằng giá" htmlFor="ebasis"><Input id="ebasis" value={f.priceBasis} onChange={(e) => set('priceBasis', e.target.value)} /></Field>
        <Field label="Đơn vị lập" htmlFor="eby"><Input id="eby" value={f.preparedBy} onChange={(e) => set('preparedBy', e.target.value)} /></Field>
        <Field label="Giá trị trước thuế" htmlFor="ebefore"><MoneyInput id="ebefore" value={f.beforeTax} onChange={(v) => set('beforeTax', v)} /></Field>
        <Field label="Thuế" htmlFor="etax"><MoneyInput id="etax" value={f.tax} onChange={(v) => set('tax', v)} /></Field>
        <Field label="Sau thuế" htmlFor="eafter"><Input id="eafter" disabled value={formatMoney((f.beforeTax ?? 0) + (f.tax ?? 0))} /></Field>
        <Field label="Dự phòng của gói" htmlFor="econt"><MoneyInput id="econt" value={f.contingency} onChange={(v) => set('contingency', v)} /></Field>
        <Field label="Đơn vị thẩm tra" htmlFor="erev"><Input id="erev" value={f.reviewer} onChange={(e) => set('reviewer', e.target.value)} /></Field>
        <Field label="Văn bản kết quả thẩm tra" htmlFor="erref"><Input id="erref" value={f.reviewRef} onChange={(e) => set('reviewRef', e.target.value)} /></Field>
        <Field label="Thẩm tra độc lập" htmlFor="eind"><Select id="eind" value={f.independent ? 'yes' : 'no'} options={[{ value: 'no', label: 'Không' }, { value: 'yes', label: 'Có' }]} onChange={(v) => set('independent', v === 'yes')} /></Field>
        <Field label="Văn bản phê duyệt dự toán gói" htmlFor="eappr"><Input id="eappr" value={f.approvalRef} onChange={(e) => set('approvalRef', e.target.value)} /></Field>
      </div>
      <Field label="Ghi chú" htmlFor="enote"><Textarea id="enote" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </DialogContent>
  );
}
