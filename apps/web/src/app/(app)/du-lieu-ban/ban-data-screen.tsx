'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, formatDate, formatDateTime, Input, PageHeader, RecordSheet, RowAction, RowActions, SearchSelect, Select, Sheet, Skeleton, Tabs, Textarea, toast, useData, type Column, type Option, type Tone } from '@home/ui';
import { Download, ExternalLink, FileOutput, Lock, LockOpen, Pencil, Plus, Trash2, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useSaleProject } from '@/lib/sales';
import { ProjectName } from '@/components/project-name';

interface Check { id: string; kind: string; label: string; ref: string; detail: string; owner: string; link: string }
interface Loan { id: string; code: string; projectCode: string; unitId: string | null; unitCode: string; document: string; borrowerId: string; borrower: string; purpose: string; outside: boolean; lentOn: string; dueOn: string; returnedOn: string | null; note: string; late: boolean }
interface Locks { locks: { month: string; lockedAt: string; lockedBy: string }[]; unlocks: { id: string; month: string; reason: string; status: string; until: string | null; requestedBy: string; open: boolean; createdAt: string }[]; canLock: boolean }
interface Export { id: string; code: string; projectCode: string | null; reason: string; status: string; requestedBy: string; mine: boolean; ready: boolean; createdAt: string; downloadedAt: string | null }

type Tab = 'checks' | 'loans' | 'locks' | 'exports';
const fail = (e: unknown) => toast.error((e as Error).message);
const monthLabel = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;
const loadPeople = (q: string) => api<Option[]>(`/api/meetings/people?q=${encodeURIComponent(q)}`);
const REQ: Record<string, { label: string; tone: Tone }> = { IN_APPROVAL: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đã duyệt', tone: 'success' }, REJECTED: { label: 'Không duyệt', tone: 'danger' }, USED: { label: 'Đã tải', tone: 'neutral' } };

/** QT-20 for the Ban: Friday's data checks, original papers lent, closed months, customer exports. */
export function BanDataScreen() {
  const params = useSearchParams();
  const [tab, setTab] = useState<Tab>((params.get('tab') as Tab) ?? 'checks');
  return (
    <>
      <PageHeader title="Hồ sơ & lưu trữ theo căn" description="Kiểm tra dữ liệu thứ Sáu, sổ mượn trả hồ sơ gốc, khóa kỳ, xuất dữ liệu khách hàng" />
      <Tabs className="mb-4" tabs={[{ value: 'checks', label: 'Kiểm tra dữ liệu' }, { value: 'loans', label: 'Mượn trả hồ sơ gốc' }, { value: 'locks', label: 'Khóa kỳ' }, { value: 'exports', label: 'Xuất dữ liệu khách hàng' }]} value={tab} onChange={setTab} />
      {tab === 'checks' && <Checks />}
      {tab === 'loans' && <Loans />}
      {tab === 'locks' && <Locks />}
      {tab === 'exports' && <Exports />}
    </>
  );
}

function Checks() {
  const { data } = useData<{ items: Check[]; counts: Record<string, number>; labels: Record<string, string>; fixDays: number }>('/api/sale/ban-data/checks');
  const [kinds, setKinds] = useState<string[]>([]);
  const rows = useMemo(() => (data?.items ?? []).filter((r) => !kinds.length || kinds.includes(r.kind)), [data, kinds]);
  if (!data) return <Skeleton className="h-64" />;
  const cols: Column<Check>[] = [
    { id: 'kind', header: 'Loại lỗi', value: (r) => r.label },
    { id: 'ref', header: 'Hồ sơ', value: (r) => r.ref, cell: (r) => <Link className="text-link hover:underline" href={r.link}>{r.ref}</Link> },
    { id: 'detail', header: 'Chi tiết', value: (r) => r.detail },
    { id: 'owner', header: 'Người sửa', filter: true, value: (r) => r.owner },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <Link className="inline-flex items-center gap-1 text-sm text-link" href={r.link}><ExternalLink className="size-4" />Mở để sửa</Link> },
  ];
  return (
    <DataTable columns={cols} rows={rows} rowKey={(r) => r.id} paging="local"
      filters={[{ id: 'kind', label: 'Loại lỗi', options: Object.entries(data.labels).map(([value, label]) => ({ value, label: `${label} (${data.counts[value] ?? 0})` })), value: kinds, onChange: setKinds }]}
      emptyText={`Không có lỗi dữ liệu; lỗi phát hiện được sửa trong ${data.fixDays} ngày`} />
  );
}

function Loans() {
  const { project, projects } = useSaleProject();
  const ban = (projects ?? []).filter((p) => p.owner === 'BAN');
  const { data, reload } = useData<{ items: Loan[]; canEdit: boolean; loanDays: number }>('/api/sale/ban-data/loans');
  const [open, setOpen] = useState<Loan | 'new' | null>(null);
  const [back, setBack] = useState<Loan | null>(null);
  if (!data) return <Skeleton className="h-64" />;
  const remove = async (l: Loan) => { try { await api(`/api/sale/ban-data/loans/${l.id}`, { method: 'DELETE' }); toast.success('Đã xoá'); reload(); } catch (e) { fail(e); } };
  const cols: Column<Loan>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (l) => l.code },
    { id: 'doc', header: 'Hồ sơ gốc', cell: (l) => <div><div className="font-medium text-navy">{l.document}</div><div className="text-xs text-muted">{l.projectCode}{l.unitCode ? ` · ${l.unitCode}` : ''}{l.outside ? ' · mang ra ngoài' : ''}</div></div> },
    { id: 'who', header: 'Người mượn', filter: true, value: (l) => l.borrower },
    { id: 'purpose', header: 'Mục đích', value: (l) => l.purpose },
    { id: 'lent', header: 'Ngày mượn', kind: 'date', value: (l) => l.lentOn },
    { id: 'due', header: 'Hạn trả', kind: 'date', value: (l) => l.dueOn },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (l) => (l.returnedOn ? <Badge tone="success">Đã trả {formatDate(l.returnedOn)}</Badge> : l.late ? <Badge tone="danger">Quá hạn</Badge> : <Badge tone="warning">Đang mượn</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (l) => data.canEdit && !l.returnedOn ? (
      <RowActions>
        <RowAction label="Ghi đã trả" icon={<Undo2 />} onClick={() => setBack(l)} />
        <RowAction label="Sửa" icon={<Pencil />} onClick={() => setOpen(l)} />
        <RowAction label="Xoá" icon={<Trash2 />} onClick={() => remove(l)} />
      </RowActions>
    ) : null },
  ];
  return (
    <>
      <DataTable columns={cols} rows={data.items} rowKey={(l) => l.id} paging="local" onRowClick={data.canEdit ? (l) => !l.returnedOn && setOpen(l) : undefined}
        actions={data.canEdit && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Ghi mượn hồ sơ</Button>} emptyText="Chưa có lượt mượn hồ sơ gốc" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <LoanForm row={open === 'new' ? null : open} projects={ban} initial={ban.some((p) => p.value === project) ? project : ban[0]?.value ?? ''} loanDays={data.loanDays} onDone={() => { setOpen(null); reload(); }} />}</Sheet>
      <Dialog open={!!back} onOpenChange={(v) => !v && setBack(null)}>{back && <ReturnForm loan={back} onDone={() => { setBack(null); reload(); }} />}</Dialog>
    </>
  );
}

function LoanForm({ row, projects, initial, loanDays, onDone }: { row: Loan | null; projects: Option[]; initial: string; loanDays: number; onDone: () => void }) {
  const [project, setProject] = useState(initial);
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const [f, setF] = useState({ document: row?.document ?? '', borrowerId: row?.borrowerId ?? '', borrower: row?.borrower ?? '', purpose: row?.purpose ?? '', outside: row?.outside ?? false, lentOn: row?.lentOn ?? today, dueOn: row?.dueOn ?? '', note: row?.note ?? '' });
  return (
    <RecordSheet title={row ? `Lượt mượn ${row.code}` : 'Ghi mượn hồ sơ gốc'} canSave={f.document.trim().length >= 2 && !!f.borrowerId && f.purpose.trim().length >= 2 && (!!row || !!project)}
      onSave={() => (row
        ? api(`/api/sale/ban-data/loans/${row.id}`, { method: 'PATCH', body: { document: f.document, borrowerId: f.borrowerId, purpose: f.purpose, outside: f.outside, ...(f.dueOn && { dueOn: f.dueOn }), note: f.note } })
        : api('/api/sale/ban-data/loans', { method: 'POST', body: { projectCode: project, document: f.document, borrowerId: f.borrowerId, purpose: f.purpose, outside: f.outside, lentOn: f.lentOn, ...(f.dueOn && { dueOn: f.dueOn }), note: f.note } }))}
      saved="Đã ghi sổ mượn hồ sơ" onDone={onDone}>
      {!row && <Field label="Dự án" htmlFor="pj"><Select id="pj" value={project || undefined} options={projects} onChange={setProject} placeholder="Chọn dự án của Ban" /></Field>}
      <Field label="Hồ sơ gốc" htmlFor="d"><Input id="d" value={f.document} onChange={(e) => setF({ ...f, document: e.target.value })} placeholder="Bản gốc hợp đồng mua bán căn …" /></Field>
      <Field label="Người mượn" htmlFor="b"><SearchSelect id="b" value={f.borrowerId} label={f.borrower} load={loadPeople} onChange={(v, o) => setF({ ...f, borrowerId: v ?? '', borrower: o?.label ?? '' })} placeholder="Tìm người mượn" /></Field>
      <Field label="Mục đích" htmlFor="p"><Textarea id="p" rows={2} value={f.purpose} onChange={(e) => setF({ ...f, purpose: e.target.value })} /></Field>
      <Checkbox checked={f.outside} onChange={(v) => setF({ ...f, outside: v })}>Mang ra khỏi trụ sở (chỉ khi nộp cơ quan nhà nước)</Checkbox>
      <div className="grid gap-4 sm:grid-cols-2">
        {!row && <Field label="Ngày mượn" htmlFor="l"><DatePicker id="l" value={f.lentOn} onChange={(v) => setF({ ...f, lentOn: v })} /></Field>}
        <Field label={`Hạn trả (mặc định sau ${loanDays} ngày)`} htmlFor="u"><DatePicker id="u" value={f.dueOn} onChange={(v) => setF({ ...f, dueOn: v })} clearable /></Field>
      </div>
      <Field label="Ghi chú" htmlFor="n"><Textarea id="n" rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
    </RecordSheet>
  );
}

function ReturnForm({ loan, onDone }: { loan: Loan; onDone: () => void }) {
  const [on, setOn] = useState(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const save = async () => { try { await api(`/api/sale/ban-data/loans/${loan.id}/return`, { method: 'POST', body: { returnedOn: on } }); toast.success('Đã ghi trả hồ sơ'); onDone(); } catch (e) { fail(e); } };
  return (
    <DialogContent title={`Trả ${loan.document}`} footer={<Button variant="primary" onClick={save}>Ghi đã trả</Button>}>
      <Field label="Ngày trả" htmlFor="r"><DatePicker id="r" value={on} onChange={setOn} /></Field>
    </DialogContent>
  );
}

function Locks() {
  const { data, reload } = useData<Locks>('/api/sale/ban-data/locks');
  const [ask, setAsk] = useState<string | null>(null);
  const [lockMonth, setLockMonth] = useState('');
  if (!data) return <Skeleton className="h-64" />;
  const last = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }).filter((m) => !data.locks.some((l) => l.month === m));
  const lock = async () => { try { await api('/api/sale/ban-data/locks', { method: 'POST', body: { month: lockMonth } }); toast.success('Đã chốt số liệu tháng'); setLockMonth(''); reload(); } catch (e) { fail(e); } };
  const cols: Column<Locks['locks'][number]>[] = [
    { id: 'm', header: 'Tháng', value: (l) => monthLabel(l.month) },
    { id: 'at', header: 'Chốt lúc', value: (l) => formatDateTime(l.lockedAt) },
    { id: 'by', header: 'Người chốt', value: (l) => l.lockedBy },
    { id: 'open', header: 'Mở khóa', kind: 'status', cell: (l) => { const u = data.unlocks.find((x) => x.month === l.month && (x.open || x.status === 'IN_APPROVAL')); return u ? <Badge tone={u.open ? 'warning' : 'info'}>{u.open ? `Mở đến ${formatDateTime(u.until!)}` : 'Chờ Giám đốc Ban duyệt'}</Badge> : <Badge tone="neutral">Đang khóa</Badge>; } },
    { id: 'act', header: '', kind: 'actions', cell: (l) => (data.canLock ? <RowAction label="Xin sửa số liệu tháng này" icon={<LockOpen />} onClick={() => setAsk(l.month)} /> : null) },
  ];
  return (
    <>
      {data.canLock && (
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <div className="w-48"><Select value={lockMonth || undefined} options={last.map((m) => ({ value: m, label: `Tháng ${monthLabel(m)}` }))} onChange={setLockMonth} placeholder="Chọn tháng cần chốt" /></div>
          <Button size="sm" variant="primary" disabled={!lockMonth} onClick={lock}><Lock />Chốt số liệu</Button>
        </div>
      )}
      {/* short list: one row per closed month of the Ban's year */}
      <DataTable columns={cols} rows={data.locks} rowKey={(l) => l.month} emptyText="Chưa chốt tháng nào" />
      <Dialog open={!!ask} onOpenChange={(v) => !v && setAsk(null)}>{ask && <UnlockForm month={ask} onDone={() => { setAsk(null); reload(); }} />}</Dialog>
    </>
  );
}

function UnlockForm({ month, onDone }: { month: string; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const save = async () => { try { await api('/api/sale/ban-data/unlocks', { method: 'POST', body: { month, reason } }); toast.success('Đã trình Giám đốc Ban'); onDone(); } catch (e) { fail(e); } };
  return (
    <DialogContent title={`Sửa số liệu tháng ${monthLabel(month)} đã chốt`} footer={<Button variant="primary" disabled={reason.trim().length < 5} onClick={save}>Trình Giám đốc Ban</Button>}>
      <Field label="Lý do, số liệu cần sửa" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus /></Field>
    </DialogContent>
  );
}

function Exports() {
  const { projects } = useSaleProject();
  const { data, reload } = useData<{ items: Export[]; exportDays: number }>('/api/sale/ban-data/exports');
  const [asking, setAsking] = useState(false);
  if (!data) return <Skeleton className="h-64" />;
  const cols: Column<Export>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (x) => x.code },
    { id: 'p', header: 'Phạm vi', cell: (x) => (x.projectCode ? <ProjectName code={x.projectCode} /> : 'Mọi dự án của Ban'), value: (x) => (x.projectCode ? `Dự án ${x.projectCode}` : 'Mọi dự án của Ban') },
    { id: 'r', header: 'Lý do', value: (x) => x.reason },
    { id: 'by', header: 'Người đề nghị', value: (x) => x.requestedBy },
    { id: 'at', header: 'Ngày', kind: 'date', value: (x) => x.createdAt.slice(0, 10) },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (x) => <Badge tone={REQ[x.status]?.tone}>{REQ[x.status]?.label}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (x) => (x.mine && x.ready ? <a className="inline-flex items-center gap-1 text-sm text-link" href={`/api/sale/ban-data/exports/${x.id}/file`} onClick={() => setTimeout(reload, 1500)}><Download className="size-4" />Tải một lần</a> : null) },
  ];
  return (
    <>
      <DataTable columns={cols} rows={data.items} rowKey={(x) => x.id} paging="local" actions={<Button size="sm" variant="primary" onClick={() => setAsking(true)}><FileOutput />Đề nghị xuất dữ liệu</Button>}
        emptyText={`Chưa có đề nghị; tệp đã duyệt tải được một lần trong ${data.exportDays} ngày`} />
      <Dialog open={asking} onOpenChange={setAsking}>{asking && <ExportForm projects={(projects ?? []).filter((p) => p.owner === 'BAN')} onDone={() => { setAsking(false); reload(); }} />}</Dialog>
    </>
  );
}

function ExportForm({ projects, onDone }: { projects: { value: string; label: string }[]; onDone: () => void }) {
  const [project, setProject] = useState('');
  const [reason, setReason] = useState('');
  const save = async () => { try { await api('/api/sale/ban-data/exports', { method: 'POST', body: { projectCode: project || null, reason } }); toast.success('Đã trình Giám đốc Ban'); onDone(); } catch (e) { fail(e); } };
  return (
    <DialogContent title="Đề nghị xuất dữ liệu khách hàng" footer={<Button variant="primary" disabled={reason.trim().length < 5} onClick={save}>Trình duyệt</Button>}>
      <Field label="Dự án" htmlFor="p"><Select id="p" value={project} options={[{ value: '', label: 'Mọi dự án của Ban' }, ...projects]} onChange={setProject} /></Field>
      <Field label="Mục đích sử dụng" htmlFor="r"><Textarea id="r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </DialogContent>
  );
}
