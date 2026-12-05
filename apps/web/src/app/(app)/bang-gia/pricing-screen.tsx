'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, Select, Skeleton, Tabs, Textarea, toast, useData, type Column } from '@home/ui';
import { ArrowLeft, FileDown, GitBranch, Pencil, Percent, Plus, RefreshCw, Save, Send, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { dong, money, POLICY_KIND, ROUND_STATUS, today, UNIT_STATUS, useSaleProject, type SaleProject, type UnitStatus } from '@/lib/sales';
import { ProcessButtons } from '@/components/process-button';

const POLICY_STEPS = ['Chọn loại chính sách (Bán / Cho thuê)', 'Khai thông tin, tạo nháp', 'Trình duyệt', 'Phát hành', 'Tự áp dụng cho giao dịch mới: phiếu đăng ký, hợp đồng'];
import { MarketComps } from './market-comps';
import { POLICY_TYPE, PolicyHeadForm, PolicySheet, sellerText, type PolicyHeadValue } from './policy-head';
import { vnDate } from '@/lib/schedule';

interface Step { title: string; percent: number; days: number | null; amount?: number | null; event?: 'HANDOVER' | 'GCN' | null }
interface Policy { id: string; kind: 'DISCOUNT' | 'PAYMENT_PLAN' | 'GIFT'; name: string; percent: number | null; amount: number | null; plan: Step[]; gift: string; condition: string; warning: string | null }
interface Round extends PolicyHeadValue { id: string; lease?: boolean; projectCode: string; code: string; name: string; version: number; status: string; effectiveFrom: string | null; effectiveTo: string | null; note: string; approvalRequestId: string | null; count: number; total: string; policies: Policy[]; rolledAt: string | null }
interface Rows { canEdit: boolean; units: number; items: Round[] }
interface PriceRow { unitId: string; code: string; block: string; floor: number | null; kind: string; area: number | null; direction: string; status: UnitStatus; price: number | null; vatRate: number; deposit: number | null; perM2: number | null; floorPrice: number | null; finishValue: number | null; group: string | null; cost?: number | null; belowCost?: boolean }
interface Detail extends Omit<Round, 'count' | 'total'> { projectCode: string; canEdit: boolean; canManage: boolean; rows: PriceRow[]; ban: boolean; seeCost: boolean }

const policyText = (p: Policy) => (p.kind === 'DISCOUNT' ? (p.percent !== null ? `${p.percent.toLocaleString('vi-VN')}% giá bán` : dong(p.amount)) : p.kind === 'GIFT' ? p.gift : p.plan.map((s) => `${s.title} ${s.amount ? dong(s.amount) : `${s.percent}%`}${s.days && !s.event ? ` (+${s.days} ngày)` : ''}`).join(' → '));
const DEFAULT_HEAD: PolicyHeadValue = { kind: 'SALE', docNo: '', content: '', sellerTypes: ['DIRECT', 'REFERRAL', 'CTV', 'STAFF', 'AGENCY'], sellerIds: [], rentTerms: {} };

/** SL-01: price rounds of a project with their discounts, payment plans and gifts, approved as one; and the project's sales rules. */
export function PricingScreen({ canRules }: { canRules: boolean }) {
  const params = useSearchParams();
  const id = params.get('id');
  return id ? <RoundView id={id} /> : <Rounds canRules={canRules} />;
}

function Rounds({ canRules }: { canRules: boolean }) {
  const { project: home, projects } = useSaleProject();
  const { data: everyProject } = useData<SaleProject[]>('/api/sale/projects');
  // Opens on every project the screen's owner sells, as their list does; the rules tab and a new round need one.
  const [scope, setScope] = useState(useSearchParams().get('project') ?? '');
  const project = scope || home;
  const [tab, setTab] = useState<'rounds' | 'active' | 'rules'>('rounds');
  const { data: all, reload } = useData<Rows>(projects ? `/api/sale/price-lists${scope ? `?project=${scope}` : ''}` : null);
  const data = useMemo(() => all && projects && { ...all, items: all.items.filter((r) => projects.some((p) => p.value === r.projectCode)) }, [all, projects]);
  const name = (code: string) => everyProject?.find((p) => p.value === code)?.label ?? code;
  const picker = projects && <div className="w-64"><Select aria-label="Dự án" value={scope} options={[...(tab === 'rules' ? [] : [{ value: '', label: 'Tất cả dự án' }]), ...projects]} onChange={setScope} /></div>;
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Round | null>(null);
  const router = useRouter();
  const cols: Column<Round>[] = [
    { id: 'kind', header: 'Loại chính sách', value: (r) => POLICY_TYPE[r.kind] ?? r.kind },
    { id: 'code', header: 'Mã chính sách', kind: 'code', value: (r) => r.code },
    { id: 'version', header: 'Phiên bản', kind: 'number', value: (r) => r.version },
    { id: 'name', header: 'Tên chính sách', cell: (r) => <div><div className="font-medium text-navy">{r.name}</div>{r.note && <div className="text-xs text-muted">{r.note}</div>}</div> },
    { id: 'project', header: 'Dự án', value: (r) => name(r.projectCode) },
    { id: 'sellers', header: 'Đối tượng áp dụng', value: (r) => sellerText(r.sellerTypes) },
    { id: 'count', header: 'Căn hộ áp dụng', kind: 'number', value: (r) => r.count },
    { id: 'from', header: 'Ngày bắt đầu áp dụng', kind: 'date', value: (r) => vnDate(r.effectiveFrom) },
    { id: 'to', header: 'Ngày kết thúc áp dụng', kind: 'date', value: (r) => (r.effectiveTo ? vnDate(r.effectiveTo) : '') },
    { id: 'pol', header: 'Chiết khấu, thanh toán, quà tặng', value: (r) => r.policies.map((p) => p.name).join(', ') },
    { id: 'total', header: 'Tổng giá trị', kind: 'money', value: (r) => Number(r.total) },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={ROUND_STATUS[r.status]!.tone}>{ROUND_STATUS[r.status]!.label}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Chính sách bán hàng / cho thuê" actions={<div className="flex flex-wrap gap-2">{picker}<ProcessButtons title="Chính sách bán hàng / cho thuê" steps={POLICY_STEPS} />{data && <Button size="sm" disabled={!data.items.length} onClick={() => downloadXlsx('Chinh-sach-ban-hang', ['Mã chính sách', 'Tên chính sách', 'Dự án', 'Căn hộ áp dụng', 'Ngày bắt đầu', 'Ngày kết thúc', 'Trạng thái'], data.items.map((r) => [r.code, r.name, name(r.projectCode), r.count, r.effectiveFrom, r.effectiveTo, ROUND_STATUS[r.status]!.label]))}><FileDown />Xuất file</Button>}{data?.canEdit && tab !== 'rules' && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Tạo chính sách</Button>}</div>} />
      {!data ? <Skeleton className="h-96" /> : (
        <>
          <Tabs className="mb-3" tabs={[{ value: 'rounds', label: 'Tất cả', count: data.items.length }, { value: 'active', label: 'Đã phát hành', count: data.items.filter((r) => r.status === 'ACTIVE').length }, { value: 'rules', label: 'Quy tắc bán hàng' }]} value={tab} onChange={(v) => { if (v === 'rules' && !scope) setScope(home); setTab(v); }} />
          {tab !== 'rules' && <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={tab === 'active' ? data.items.filter((r) => r.status === 'ACTIVE') : data.items} paging="local" rowKey={(r) => r.id} onRowClick={(r) => (r.lease ? router.push(`/cho-thue?tab=prices&project=${r.projectCode}`) : setOpen(r))} emptyText="Chưa có bảng giá nào" emptyAction={data.canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Lập bảng giá đợt mới</Button>} />}
          {tab === 'rules' && <Rules project={project} canEdit={canRules} />}
        </>
      )}
      {open && data && <PolicySheet row={data.items.find((r) => r.id === open.id) ?? open} project={name(open.projectCode)} canEdit={data.canEdit} onClose={() => setOpen(null)} onOpen={(id) => router.push(`/bang-gia?id=${id}`)} onDone={reload} />}
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <NewRound project={project} last={data?.items.find((r) => r.projectCode === project && !r.lease)} onDone={(id) => { setAdding(false); if (id) router.push(`/bang-gia?id=${id}`); else reload(); }} />}</Dialog>
    </>
  );
}

function NewRound({ project, last, onDone }: { project: string; last?: Round; onDone: (id?: string) => void }) {
  // The next round's name follows the last one: «Bảng giá đợt 3» after «… đợt 2».
  const [name, setName] = useState(`Bảng giá đợt ${Number(/đợt\s*(\d+)/i.exec(last?.name ?? '')?.[1] ?? 0) + 1}`);
  const [prices, setPrices] = useState<'LAST' | 'LIST'>('LAST');
  const [copy, setCopy] = useState(true);
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [head, setHead] = useState<PolicyHeadValue>(last ? { kind: last.kind, docNo: '', content: last.content, sellerTypes: last.sellerTypes, sellerIds: last.sellerIds, rentTerms: last.rentTerms } : DEFAULT_HEAD);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ id: string }>('/api/sale/price-lists', { method: 'POST', body: { projectCode: project, name, effectiveFrom: from || null, effectiveTo: to || null, note, prices, copyPolicies: copy, ...head } }); onDone(r.id); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Tạo chính sách (bảng giá đợt mới)" size="lg" footer={<Button variant="primary" disabled={busy || name.trim().length < 2} onClick={save}>Lập</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tên chính sách" htmlFor="n"><Input id="n" value={name} placeholder="Bảng giá đợt 1" onChange={(e) => setName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ngày bắt đầu áp dụng" htmlFor="f"><DatePicker id="f" value={from} onChange={setFrom} clearable /></Field>
          <Field label="Ngày kết thúc áp dụng" htmlFor="t"><DatePicker id="t" value={to} onChange={setTo} clearable /></Field>
        </div>
        <PolicyHeadForm value={head} onChange={setHead} />
        {last && (
          <>
            <Field label="Giá khởi điểm" htmlFor="pr">
              <Select id="pr" value={prices} onChange={(v) => setPrices(v as 'LAST' | 'LIST')} options={[{ value: 'LAST', label: `Giá ${last.name} (${last.count} căn)` }, { value: 'LIST', label: 'Giá niêm yết trong danh mục sản phẩm' }]} />
            </Field>
            <Checkbox checked={copy} onChange={setCopy}>Chép {last.policies.length} chính sách của {last.name} để sửa</Checkbox>
          </>
        )}
        <Field label="Ghi chú" htmlFor="o"><Textarea id="o" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function RoundView({ id }: { id: string }) {
  const { data, reload } = useData<Detail>(`/api/sale/price-lists/${id}`);
  const [tab, setTab] = useState<'info' | 'prices' | 'policies' | 'market'>('prices');
  const [edits, setEdits] = useState<Record<string, number | null>>({});
  const [floors, setFloors] = useState<Record<string, number | null>>({});
  const [finishes, setFinishes] = useState<Record<string, number | null>>({});
  const [head, setHead] = useState<PolicyHeadValue | null>(null);
  const [adjusting, setAdjusting] = useState(false);
  const [policy, setPolicy] = useState<Policy | 'new' | null>(null);
  const [block, setBlock] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  useEffect(() => { setEdits({}); setFloors({}); setFinishes({}); setHead(data ? { kind: data.kind, docNo: data.docNo, content: data.content, sellerTypes: data.sellerTypes, sellerIds: data.sellerIds, rentTerms: data.rentTerms } : null); }, [data]);
  const blocks = useMemo(() => [...new Set((data?.rows ?? []).map((r) => r.block))], [data]);
  if (!data) return <><PageHeader title="Bảng giá" /><Skeleton className="h-96" /></>;
  const act = async (path: string, ok: string, method = 'POST') => {
    setBusy(true);
    try {
      const r = await api<{ id?: string; bookings?: number; contracts?: number }>(`/api/sale/price-lists/${id}${path}`, { method });
      toast.success(path === '/apply' ? `${ok}: ${r.bookings} phiếu, ${r.contracts} hợp đồng dự thảo` : ok);
      if (method === 'DELETE') router.push('/bang-gia'); else if (path === '/new-version' && r.id) router.push(`/bang-gia?id=${r.id}`); else reload();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const saveHead = async () => {
    setBusy(true);
    try { await api(`/api/sale/price-lists/${id}`, { method: 'PUT', body: { name: data.name, effectiveFrom: data.effectiveFrom, effectiveTo: data.effectiveTo, note: data.note, ...head } }); toast.success('Đã lưu thông tin chính sách'); reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const changed = [...new Set([...Object.keys(edits), ...Object.keys(floors), ...Object.keys(finishes)])];
  const saveItems = async () => {
    const items = changed.map((unitId) => {
      const r = data.rows.find((x) => x.unitId === unitId)!;
      return { unitId, price: edits[unitId] ?? r.price, vatRate: r.vatRate, deposit: r.deposit, ...(unitId in floors && { floorPrice: floors[unitId] }), ...(unitId in finishes && { finishValue: finishes[unitId] }) };
    }).filter((i) => i.price);
    setBusy(true);
    try { await api(`/api/sale/price-lists/${id}/items`, { method: 'PUT', body: { items } }); toast.success(`Đã lưu ${items.length} giá`); reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const dropPolicy = async (p: Policy) => {
    if (!(await confirm(`Bỏ chính sách «${p.name}»?`))) return;
    try { await api(`/api/sale/policies/${p.id}`, { method: 'DELETE' }); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const rows = data.rows.filter((r) => (!block || r.block === block) && (!q || r.code.toLowerCase().includes(q.trim().toLowerCase())));
  const priced = data.rows.filter((r) => r.price).length;
  const priceCols: Column<PriceRow>[] = [
    { id: 'code', header: 'Căn', kind: 'code', value: (r) => r.code },
    { id: 'block', header: 'Khu / toà', value: (r) => r.block },
    { id: 'floor', header: 'Tầng', kind: 'number', value: (r) => r.floor },
    { id: 'kind', header: 'Loại', value: (r) => r.kind },
    { id: 'area', header: 'Diện tích (m²)', kind: 'number', value: (r) => r.area },
    { id: 'dir', header: 'Hướng', value: (r) => r.direction },
    { id: 'price', header: 'Giá trước thuế', kind: 'money', cell: (r) => (data.canEdit ? <MoneyInput aria-label={`Giá ${r.code}`} className="w-40" value={edits[r.unitId] !== undefined ? edits[r.unitId]! : r.price} onChange={(v) => setEdits((e) => ({ ...e, [r.unitId]: v }))} /> : r.price !== null ? dong(r.price) : <span className="text-danger">Chưa có giá</span>) },
    ...(data.ban ? [{ id: 'floorPrice', header: 'Giá sàn', kind: 'money' as const, cell: (r: PriceRow) => (data.canEdit ? <MoneyInput aria-label={`Giá sàn ${r.code}`} className="w-40" value={floors[r.unitId] !== undefined ? floors[r.unitId]! : r.floorPrice} onChange={(v) => setFloors((e) => ({ ...e, [r.unitId]: v }))} /> : r.floorPrice !== null ? formatMoney(r.floorPrice) : <span className="text-danger">Chưa có giá sàn</span>) }] : []),
    ...(data.seeCost ? [{ id: 'cost', header: 'Giá vốn', kind: 'money' as const, cell: (r: PriceRow) => <span className={r.belowCost ? 'font-medium text-danger' : ''} title={r.belowCost ? 'Giá sàn dưới giá vốn' : undefined}>{formatMoney(r.cost)}</span> }] : []),
    { id: 'm2', header: 'Đơn giá (đ/m² thông thủy)', kind: 'money', value: (r) => r.perM2 },
    { id: 'finish', header: 'Giá trị hoàn thiện', kind: 'money', cell: (r) => (data.canEdit ? <MoneyInput aria-label={`Giá trị hoàn thiện ${r.code}`} className="w-40" value={finishes[r.unitId] !== undefined ? finishes[r.unitId]! : r.finishValue} onChange={(v) => setFinishes((e) => ({ ...e, [r.unitId]: v }))} /> : formatMoney(r.finishValue)) },
    { id: 'dep', header: 'Cọc tối thiểu', kind: 'money', value: (r) => r.deposit },
    { id: 'st', header: 'Trạng thái căn', cell: (r) => <Badge tone={UNIT_STATUS[r.status].tone}>{UNIT_STATUS[r.status].label}</Badge> },
  ];
  const policyCols: Column<Policy>[] = [
    { id: 'kind', header: 'Loại', value: (p) => POLICY_KIND[p.kind] },
    { id: 'name', header: 'Tên', cell: (p) => <div><div className="font-medium text-navy">{p.name}</div>{p.condition && <div className="text-xs text-muted">{p.condition}</div>}</div> },
    { id: 'v', header: 'Nội dung', value: policyText },
    ...(data.canEdit ? [{ id: 'a', header: '', kind: 'actions' as const, cell: (p: Policy) => <><RowAction label="Sửa" icon={<Pencil />} onClick={() => setPolicy(p)} /><RowAction label="Bỏ" icon={<Trash2 />} onClick={() => dropPolicy(p)} /></> }] : []),
  ];
  return (
    <>
      <PageHeader title={`${data.code} · ${data.name}`} description={`${ROUND_STATUS[data.status]!.label}${data.effectiveFrom ? ` · từ ${vnDate(data.effectiveFrom)}` : ''}${data.effectiveTo ? ` đến ${vnDate(data.effectiveTo)}` : ''}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => router.push('/bang-gia')}><ArrowLeft />Danh sách</Button>
            {data.canEdit && <Button size="sm" onClick={() => setAdjusting(true)}><Percent />Điều chỉnh theo %</Button>}
            {data.status === 'ACTIVE' && data.canManage && <Button size="sm" disabled={busy} onClick={() => act('/new-version', 'Đã tạo phiên bản mới (nháp)')}><GitBranch />Tạo phiên bản mới</Button>}
            {data.status === 'ACTIVE' && data.canManage && <Button size="sm" disabled={busy} onClick={() => act('/apply', 'Đã áp cho căn chưa bán')}><RefreshCw />Áp lại cho căn chưa bán</Button>}
            {data.canEdit && <Button size="sm" variant="primary" disabled={busy} onClick={() => act('/submit', 'Đã trình duyệt khung giá và chính sách')}><Send />Trình duyệt</Button>}
            {data.status === 'IN_APPROVAL' && <Button size="sm" disabled={busy} onClick={() => act('/withdraw', 'Đã rút về')}><Undo2 />Rút về</Button>}
            {data.status === 'IN_APPROVAL' && data.approvalRequestId && <Button size="sm" asChild><Link href={`/phe-duyet/${data.approvalRequestId}`}>Hồ sơ duyệt</Link></Button>}
            {data.canEdit && <Button size="sm" variant="danger" disabled={busy} onClick={async () => (await confirm('Xoá bảng giá đang soạn?')) && act('', 'Đã xoá', 'DELETE')}><Trash2 />Xoá</Button>}
          </div>
        } />
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <Tabs tabs={[{ value: 'info', label: 'Thông tin' }, { value: 'prices', label: `Chi tiết bảng giá (${priced}/${data.rows.length})` }, { value: 'policies', label: `Chính sách (${data.policies.length})` }, ...(data.ban ? [{ value: 'market' as const, label: 'So sánh giá thị trường' }] : [])]} value={tab} onChange={setTab} />
        {tab === 'prices' && (
          <div className="flex flex-wrap items-center gap-2">
            {blocks.length > 1 && <div className="w-48"><Select value={block} options={[{ value: '', label: 'Mọi khu / toà' }, ...blocks.map((b) => ({ value: b, label: b || 'Chưa xếp khu' }))]} onChange={setBlock} /></div>}
            {data.canEdit && changed.length > 0 && <Button size="sm" variant="primary" disabled={busy} onClick={saveItems}>Lưu {changed.length} căn</Button>}
          </div>
        )}
        {tab === 'policies' && data.canEdit && <Button size="sm" variant="primary" onClick={() => setPolicy('new')}><Plus />Thêm chính sách</Button>}
      </div>
      {tab === 'prices' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={priceCols} rows={rows} paging="local" rowKey={(r) => r.unitId} search={{ value: q, onChange: setQ, placeholder: 'Tìm mã căn…' }} emptyText="Dự án chưa có sản phẩm" />}
      {tab === 'market' && <MarketComps listId={id} />}
      {tab === 'info' && head && (
        <div className="flex max-w-3xl flex-col gap-3">
          <PolicyHeadForm value={head} onChange={setHead} disabled={!data.canEdit} />
          {data.canEdit && <div><Button variant="primary" disabled={busy} onClick={saveHead}><Save />Lưu thông tin</Button></div>}
        </div>
      )}
      {tab === 'policies' && <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={policyCols} rows={data.policies} rowKey={(p) => p.id} emptyText="Chưa có chính sách" />}
      <Dialog open={adjusting} onOpenChange={setAdjusting}>{adjusting && <Adjust id={id} blocks={blocks} kinds={[...new Set(data.rows.map((r) => r.kind))]} onDone={() => { setAdjusting(false); reload(); }} />}</Dialog>
      <Dialog open={!!policy} onOpenChange={(v) => !v && setPolicy(null)}>{policy && <PolicyForm listId={id} policy={policy === 'new' ? null : policy} onDone={() => { setPolicy(null); reload(); }} />}</Dialog>
    </>
  );
}

function Adjust({ id, blocks, kinds, onDone }: { id: string; blocks: string[]; kinds: string[]; onDone: () => void }) {
  const [percent, setPercent] = useState('');
  const [block, setBlock] = useState('');
  const [kind, setKind] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ changed: number }>(`/api/sale/price-lists/${id}/adjust`, { method: 'POST', body: { percent: Number(percent.replace(',', '.')), block: block || undefined, kind: kind || undefined } }); toast.success(`Đã điều chỉnh ${r.changed} giá`); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Điều chỉnh giá theo %" footer={<Button variant="primary" disabled={busy || !percent || Number.isNaN(Number(percent.replace(',', '.')))} onClick={save}>Áp dụng</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Tăng (+) hoặc giảm (−) %" htmlFor="p"><Input id="p" inputMode="decimal" value={percent} placeholder="3" onChange={(e) => setPercent(e.target.value)} /></Field>
        <Field label="Khu / toà" htmlFor="b"><Select id="b" value={block} options={[{ value: '', label: 'Tất cả' }, ...blocks.map((b) => ({ value: b, label: b || 'Chưa xếp khu' }))]} onChange={setBlock} /></Field>
        <Field label="Loại sản phẩm" htmlFor="k"><Select id="k" value={kind} options={[{ value: '', label: 'Tất cả' }, ...kinds.map((k) => ({ value: k, label: k }))]} onChange={setKind} /></Field>
      </div>
    </DialogContent>
  );
}

function PolicyForm({ listId, policy, onDone }: { listId: string; policy: Policy | null; onDone: () => void }) {
  const [kind, setKind] = useState<Policy['kind']>(policy?.kind ?? 'DISCOUNT');
  const [name, setName] = useState(policy?.name ?? '');
  const [by, setBy] = useState<'percent' | 'amount'>(policy?.amount ? 'amount' : 'percent');
  const [percent, setPercent] = useState(policy?.percent?.toString() ?? '');
  const [amount, setAmount] = useState<number | null>(policy?.amount ?? null);
  const [gift, setGift] = useState(policy?.gift ?? '');
  const [condition, setCondition] = useState(policy?.condition ?? '');
  const [plan, setPlan] = useState<Step[]>(policy?.plan.length ? policy.plan : [{ title: 'Ký hợp đồng', percent: 30, days: 0 }, { title: 'Đợt 2', percent: 40, days: 90 }, { title: 'Bàn giao', percent: 30, days: 365 }]);
  const [busy, setBusy] = useState(false);
  const total = plan.filter((p) => !p.amount).reduce((s, p) => s + (Number(p.percent) || 0), 0);
  const save = async () => {
    setBusy(true);
    const body = { kind, name, condition, ...(kind === 'DISCOUNT' && (by === 'percent' ? { percent: Number(percent.replace(',', '.')) } : { amount })), ...(kind === 'GIFT' && { gift }), ...(kind === 'PAYMENT_PLAN' && { plan: plan.map((s) => ({ title: s.title, percent: s.amount ? 0 : Number(s.percent), days: s.days === null ? null : Number(s.days), amount: s.amount || null, event: s.event || null })) }) };
    try {
      const r = await api<{ warning: string | null }>(policy ? `/api/sale/policies/${policy.id}` : `/api/sale/price-lists/${listId}/policies`, { method: policy ? 'PUT' : 'POST', body });
      if (r.warning) toast.warning(`${r.warning} — chỉ lưu nháp được, chưa trình duyệt được`); else toast.success('Đã lưu');
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={policy ? 'Sửa chính sách' : 'Thêm chính sách'} size="lg" footer={<Button variant="primary" disabled={busy || name.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Loại" htmlFor="k"><Select id="k" value={kind} options={Object.entries(POLICY_KIND).map(([value, label]) => ({ value, label }))} onChange={(v) => setKind(v as Policy['kind'])} /></Field>
          <Field label="Tên" htmlFor="n"><Input id="n" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === 'DISCOUNT' ? 'Chiết khấu thanh toán sớm' : kind === 'GIFT' ? 'Quà tặng mở bán' : 'Tiến độ chuẩn'} /></Field>
        </div>
        {kind === 'DISCOUNT' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Tính theo" htmlFor="b"><Select id="b" value={by} options={[{ value: 'percent', label: '% giá bán' }, { value: 'amount', label: 'Số tiền' }]} onChange={(v) => setBy(v as 'percent' | 'amount')} /></Field>
            {by === 'percent' ? <Field label="Phần trăm" htmlFor="p"><Input id="p" inputMode="decimal" value={percent} onChange={(e) => setPercent(e.target.value)} /></Field> : <Field label="Số tiền (đồng)" htmlFor="a"><MoneyInput id="a" value={amount} onChange={setAmount} /></Field>}
          </div>
        )}
        {kind === 'GIFT' && <Field label="Quà tặng" htmlFor="g"><Input id="g" value={gift} onChange={(e) => setGift(e.target.value)} /></Field>}
        {kind === 'PAYMENT_PLAN' && (
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-[1fr_8rem_9rem_10rem_6rem_2rem] gap-2 text-xs text-muted"><span>Đợt</span><span>Tính theo</span><span>Tỷ lệ % / số tiền</span><span>Mốc</span><span>Số ngày</span><span /></div>
            {plan.map((s, i) => (
              <div key={i} className="grid grid-cols-[1fr_8rem_9rem_10rem_6rem_2rem] items-center gap-2">
                <Input aria-label={`Tên đợt ${i + 1}`} value={s.title} onChange={(e) => setPlan(plan.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))} />
                <Select aria-label={`Tính theo đợt ${i + 1}`} value={s.amount ? 'amount' : 'percent'} options={[{ value: 'percent', label: '% giá trị' }, { value: 'amount', label: 'Số tiền' }]} onChange={(v) => setPlan(plan.map((x, j) => (j === i ? { ...x, amount: v === 'amount' ? x.amount || 1 : null } : x)))} />
                {s.amount ? <MoneyInput aria-label={`Số tiền đợt ${i + 1}`} value={s.amount} onChange={(v) => setPlan(plan.map((x, j) => (j === i ? { ...x, amount: v || 1 } : x)))} />
                  : <Input aria-label={`Phần trăm đợt ${i + 1}`} inputMode="decimal" value={String(s.percent)} onChange={(e) => setPlan(plan.map((x, j) => (j === i ? { ...x, percent: Number(e.target.value.replace(',', '.')) || 0 } : x)))} />}
                <Select aria-label={`Mốc đợt ${i + 1}`} value={s.event ?? ''} options={[{ value: '', label: 'Sau ngày ký HĐ' }, { value: 'HANDOVER', label: 'Thông báo bàn giao' }, { value: 'GCN', label: 'Thông báo GCN' }]} onChange={(v) => setPlan(plan.map((x, j) => (j === i ? { ...x, event: (v || null) as Step['event'] } : x)))} />
                <Input aria-label={`Số ngày đợt ${i + 1}`} inputMode="numeric" value={s.days === null ? '' : String(s.days)} onChange={(e) => setPlan(plan.map((x, j) => (j === i ? { ...x, days: e.target.value.trim() === '' && x.event ? null : Number(e.target.value) || 0 } : x)))} />
                <RowAction label="Bỏ đợt" icon={<Trash2 />} onClick={() => setPlan(plan.filter((_, j) => j !== i))} />
              </div>
            ))}
            <div className="flex items-center justify-between">
              <Button size="sm" onClick={() => setPlan([...plan, { title: `Đợt ${plan.length + 1}`, percent: 0, days: (plan.at(-1)?.days ?? 0) + 90 }])}><Plus />Thêm đợt</Button>
              <span className={Math.abs(total - 100) > 0.001 ? 'text-sm font-medium text-danger' : 'text-sm text-muted'}>Cộng {total.toLocaleString('vi-VN')}%{Math.abs(total - 100) > 0.001 ? ' — lưu nháp được, trình duyệt cần đủ 100%' : ''}</span>
            </div>
          </div>
        )}
        <Field label="Điều kiện áp dụng" htmlFor="c"><Input id="c" value={condition} onChange={(e) => setCondition(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

type Group = 'A' | 'B' | 'C' | 'D';
interface Setting {
  holdHours: number; holdAmount: number; graceDays: number; lateRatePerDay: number; commissionAfter: number; staffCommission: number; account: string; accounts: { value: string; label: string }[];
  owner: 'BLOCK' | 'BAN'; contactHours: number; workFrom: number; workTo: number; maxHolds: number; discountHours: number; discountValidDays: number; bands: Record<Group, number>;
  signDays: number; reclaimDays: number; reviewIdleDays: number; surveyPhotos: number; leaseRules: Record<string, number>; careRules: Record<string, number>;
  crmRules: Record<string, number>; moneyRules: Record<string, number>; opsRules: Record<string, number>;
}

/** The leasing, handover and pink-book numbers of a Ban project (API sale/lease.ts), each one editable. */
const LEASE_FIELDS: [string, string][] = [
  ['noticeDays', 'Thông báo thu tiền thuê trước hạn (ngày)'], ['remind1Days', 'Nhắc nợ tiền thuê lần 1 sau (ngày)'], ['remind2Days', 'Nhắc nợ bằng văn bản sau (ngày)'], ['debtDays', 'Chuyển xử lý nợ tiền thuê sau (ngày)'],
  ['alertDays', 'Cảnh báo hết hạn hợp đồng thuê trước (ngày)'], ['extendDays', 'Ký phụ lục gia hạn trước hạn (ngày)'], ['termA', 'Thời hạn thuê tối đa nhóm A (tháng, 0 là không giới hạn)'], ['termB', 'Thời hạn thuê tối đa nhóm B (tháng)'],
  ['termC', 'Thời hạn thuê tối đa nhóm C (tháng)'], ['termD', 'Thời hạn thuê tối đa nhóm D (tháng)'], ['viewNoticeDays', 'Báo người thuê trước lịch xem (ngày)'], ['respondHours', 'Phản hồi yêu cầu bảo trì (giờ làm việc)'],
  ['quoteAbove', 'Hạng mục sửa chữa cần báo giá khi trên (đồng)'], ['quotes', 'Số báo giá tối thiểu'], ['urgentHours', 'Sửa chữa khẩn cấp xong trong (giờ)'], ['normalDays', 'Sửa chữa thông thường xong trong (ngày)'], ['repairPhotos', 'Số ảnh nghiệm thu tối thiểu'],
];
const CARE_FIELDS: [string, string][] = [
  ['handoverNoticeDays', 'Thông báo bàn giao trước (ngày)'], ['rescheduleDays', 'Khách đổi lịch bàn giao trong (ngày)'], ['batchMin', 'Lô sổ đỏ tối thiểu (căn)'], ['batchMax', 'Lô sổ đỏ tối đa (căn)'],
  ['investorDays', 'Pháp chế xác nhận hồ sơ chủ đầu tư trong (ngày)'], ['noticeDays', 'Thông báo khách trong lô sau (ngày)'], ['collectDays', 'Thu hồ sơ khách trong (ngày)'], ['debtDays', 'Kế toán Ban xác nhận công nợ trong (ngày)'],
  ['checkDays', 'Kiểm tra chéo trong (ngày)'], ['submitDays', 'Nộp hồ sơ sau kiểm tra trong (ngày)'], ['fixDays', 'Bổ sung hồ sơ bị trả lại trong (ngày)'], ['finalDebtDays', 'Xác nhận công nợ cuối khi có sổ trong (ngày)'],
  ['collectNoticeDays', 'Thông báo nhận sổ trong (ngày)'], ['idleDays', 'Sổ chưa có người nhận sau (ngày)'], ['target', 'Chỉ tiêu sổ trả khách trong năm'],
];

const CRM_FIELDS: [string, string][] = [
  ['planDueDay', 'Kế hoạch marketing tháng sau nộp trước ngày'], ['qualifyHours', 'Sàng lọc khách mới trong (giờ làm việc)'], ['careDays', 'Khách thuộc người đang chăm sóc, đại lý được bảo lưu (ngày)'],
  ['cplWeeks', 'Đề xuất dừng kênh khi vượt ngưỡng liên tiếp (tuần)'], ['cplFactor', 'Ngưỡng chi phí mỗi khách đạt chuẩn (lần bình quân)'], ['intakePerHour', 'Biểu mẫu web nhận tối đa mỗi giờ (khách)'],
  ['agentIdleQuarters', 'Đề xuất chấm dứt đại lý không giao dịch sau (quý)'], ['ticketRespondHours', 'Phản hồi phản ánh lần đầu trong (giờ)'], ['ticketResolveDays', 'Xử lý phản ánh thông thường trong (ngày)'],
  ['ticketUrgentHours', 'Xử lý phản ánh khẩn trong (giờ)'], ['ticketAttempts', 'Đóng phiếu sau số lần gọi không được'],
];
const MONEY_FIELDS: [string, string][] = [
  ['noticeDays', 'Thông báo thanh toán trước hạn (ngày)'], ['notice2Days', 'Nhắc lại trước hạn (ngày)'], ['letterDay', 'Văn bản nhắc nợ từ ngày quá hạn thứ'], ['proposalDay', 'Trình Tổng giám đốc biện pháp từ ngày quá hạn thứ'],
  ['reconcileDay', 'Biên bản đối soát tháng trước ngày'], ['forecastWeeks', 'Dự báo dòng tiền thu (tuần)'], ['unknownDays', 'Tiền về chưa rõ nội dung làm rõ trong (ngày)'],
  ['consultant', 'Hoa hồng trực tiếp (% giá trị hợp đồng)'], ['support', 'Quỹ hỗ trợ bán hàng (%)'], ['head', 'Hoa hồng quản lý của Giám đốc Ban (%)'], ['emulation', 'Quỹ thi đua (%)'],
  ['agentStaff', 'Tư vấn quản lý đại lý thay hoa hồng trực tiếp (%)'], ['hard', 'Cộng thêm hàng khó bán nhóm D (%)'], ['agentFeeMin', 'Khung phí đại lý từ (%)'], ['agentFeeMax', 'Khung phí đại lý đến (%)'],
  ['firstAt', 'Chi phần đầu khi khách đã trả (%)'], ['firstShare', 'Phần đầu (% hoa hồng)'], ['secondAt', 'Chi phần còn lại khi khách đã trả (%) hoặc bàn giao'],
  ['leaseLongMonths', 'Hợp đồng thuê dài từ (tháng)'], ['leaseLong', 'Hoa hồng thuê dài (% một tháng tiền thuê)'], ['leaseShortMonths', 'Hợp đồng thuê ngắn từ (tháng)'], ['leaseShort', 'Hoa hồng thuê ngắn (%)'],
  ['leaseRenew', 'Hoa hồng gia hạn thuê (%)'], ['tenantBuyShare', 'Người thuê mua căn đang thuê: phần của tư vấn (%)'], ['titleBonus', 'Thưởng mỗi sổ đã trả khách (đồng)'],
  ['titleOfficer', 'Thưởng sổ: chuyên viên sổ đỏ (%)'], ['titleCare', 'Thưởng sổ: chăm sóc khách hàng (%)'], ['titleAccountant', 'Thưởng sổ: Kế toán Ban (%)'], ['titleHead', 'Thưởng sổ: Giám đốc Ban (%)'],
  ['complainDays', 'Khiếu nại bảng hoa hồng trong (ngày)'], ['costCap', 'Trần chi phí bán hàng (% doanh thu ký trong năm)'], ['costWarn', 'Cảnh báo khi chi phí đạt (% trần)'],
  ['listPriceBonus', 'Bán đúng giá niêm yết: thưởng (% chiết khấu tiết kiệm)'], ['referralShare', 'Khách cũ giới thiệu: phần chăm sóc khách hàng (% giá trị)'],
  ['occupancyBonus', 'Thưởng lấp đầy quý (đồng, một tháng lương cứng)'], ['occupancyTarget', 'Thưởng lấp đầy khi tỷ lệ lấp đầy từ (%)'], ['rentOnTime', 'và thu tiền thuê đúng hạn từ (%)'],
  ['titleBoost', 'Quỹ thưởng sổ tăng thêm khi đạt chỉ tiêu (%)'], ['titleByMonth', 'Hạn đạt chỉ tiêu sổ: tháng'], ['titleByDay', 'Hạn đạt chỉ tiêu sổ: ngày'],
];
/** QT-13, QT-18…20 and the QT-01/02 leftovers: read from the first project of the Ban for the Ban as a whole. */
const OPS_FIELDS: [string, string][] = [
  ['urgentPaperDays', 'Chi khẩn: hoàn thiện chứng từ trong (ngày)'], ['kpiAssignDay', 'Giao KPI tháng sau trước ngày'], ['kpiCloseDay', 'Chốt KPI tháng trước ngày'], ['kpiHrDay', 'Gửi Nhân sự kết quả KPI trước ngày'],
  ['kpiMaxItems', 'Số chỉ tiêu tối đa mỗi người'], ['kpiFloor', 'Lương hiệu suất: không chi khi KPI dưới (%)'], ['kpiCap', 'Lương hiệu suất tối đa (%)'], ['kpiLowMonths', 'Đưa vào diện xem xét khi dưới ngưỡng liên tiếp (tháng)'],
  ['reportLockHour', 'Khóa số liệu tuần lúc (giờ, thứ Sáu)'], ['reportSendHour', 'Gửi báo cáo tuần trước (giờ, thứ Hai)'], ['dataFixDays', 'Sửa lỗi dữ liệu trong (ngày)'], ['loanDays', 'Hạn trả hồ sơ gốc mặc định (ngày)'],
  ['unlockHours', 'Mở khóa kỳ đã chốt trong (giờ)'], ['exportDays', 'Tải dữ liệu khách hàng đã duyệt trong (ngày)'], ['stockCheckDays', 'Tài chính xác nhận đối chiếu tồn kho trong (ngày)'],
  ['marketComps', 'Số giao dịch so sánh giá thị trường mỗi nhóm'], ['bulkUnits', 'Giá riêng khi một khách mua từ (sản phẩm)'], ['bulkValidDays', 'Giá riêng có hiệu lực (ngày)'],
];
/** Rates with decimals; the rest of `moneyRules` are whole numbers. */
const DECIMAL_KEYS = new Set(['consultant', 'support', 'head', 'emulation', 'agentStaff', 'hard', 'agentFeeMin', 'agentFeeMax', 'referralShare']);

const OWNER = [{ value: 'BLOCK', label: 'Phòng Kinh doanh Khối' }, { value: 'BAN', label: 'Ban Dự án Kinh doanh' }];
const GROUP_NAME: Record<Group, string> = { A: 'Nhóm A · đang thuê, người thuê có thể mua', B: 'Nhóm B · đang thuê, người thuê không mua', C: 'Nhóm C · trống, dễ bán', D: 'Nhóm D · trống, khó bán' };

function Rules({ project, canEdit }: { project: string; canEdit: boolean }) {
  const { data, reload } = useData<Setting>(project ? `/api/sale/settings/${project}` : null);
  const [s, setS] = useState<Setting | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => setS(data ?? null), [data]);
  if (!s) return <Skeleton className="h-64" />;
  const num = (k: keyof Setting) => (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: Number(e.target.value.replace(',', '.')) || 0 });
  const box = (k: keyof Setting, label: string, decimal = false) => <Field label={label} htmlFor={k}><Input id={k} inputMode={decimal ? 'decimal' : 'numeric'} disabled={!canEdit} value={String(s[k])} onChange={num(k)} /></Field>;
  const ban = s.owner === 'BAN';
  const rule = (group: 'leaseRules' | 'careRules' | 'crmRules' | 'moneyRules' | 'opsRules', k: string, label: string) => (
    <Field key={k} label={label} htmlFor={`${group}-${k}`}>
      {group === 'moneyRules' && DECIMAL_KEYS.has(k) ? <DecimalBox id={`${group}-${k}`} disabled={!canEdit} value={s[group][k] ?? 0} onChange={(v) => setS({ ...s, [group]: { ...s[group], [k]: v } })} />
        : k === 'quoteAbove' || k === 'titleBonus' ? <MoneyInput id={`${group}-${k}`} disabled={!canEdit} value={s[group][k] ?? 0} onChange={(v) => setS({ ...s, [group]: { ...s[group], [k]: v ?? 0 } })} />
        : <Input id={`${group}-${k}`} inputMode="numeric" disabled={!canEdit} value={String(s[group][k] ?? 0)} onChange={(e) => setS({ ...s, [group]: { ...s[group], [k]: Number(e.target.value.replace(/\D/g, '')) || 0 } })} />}
    </Field>
  );
  const save = async () => {
    setBusy(true);
    const { accounts: _, ...body } = s;
    try { await api(`/api/sale/settings/${project}`, { method: 'PUT', body }); toast.success('Đã lưu quy tắc'); reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Đơn vị phụ trách bán hàng" htmlFor="o"><Select id="o" value={s.owner} options={OWNER} onChange={(v) => setS({ ...s, owner: v as Setting['owner'], ...(v === 'BAN' && s.contactHours === 24 && { contactHours: 2 }) })} /></Field>
        {box('holdHours', 'Thời gian giữ chỗ (giờ)')}
        <Field label="Tiền giữ chỗ (đồng)" htmlFor="ha"><MoneyInput id="ha" disabled={!canEdit} value={s.holdAmount} onChange={(v) => setS({ ...s, holdAmount: v ?? 0 })} /></Field>
        {box('contactHours', ban ? 'Hạn liên hệ khách mới (giờ làm việc)' : 'Hạn liên hệ khách mới (giờ)')}
        {box('graceDays', 'Số ngày chậm trước khi phạt')}
        {box('lateRatePerDay', 'Lãi phạt chậm (%/ngày)', true)}
        {box('commissionAfter', 'Chi hoa hồng khi khách trả đủ đợt')}
        {box('staffCommission', 'Hoa hồng nhân viên kinh doanh (% giá trị HĐ)', true)}
        <Field label="Tài khoản thu tiền của dự án" htmlFor="a"><Select id="a" value={s.account} options={s.accounts} placeholder={s.accounts.length ? 'Chọn tài khoản' : 'Dự án chưa khai tài khoản'} onChange={(v) => setS({ ...s, account: v })} /></Field>
      </div>
      {ban && (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold text-navy">Quy tắc của Ban Dự án Kinh doanh</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {box('workFrom', 'Giờ bắt đầu ngày làm việc')}
            {box('workTo', 'Giờ kết thúc ngày làm việc')}
            {box('maxHolds', 'Số căn mỗi khách giữ cùng lúc')}
            {box('discountHours', 'Hạn Giám đốc Ban duyệt chiết khấu (giờ làm việc)')}
            {box('discountValidDays', 'Chiết khấu đã duyệt có giá trị (ngày)')}
            {box('signDays', 'Hạn ký hợp đồng sau khi cọc (ngày)')}
            {box('reclaimDays', 'Thu hồi khách không tương tác sau (ngày)')}
            {box('reviewIdleDays', 'Gợi ý chuyển nhóm C sang D sau (ngày không giữ chỗ)')}
            {box('surveyPhotos', 'Số ảnh tối thiểu của phiếu hiện trạng')}
          </div>
          <h3 className="text-base font-semibold text-navy">Khung chiết khấu Giám đốc Ban được duyệt (% giá trước thuế)</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(['A', 'B', 'C', 'D'] as Group[]).map((g) => (
              <Field key={g} label={GROUP_NAME[g]} htmlFor={`b${g}`}><Input id={`b${g}`} inputMode="decimal" disabled={!canEdit} value={String(s.bands[g])} onChange={(e) => setS({ ...s, bands: { ...s.bands, [g]: Number(e.target.value.replace(',', '.')) || 0 } })} /></Field>
            ))}
          </div>
          <h3 className="text-base font-semibold text-navy">Cho thuê, bảo trì</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{LEASE_FIELDS.map(([k, label]) => rule('leaseRules', k, label))}</div>
          <h3 className="text-base font-semibold text-navy">Bàn giao, sổ đỏ</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{CARE_FIELDS.map(([k, label]) => rule('careRules', k, label))}</div>
          <h3 className="text-base font-semibold text-navy">Marketing, đại lý, phản ánh</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{CRM_FIELDS.map(([k, label]) => rule('crmRules', k, label))}</div>
          <h3 className="text-base font-semibold text-navy">Thu tiền, hoa hồng</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{MONEY_FIELDS.map(([k, label]) => rule('moneyRules', k, label))}</div>
          <h3 className="text-base font-semibold text-navy">Điều hành Ban: ngân sách, KPI, báo cáo, dữ liệu</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{OPS_FIELDS.map(([k, label]) => rule('opsRules', k, label))}</div>
        </div>
      )}
      {canEdit && <div><Button variant="primary" disabled={busy} onClick={save}>Lưu quy tắc</Button></div>}
    </div>
  );
}

/** A percentage with decimals, typed with a comma or a dot, kept as text while typing so «0,» stays. */
function DecimalBox({ id, value, disabled, onChange }: { id: string; value: number; disabled: boolean; onChange: (v: number) => void }) {
  const [text, setText] = useState(String(value).replace('.', ','));
  return <Input id={id} inputMode="decimal" disabled={disabled} value={text} onChange={(e) => { setText(e.target.value); onChange(Number(e.target.value.replace(',', '.')) || 0); }} />;
}
