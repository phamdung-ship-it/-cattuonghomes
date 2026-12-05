'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, formatDateTime, formatMoney, Input, MoneyInput, PageHeader, QuantityInput, RecordSheet, RowAction, Select, Sheet, SheetContent, Skeleton, Tabs, Textarea, toast, useData, useList, type Column, type Tone } from '@home/ui';
import { ClipboardCheck, Download, FileSearch, FileSignature, Pencil, PhoneCall, Plus, Printer, Send, UserX } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useSaleProject, today, KhoiProject, printText } from '@/lib/sales';

interface Lease { id: string; code: string; tenantName: string; status: string; statusLabel: string; legacy: boolean; units: number; unitCodes: string; rent: string; fromOn: string; toOn: string | null; optionLabel: string | null; late: string; lateDays: number; expiring: boolean }
interface Prospect { id: string; code: string; projectCode: string; name: string; phone: string; kind: string; kindLabel: string; need: string; source: string; sourceLabel: string; status: string; statusLabel: string; contactBy: string; assignee: string | null; late: boolean; idNo: string; purpose: string; occupants: number | null; payNote: string }
interface PriceLine { kind: string; rent: number; depositMonths: number; comps: number[] }
interface Price { id: string; code: string; quarter: string; lines: PriceLine[]; note: string; status: string; statusLabel: string; approvalRequestId: string | null }
interface Offer { id: string; code: string; unit: string; tenant: string; step: string; status: string; replyBy: string | null; replyLate: boolean; replyLabel: string | null; planLabel: string | null }

export const LEASE_TONE: Record<string, Tone> = { DRAFT: 'neutral', IN_APPROVAL: 'warning', SIGNED: 'info', ACTIVE: 'success', ENDING: 'warning', ENDED: 'neutral', CANCELLED: 'neutral' };
const STATUS = [{ value: 'DRAFT', label: 'Đang soạn' }, { value: 'IN_APPROVAL', label: 'Chờ duyệt ký' }, { value: 'SIGNED', label: 'Đã ký, chờ bàn giao' }, { value: 'ACTIVE', label: 'Đang thuê' }, { value: 'ENDING', label: 'Chờ duyệt thanh lý' }, { value: 'ENDED', label: 'Đã thanh lý' }];
const FLAGS = [{ value: 'expiring', label: 'Sắp hết hạn' }, { value: 'late', label: 'Nợ tiền thuê' }, { value: 'legacy', label: 'Hợp đồng cũ chưa có điều khoản bán' }];
const PROSPECT_TONE: Record<string, Tone> = { NEW: 'warning', CONTACTED: 'info', CHECKED: 'success', LEASED: 'neutral', LOST: 'neutral' };
const SOURCES = [{ value: 'ADS', label: 'Tin đăng' }, { value: 'WEBSITE', label: 'Website' }, { value: 'REFERRAL', label: 'Giới thiệu' }, { value: 'WALK_IN', label: 'Đến trực tiếp' }, { value: 'AGENT', label: 'Môi giới' }, { value: 'OTHER', label: 'Khác' }];
const KINDS = [{ value: 'PERSON', label: 'Cá nhân' }, { value: 'COMPANY', label: 'Tổ chức' }];

type Tab = 'leases' | 'prospects' | 'prices' | 'offers';

/** QT-06, QT-08, QT-09 of the Ban: leases, people who want to rent, the quarter's lease prices and the sale of leased units. */
export function LeasesScreen() {
  const { project, picker, current } = useSaleProject(true, 'BAN');
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? 'leases');
  return (
    <>
      <PageHeader title="Hợp đồng thuê" description="Hợp đồng thuê có điều khoản bán, khách thuê, bảng giá thuê theo quý" actions={picker} />
      {current?.owner === 'BLOCK' ? <KhoiProject what="hợp đồng thuê, khách thuê, bảng giá thuê" /> : (
        <>
          <Tabs className="mb-3" tabs={[{ value: 'leases', label: 'Hợp đồng thuê' }, { value: 'prospects', label: 'Khách thuê' }, { value: 'prices', label: 'Bảng giá thuê' }, { value: 'offers', label: 'Bán căn đang thuê' }]} value={tab} onChange={setTab} />
          {project && tab === 'leases' && <Leases project={project} />}
          {project && tab === 'prospects' && <Prospects project={project} openId={params.get('id')} />}
          {project && tab === 'prices' && <Prices project={project} />}
          {project && tab === 'offers' && <Offers project={project} openId={params.get('id')} />}
        </>
      )}
    </>
  );
}

function Leases({ project }: { project: string }) {
  const router = useRouter();
  const list = useList<Lease, { items: Lease[]; total: number; can: { create: boolean; import: boolean } }>('/api/sale/leases', { id: 'createdAt', dir: 'desc' }, { project });
  const [busy, setBusy] = useState(false);
  const importOld = async () => {
    setBusy(true);
    try { const r = await api<{ leases: number; units: number }>('/api/sale/leases/import', { method: 'POST', body: { projectCode: project } }); toast.success(r.units ? `Đã nạp ${r.leases} hợp đồng mới, ${r.units} căn` : 'Không còn căn đang thuê nào chưa có hợp đồng'); list.reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const cols: Column<Lease>[] = [
    { id: 'code', header: 'Số hợp đồng', kind: 'code', sortable: true, value: (l) => l.code },
    { id: 'tenant', header: 'Người thuê', cell: (l) => <span>{l.tenantName}{l.legacy && <Badge className="ml-2" tone="warning">Chưa có điều khoản bán</Badge>}</span> },
    { id: 'units', header: 'Căn', value: (l) => `${l.units} · ${l.unitCodes}` },
    { id: 'rent', header: 'Giá thuê / tháng', kind: 'money', value: (l) => Number(l.rent) },
    { id: 'toOn', header: 'Hết hạn', kind: 'date', expires: true, sortable: true, value: (l) => l.toOn, cell: (l) => <span className={l.expiring ? 'font-medium text-warning' : ''}>{l.toOn ? formatDate(l.toOn) : '—'}</span> },
    { id: 'late', header: 'Nợ tiền thuê', kind: 'money', cell: (l) => (Number(l.late) > 0 ? <span className="text-danger">{formatMoney(l.late)}</span> : '—') },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (l) => <Badge tone={LEASE_TONE[l.status]}>{l.optionLabel && l.status === 'ACTIVE' ? `${l.statusLabel} · ${l.optionLabel}` : l.statusLabel}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (l) => <RowAction label="Mở hợp đồng" icon={<FileSearch />} onClick={() => router.push(`/cho-thue/${l.id}`)} /> },
  ];
  return (
    <DataTable columns={cols} rows={list.rows} rowKey={(l) => l.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
      search={{ ...list.search, placeholder: 'Tìm số hợp đồng, người thuê, mã căn…' }}
      filters={[{ id: 'status', label: 'Trạng thái', options: STATUS, ...list.filter('status') }, { id: 'flag', label: 'Cần xử lý', options: FLAGS, ...list.filter('flag') }]}
      actions={list.data?.can.create && (
        <div className="flex gap-2">
          <Button size="sm" disabled={busy} onClick={importOld}><Download />Nạp hợp đồng thuê cũ</Button>
          <Button size="sm" variant="primary" onClick={() => router.push('/cho-thue/moi')}><Plus />Lập hợp đồng thuê</Button>
        </div>
      )}
      onRowClick={(l) => router.push(`/cho-thue/${l.id}`)} emptyText="Chưa có hợp đồng thuê. Nạp hợp đồng cũ từ các căn đang cho thuê, hoặc lập hợp đồng mới." />
  );
}

function Prospects({ project, openId }: { project: string; openId: string | null }) {
  const router = useRouter();
  const list = useList<Prospect, { items: Prospect[]; total: number; canEdit: boolean }>('/api/sale/lease-prospects', { id: 'createdAt', dir: 'desc' }, { project });
  const [open, setOpen] = useState<Prospect | 'new' | null>(null);
  const [sheet, setSheet] = useState<Prospect | null>(null);
  const [lost, setLost] = useState<Prospect | null>(null);
  const edit = !!list.data?.canEdit;
  const opened = openId ? list.rows?.find((p) => p.id === openId) : undefined;
  const contacted = async (p: Prospect) => {
    try { await api(`/api/sale/lease-prospects/${p.id}/contacted`, { method: 'POST' }); toast.success('Đã ghi đã liên hệ'); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Prospect>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (p) => p.code },
    { id: 'name', header: 'Khách thuê', cell: (p) => <div><div>{p.name}</div><div className="text-xs text-muted">{p.phone} · {p.kindLabel}</div></div> },
    { id: 'need', header: 'Nhu cầu', value: (p) => p.need },
    { id: 'contactBy', header: 'Hạn liên hệ', sortable: true, cell: (p) => (p.status === 'NEW' ? <span className={p.late ? 'font-medium text-danger' : ''}>{formatDateTime(p.contactBy)}</span> : '—') },
    { id: 'assignee', header: 'Phụ trách', value: (p) => p.assignee },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (p) => <Badge tone={PROSPECT_TONE[p.status]}>{p.statusLabel}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (p) => (edit ? (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {p.status === 'NEW' && <RowAction label="Đã liên hệ" icon={<PhoneCall />} onClick={() => contacted(p)} />}
        {['NEW', 'CONTACTED', 'CHECKED'].includes(p.status) && <RowAction label="Phiếu khách thuê" icon={<ClipboardCheck />} onClick={() => setSheet(p)} />}
        {p.status === 'CHECKED' && <RowAction label="Lập hợp đồng thuê" icon={<FileSignature />} onClick={() => router.push(`/cho-thue/moi?prospect=${p.id}`)} />}
        {['NEW', 'CONTACTED', 'CHECKED'].includes(p.status) && <RowAction label="Không thuê" icon={<UserX />} onClick={() => setLost(p)} />}
      </span>
    ) : null) },
  ];
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(p) => p.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm tên, số điện thoại…' }}
        filters={[{ id: 'status', label: 'Trạng thái', options: Object.entries(PROSPECT_TONE).map(([value]) => ({ value, label: { NEW: 'Chờ liên hệ', CONTACTED: 'Đã liên hệ', CHECKED: 'Đã kiểm tra', LEASED: 'Đã thuê', LOST: 'Không thuê' }[value]! })), ...list.filter('status') }, { id: 'late', label: 'Liên hệ', options: [{ value: 'true', label: 'Quá hạn liên hệ' }], ...list.filter('late') }]}
        actions={edit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Ghi khách thuê</Button>}
        onRowClick={edit ? setOpen : undefined} emptyText="Chưa có khách thuê" />
      <Sheet open={!!open || !!opened} onOpenChange={(v) => { if (!v) { setOpen(null); if (openId) router.push('/cho-thue?tab=prospects'); } }}>
        {(open || opened) && <ProspectForm project={project} row={open === 'new' ? null : (open ?? opened)!} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
      <Dialog open={!!sheet} onOpenChange={(v) => !v && setSheet(null)}>{sheet && <TenantSheet p={sheet} onDone={() => { setSheet(null); list.reload(); }} />}</Dialog>
      <Dialog open={!!lost} onOpenChange={(v) => !v && setLost(null)}>{lost && <LostForm p={lost} onDone={() => { setLost(null); list.reload(); }} />}</Dialog>
    </>
  );
}

function ProspectForm({ project, row, onDone }: { project: string; row: Prospect | null; onDone: () => void }) {
  const [f, setF] = useState({ name: row?.name ?? '', phone: row?.phone ?? '', kind: row?.kind ?? 'PERSON', need: row?.need ?? '', source: row?.source ?? 'ADS' });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = () => (row ? api(`/api/sale/lease-prospects/${row.id}`, { method: 'PATCH', body: { projectCode: project, ...f } }) : api('/api/sale/lease-prospects', { method: 'POST', body: { projectCode: project, ...f } }));
  return (
    <RecordSheet title={row ? `${row.code} · ${row.name}` : 'Ghi khách thuê'} description={row ? row.statusLabel : 'Người quản lý cho thuê được báo và liên hệ trong hạn'} onSave={save} saved="Đã lưu khách thuê" canSave={f.name.trim().length >= 2 && f.phone.trim().length >= 8}
      onDelete={row && row.status === 'NEW' ? () => api(`/api/sale/lease-prospects/${row.id}`, { method: 'DELETE' }) : undefined} onDone={onDone}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Họ tên hoặc tên tổ chức" htmlFor="pn"><Input id="pn" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Số điện thoại" htmlFor="pp"><Input id="pp" inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <Field label="Loại khách" htmlFor="pk"><Select id="pk" value={f.kind} options={KINDS} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Nguồn" htmlFor="ps"><Select id="ps" value={f.source} options={SOURCES} onChange={(v) => set({ source: v })} /></Field>
      </div>
      <Field label="Nhu cầu (loại căn, số căn, thời gian thuê)" htmlFor="pd"><Textarea id="pd" rows={3} value={f.need} onChange={(e) => set({ need: e.target.value })} /></Field>
      {row?.status === 'CHECKED' && <p className="text-sm text-muted">Phiếu khách thuê: {row.idNo} · {row.purpose} · {row.occupants ?? '—'} người · {row.payNote}</p>}
    </RecordSheet>
  );
}

function TenantSheet({ p, onDone }: { p: Prospect; onDone: () => void }) {
  const [f, setF] = useState({ idNo: p.idNo, purpose: p.purpose, occupants: p.occupants, payNote: p.payNote });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/lease-prospects/${p.id}/sheet`, { method: 'POST', body: f }); toast.success('Đã lưu phiếu khách thuê'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Phiếu khách thuê · ${p.name}`} footer={<Button variant="primary" disabled={busy || f.idNo.trim().length < 4 || f.purpose.trim().length < 2 || f.payNote.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label={p.kind === 'COMPANY' ? 'Mã số doanh nghiệp' : 'Số CCCD'} htmlFor="ti"><Input id="ti" value={f.idNo} onChange={(e) => setF({ ...f, idNo: e.target.value })} /></Field>
        <Field label="Mục đích thuê" htmlFor="tp"><Input id="tp" value={f.purpose} placeholder="Ở gia đình, văn phòng, lưu trú nhân viên…" onChange={(e) => setF({ ...f, purpose: e.target.value })} /></Field>
        <Field label="Số người sử dụng" htmlFor="to"><QuantityInput id="to" value={f.occupants === null ? '' : String(f.occupants)} onChange={(v) => setF({ ...f, occupants: v ? Math.round(Number(v)) : null })} /></Field>
        <Field label="Khả năng thanh toán" htmlFor="tn"><Textarea id="tn" rows={2} value={f.payNote} onChange={(e) => setF({ ...f, payNote: e.target.value })} /></Field>
      </div>
    </DialogContent>
  );
}

function LostForm({ p, onDone }: { p: Prospect; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/lease-prospects/${p.id}/lost`, { method: 'POST', body: { reason } }); toast.success('Đã ghi không thuê'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`${p.name} không thuê`} footer={<Button variant="primary" disabled={busy || reason.trim().length < 2} onClick={save}>Lưu</Button>}>
      <Field label="Lý do" htmlFor="lr"><Textarea id="lr" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </DialogContent>
  );
}

function Prices({ project }: { project: string }) {
  const list = useList<Price, { items: Price[]; total: number; kinds: string[]; canEdit: boolean }>('/api/sale/lease-prices', { id: 'createdAt', dir: 'desc' }, { project });
  const [open, setOpen] = useState<Price | 'new' | null>(null);
  const edit = !!list.data?.canEdit;
  const submit = async (p: Price) => {
    try { await api(`/api/sale/lease-prices/${p.id}/submit`, { method: 'POST' }); toast.success('Đã trình duyệt bảng giá thuê'); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const tone: Record<string, Tone> = { DRAFT: 'neutral', IN_APPROVAL: 'warning', ACTIVE: 'success', RETIRED: 'neutral', REJECTED: 'danger' };
  const cols: Column<Price>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (p) => p.code },
    { id: 'quarter', header: 'Quý', sortable: true, value: (p) => p.quarter.replace('-Q', ' · Quý ') },
    { id: 'lines', header: 'Giá thuê', value: (p) => p.lines.map((l) => `${l.kind}: ${formatMoney(l.rent)}`).join('; ') },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (p) => <Badge tone={tone[p.status]}>{p.statusLabel}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (p) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        {edit && ['DRAFT', 'REJECTED'].includes(p.status) && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => submit(p)} />}
        <RowAction label={edit && ['DRAFT', 'REJECTED'].includes(p.status) ? 'Sửa' : 'Xem'} icon={edit ? <Pencil /> : <FileSearch />} onClick={() => setOpen(p)} />
      </span>
    ) },
  ];
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(p) => p.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        actions={edit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Lập bảng giá thuê</Button>}
        onRowClick={setOpen} emptyText="Chưa có bảng giá thuê. Lập bảng giá đầu quý, Kế toán Ban kiểm tra, Giám đốc Ban duyệt." />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <PriceForm project={project} row={open === 'new' ? null : open} kinds={list.data?.kinds ?? []} readOnly={!edit || (open !== 'new' && !['DRAFT', 'REJECTED'].includes(open.status))} onDone={() => { setOpen(null); list.reload(); }} />}
      </Sheet>
    </>
  );
}

const quarterNow = () => { const d = today(); return `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`; };

function PriceForm({ project, row, kinds, readOnly, onDone }: { project: string; row: Price | null; kinds: string[]; readOnly: boolean; onDone: () => void }) {
  const [quarter, setQuarter] = useState(row?.quarter ?? quarterNow());
  const [note, setNote] = useState(row?.note ?? '');
  const [lines, setLines] = useState<PriceLine[]>(row?.lines ?? kinds.map((kind) => ({ kind, rent: 0, depositMonths: 2, comps: [0, 0, 0] })));
  const year = Number(today().slice(0, 4));
  const quarters = [year, year + 1].flatMap((y) => [1, 2, 3, 4].map((q) => ({ value: `${y}-Q${q}`, label: `Quý ${q} năm ${y}` })));
  const setLine = (i: number, patch: Partial<PriceLine>) => setLines((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const ok = lines.length > 0 && lines.every((l) => l.rent > 0 && l.comps.filter((c) => c > 0).length >= 3);
  const body = { projectCode: project, quarter, note, lines: lines.map((l) => ({ ...l, comps: l.comps.filter((c) => c > 0) })) };
  const save = () => (row ? api(`/api/sale/lease-prices/${row.id}`, { method: 'PATCH', body }) : api('/api/sale/lease-prices', { method: 'POST', body }));
  return (
    <RecordSheet title={row ? `Bảng giá thuê ${row.code}` : 'Lập bảng giá thuê'} description="Tối thiểu 3 mức giá thị trường cho mỗi loại sản phẩm" size="lg" readOnly={readOnly} canSave={ok} onSave={save} saved="Đã lưu bảng giá thuê"
      onDelete={row && !readOnly ? () => api(`/api/sale/lease-prices/${row.id}`, { method: 'DELETE' }) : undefined} onDone={onDone}>
      <Field label="Quý áp dụng" htmlFor="q"><Select id="q" value={quarter} options={quarters} onChange={setQuarter} /></Field>
      {lines.map((l, i) => (
        <div key={l.kind} className="rounded-lg border border-border p-3">
          <h3 className="mb-2 text-base font-semibold text-navy">{l.kind}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Giá thuê mỗi tháng (đồng)" htmlFor={`r${i}`}><MoneyInput id={`r${i}`} disabled={readOnly} value={l.rent || null} onChange={(v) => setLine(i, { rent: v ?? 0 })} /></Field>
            <Field label="Tiền cọc (số tháng)" htmlFor={`d${i}`}><QuantityInput id={`d${i}`} disabled={readOnly} value={String(l.depositMonths)} onChange={(v) => setLine(i, { depositMonths: Number(v) || 0 })} /></Field>
            {[0, 1, 2].map((c) => (
              <Field key={c} label={`Giá thị trường ${c + 1} (đồng)`} htmlFor={`c${i}${c}`}><MoneyInput id={`c${i}${c}`} disabled={readOnly} value={l.comps[c] || null} onChange={(v) => setLine(i, { comps: l.comps.map((x, j) => (j === c ? v ?? 0 : x)) })} /></Field>
            ))}
          </div>
        </div>
      ))}
      {!lines.length && <p className="text-sm text-muted">Dự án chưa có sản phẩm.</p>}
      <Field label="Ghi chú khảo sát" htmlFor="n"><Textarea id="n" rows={2} disabled={readOnly} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {row?.approvalRequestId && <Link className="text-sm text-link underline" href={`/phe-duyet/${row.approvalRequestId}`}>Xem hồ sơ duyệt</Link>}
    </RecordSheet>
  );
}

function Offers({ project, openId }: { project: string; openId: string | null }) {
  const router = useRouter();
  const list = useList<Offer>('/api/sale/lease-offers', { id: 'createdAt', dir: 'desc' }, { project });
  const cols: Column<Offer>[] = [
    { id: 'code', header: 'Mã hồ sơ', kind: 'code', sortable: true, value: (o) => o.code },
    { id: 'unit', header: 'Căn', kind: 'code', value: (o) => o.unit },
    { id: 'tenant', header: 'Người thuê', value: (o) => o.tenant },
    { id: 'replyBy', header: 'Hạn trả lời', kind: 'date', cell: (o) => (o.replyBy ? <span className={o.replyLate ? 'font-medium text-danger' : ''}>{formatDate(o.replyBy)}</span> : '—') },
    { id: 'step', header: 'Bước', value: (o) => [o.replyLabel, o.planLabel].filter(Boolean).join(' · ') || o.step },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (o) => <Badge tone={o.status === 'OPEN' ? 'info' : o.status === 'DONE' ? 'success' : 'neutral'}>{o.status === 'OPEN' ? o.step : o.status === 'DONE' ? 'Đã chuyển giao' : 'Đã hủy'}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (o) => <RowAction label="Mở hồ sơ" icon={<FileSearch />} onClick={() => router.push(`/cho-thue?tab=offers&id=${o.id}`)} /> },
  ];
  return (
    <>
      <DataTable columns={cols} rows={list.rows} rowKey={(o) => o.id} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm mã hồ sơ…' }} filters={[{ id: 'status', label: 'Trạng thái', options: [{ value: 'OPEN', label: 'Đang xử lý' }, { value: 'DONE', label: 'Đã chuyển giao' }, { value: 'CANCELLED', label: 'Đã hủy' }], ...list.filter('status') }]}
        onRowClick={(o) => router.push(`/cho-thue?tab=offers&id=${o.id}`)} emptyText="Chưa có hồ sơ. Lập từ dòng căn trong hợp đồng thuê: «Bán căn này»." />
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/cho-thue?tab=offers')}>{openId && <OfferSheet id={openId} onChanged={list.reload} />}</Sheet>
    </>
  );
}

interface OfferDetail {
  id: string; code: string; step: string; status: string; review: string; reviewAt: string | null; price: string | null; perk: string; sentOn: string | null; replyBy: string | null; reply: string | null; replyLabel: string | null; replyOn: string | null;
  viewings: { at: string; noticedOn: string; note: string }[]; plan: string | null; planLabel: string | null; planNote: string; tenantAgreed: boolean; planAt: string | null; reconcile: { transferOn: string; deposit: string; toBuyer: number; refund: number; offset: number; rentDue: number; note?: string } | null;
  unit: { code: string; kind: string; group: string | null; leasedTo: string }; lease: { id: string; code: string; tenantName: string; tenantPhone: string; legacy: boolean; saleClause: boolean };
  facts: { toOn: string | null; monthsLeft: number | null; rent: string; deposit: string; owed: string; saleClause: boolean };
  can: { review: boolean; offer: boolean; reply: boolean; viewing: boolean; plan: boolean; reconcile: boolean; cancel: boolean };
}
type OfferForm = 'review' | 'offer' | 'reply' | 'viewing' | 'plan' | 'reconcile';

function OfferSheet({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { data: o, reload } = useData<OfferDetail>(`/api/sale/lease-offers/${id}`);
  const [form, setForm] = useState<OfferForm | null>(null);
  if (!o) return <SheetContent title="Bán căn đang thuê"><Skeleton className="h-64" /></SheetContent>;
  const done = () => { setForm(null); reload(); onChanged(); };
  const row = (label: string, value: React.ReactNode) => <div className="flex justify-between gap-3 border-b border-border py-1.5 text-sm last:border-0"><span className="text-muted">{label}</span><span className="text-right">{value}</span></div>;
  const cancel = async () => {
    try { await api(`/api/sale/lease-offers/${id}`, { method: 'DELETE' }); toast.success('Đã hủy hồ sơ'); done(); } catch (e) { toast.error((e as Error).message); }
  };
  return (
    <SheetContent title={`Bán căn đang thuê ${o.code}`} description={o.step} size="lg"
      footer={
        <div className="flex flex-wrap gap-2">
          {o.can.review && <Button onClick={() => setForm('review')}>Phiếu rà soát</Button>}
          {o.can.offer && <Button variant="primary" onClick={() => setForm('offer')}>Thư chào bán</Button>}
          {o.sentOn && <Button onClick={() => printText(`/api/sale/lease-offers/${o.id}/letter`).catch((e: Error) => toast.error(e.message))}><Printer />In thư chào bán</Button>}
          {o.can.reply && <Button variant="primary" onClick={() => setForm('reply')}>Ghi trả lời</Button>}
          {o.can.viewing && <Button onClick={() => setForm('viewing')}>Hẹn lịch xem</Button>}
          {o.can.plan && <Button onClick={() => setForm('plan')}>Xác nhận phương án</Button>}
          {o.can.reconcile && <Button variant="primary" onClick={() => setForm('reconcile')}>Đối chiếu tiền cọc, tiền thuê</Button>}
          {o.can.cancel && <Button variant="ghost" onClick={cancel}>Hủy hồ sơ</Button>}
        </div>
      }>
      <div className="flex flex-col gap-4">
        <div>
          {row('Căn', `${o.unit.code} · ${o.unit.kind}${o.unit.group ? ` · nhóm ${o.unit.group}` : ''}`)}
          {row('Hợp đồng thuê', <Link className="text-link underline" href={`/cho-thue/${o.lease.id}`}>{o.lease.code} · {o.lease.tenantName}</Link>)}
          {row('Giá thuê, tiền cọc', `${formatMoney(o.facts.rent)}/tháng · cọc ${formatMoney(o.facts.deposit)}`)}
          {row('Hết hạn', o.facts.toOn ? `${formatDate(o.facts.toOn)} · còn ${o.facts.monthsLeft} tháng` : 'Chưa rõ')}
          {row('Điều khoản bán', o.facts.saleClause ? 'Có' : <Badge tone="warning">Không có, chỉ bán theo phương án kế thừa</Badge>)}
          {Number(o.facts.owed) > 0 && row('Người thuê đang nợ', <span className="text-danger">{formatMoney(o.facts.owed)}</span>)}
        </div>
        {o.reviewAt && <div><h3 className="mb-1 text-base font-semibold text-navy">Phiếu rà soát</h3><p className="whitespace-pre-wrap text-sm">{o.review}</p></div>}
        {o.sentOn && (
          <div>
            <h3 className="mb-1 text-base font-semibold text-navy">Chào bán cho người thuê</h3>
            {row('Giá chào', formatMoney(o.price))}
            {o.perk && row('Ưu đãi', o.perk)}
            {row('Gửi ngày · hạn trả lời', `${formatDate(o.sentOn)} · ${formatDate(o.replyBy)}`)}
            {o.reply && row('Trả lời', `${o.replyLabel} · ${formatDate(o.replyOn)}`)}
          </div>
        )}
        {o.viewings.length > 0 && <div><h3 className="mb-1 text-base font-semibold text-navy">Lịch xem</h3>{o.viewings.map((v, i) => <div key={i}>{row(formatDate(v.at), `báo ngày ${formatDate(v.noticedOn)}${v.note ? ` · ${v.note}` : ''}`)}</div>)}</div>}
        {o.planAt && <div><h3 className="mb-1 text-base font-semibold text-navy">Phương án của Pháp chế</h3>{row('Phương án', o.planLabel)}{o.tenantAgreed && row('Người thuê đồng ý thanh lý', 'Có văn bản')}<p className="text-sm">{o.planNote}</p></div>}
        {o.reconcile && <div><h3 className="mb-1 text-base font-semibold text-navy">Đối chiếu ngày {formatDate(o.reconcile.transferOn)}</h3>{row('Tiền thuê còn phải thu', formatMoney(o.reconcile.rentDue))}{row('Cọc chuyển chủ mới', formatMoney(o.reconcile.toBuyer))}{row('Cọc hoàn người thuê', formatMoney(o.reconcile.refund))}{row('Cọc đối trừ', formatMoney(o.reconcile.offset))}</div>}
      </div>
      <Dialog open={!!form} onOpenChange={(v) => !v && setForm(null)}>{form && <OfferStep o={o} form={form} onDone={done} />}</Dialog>
    </SheetContent>
  );
}

function OfferStep({ o, form, onDone }: { o: OfferDetail; form: OfferForm; onDone: () => void }) {
  const [f, setF] = useState<Record<string, unknown>>({ note: '', price: null, perk: '', sentOn: today(), replyBy: '', reply: '', replyOn: today(), at: '', noticedOn: today(), plan: '', tenantAgreed: false, transferOn: today(), rentDue: 0, toBuyer: 0, refund: 0, offset: 0 });
  const [busy, setBusy] = useState(false);
  const set = (patch: Record<string, unknown>) => setF((x) => ({ ...x, ...patch }));
  const s = (k: string) => String(f[k] ?? '');
  const n = (k: string) => (f[k] as number | null) ?? null;
  const send: Record<OfferForm, [string, Record<string, unknown>, boolean]> = {
    review: ['Phiếu rà soát hợp đồng thuê', { note: f.note }, true],
    offer: ['Thư chào bán cho người thuê', { price: f.price, perk: f.perk, sentOn: f.sentOn, replyBy: f.replyBy }, !!f.price && !!f.replyBy],
    reply: ['Trả lời của người thuê', { reply: f.reply, replyOn: f.replyOn }, !!f.reply],
    viewing: ['Hẹn lịch xem', { at: f.at, noticedOn: f.noticedOn, note: f.note }, !!f.at],
    plan: ['Phương án xử lý hợp đồng thuê', { plan: f.plan, tenantAgreed: f.tenantAgreed, note: f.note }, !!f.plan && s('note').trim().length >= 5],
    reconcile: ['Đối chiếu tiền cọc và tiền thuê', { transferOn: f.transferOn, rentDue: f.rentDue, toBuyer: f.toBuyer, refund: f.refund, offset: f.offset, note: f.note }, !!f.transferOn],
  };
  const [title, payload, ok] = send[form];
  const path = form === 'viewing' ? 'viewings' : form;
  const save = async () => {
    setBusy(true);
    try { await api(`/api/sale/lease-offers/${o.id}/${path}`, { method: 'POST', body: payload }); toast.success('Đã lưu'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const replies = [{ value: 'ACCEPT', label: 'Người thuê mua' }, { value: 'DECLINE', label: 'Người thuê không mua' }, ...(o.replyBy && o.replyBy < today() ? [{ value: 'NONE', label: 'Hết hạn không trả lời' }] : [])];
  return (
    <DialogContent title={title} footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {form === 'offer' && <>
          <Field label="Giá chào bán (đồng)" htmlFor="op"><MoneyInput id="op" value={n('price')} onChange={(v) => set({ price: v })} /></Field>
          <Field label="Ưu đãi dành riêng" htmlFor="ok"><Input id="ok" value={s('perk')} onChange={(e) => set({ perk: e.target.value })} /></Field>
          <Field label="Ngày gửi thư" htmlFor="os"><DatePicker id="os" value={s('sentOn')} onChange={(v) => set({ sentOn: v })} /></Field>
          <Field label="Hạn trả lời (Pháp chế xác định)" htmlFor="or"><DatePicker id="or" value={s('replyBy')} onChange={(v) => set({ replyBy: v })} /></Field>
        </>}
        {form === 'reply' && <>
          <Field label="Kết quả" htmlFor="rr"><Select id="rr" value={s('reply')} options={replies} onChange={(v) => set({ reply: v })} /></Field>
          <Field label="Ngày" htmlFor="ro"><DatePicker id="ro" value={s('replyOn')} onChange={(v) => set({ replyOn: v })} /></Field>
          <p className="text-sm text-muted">Người thuê không mua hoặc không trả lời: căn chuyển nhóm B và mở bán kèm hợp đồng thuê.</p>
        </>}
        {form === 'viewing' && <>
          <Field label="Ngày xem" htmlFor="va"><DatePicker id="va" value={s('at')} onChange={(v) => set({ at: v })} /></Field>
          <Field label="Ngày báo người thuê" htmlFor="vn"><DatePicker id="vn" value={s('noticedOn')} onChange={(v) => set({ noticedOn: v })} /></Field>
        </>}
        {form === 'plan' && <>
          <Field label="Phương án" htmlFor="pl"><Select id="pl" value={s('plan')} options={[{ value: 'INHERIT', label: 'Người mua kế thừa hợp đồng thuê' }, { value: 'LIQUIDATE', label: 'Thanh lý hợp đồng thuê trước khi bán' }]} onChange={(v) => set({ plan: v })} /></Field>
          {!o.lease.saleClause && f.plan === 'LIQUIDATE' && <Checkbox checked={!!f.tenantAgreed} onChange={(v) => set({ tenantAgreed: v })}>Người thuê đã đồng ý thanh lý bằng văn bản</Checkbox>}
        </>}
        {form === 'reconcile' && <>
          <Field label="Ngày chuyển giao" htmlFor="ct"><DatePicker id="ct" value={s('transferOn')} onChange={(v) => set({ transferOn: v })} /></Field>
          <p className="text-sm text-muted">Tiền cọc của căn: {formatMoney(o.facts.deposit)}</p>
          <Field label="Tiền thuê còn phải thu đến ngày chuyển giao" htmlFor="cr"><MoneyInput id="cr" value={n('rentDue')} onChange={(v) => set({ rentDue: v ?? 0 })} /></Field>
          <Field label="Cọc chuyển cho chủ mới" htmlFor="cb"><MoneyInput id="cb" value={n('toBuyer')} onChange={(v) => set({ toBuyer: v ?? 0 })} /></Field>
          <Field label="Cọc hoàn người thuê" htmlFor="cf"><MoneyInput id="cf" value={n('refund')} onChange={(v) => set({ refund: v ?? 0 })} /></Field>
          <Field label="Cọc đối trừ" htmlFor="co"><MoneyInput id="co" value={n('offset')} onChange={(v) => set({ offset: v ?? 0 })} /></Field>
        </>}
        {['review', 'viewing', 'plan', 'reconcile'].includes(form) && <Field label={form === 'review' ? 'Ý kiến về quyền của người thuê, thời hạn báo trước' : form === 'plan' ? 'Căn cứ và nội dung phương án' : 'Ghi chú'} htmlFor="nt"><Textarea id="nt" rows={3} value={s('note')} onChange={(e) => set({ note: e.target.value })} /></Field>}
      </div>
    </DialogContent>
  );
}
