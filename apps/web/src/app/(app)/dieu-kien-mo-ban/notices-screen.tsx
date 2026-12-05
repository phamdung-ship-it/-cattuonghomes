'use client';

import { api, Badge, Button, confirm, DataTable, DatePicker, Dialog, DialogContent, downloadXlsx, Field, Input, MultiSelect, PageHeader, prompt, RowAction, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, useData, useList, type Column, type Option, type Page, type Tone } from '@home/ui';
import { Ban, Check, FileDown, Megaphone, Pencil, Plus, Printer, Send, Trash2, Undo2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { printText } from '@/lib/print';
import { UNIT_STATUS, useSalePlace, useSaleProject, type UnitStatus } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { LaunchChecks } from './launch-screen';
import { ProcessButtons } from '@/components/process-button';
import { SaleRecordTabs } from '@/components/sale-record';

const NOTICE_STEPS = ['Lập thông báo: loại giao dịch Bán / Cho thuê, dự án, căn, thời gian nhận hồ sơ, nơi đăng', 'Trình duyệt', 'Phát hành: căn chưa mở bán trong đợt chuyển «Còn bán»', 'Đăng ký mua / thuê theo đợt', 'Theo dõi số căn đã đăng ký / còn trống'];

type Deal = 'SALE' | 'LEASE';
type Status = 'DRAFT' | 'PENDING' | 'ISSUED' | 'REJECTED' | 'CANCELLED';
interface Notice {
  id: string; code: string; projectCode: string; deal: Deal; title: string; docNo: string; noticeOn: string | null; openOn: string | null; closeOn: string | null; channels: string; unitIds: string[]; note: string; policyId: string | null; unitPlans: Record<string, UnitPlan>;
  status: Status; live: boolean; decisionNote: string; cancelReason: string; createdById: string; withdrawn: { unitId: string; code: string; reason: string; at: string }[];
}
type Row = Notice & { units: number; taken: number; free: number };
interface List extends Page<Row> { counts: Partial<Record<Status, number>>; canEdit: boolean; canDecide: boolean }
interface Detail extends Notice { unitList: { id: string; code: string; block: string; floor: number | null; kind: string; floorArea: number | null; status: UnitStatus; contract: string | null; plan: UnitPlan | null }[]; canEdit: boolean; canDecide: boolean; canWithdraw: boolean }

const STATUS: Record<Status, { label: string; tone: Tone }> = { DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, ISSUED: { label: 'Đã phát hành', tone: 'success' }, REJECTED: { label: 'Từ chối', tone: 'danger' }, CANCELLED: { label: 'Đã hủy', tone: 'neutral' } };
const DEAL: Record<Deal, string> = { SALE: 'Bán', LEASE: 'Cho thuê' };
type UnitPlan = 'LEASE' | 'SELL';
const UNIT_PLAN: Record<UnitPlan, string> = { LEASE: 'Cho thuê', SELL: 'Bán căn hộ (thuê theo phương án bán)' };
const PLAN_OPTIONS: Option[] = (Object.keys(UNIT_PLAN) as UnitPlan[]).map((v) => ({ value: v, label: UNIT_PLAN[v] }));
// BR-KD-16: an issued notice still taking papers is the one in force; past its end date it no longer locks units.
const statusLabel = (n: Pick<Notice, 'status' | 'live'>) => (n.status === 'ISSUED' ? (n.live ? 'Đang áp dụng' : 'Đã phát hành · hết hạn nhận hồ sơ') : STATUS[n.status].label);
const fail = (e: Error) => toast.error(e.message);

/** GD-03 «Thông báo mở bán / cho thuê căn hộ»: rounds by sale or lease, approved and issued; the legal conditions to sell sit on their own tab. */
export function NoticesScreen() {
  const { project: home } = useSaleProject();
  // Their list opens on every project; a new notice goes to the project picked, or the one last worked on.
  const place = useSalePlace();
  const project = place.project;
  const [deal, setDeal] = useState<Deal | 'CHECKS'>('SALE');
  const [tab, setTab] = useState<Status | 'all'>('all');
  const list = useList<Row, List>('/api/sale/notices', { id: 'createdAt', dir: 'desc' }, { ...place.params, deal: deal === 'CHECKS' ? 'SALE' : deal, status: tab === 'all' ? undefined : tab });
  const [editing, setEditing] = useState<Notice | 'new' | null>(null);
  // Links from the approval centre and the unit history name the notice to open.
  const [openId, setOpenId] = useState<string | null>(useSearchParams().get('notice'));
  const d = list.data;
  const run = (path: string, ok: string, body?: unknown) => api(`/api/sale/notices/${path}`, { method: 'POST', body }).then(() => { toast.success(ok); list.reload(); }, fail);
  const reject = async (n: Row) => { const note = await prompt('Lý do từ chối', { confirmLabel: 'Từ chối' }); if (note) await run(`${n.id}/decide`, 'Đã từ chối thông báo', { decision: 'REJECT', note }); };
  const cancel = async (n: Row) => { const reason = await prompt('Lý do hủy thông báo', { confirmLabel: 'Hủy thông báo' }); if (reason) await run(`${n.id}/cancel`, 'Đã hủy thông báo', { reason }); };
  const remove = async (n: Row) => { if (await confirm(`Xoá thông báo ${n.code}?`, { danger: true, confirmLabel: 'Xoá' })) api(`/api/sale/notices/${n.id}`, { method: 'DELETE' }).then(() => { toast.success('Đã xoá'); list.reload(); }, fail); };
  const open = ['DRAFT', 'REJECTED', 'PENDING'];
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã thông báo', kind: 'code', sortable: true, value: (n) => n.code },
    { id: 'deal', header: 'Loại giao dịch', value: (n) => DEAL[n.deal] },
    { id: 'project', header: 'Dự án', value: (n) => place.name(n.projectCode) },
    { id: 'title', header: 'Tên đợt mở bán / cho thuê', value: (n) => n.title },
    { id: 'docNo', header: 'Số văn bản thông báo', value: (n) => n.docNo || null },
    { id: 'noticeOn', header: 'Ngày thông báo', kind: 'date', sortable: true, value: (n) => vnDate(n.noticeOn) },
    { id: 'openOn', header: 'Ngày bắt đầu nhận hồ sơ', kind: 'date', sortable: true, value: (n) => vnDate(n.openOn) },
    { id: 'closeOn', header: 'Ngày kết thúc nhận hồ sơ', kind: 'date', value: (n) => vnDate(n.closeOn) },
    { id: 'units', header: 'Số căn', kind: 'number', value: (n) => n.units },
    { id: 'taken', header: 'Đã đăng ký / giữ chỗ', kind: 'number', value: (n) => n.taken },
    { id: 'free', header: 'Còn trống', kind: 'number', value: (n) => n.free },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (n) => <Badge tone={STATUS[n.status].tone}>{statusLabel(n)}</Badge> },
    { id: 'act', header: 'Thao tác', kind: 'actions', cell: (n) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {d?.canEdit && [...open, 'ISSUED'].includes(n.status) && <RowAction label="Sửa" icon={<Pencil />} onClick={() => setEditing(n)} />}
        {d?.canEdit && (n.status === 'DRAFT' || n.status === 'REJECTED') && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => run(`${n.id}/submit`, 'Đã trình duyệt')} />}
        {d?.canDecide && n.status === 'PENDING' && <RowAction label="Duyệt và phát hành" icon={<Check />} onClick={() => run(`${n.id}/decide`, 'Đã phát hành thông báo', { decision: 'APPROVE' })} />}
        {d?.canDecide && n.status === 'PENDING' && <RowAction label="Từ chối" icon={<X />} danger onClick={() => reject(n)} />}
        <RowAction label="In thông báo" icon={<Printer />} onClick={() => printNotice(n.id)} />
        {d?.canDecide && n.status === 'ISSUED' && <RowAction label="Hủy thông báo" icon={<Ban />} danger onClick={() => cancel(n)} />}
        {d?.canEdit && open.includes(n.status) && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(n)} />}
      </span>
    ) },
  ];
  const exportRows = () => list.all().then((rows) => downloadXlsx('Thong-bao-mo-ban', ['Mã thông báo', 'Loại giao dịch', 'Dự án', 'Tên đợt', 'Số văn bản', 'Ngày thông báo', 'Ngày bắt đầu nhận hồ sơ', 'Ngày kết thúc nhận hồ sơ', 'Số căn', 'Đã đăng ký / giữ chỗ', 'Còn trống', 'Trạng thái'],
    rows.map((n) => [n.code, DEAL[n.deal], place.name(n.projectCode), n.title, n.docNo, vnDate(n.noticeOn), vnDate(n.openOn), vnDate(n.closeOn), n.units, n.taken, n.free, STATUS[n.status].label])), fail);
  const all = Object.values(d?.counts ?? {}).reduce((t, c) => t + (c ?? 0), 0);
  return (
    <>
      <PageHeader title="Thông báo mở bán / cho thuê căn hộ" actions={<div className="flex flex-wrap gap-2"><ProcessButtons title="Thông báo mở bán / cho thuê" steps={NOTICE_STEPS} />
        {deal !== 'CHECKS' && <><Button size="sm" disabled={!d?.total} onClick={exportRows}><FileDown />Xuất file</Button><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></>}
        {deal !== 'CHECKS' && d?.canEdit && <Button size="sm" variant="primary" disabled={!(project || home)} onClick={() => setEditing('new')}><Plus />Tạo thông báo</Button>}
      </div>} />
      <Tabs className="mb-3" value={deal} onChange={(v) => { setDeal(v); setTab('all'); }} tabs={[{ value: 'SALE', label: 'Mở bán' }, { value: 'LEASE', label: 'Cho thuê' }, { value: 'CHECKS', label: 'Điều kiện mở bán (Pháp chế)' }]} />
      {deal === 'CHECKS' ? <LaunchChecks project={project || home} /> : (
        <>
          <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
            { value: 'all' as const, label: 'Tất cả', count: all },
            ...(Object.keys(STATUS) as Status[]).filter((s) => d?.counts[s] || s === tab || s === 'ISSUED').map((s) => ({ value: s, label: STATUS[s].label, count: d?.counts[s] ?? 0 })),
          ]} />
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={cols} rows={list.rows} rowKey={(n) => n.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange} onRowClick={(n) => setOpenId(n.id)} wide
            actions={<div className="flex flex-wrap items-center gap-2">{place.bar}</div>}
            search={{ ...list.search, placeholder: 'Tìm mã, tên đợt, số văn bản…' }} emptyText={`Chưa có thông báo ${deal === 'SALE' ? 'mở bán' : 'cho thuê'} nào${d?.canEdit ? '. Bấm «Tạo thông báo» để bắt đầu.' : ''}`} />
        </>
      )}
      <Dialog open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>{editing && <NoticeForm project={project || home} deal={deal === 'LEASE' ? 'LEASE' : 'SALE'} notice={editing === 'new' ? null : editing} onDone={() => { setEditing(null); list.reload(); }} />}</Dialog>
      <Sheet open={!!openId} onOpenChange={(v) => !v && setOpenId(null)}>{openId && <NoticeSheet id={openId} name={place.name} onChanged={list.reload} onEdit={(n) => { setOpenId(null); setEditing(n); }} />}</Sheet>
    </>
  );
}

/** Units of the project in pages of 100 (the API's cap), for the picker. */
export async function projectUnits(project: string) {
  const out: { id: string; code: string; block: string; status: UnitStatus }[] = [];
  for (let p = 0; p < 30; p++) {
    const r = await api<Page<{ id: string; code: string; block: string; status: UnitStatus }>>(`/api/sale/units?project=${project}&page=${p}&size=100&sort=code:asc`);
    out.push(...r.items);
    if (out.length >= r.total || r.items.length < 100) break;
  }
  return out;
}

function NoticeForm({ project: first, deal, notice, onDone }: { project: string; deal: Deal; notice: Notice | null; onDone: () => void }) {
  const { projects } = useSaleProject();
  const [project, setProject] = useState(first);
  const [f, setF] = useState({ deal: notice?.deal ?? deal, title: notice?.title ?? '', docNo: notice?.docNo ?? '', noticeOn: notice?.noticeOn ?? '', openOn: notice?.openOn ?? '', closeOn: notice?.closeOn ?? '', channels: notice?.channels ?? '', note: notice?.note ?? '' });
  const [unitIds, setUnits] = useState<string[]>(notice?.unitIds ?? []);
  const [policyId, setPolicy] = useState(notice?.policyId ?? '');
  const [plans, setPlans] = useState<Record<string, UnitPlan>>(notice?.unitPlans ?? {});
  const planOf = (u: string): UnitPlan => plans[u] ?? 'LEASE';
  const { data: lists } = useData<{ items: { id: string; code: string; name: string; version: number; status: string; kind: string }[] }>(f.deal === 'LEASE' ? `/api/sale/price-lists?project=${notice?.projectCode ?? project}` : null);
  const leasePolicies: Option[] = (lists?.items ?? []).filter((l) => l.kind === 'LEASE' && l.status === 'ACTIVE').map((l) => ({ value: l.id, label: `${l.code} v${l.version} · ${l.name}` }));
  const [units, setAll] = useState<Awaited<ReturnType<typeof projectUnits>> | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setAll(null); setUnits(notice?.unitIds ?? []); projectUnits(notice?.projectCode ?? project).then(setAll, fail); }, [notice?.projectCode, notice?.unitIds, project]);
  // A round offers units nobody has taken yet; units already on it stay listed.
  const options: Option[] = (units ?? []).filter((u) => ['NOT_LAUNCHED', 'AVAILABLE', 'BLOCKED', 'LEASED'].includes(u.status) || unitIds.includes(u.id)).map((u) => ({ value: u.id, label: `${u.code} · ${UNIT_STATUS[u.status].label}` }));
  const blocks = [...new Set((units ?? []).map((u) => u.block).filter(Boolean))];
  const addBlock = (b: string) => setUnits([...new Set([...unitIds, ...options.filter((o) => units!.find((u) => u.id === o.value)?.block === b).map((o) => o.value)])]);
  const save = async () => {
    setBusy(true);
    const body = { projectCode: notice?.projectCode ?? project, ...f, noticeOn: f.noticeOn || null, openOn: f.openOn || null, closeOn: f.closeOn || null, unitIds, policyId: f.deal === 'LEASE' ? policyId || null : null, unitPlans: f.deal === 'LEASE' ? Object.fromEntries(unitIds.map((u) => [u, planOf(u)])) : {} };
    try { await api(notice ? `/api/sale/notices/${notice.id}` : '/api/sale/notices', { method: notice ? 'PUT' : 'POST', body }); toast.success('Đã lưu thông báo'); onDone(); } catch (e) { fail(e as Error); } finally { setBusy(false); }
  };
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  // AC-KD-03: the end date follows the start to 31/12 of its year until someone types another one.
  const setOpen = (v: string) => setF({ ...f, openOn: v, closeOn: v && (!f.closeOn || f.closeOn === `${f.openOn.slice(0, 4)}-12-31`) ? `${v.slice(0, 4)}-12-31` : f.closeOn });
  // Their lockKeep: an issued notice keeps only its note, end date and place editable.
  const locked = notice?.status === 'ISSUED';
  return (
    <DialogContent title={notice ? `Sửa ${notice.code}` : 'Tạo thông báo mở bán / cho thuê'} size="lg" footer={<Button variant="primary" disabled={busy || f.title.trim().length < 3 || !unitIds.length} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Dự án" htmlFor="pj">{notice ? <Input id="pj" disabled value={projects?.find((p) => p.value === notice.projectCode)?.label ?? notice.projectCode} /> : <Select id="pj" value={project} options={projects ?? []} onChange={setProject} />}</Field>
        <Field label="Loại giao dịch" htmlFor="dl">{locked ? <Input id="dl" disabled value={DEAL[f.deal]} /> : <Select id="dl" value={f.deal} onChange={(v) => setF({ ...f, deal: v as Deal })} options={[{ value: 'SALE', label: 'Bán' }, { value: 'LEASE', label: 'Cho thuê' }]} />}</Field>
        <Field label="Số văn bản thông báo" htmlFor="dn"><Input id="dn" disabled={locked} value={f.docNo} onChange={(e) => set('docNo')(e.target.value)} /></Field>
        <div className="sm:col-span-2"><Field label="Tên đợt mở bán / cho thuê" htmlFor="tt"><Input id="tt" disabled={locked} value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
        <Field label="Ngày thông báo" htmlFor="no"><DatePicker id="no" disabled={locked} value={f.noticeOn} onChange={set('noticeOn')} clearable /></Field>
        <Field label="Nơi đăng thông báo" htmlFor="ch"><Input id="ch" value={f.channels} onChange={(e) => set('channels')(e.target.value)} /></Field>
        <Field label="Ngày bắt đầu nhận hồ sơ" htmlFor="op"><DatePicker id="op" disabled={locked} value={f.openOn} onChange={setOpen} clearable /></Field>
        <Field label="Ngày kết thúc nhận hồ sơ" htmlFor="cl"><DatePicker id="cl" value={f.closeOn} onChange={set('closeOn')} clearable /></Field>
        <div className="sm:col-span-2">
          <Field label={`Căn hộ mở bán / cho thuê (${unitIds.length} căn)`} htmlFor="un">
            {!units ? <Skeleton className="h-9" /> : <MultiSelect id="un" disabled={locked} value={unitIds} options={options} onChange={setUnits} placeholder="Chọn căn" />}
          </Field>
          {blocks.length > 0 && !locked && <div className="mt-2 w-64"><Select value="" onChange={addBlock} placeholder="Thêm cả tòa…" options={blocks.map((b) => ({ value: b, label: `Tòa ${b}` }))} /></div>}
        </div>
        {f.deal === 'LEASE' && unitIds.length > 0 && units && (
          <div className="sm:col-span-2">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-foreground">Căn hộ cho thuê & Phương án bán</span>
              {!locked && <div className="w-72"><Select value="" placeholder="Đặt cho tất cả căn…" options={PLAN_OPTIONS} onChange={(v) => setPlans(Object.fromEntries(unitIds.map((u) => [u, v as UnitPlan])))} /></div>}
            </div>
            <ul className="grid max-h-64 gap-1.5 overflow-y-auto rounded-md border border-border p-2 sm:grid-cols-2">
              {unitIds.map((u) => (
                <li key={u} className="flex items-center gap-2">
                  <span className="w-28 shrink-0 font-mono text-sm">{units.find((x) => x.id === u)?.code ?? u}</span>
                  <div className="flex-1">{locked ? <span className="text-sm">{UNIT_PLAN[planOf(u)]}</span> : <Select aria-label={`Phương án căn ${units.find((x) => x.id === u)?.code ?? ''}`} value={planOf(u)} options={PLAN_OPTIONS} onChange={(v) => setPlans({ ...plans, [u]: v as UnitPlan })} />}</div>
                </li>
              ))}
            </ul>
          </div>
        )}
        {f.deal === 'LEASE' && <div className="sm:col-span-2"><Field label="Chính sách cho thuê áp dụng" htmlFor="lp"><Select id="lp" value={policyId} options={[{ value: '', label: leasePolicies.length ? 'Chưa chọn' : 'Dự án chưa có chính sách cho thuê đã phát hành' }, ...leasePolicies]} onChange={setPolicy} /></Field></div>}
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="nt"><Textarea id="nt" rows={2} value={f.note} onChange={(e) => set('note')(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

function NoticeSheet({ id, name, onChanged, onEdit }: { id: string; name: (code: string) => string; onChanged: () => void; onEdit: (n: Notice) => void }) {
  const { data: n, reload } = useData<Detail>(`/api/sale/notices/${id}`);
  if (!n) return <SheetContent title="Thông báo mở bán / cho thuê"><Skeleton className="h-64" /></SheetContent>;
  const withdraw = async (u: Detail['unitList'][number]) => {
    const reason = await prompt(`Lý do rút căn ${u.code} khỏi thông báo`, { confirmLabel: 'Rút căn' });
    if (reason) api(`/api/sale/notices/${id}/withdraw`, { method: 'POST', body: { unitId: u.id, reason } }).then(() => { toast.success(`Đã rút căn ${u.code}`); reload(); onChanged(); }, fail);
  };
  const exportUnits = () => downloadXlsx(`Danh-sach-can-${n.code}`, ['STT', 'Mã căn', 'Tòa', 'Tầng', 'Loại', 'Diện tích thông thủy', 'Trạng thái'], n.unitList.map((u, i) => [i + 1, u.code, u.block, u.floor, u.kind, u.floorArea, UNIT_STATUS[u.status].label]));
  const row = (l: string, v: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{l}</span><span className="text-right">{v}</span></div>;
  const run = (path: string, ok: string, body?: unknown) => api(`/api/sale/notices/${id}/${path}`, { method: 'POST', body }).then(() => { toast.success(ok); reload(); onChanged(); }, fail);
  const reject = async () => { const note = await prompt('Lý do từ chối', { confirmLabel: 'Từ chối' }); if (note) await run('decide', 'Đã từ chối thông báo', { decision: 'REJECT', note }); };
  const cancel = async () => { const reason = await prompt('Lý do hủy thông báo', { confirmLabel: 'Hủy thông báo' }); if (reason) await run('cancel', 'Đã hủy thông báo', { reason }); };
  return (
    <SheetContent title={`${n.code} · ${n.title}`} description={statusLabel(n)} size="lg" footer={<div className="flex flex-wrap gap-2">
      {n.canEdit && ['DRAFT', 'REJECTED', 'PENDING', 'ISSUED'].includes(n.status) && <Button onClick={() => onEdit(n)}><Pencil />Sửa</Button>}
      {n.canEdit && (n.status === 'DRAFT' || n.status === 'REJECTED') && <Button variant="primary" onClick={() => run('submit', 'Đã trình duyệt')}><Send />Trình duyệt</Button>}
      {n.canDecide && n.status === 'PENDING' && <Button variant="primary" onClick={() => run('decide', 'Đã phát hành thông báo', { decision: 'APPROVE' })}><Check />Duyệt và phát hành</Button>}
      {n.canDecide && n.status === 'PENDING' && <Button variant="danger" onClick={reject}><X />Từ chối</Button>}
      <Button onClick={() => printNotice(id)}><Printer />In thông báo</Button>
      <Button onClick={() => printList(n)}><Printer />In danh sách căn</Button>
      <Button onClick={exportUnits}><FileDown />Xuất file danh sách căn</Button>
      {n.canDecide && n.status === 'ISSUED' && <Button variant="danger" onClick={cancel}><Ban />Hủy thông báo</Button>}
    </div>}>
      <SaleRecordTabs entity="notice" id={n.id} ownerType="salenotice" canAttach={n.canEdit}>
      <div className="flex flex-col gap-4">
        <div>
          {row('Loại giao dịch', DEAL[n.deal])}
          {row('Dự án', name(n.projectCode))}
          {row('Số văn bản thông báo', n.docNo)}
          {row('Ngày thông báo', vnDate(n.noticeOn))}
          {row('Thời gian nhận hồ sơ', [vnDate(n.openOn), vnDate(n.closeOn)].filter(Boolean).join(' – '))}
          {row('Nơi đăng thông báo', n.channels)}
          {n.decisionNote && row('Ý kiến duyệt', n.decisionNote)}
          {n.cancelReason && row('Lý do hủy', n.cancelReason)}
          {n.note && row('Ghi chú', n.note)}
        </div>
        {/* short list: the units of one round. */}
        <DataTable
          // no export: the screen has its own Excel button
          noExport
          rows={n.unitList} rowKey={(u) => u.id} columns={[
          { id: 'c', header: 'Mã căn', kind: 'code', value: (u) => u.code },
          { id: 'b', header: 'Tòa', value: (u) => u.block },
          { id: 'f', header: 'Tầng', kind: 'number', value: (u) => u.floor },
          { id: 'k', header: 'Loại', value: (u) => u.kind },
          { id: 'a', header: 'Diện tích thông thủy', kind: 'number', value: (u) => u.floorArea },
          { id: 's', header: 'Trạng thái', kind: 'status', cell: (u) => <Badge tone={UNIT_STATUS[u.status].tone}>{UNIT_STATUS[u.status].label}</Badge> },
          ...(n.deal === 'LEASE' ? [{ id: 'p', header: 'Phương án bán', value: (u: Detail['unitList'][number]) => (u.plan ? UNIT_PLAN[u.plan] : null) }] : []),
          { id: 'n', header: 'Ghi chú', value: (u) => (u.contract ? `HĐ ${u.contract}` : null) },
          { id: 'x', header: '', kind: 'actions', cell: (u) => (n.canWithdraw && n.status === 'ISSUED' && ['AVAILABLE', 'NOT_LAUNCHED', 'BLOCKED'].includes(u.status) ? <RowAction label="Rút căn khỏi thông báo" icon={<Undo2 />} onClick={() => withdraw(u)} /> : null) },
        ]} emptyText="Thông báo không còn căn nào" />
        {n.withdrawn.length > 0 && (
          <div className="text-sm">
            <p className="mb-1 font-medium text-navy"><Megaphone className="mr-1 inline size-4" />Căn đã rút khỏi thông báo</p>
            {n.withdrawn.map((w) => <p key={w.unitId + w.at} className="text-text-2">{w.code} · {new Date(w.at).toLocaleDateString('vi-VN')} · {w.reason}</p>)}
          </div>
        )}
      </div>
      </SaleRecordTabs>
    </SheetContent>
  );
}

async function printNotice(id: string) {
  try {
    const n = await api<Detail>(`/api/sale/notices/${id}`);
    printText(`Thông báo ${n.code}`, [
      'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', 'Độc lập – Tự do – Hạnh phúc', '', `THÔNG BÁO ${n.deal === 'LEASE' ? 'CHO THUÊ' : 'MỞ BÁN'} CĂN HỘ`, n.docNo ? `Số: ${n.docNo}` : '', '',
      `Dự án: ${n.projectCode}`, `Đợt: ${n.title}`, `Thời gian nhận hồ sơ: ${[vnDate(n.openOn), vnDate(n.closeOn)].filter(Boolean).join(' đến ') || 'theo thông báo'}`,
      `Số căn: ${n.unitList.length}`, n.channels ? `Nơi đăng thông báo: ${n.channels}` : '', n.note ? `\n${n.note}` : '', '', `Danh sách căn: ${n.unitList.map((u) => u.code).join(', ')}`,
    ].filter((x) => x !== '').join('\n'));
  } catch (e) { fail(e as Error); }
}

function printList(n: Detail) {
  printText(`Danh sách căn ${n.code}`, [`DANH SÁCH CĂN ${n.deal === 'LEASE' ? 'CHO THUÊ' : 'MỞ BÁN'} · ${n.code}`, n.title, '', ...n.unitList.map((u, i) => `${i + 1}. ${u.code}  Tòa ${u.block}  Tầng ${u.floor ?? ''}  ${u.kind}  ${u.floorArea ?? ''} m²  ${UNIT_STATUS[u.status].label}`)].join('\n'));
}
