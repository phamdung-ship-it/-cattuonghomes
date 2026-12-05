'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, Input, PageHeader, RowAction, Select, StatCard, Tabs, Textarea, toast, useList, type Column, type Tone } from '@home/ui';
import { BookCheck, ClipboardCheck, FileSearch, Layers, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { printText, today, useLedgerSource, useSaleProject } from '@/lib/sales';
import { ProcessButtons } from '@/components/process-button';
import { TitleActions, type Title } from './title-actions';
import { SaleRecordSheet, UnitRecordLinks } from '@/components/sale-record';
import { KhoiTitleCreate, KhoiTitleDialog } from './khoi-title-form';

interface TitlePage { items: Title[]; total: number; ledgerCount: number; summary: { open: number; deliveredThisYear: number; target: number; byCategory: { category: string; label: string; count: number }[] }; steps: { value: string; label: string }[]; khoiSteps: { value: string; label: string }[]; can: { title: boolean; care: boolean; confirm: boolean } }
interface Batch { id: string; code: string; service: string; collectOn: string | null; noticeOn: string | null; units: number; papers: number; submitted: number; returned: number; issued: number; delivered: number; step: string; createdAt: string }
interface Count { id: string; month: string; countedOn: string; expected: number; found: number; short: number; missing: string; countedBy: string | null; witness: string | null; witnessAt: string | null }

export const CATEGORIES = [{ value: 'READY', label: 'Đủ điều kiện nộp' }, { value: 'MISSING', label: 'Thiếu hồ sơ khách' }, { value: 'OWING', label: 'Khách còn nợ' }, { value: 'PROJECT', label: 'Vướng pháp lý dự án' }];
export const STEP_TONE: Record<string, Tone> = { LISTED: 'neutral', BATCH: 'warning', PAPERS: 'info', DEBT: 'warning', CHECK: 'info', CHECKED: 'info', SUBMITTED: 'info', RETURNED: 'danger', IN_STOCK: 'warning', DELIVERED: 'success' };
type Tab = 'list' | 'batches' | 'stock';

/** QT-14 and QT-15 of the Ban: every unit waiting for its pink book, the batches filed, the books in the safe. */
export function TitlesScreen({ tab: first }: { tab?: Tab } = {}) {
  const { project, picker, current } = useSaleProject();
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>(first ?? (params.get('tab') as Tab) ?? 'list');
  return (
    <>
      <PageHeader title={first === 'stock' ? 'Thông báo bàn giao Giấy chứng nhận' : 'Hồ sơ cấp sổ hồng'} actions={<div className="flex flex-wrap gap-2">{picker}<ProcessButtons title="Hồ sơ cấp sổ hồng" steps={['Tiếp nhận hồ sơ của khách', 'Bàn giao bộ phận cấp sổ', 'Chuyển hành chính công', 'Cơ quan yêu cầu bổ sung (nếu có)', 'Ghi nhận có kết quả, nhận sổ', 'Thông báo thu tiền và trả sổ', 'Bàn giao sổ cho khách']} /><Button size="sm" onClick={() => window.print()}><Printer />In / PDF</Button></div>} />
      {(
        <>
          <Tabs className="mb-3" tabs={[{ value: 'list', label: 'Danh sách làm sổ' }, { value: 'batches', label: 'Lô hồ sơ' }, { value: 'stock', label: 'Kho sổ' }]} value={tab} onChange={setTab} />
          {project && tab === 'list' && <Titles project={project} initialStep={params.get('step')} idle={params.get('idle') === 'true'} />}
          {project && tab === 'batches' && <Batches project={project} />}
          {tab === 'stock' && <Counts />}
        </>
      )}
    </>
  );
}

// Their seven steps, by the furthest date entered on the file (the API's `kstep` filter).
function Titles({ project: home, initialStep, idle }: { project: string; initialStep: string | null; idle: boolean }) {
  const router = useRouter();
  const { projects } = useSaleProject();
  const [scope, setScope] = useState('');
  const project = scope;
  const [kstep, setKstep] = useState('');
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const ledger = useLedgerSource();
  const list = useList<Title, TitlePage>('/api/sale/titles', { id: 'unitCode', dir: 'asc' }, { project: scope || undefined, source: ledger.source, idle: idle ? 'true' : undefined, kstep: kstep || undefined }, initialStep ? { step: [initialStep] } : {});
  const [shown, setShown] = useState<Title | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<'batch' | 'category' | null>(null);
  const [busy, setBusy] = useState(false);
  const can = list.data?.can;
  const s = list.data?.summary;
  const sync = async () => {
    setBusy(true);
    try { const r = await api<{ added: number }>('/api/sale/titles/sync', { method: 'POST', body: { projectCode: project } }); toast.success(r.added ? `Đã thêm ${r.added} căn vào danh sách` : 'Danh sách đã đủ'); list.reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const cols: Column<Title>[] = [
    { id: 'unitCode', header: 'Mã căn', kind: 'code', sortable: true, value: (t) => t.unitCode },
    { id: 'project', header: 'Dự án', value: (t) => projects?.find((p) => p.value === t.projectCode)?.label ?? t.projectCode },
    { id: 'customerName', header: 'Khách hàng', sortable: true, cell: (t) => <div><div>{t.customerName}</div>{t.customerPhone && <div className="text-xs text-muted">{t.customerPhone}</div>}</div> },
    { id: 'papers', header: 'Danh mục giấy tờ', kind: 'number', value: (t) => (t.papers.length ? `${t.papers.filter((p) => p.received).length}/${t.papers.length}` : null) },
    { id: 'owners', header: 'Sổ đứng tên', value: (t) => (t.ownersKind ? [t.owner1.name, t.owner2.name].filter(Boolean).join(' · ') || null : null) },
    { id: 'receivedOn', header: 'Ngày tiếp nhận hồ sơ', kind: 'date', value: (t) => { const d = t.receivedOn ?? t.papersDoneOn; return d ? formatDate(d) : null; } },
    { id: 'deptOn', header: 'Ngày bàn giao cho bộ phận cấp sổ', kind: 'date', value: (t) => (t.deptOn ? formatDate(t.deptOn) : null) },
    { id: 'submittedOn', header: 'Ngày chuyển hành chính công', kind: 'date', value: (t) => (t.submittedOn ? formatDate(t.submittedOn) : null) },
    { id: 'appointmentOn', header: 'Ngày hẹn trả kết quả', kind: 'date', value: (t) => (t.appointmentOn ? formatDate(t.appointmentOn) : null) },
    { id: 'issueNo', header: 'Số Giấy chứng nhận (seri)', value: (t) => t.issueNo || null },
    { id: 'feeStatus', header: 'Tình trạng lệ phí trước bạ', value: (t) => t.feeStatusLabel },
    { id: 'feeAmount', header: 'Lệ phí trước bạ (đ)', kind: 'money', value: (t) => (t.feeAmountShown === null ? null : Number(t.feeAmountShown)) },
    { id: 'certFee', header: 'Phí cấp sổ (đ)', kind: 'money', value: (t) => (t.certFee === null ? null : Number(t.certFee)) },
    { id: 'appraisalFee', header: 'Phí thẩm định (đ)', kind: 'money', value: (t) => (t.appraisalFee === null ? null : Number(t.appraisalFee)) },
    { id: 'totalFee', header: 'Tổng chi phí (đ)', kind: 'money', value: (t) => Number(t.totalFee) },
    { id: 'deliveredOn', header: 'Ngày bàn giao khách', kind: 'date', value: (t) => (t.deliveredOn ? formatDate(t.deliveredOn) : null) },
    { id: 'category', header: 'Phân loại', value: (t) => t.categoryLabel },
    { id: 'batch', header: 'Lô', kind: 'code', value: (t) => t.batchCode },
    { id: 'step', header: 'Bước hiện tại', kind: 'status', cell: (t) => <Badge tone={STEP_TONE[t.step]}>{t.khoiStepLabel}</Badge> },
    { id: 'seat', header: 'Người phụ trách', value: (t) => t.seat },
    { id: 'due', header: 'Hạn', kind: 'date', cell: (t) => (t.dueOn ? <span className={t.late ? 'font-medium text-danger' : ''}>{formatDate(t.dueOn)}</span> : '—') },
    { id: 'act', header: '', kind: 'actions', cell: (t) => <TitleActions t={t} can={can} onDone={list.reload} /> },
  ];
  return (
    <div className="flex flex-col gap-4">
      {s && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label={`Sổ đã trả khách năm ${today().slice(0, 4)} (toàn Khối)`} value={`${s.deliveredThisYear.toLocaleString('vi-VN')} / ${s.target.toLocaleString('vi-VN')}`} hint="Mục tiêu năm của Khối, mọi dự án" icon={BookCheck} tone="success" />
          <StatCard label="Căn đang chờ sổ (dự án)" value={s.open.toLocaleString('vi-VN')} icon={Layers} tone="info" />
          {s.byCategory.filter((c) => c.category !== 'READY').slice(0, 2).map((c) => <StatCard key={c.category} label={c.label} value={c.count.toLocaleString('vi-VN')} tone={c.category === 'PROJECT' ? 'danger' : 'warning'} />)}
        </div>
      )}
      <Tabs value={kstep || 'all'} onChange={(v) => setKstep(v === 'all' ? '' : v)} tabs={[{ value: 'all', label: 'Tất cả' }, ...(list.data?.khoiSteps ?? []).map((c) => ({ value: c.value, label: c.label }))]} />
      <DataTable columns={cols} rows={list.rows} rowKey={(t) => t.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange} wide
        search={{ ...list.search, placeholder: 'Tìm mã căn, khách hàng…' }}
        filters={[
          { id: 'step', label: 'Bước', options: list.data?.steps ?? [], ...list.filter('step') },
          { id: 'category', label: 'Phân loại', options: CATEGORIES, ...list.filter('category') },
          { id: 'late', label: 'Hạn', options: [{ value: 'true', label: 'Quá hạn bổ sung, nộp hồ sơ' }], ...list.filter('late') },
        ]}
        selection={can?.title ? { selected, onChange: setSelected } : undefined}
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-56"><Select value={scope} onChange={setScope} options={[{ value: '', label: 'Tất cả dự án' }, ...(projects ?? [])]} /></div>
            {ledger.picker(list.data?.ledgerCount ?? 0)}
            {can?.title && <>
            {selected.size > 0 && <Button size="sm" onClick={() => setForm('category')}>Phân loại {selected.size} căn</Button>}
            {selected.size > 0 && <Button size="sm" variant="primary" onClick={() => setForm('batch')}><Plus />Lập lô {selected.size} căn</Button>}
            {!selected.size && <Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus />Tạo hồ sơ</Button>}
            {!selected.size && <Button size="sm" disabled={busy || !project} title={project ? undefined : 'Chọn một dự án để cập nhật danh sách'} onClick={sync}><RefreshCw />Cập nhật danh sách</Button>}
            </>}
          </div>
        )}
        onRowClick={setShown} emptyText="Chưa có căn nào. Bấm «Cập nhật danh sách» để lấy các căn đã bàn giao và căn bán trước khi có hệ thống từ sổ công nợ." />
      {shown && (
        <SaleRecordSheet open onClose={() => setShown(null)} title={`Sổ hồng căn ${shown.unitCode} · ${shown.customerName}`} description={shown.stepLabel}
          entity="title" id={shown.id} ownerType="saletitle" canAttach={!!(can?.title || can?.care)}
          actions={<>
            <TitleActions t={shown} can={can} onDone={() => { setShown(null); list.reload(); }} />
            {can?.title && <Button variant="primary" onClick={() => setEditing(shown.id)}>Cập nhật hồ sơ</Button>}
            {shown.batchId && <Button onClick={() => router.push(`/so-do/lo/${shown.batchId}`)}><Layers />Mở lô {shown.batchCode}</Button>}
            <UnitRecordLinks unit={{ code: shown.unitCode }} />
          </>}>
          <TitleInfo t={shown} />
        </SaleRecordSheet>
      )}
      <Dialog open={creating} onOpenChange={setCreating}>{creating && <KhoiTitleCreate onDone={(id) => { setCreating(false); list.reload(); if (id) setEditing(id); }} />}</Dialog>
      <KhoiTitleDialog id={editing} onClose={(changed) => { setEditing(null); if (changed) { setShown(null); list.reload(); } }} />
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>
        {form === 'batch' && <BatchForm project={project || home} ids={[...selected]} onDone={(id) => { setForm(null); setSelected(new Set()); if (id) router.push(`/so-do/lo/${id}`); }} />}
        {form === 'category' && <CategoryForm ids={[...selected]} onDone={() => { setForm(null); setSelected(new Set()); list.reload(); }} />}
      </Dialog>
    </div>
  );
}

/** The pink-book file read-only: the customer, the papers, each step's date, the book. */
function TitleInfo({ t }: { t: Title }) {
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value || '—'}</span></div>;
  const d = (v: string | null) => (v ? formatDate(v) : '');
  return (
    <div>
      {row('Khách hàng', [t.customerName, t.customerPhone].filter(Boolean).join(' · '))}
      {row('Phân loại', t.categoryLabel)}
      {row('Lô hồ sơ', t.batchCode)}
      {row('Danh mục giấy tờ', t.papers.length ? `${t.papers.filter((p) => p.received).length}/${t.papers.length}` : '')}
      {t.papers.filter((p) => !p.received).length > 0 && row('Còn thiếu', t.papers.filter((p) => !p.received).map((p) => p.item).join(', '))}
      {row('Hạn nộp giấy tờ', d(t.papersDueOn))}
      {row('Ngày tiếp nhận hồ sơ', d(t.papersDoneOn))}
      {row('Xác nhận công nợ, thuế phí', d(t.debtAt))}
      {row('Kiểm tra chéo', d(t.checkedAt))}
      {row('Ngày chuyển hành chính công', d(t.submittedOn))}
      {row('Số phiếu tiếp nhận', t.receiptNo)}
      {row('Ngày hẹn trả', d(t.appointmentOn))}
      {t.returnedOn && row('Bị trả lại', `${d(t.returnedOn)} · ${t.returnReason}${t.fixBy ? ` · hạn bổ sung ${d(t.fixBy)}` : ''}`)}
      {row('Ngày có sổ', d(t.issuedOn))}
      {row('Số GCN (seri)', t.issueNo)}
      {row('Xác nhận thanh toán đợt cuối', d(t.finalDebtAt))}
      {row('Thông báo nhận sổ', d(t.noticeOn))}
      {row('Ngày bàn giao khách', d(t.deliveredOn))}
      {row('Số biên bản giao nhận', t.recordNo)}
      {row('Người phụ trách', t.seat)}
      {row('Hạn bước hiện tại', t.dueOn ? <span className={t.late ? 'font-medium text-danger' : ''}>{d(t.dueOn)}</span> : '')}
    </div>
  );
}

function BatchForm({ project, ids, onDone }: { project: string; ids: string[]; onDone: (id?: string) => void }) {
  const [service, setService] = useState('');
  const [collectOn, setCollectOn] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const b = await api<{ id: string; code: string }>('/api/sale/titles/batches', { method: 'POST', body: { projectCode: project, titleIds: ids, service, collectOn: collectOn || null } }); toast.success(`Đã lập lô ${b.code}; Pháp chế được báo xác nhận hồ sơ chủ đầu tư`); onDone(b.id); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Lập lô hồ sơ ${ids.length} căn`} footer={<Button variant="primary" disabled={busy} onClick={save}>Lập lô</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Đơn vị dịch vụ (nếu có)" htmlFor="bs"><Input id="bs" value={service} onChange={(e) => setService(e.target.value)} /></Field>
        <Field label="Ngày thu hồ sơ tập trung" htmlFor="bc"><DatePicker id="bc" value={collectOn} clearable onChange={setCollectOn} /></Field>
      </div>
    </DialogContent>
  );
}

function CategoryForm({ ids, onDone }: { ids: string[]; onDone: () => void }) {
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ changed: number }>('/api/sale/titles/category', { method: 'POST', body: { ids, category } }); toast.success(`Đã phân loại ${r.changed} căn`); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Phân loại ${ids.length} căn`} footer={<Button variant="primary" disabled={busy || !category} onClick={save}>Lưu</Button>}>
      <Field label="Phân loại" htmlFor="cc"><Select id="cc" value={category} options={CATEGORIES} onChange={setCategory} /></Field>
    </DialogContent>
  );
}

function Batches({ project }: { project: string }) {
  const router = useRouter();
  const list = useList<Batch>('/api/sale/titles/batches', { id: 'createdAt', dir: 'desc' }, { project });
  const print = (id: string) => printText(`/api/sale/titles/batches/${id}/papers`).catch((e: Error) => toast.error(e.message));
  const cols: Column<Batch>[] = [
    { id: 'code', header: 'Lô', kind: 'code', sortable: true, value: (b) => b.code },
    { id: 'createdAt', header: 'Ngày lập', kind: 'date', sortable: true, value: (b) => b.createdAt },
    { id: 'units', header: 'Số căn', kind: 'number', value: (b) => b.units },
    { id: 'progress', header: 'Tiến độ', value: (b) => `đủ hồ sơ ${b.papers} · đã nộp ${b.submitted} · trả lại ${b.returned} · có sổ ${b.issued} · đã trả ${b.delivered}` },
    { id: 'step', header: 'Bước hiện tại', kind: 'status', cell: (b) => <Badge tone={b.issued === b.units ? 'success' : 'info'}>{b.step}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (b) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label="In danh mục hồ sơ khách" icon={<Printer />} onClick={() => print(b.id)} />
        <RowAction label="Mở lô" icon={<FileSearch />} onClick={() => router.push(`/so-do/lo/${b.id}`)} />
      </span>
    ) },
  ];
  return (
    <DataTable columns={cols} rows={list.rows} rowKey={(b) => b.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
      search={{ ...list.search, placeholder: 'Tìm mã lô…' }} onRowClick={(b) => router.push(`/so-do/lo/${b.id}`)} emptyText="Chưa có lô. Chọn căn ở danh sách làm sổ rồi bấm «Lập lô»." />
  );
}

function Counts() {
  const list = useList<Count, { items: Count[]; total: number; inStock: number; can: { count: boolean; witness: boolean } }>('/api/sale/titles/counts', { id: 'month', dir: 'desc' });
  const [adding, setAdding] = useState(false);
  const act = async (path: string, method: string, ok: string) => {
    try { await api(path, { method }); toast.success(ok); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Count>[] = [
    { id: 'month', header: 'Tháng', kind: 'code', sortable: true, value: (c) => `${c.month.slice(5)}/${c.month.slice(0, 4)}` },
    { id: 'countedOn', header: 'Ngày kiểm kê', kind: 'date', value: (c) => c.countedOn },
    { id: 'expected', header: 'Theo hệ thống', kind: 'number', value: (c) => c.expected },
    { id: 'found', header: 'Thực tế', kind: 'number', value: (c) => c.found },
    { id: 'missing', header: 'Chênh lệch', value: (c) => (c.short ? `${c.short} · ${c.missing}` : 'Khớp') },
    { id: 'people', header: 'Người kiểm kê · chứng kiến', value: (c) => `${c.countedBy ?? '—'} · ${c.witness ?? 'chờ Kế toán Ban'}` },
    { id: 'act', header: '', kind: 'actions', cell: (c) => (
      <span className="flex justify-end">
        {!c.witnessAt && list.data?.can.witness && <RowAction label="Kế toán Ban chứng kiến" icon={<ClipboardCheck />} onClick={() => act(`/api/sale/titles/counts/${c.id}/witness`, 'POST', 'Đã xác nhận chứng kiến')} />}
        {!c.witnessAt && list.data?.can.count && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => act(`/api/sale/titles/counts/${c.id}`, 'DELETE', 'Đã xoá')} />}
      </span>
    ) },
  ];
  return (
    <>
      <p className="mb-3 text-sm text-muted">Sổ đang trong kho theo hệ thống: {list.data?.inStock ?? '—'}</p>
      <DataTable columns={cols} rows={list.rows} rowKey={(c) => c.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        actions={list.data?.can.count && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Ghi kiểm kê tháng</Button>} emptyText="Chưa có biên bản kiểm kê kho sổ" />
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <CountForm onDone={() => { setAdding(false); list.reload(); }} />}</Dialog>
    </>
  );
}

function CountForm({ onDone }: { onDone: () => void }) {
  const [countedOn, setOn] = useState(today());
  const [found, setFound] = useState('');
  const [missing, setMissing] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api('/api/sale/titles/counts', { method: 'POST', body: { month: countedOn.slice(0, 7), countedOn, found: Number(found), missing } }); toast.success('Đã ghi kiểm kê; Kế toán Ban xác nhận chứng kiến'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Kiểm kê kho sổ" footer={<Button variant="primary" disabled={busy || found === ''} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Ngày kiểm kê" htmlFor="co"><DatePicker id="co" value={countedOn} onChange={setOn} /></Field>
        <Field label="Số sổ thực tế trong kho" htmlFor="cf"><Input id="cf" inputMode="numeric" value={found} onChange={(e) => setFound(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Sổ chênh lệch (mã căn, lý do)" htmlFor="cm"><Textarea id="cm" rows={3} value={missing} onChange={(e) => setMissing(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
