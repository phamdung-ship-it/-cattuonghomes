'use client';

import { Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MoneyInput, PageHeader, RowAction, SearchSelect, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, api, confirm, useData, type Option, type Tone } from '@home/ui';
import { AlarmClock, CheckCircle2, FolderOpen, Gavel, Lock, Pencil, Plus, RotateCcw, Send, ShieldAlert, ShieldCheck, Trash2, Workflow } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PendingFiles, uploadPending } from '@/components/attachments';
import { FileLink } from '@/components/file-link';
import { Line, run, todayVn } from '@/lib/legal-office';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';
import { useEntities } from '@/lib/loans';
import { loadPeople } from '@/lib/people';
import { dong } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';
import { CaseSheet, type ListData as CaseList } from './cases-screen';

interface Row { id: string; code: string; title: string; matterKind: string; kindLabel: string; entityCode: string | null; agency: string; matterStatus: string; statusLabel: string; assessmentStatus: string; assessmentLabel: string; milestone: { on: string; legal: boolean; daysLeft: number } | null; exposure: string | null }
interface ListData { canEdit: boolean; kinds: Record<string, string>; statuses: Record<string, string>; items: Row[] }
type Labels = { events: Record<string, string>; roles: Record<string, string>; relevance: Record<string, string>; kinds: Record<string, string>; statuses: Record<string, string>; partyKinds: Record<string, string> };
type F = { id: string; name: string };
interface Detail {
  id: string; code: string; title: string; matterKind: string; kindLabel: string; matterStatus: string; statusLabel: string; entityCode: string | null; agency: string; receivedOn: string; closedOn: string | null;
  summary: string; handlingPlan: string; exposureAmount: string | null; exposureBasis: string; assessmentStatus: string; assessmentLabel: string; assessmentBy: string | null; full: boolean; labels: Labels;
  decisions: { id: string; decidedOn: string; decision: string; basis: string; decidedBy: string; recordedBy: string }[];
  lawyer?: string; kind?: string; side?: string; counterparty?: string; material?: boolean; createdBy?: string;
  events?: { id: string; kind: string; eventOn: string; description: string; deadlineOn: string | null; legalDeadline: boolean; doneAt: string | null; daysLeft: number | null; files: F[] }[];
  evidence?: { id: string; factSupported: string; pageRef: string; relevance: string; deadlineOn: string | null; verifiedAt: string | null; verifiedBy: string | null; files: F[] }[];
  parties?: { id: string; role: string; name: string; individual: boolean }[];
  cards?: { id: string; code: string; title: string; level: string | null; status: string }[];
  access?: { id: string; user: string; level: string; reason: string; validTo: string | null }[];
  can?: { edit: boolean; submit: boolean; approve: boolean; grant: boolean };
}

const STATUS_TONE: Record<string, Tone> = { OPEN: 'info', IN_PROGRESS: 'warning', PAUSED: 'neutral', CLOSED: 'success' };
const ASSESS_TONE: Record<string, Tone> = { DRAFT: 'neutral', PENDING: 'violet', APPROVED: 'success', RETURNED: 'danger' };
const opts = (m: Record<string, string>): Option[] => Object.entries(m).map(([value, label]) => ({ value, label }));
const left = (n: number) => (n < 0 ? `quá ${-n} ngày` : `còn ${n} ngày`);
const m = { open: (r: Row) => r.matterStatus !== 'CLOSED', soon: (r: Row) => !!r.milestone && r.milestone.daysLeft >= 0 && r.milestone.daysLeft <= 7, late: (r: Row) => !!r.milestone && r.milestone.daysLeft < 0, approved: (r: Row) => r.assessmentStatus === 'APPROVED' };

/** CTG One SCR-P05-06 «Vụ việc»: confidential matters — inspections, complaints, disputes, lawsuits — and their next deadline. */
export function MattersScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<ListData>('/api/legal/matters');
  const { data: caseList } = useData<CaseList>('/api/legal/cases');
  const [filter, setFilter] = useState<'' | 'open' | 'soon' | 'late' | 'approved'>('');
  const [creating, setCreating] = useState(false);
  const find = useQuickFind(data && (filter ? data.items.filter(m[filter]) : data.items));
  if (!data) return <><PageHeader title="Vụ việc" /><Skeleton className="h-96" /></>;
  const openId = params.get('id');
  const flow = params.get('flow') === '1';
  const n = (k: keyof typeof m) => data.items.filter(m[k]).length;
  const pick = (k: keyof typeof m) => () => setFilter(filter === k ? '' : k);
  const go = (r: Row) => router.push(`/tranh-chap?id=${r.id}`);
  const rows = find.rows ?? [];
  const columns = numbered<Row>(rows, [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'title', header: 'Vụ việc', cell: (r) => <div className="font-medium text-navy">{r.title}</div>, value: (r) => r.title },
    { id: 'kind', header: 'Loại', value: (r) => r.kindLabel },
    { id: 'entity', header: 'Pháp nhân', value: (r) => r.entityCode ?? '' },
    { id: 'agency', header: 'Cơ quan', value: (r) => r.agency },
    { id: 'next', header: 'Mốc sắp tới', cell: (r) => (r.milestone ? <span className={r.milestone.daysLeft < 0 ? 'text-danger' : r.milestone.daysLeft <= 7 ? 'text-warning' : ''}>{vnDate(r.milestone.on)} ({left(r.milestone.daysLeft)}){r.milestone.legal ? ' · pháp lý' : ''}</span> : <span className="text-muted">—</span>), value: (r) => r.milestone?.on ?? '' },
    ...(data.canEdit ? [{ id: 'exp', header: 'Ảnh hưởng (có căn cứ)', kind: 'money' as const, value: (r: Row) => (r.exposure ? Number(r.exposure) : null) }] : []),
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={STATUS_TONE[r.matterStatus]}>{r.statusLabel}</Badge>, value: (r) => r.statusLabel },
    { id: 'as', header: 'Nhận định', kind: 'status', cell: (r) => <Badge tone={ASSESS_TONE[r.assessmentStatus]}>{r.assessmentLabel}</Badge>, value: (r) => r.assessmentLabel },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Mở vụ việc" icon={<FolderOpen />} onClick={() => go(r)} /></span> },
  ]);
  return (
    <>
      <PageHeader title="Vụ việc" actions={data.canEdit ? <Button size="sm" variant="primary" onClick={() => setCreating(true)}><Plus />Thêm vụ việc</Button> : undefined} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Đang mở" value={String(n('open'))} icon={Gavel} tone="neutral" onClick={pick('open')} active={filter === 'open'} />
        <StatCard label="Mốc trong 7 ngày" value={String(n('soon'))} icon={AlarmClock} tone="warning" onClick={pick('soon')} active={filter === 'soon'} />
        <StatCard label="Quá mốc chưa ghi kết quả" value={String(n('late'))} icon={ShieldAlert} tone="danger" onClick={pick('late')} active={filter === 'late'} />
        <StatCard label="Nhận định đã duyệt" value={String(n('approved'))} icon={ShieldCheck} tone="success" onClick={pick('approved')} active={filter === 'approved'} />
      </div>
      <p className="mb-3 flex items-center gap-1 text-sm text-muted"><Lock className="size-3.5" />Vụ việc là hồ sơ Mật: ngoài Pháp chế chỉ người được cấp quyền xem chi tiết.</p>
      <DataTable
        columns={columns}
        rows={find.rows} search={find.search} actions={<CsvButton name="vu-viec" columns={columns} rows={rows} />} paging="local" rowKey={(r) => r.id} onRowClick={go} emptyText="Chưa có vụ việc nào. Bấm «Thêm vụ việc» ở góc trên để ghi vụ việc đầu tiên." />
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/tranh-chap')}>
        {openId && (flow && caseList ? <CaseSheet id={openId} meta={caseList} step={null} onChanged={reload} /> : <MatterSheet id={openId} onChanged={reload} />)}
      </Sheet>
      <Dialog open={creating} onOpenChange={setCreating}>{creating && <MatterForm onDone={(id) => { setCreating(false); reload(); if (id) router.push(`/tranh-chap?id=${id}`); }} />}</Dialog>
    </>
  );
}

type Ask = null | 'edit' | 'event' | 'evidence' | 'party' | 'decision' | 'access' | 'return';

/** SCR-P05-07: Pháp chế sees every tab; without a grant only the summary and the decision log show. */
function MatterSheet({ id, onChanged }: { id: string; onChanged: () => void }) {
  const router = useRouter();
  const { data: d, reload } = useData<Detail>(`/api/legal/matters/${id}`);
  const [tab, setTab] = useState('overview');
  const [ask, setAsk] = useState<Ask>(null);
  if (!d) return <SheetContent title="Vụ việc"><Skeleton className="h-64" /></SheetContent>;
  const refresh = () => { setAsk(null); reload(); onChanged(); };
  const post = async (path: string, ok: string) => { if (await run(() => api(`/api/legal/matters/${path}`, { method: 'POST' }), ok)) refresh(); };
  const head = (
    <div className="mb-3 flex flex-wrap gap-2">
      <Badge tone="info">{d.kindLabel}</Badge><Badge tone={STATUS_TONE[d.matterStatus]}>{d.statusLabel}</Badge><Badge tone={ASSESS_TONE[d.assessmentStatus]}>Nhận định: {d.assessmentLabel}</Badge><Badge tone="danger">Mật</Badge>
    </div>
  );
  const decisions = (
    // short list: the decisions of one case
    <DataTable
      columns={[
        { id: 'd', header: 'Ngày', value: (x) => vnDate(x.decidedOn) },
        { id: 'q', header: 'Quyết định', value: (x) => x.decision },
        { id: 'b', header: 'Căn cứ', value: (x) => x.basis },
        { id: 'p', header: 'Người quyết định', value: (x) => x.decidedBy },
        { id: 'r', header: 'Người ghi', value: (x) => x.recordedBy },
      ]}
      rows={d.decisions} rowKey={(x) => x.id} emptyText="Chưa ghi quyết định nào" />
  );
  if (!d.full) {
    return (
      <SheetContent title={`${d.code} — ${d.title}`} size="xl">
        {head}
        <Card className="mb-4"><CardContent>
          <Line label="Pháp nhân">{d.entityCode ?? '—'}</Line><Line label="Cơ quan">{d.agency || '—'}</Line><Line label="Ngày mở">{vnDate(d.receivedOn)}</Line><Line label="Ngày kết thúc">{d.closedOn ? vnDate(d.closedOn) : '—'}</Line>
          <Line label="Tóm tắt">{d.summary || '—'}</Line><Line label="Phương án xử lý">{d.handlingPlan || '—'}</Line>
          <Line label="Ảnh hưởng có thể phát sinh">{d.exposureAmount ? `${dong(d.exposureAmount)} — căn cứ: ${d.exposureBasis}` : '—'}</Line>
          <Line label="Người duyệt nhận định">{d.assessmentBy ?? '—'}</Line>
        </CardContent></Card>
        <Card><CardHeader title="Nhật ký quyết định" />{decisions}</Card>
      </SheetContent>
    );
  }
  const c = d.can!;
  return (
    <SheetContent title={`${d.code} — ${d.title}`} size="xl"
      footer={<div className="flex flex-wrap justify-end gap-2">
        <Button onClick={() => router.push(`/tranh-chap?id=${id}&flow=1`)}><Workflow />Quy trình xử lý, chi phí</Button>
        {c.edit && <Button onClick={() => setAsk('edit')}><Pencil />Sửa / cập nhật</Button>}
        {c.submit && <Button variant="primary" onClick={() => post(`${id}/assessment/submit`, 'Đã gửi duyệt nhận định')}><Send />Gửi duyệt nhận định</Button>}
        {c.approve && <Button onClick={() => setAsk('return')}><RotateCcw />Trả lại</Button>}
        {c.approve && <Button variant="primary" onClick={() => post(`${id}/assessment/approve`, 'Đã duyệt nhận định')}><ShieldCheck />Duyệt nhận định</Button>}
      </div>}>
      {head}
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[
        { value: 'overview', label: 'Tổng quan & nhận định' }, { value: 'events', label: 'Diễn biến & mốc', count: d.events!.length }, { value: 'evidence', label: 'Bảng chứng cứ', count: d.evidence!.length },
        { value: 'parties', label: 'Các bên', count: d.parties!.length }, { value: 'decisions', label: 'Nhật ký quyết định', count: d.decisions.length }, { value: 'cards', label: 'Thẻ rủi ro', count: d.cards!.length },
        { value: 'access', label: 'Quyền xem', count: d.access!.length },
      ]} />
      {tab === 'overview' && (
        <Card><CardContent>
          <Line label="Mã">{d.code}</Line><Line label="Loại">{d.kindLabel}</Line><Line label="Pháp nhân">{d.entityCode ?? '—'}</Line><Line label="Cơ quan">{d.agency || '—'}</Line>
          <Line label="Bên liên quan (QT-PC-02)">{`${d.labels.partyKinds[d.kind!] ?? ''} · ${d.counterparty} (${d.side === 'CLAIMANT' ? 'Khối là bên yêu cầu' : 'Khối là bên bị yêu cầu'})`}</Line>
          <Line label="Ngày mở">{vnDate(d.receivedOn)}</Line><Line label="Ngày kết thúc">{d.closedOn ? vnDate(d.closedOn) : '—'}</Line><Line label="Luật sư / tư vấn">{d.lawyer || '—'}</Line>
          <Line label="Tóm tắt / nhận định"><span className="whitespace-pre-wrap">{d.summary || '—'}</span></Line><Line label="Phương án xử lý"><span className="whitespace-pre-wrap">{d.handlingPlan || '—'}</span></Line>
          <Line label="Thiệt hại có thể phát sinh">{d.exposureAmount ? dong(d.exposureAmount) : 'Chưa đủ căn cứ để ghi'}</Line><Line label="Căn cứ thiệt hại">{d.exposureBasis || '—'}</Line>
          <Line label="Người lập">{d.createdBy}</Line><Line label="Người duyệt nhận định">{d.assessmentBy ?? '—'}</Line>
        </CardContent></Card>
      )}
      {tab === 'events' && (
        <DataTable
          actions={c.edit ? <Button size="sm" onClick={() => setAsk('event')}><Plus />Ghi diễn biến / mốc</Button> : undefined}
          columns={[
            { id: 'd', header: 'Ngày', value: (e) => vnDate(e.eventOn) },
            { id: 'k', header: 'Loại', value: (e) => d.labels.events[e.kind] ?? e.kind },
            { id: 't', header: 'Nội dung', value: (e) => e.description },
            { id: 'h', header: 'Mốc / hạn', cell: (e) => (e.deadlineOn ? <span className={!e.doneAt && (e.daysLeft ?? 0) < 0 ? 'text-danger' : !e.doneAt && (e.daysLeft ?? 99) <= 7 ? 'text-warning' : ''}>{vnDate(e.deadlineOn)}{e.legalDeadline ? ' · pháp lý' : ''}{e.doneAt ? ' · đã xong' : ` · ${left(e.daysLeft ?? 0)}`}</span> : null) },
            { id: 'f', header: 'Văn bản cơ quan', cell: (e) => <>{e.files.map((f) => <FileLink key={f.id} id={f.id} name={f.name} />)}</> },
            { id: 'act', header: '', kind: 'actions', cell: (e) => (c.edit && e.deadlineOn && !e.doneAt ? <span className="flex justify-end" onClick={(x) => x.stopPropagation()}><RowAction label="Đã xong" icon={<CheckCircle2 />} onClick={() => post(`events/${e.id}/done`, 'Đã đánh dấu mốc xong')} /></span> : null) },
          ]}
          rows={d.events!} paging="local" rowKey={(e) => e.id} emptyText="Chưa có diễn biến" />
      )}
      {tab === 'evidence' && (
        <DataTable
          actions={c.edit ? <Button size="sm" onClick={() => setAsk('evidence')}><Plus />Thêm chứng cứ</Button> : undefined}
          columns={[
            { id: 'f', header: 'Chứng minh cho', value: (e) => e.factSupported },
            { id: 'p', header: 'Tệp / trang', cell: (e) => <span>{e.files.map((f) => <FileLink key={f.id} id={f.id} name={f.name} />)} {e.pageRef}</span> },
            { id: 'r', header: 'Liên quan', value: (e) => d.labels.relevance[e.relevance] ?? '' },
            { id: 'h', header: 'Hạn nộp', value: (e) => (e.deadlineOn ? vnDate(e.deadlineOn) : '') },
            { id: 'v', header: 'Người xác nhận nhận định', cell: (e) => (e.verifiedAt ? <span>{e.verifiedBy} · {vnDate(e.verifiedAt.slice(0, 10))}</span> : <Badge tone="warning">Chưa xác nhận</Badge>) },
            { id: 'act', header: '', kind: 'actions', cell: (e) => (c.edit && !e.verifiedAt ? <span className="flex justify-end" onClick={(x) => x.stopPropagation()}><RowAction label="Xác nhận" icon={<ShieldCheck />} onClick={() => post(`evidence/${e.id}/verify`, 'Đã xác nhận nhận định của dòng chứng cứ')} /></span> : null) },
          ]}
          rows={d.evidence!} paging="local" rowKey={(e) => e.id} emptyText="Chưa có chứng cứ" />
      )}
      {tab === 'parties' && (
        // short list: the parties of one case
        <DataTable
          actions={c.edit ? <Button size="sm" onClick={() => setAsk('party')}><Plus />Thêm bên</Button> : undefined}
          columns={[
            { id: 'r', header: 'Vai trò', value: (p) => d.labels.roles[p.role] ?? p.role },
            { id: 'n', header: 'Tên', value: (p) => p.name },
            { id: 'i', header: 'Cá nhân', value: (p) => (p.individual ? 'Cá nhân' : '') },
            { id: 'act', header: '', kind: 'actions', cell: (p) => (c.edit ? <span className="flex justify-end" onClick={(x) => x.stopPropagation()}><RowAction label="Xoá" icon={<Trash2 />} danger onClick={async () => { if (await confirm('Xoá bên này?', { danger: true }) && (await run(() => api(`/api/legal/matters/parties/${p.id}`, { method: 'DELETE' })))) refresh(); }} /></span> : null) },
          ]}
          rows={d.parties!} rowKey={(p) => p.id} emptyText="Chưa ghi bên nào" />
      )}
      {tab === 'decisions' && <><div className="mb-2">{c.edit && <Button size="sm" onClick={() => setAsk('decision')}><Plus />Ghi quyết định</Button>}</div>{decisions}</>}
      {tab === 'cards' && (
        // short list: the risk cards raised from this case
        <DataTable
          actions={c.edit ? <Button size="sm" onClick={() => router.push(`/the-rui-ro?new=CASE:${id}&title=${encodeURIComponent(d.title)}`)}><Plus />Lập thẻ rủi ro</Button> : undefined}
          columns={[
            { id: 'c', header: 'Mã', kind: 'code', value: (t) => t.code },
            { id: 't', header: 'Tiêu đề', cell: (t) => <Link className="text-primary hover:underline" href="/the-rui-ro">{t.title}</Link> },
            { id: 'l', header: 'Mức', value: (t) => t.level ?? '' },
            { id: 's', header: 'Trạng thái', value: (t) => t.status },
          ]}
          rows={d.cards!} rowKey={(t) => t.id} emptyText="Chưa có thẻ rủi ro" />
      )}
      {tab === 'access' && (
        // short list: the people granted this case
        <DataTable
          actions={c.grant ? <Button size="sm" onClick={() => setAsk('access')}><Plus />Cấp quyền xem</Button> : undefined}
          columns={[
            { id: 'u', header: 'Người được cấp', value: (a) => a.user },
            { id: 'l', header: 'Quyền', value: (a) => (a.level === 'EDIT' ? 'Xem & sửa' : 'Xem') },
            { id: 'r', header: 'Lý do', value: (a) => a.reason },
            { id: 't', header: 'Đến ngày', value: (a) => (a.validTo ? vnDate(a.validTo) : '') },
            { id: 'act', header: '', kind: 'actions', cell: (a) => (c.grant ? <span className="flex justify-end" onClick={(x) => x.stopPropagation()}><RowAction label="Thu hồi" icon={<Trash2 />} danger onClick={async () => { if (await confirm('Thu hồi quyền xem?', { danger: true }) && (await run(() => api(`/api/legal/matters/access/${a.id}`, { method: 'DELETE' })))) refresh(); }} /></span> : null) },
          ]}
          rows={d.access!} rowKey={(a) => a.id} emptyText="Chưa cấp quyền cho ai" />
      )}
      <Dialog open={!!ask} onOpenChange={(v) => !v && setAsk(null)}>
        {ask === 'edit' && <MatterForm current={d} onDone={refresh} />}
        {ask === 'event' && <EventForm id={id} labels={d.labels} onDone={refresh} />}
        {ask === 'evidence' && <EvidenceForm id={id} labels={d.labels} onDone={refresh} />}
        {ask === 'party' && <PartyForm id={id} labels={d.labels} onDone={refresh} />}
        {ask === 'decision' && <DecisionForm id={id} onDone={refresh} />}
        {ask === 'access' && <AccessForm id={id} onDone={refresh} />}
        {ask === 'return' && <ReturnForm id={id} onDone={refresh} />}
      </Dialog>
    </SheetContent>
  );
}

function MatterForm({ current, onDone }: { current?: Detail; onDone: (id?: string) => void }) {
  const entities = useEntities();
  const { data: meta } = useData<ListData>('/api/legal/matters');
  const [f, setF] = useState({
    matterKind: current?.matterKind ?? 'INSPECTION', matterStatus: current?.matterStatus ?? 'OPEN', title: current?.title ?? '', entityCode: current?.entityCode ?? '', agency: current?.agency ?? '', lawyer: current?.lawyer ?? '',
    receivedOn: current?.receivedOn ?? todayVn(), closedOn: current?.closedOn ?? '', summary: current?.summary ?? '', handlingPlan: current?.handlingPlan ?? '', exposureAmount: current?.exposureAmount ? Number(current.exposureAmount) : null as number | null,
    exposureBasis: current?.exposureBasis ?? '', kind: current?.kind ?? 'AUTHORITY', side: current?.side ?? 'RESPONDENT', counterparty: current?.counterparty ?? '',
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  if (!meta) return <DialogContent title="Vụ việc"><Skeleton className="h-64" /></DialogContent>;
  const save = async () => {
    let id = current?.id;
    const body = { ...f, entityCode: f.entityCode || null, closedOn: f.matterStatus === 'CLOSED' ? f.closedOn || null : null, exposureAmount: f.exposureAmount ? String(f.exposureAmount) : null };
    if (await run(async () => { id = (await api<{ id: string }>(current ? `/api/legal/matters/${current.id}` : '/api/legal/matters', { method: current ? 'PATCH' : 'POST', body })).id; }, 'Đã lưu vụ việc')) onDone(current ? undefined : id);
  };
  const partyKinds = current?.labels.partyKinds ?? { CUSTOMER: 'Khách hàng', CONTRACTOR: 'Nhà thầu', PARTNER: 'Đối tác', AUTHORITY: 'Cơ quan nhà nước', EMPLOYEE: 'Người lao động' };
  const ready = f.title.trim().length >= 3 && f.counterparty.trim().length >= 2 && f.receivedOn && (f.matterStatus !== 'CLOSED' || f.closedOn) && (!f.exposureAmount || f.exposureBasis.trim());
  return (
    <DialogContent title={current ? `Vụ việc ${current.code}` : 'Thêm vụ việc'} description="Thiệt hại có thể phát sinh chỉ ghi khi có căn cứ." size="lg" footer={<Button variant="primary" disabled={!ready} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Loại" htmlFor="mk"><Select id="mk" value={f.matterKind} options={opts(meta.kinds)} onChange={set('matterKind')} /></Field>
        <Field label="Trạng thái" htmlFor="ms"><Select id="ms" value={f.matterStatus} options={opts(meta.statuses)} onChange={set('matterStatus')} /></Field>
        <div className="md:col-span-2"><Field label="Tên vụ việc" htmlFor="mt"><Input id="mt" value={f.title} onChange={(e) => set('title')(e.target.value)} /></Field></div>
        <Field label="Pháp nhân" htmlFor="me"><Select id="me" value={f.entityCode} options={entities} onChange={set('entityCode')} placeholder="Chọn pháp nhân" /></Field>
        <Field label="Cơ quan" htmlFor="ma"><Input id="ma" value={f.agency} onChange={(e) => set('agency')(e.target.value)} /></Field>
        <Field label="Bên liên quan là" htmlFor="mpk"><Select id="mpk" value={f.kind} options={opts(partyKinds)} onChange={set('kind')} /></Field>
        <Field label="Khối là" htmlFor="msd"><Select id="msd" value={f.side} options={[{ value: 'RESPONDENT', label: 'Bên bị yêu cầu, bị thanh tra' }, { value: 'CLAIMANT', label: 'Bên yêu cầu, khởi kiện' }]} onChange={set('side')} /></Field>
        <div className="md:col-span-2"><Field label="Tên bên liên quan / cơ quan" htmlFor="mcp"><Input id="mcp" value={f.counterparty} onChange={(e) => set('counterparty')(e.target.value)} /></Field></div>
        <Field label="Luật sư / đơn vị tư vấn" htmlFor="ml"><Input id="ml" value={f.lawyer} onChange={(e) => set('lawyer')(e.target.value)} /></Field>
        <Field label="Ngày mở" htmlFor="mo"><DatePicker id="mo" value={f.receivedOn} onChange={set('receivedOn')} /></Field>
        {f.matterStatus === 'CLOSED' && <Field label="Ngày kết thúc" htmlFor="mc"><DatePicker id="mc" value={f.closedOn} onChange={set('closedOn')} /></Field>}
        <div className="md:col-span-2"><Field label="Tóm tắt / nhận định" htmlFor="msu"><Textarea id="msu" rows={3} value={f.summary} onChange={(e) => set('summary')(e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Phương án xử lý" htmlFor="mh"><Textarea id="mh" rows={2} value={f.handlingPlan} onChange={(e) => set('handlingPlan')(e.target.value)} /></Field></div>
        <Field label="Thiệt hại có thể phát sinh (đồng)" htmlFor="mx"><MoneyInput id="mx" value={f.exposureAmount} onChange={(v) => setF((x) => ({ ...x, exposureAmount: v }))} /></Field>
        <Field label="Căn cứ thiệt hại" htmlFor="mb"><Input id="mb" value={f.exposureBasis} onChange={(e) => set('exposureBasis')(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function EventForm({ id, labels, onDone }: { id: string; labels: Labels; onDone: () => void }) {
  const [f, setF] = useState({ kind: 'DOC_IN', eventOn: todayVn(), deadlineOn: '', legalDeadline: false, description: '' });
  const [files, setFiles] = useState<File[]>([]);
  const save = async () => {
    let eid = '';
    if (!(await run(async () => { eid = (await api<{ id: string }>(`/api/legal/matters/${id}/events`, { method: 'POST', body: { ...f, deadlineOn: f.deadlineOn || null } })).id; }, 'Đã ghi diễn biến'))) return;
    await uploadPending('legalcaseevent', eid, files);
    onDone();
  };
  return (
    <DialogContent title="Ghi diễn biến / mốc" description="Diễn biến, mốc tố tụng hoặc thanh tra, văn bản của cơ quan nhà nước." footer={<Button variant="primary" disabled={f.description.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Loại" htmlFor="ek"><Select id="ek" value={f.kind} options={opts(labels.events)} onChange={(v) => setF((x) => ({ ...x, kind: v }))} /></Field>
        <Field label="Ngày" htmlFor="eo"><DatePicker id="eo" value={f.eventOn} onChange={(v) => setF((x) => ({ ...x, eventOn: v }))} /></Field>
        <Field label="Mốc / hạn phải làm" htmlFor="ed"><DatePicker id="ed" value={f.deadlineOn} onChange={(v) => setF((x) => ({ ...x, deadlineOn: v }))} clearable /></Field>
        <div className="flex items-end pb-2"><Checkbox checked={f.legalDeadline} onChange={(v) => setF((x) => ({ ...x, legalDeadline: v }))}>Hạn theo luật / cơ quan</Checkbox></div>
        <div className="md:col-span-2"><Field label="Nội dung" htmlFor="et"><Textarea id="et" rows={3} value={f.description} onChange={(e) => setF((x) => ({ ...x, description: e.target.value }))} /></Field></div>
        <div className="md:col-span-2"><Field label="Văn bản cơ quan" htmlFor="ef"><PendingFiles id="ef" files={files} onChange={setFiles} /></Field></div>
      </div>
    </DialogContent>
  );
}

function EvidenceForm({ id, labels, onDone }: { id: string; labels: Labels; onDone: () => void }) {
  const [f, setF] = useState({ factSupported: '', pageRef: '', relevance: 'DIRECT', deadlineOn: '' });
  const [files, setFiles] = useState<File[]>([]);
  const save = async () => {
    let eid = '';
    if (!(await run(async () => { eid = (await api<{ id: string }>(`/api/legal/matters/${id}/evidence`, { method: 'POST', body: { ...f, deadlineOn: f.deadlineOn || null } })).id; }, 'Đã thêm chứng cứ — chờ xác nhận nhận định'))) return;
    await uploadPending('legalcaseevidence', eid, files);
    onDone();
  };
  return (
    <DialogContent title="Thêm chứng cứ" description="Mỗi dòng: chứng cứ chứng minh cho điểm nào, nguồn (tệp, trang), hạn nộp." footer={<Button variant="primary" disabled={f.factSupported.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Chứng minh cho" htmlFor="vf"><Textarea id="vf" rows={2} value={f.factSupported} onChange={(e) => setF((x) => ({ ...x, factSupported: e.target.value }))} /></Field></div>
        <Field label="Trang / vị trí" htmlFor="vp"><Input id="vp" value={f.pageRef} onChange={(e) => setF((x) => ({ ...x, pageRef: e.target.value }))} /></Field>
        <Field label="Liên quan" htmlFor="vr"><Select id="vr" value={f.relevance} options={opts(labels.relevance)} onChange={(v) => setF((x) => ({ ...x, relevance: v }))} /></Field>
        <Field label="Hạn nộp" htmlFor="vd"><DatePicker id="vd" value={f.deadlineOn} onChange={(v) => setF((x) => ({ ...x, deadlineOn: v }))} clearable /></Field>
        <div className="md:col-span-2"><Field label="Tệp" htmlFor="vx"><PendingFiles id="vx" files={files} onChange={setFiles} /></Field></div>
      </div>
    </DialogContent>
  );
}

function PartyForm({ id, labels, onDone }: { id: string; labels: Labels; onDone: () => void }) {
  const [f, setF] = useState({ role: 'RELATED', name: '', individual: false });
  const save = async () => { if (await run(() => api(`/api/legal/matters/${id}/parties`, { method: 'POST', body: f }), 'Đã thêm bên')) onDone(); };
  return (
    <DialogContent title="Thêm bên của vụ việc" description="Bên là cá nhân chỉ ghi tên." footer={<Button variant="primary" disabled={!f.name.trim()} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Vai trò" htmlFor="pr"><Select id="pr" value={f.role} options={opts(labels.roles)} onChange={(v) => setF((x) => ({ ...x, role: v }))} /></Field>
        <Field label="Tên" htmlFor="pn"><Input id="pn" value={f.name} onChange={(e) => setF((x) => ({ ...x, name: e.target.value }))} /></Field>
        <Checkbox checked={f.individual} onChange={(v) => setF((x) => ({ ...x, individual: v }))}>Là cá nhân</Checkbox>
      </div>
    </DialogContent>
  );
}

function DecisionForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ decision: '', basis: '', decidedBy: '', decidedOn: todayVn() });
  const save = async () => { if (await run(() => api(`/api/legal/matters/${id}/decisions`, { method: 'POST', body: f }), 'Đã ghi vào nhật ký quyết định')) onDone(); };
  return (
    <DialogContent title="Ghi quyết định xử lý" description="Nhật ký chỉ thêm — ghi xong không sửa, không xoá." footer={<Button variant="primary" disabled={f.decision.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Quyết định" htmlFor="dq"><Textarea id="dq" rows={3} value={f.decision} onChange={(e) => setF((x) => ({ ...x, decision: e.target.value }))} /></Field>
        <Field label="Căn cứ" htmlFor="db"><Input id="db" value={f.basis} onChange={(e) => setF((x) => ({ ...x, basis: e.target.value }))} /></Field>
        <Field label="Người quyết định" htmlFor="dp"><SearchSelect id="dp" value={f.decidedBy || null} label={f.decidedBy || null} load={loadPeople} onChange={(_v, o) => setF((x) => ({ ...x, decidedBy: o?.label.split(' · ')[0] ?? '' }))} clearable /></Field>
        <Field label="Ngày" htmlFor="dd"><DatePicker id="dd" value={f.decidedOn} onChange={(v) => setF((x) => ({ ...x, decidedOn: v }))} /></Field>
      </div>
    </DialogContent>
  );
}

function AccessForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [f, setF] = useState({ userId: '', label: '', level: 'VIEW', reason: '', validTo: '' });
  const save = async () => { if (await run(() => api(`/api/legal/matters/${id}/access`, { method: 'POST', body: { userId: f.userId, level: f.level, reason: f.reason, validTo: f.validTo || null } }), 'Đã cấp quyền xem')) onDone(); };
  return (
    <DialogContent title="Cấp quyền xem vụ việc" description="Vụ việc là hồ sơ Mật: chỉ người được cấp đích danh xem được." footer={<Button variant="primary" disabled={!f.userId || f.reason.trim().length < 5} onClick={save}>Cấp quyền</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Người được cấp" htmlFor="au"><SearchSelect id="au" value={f.userId || null} label={f.label || null} load={loadPeople} onChange={(v, o) => setF((x) => ({ ...x, userId: v ?? '', label: o?.label ?? '' }))} /></Field>
        <Field label="Quyền" htmlFor="al"><Select id="al" value={f.level} options={[{ value: 'VIEW', label: 'Xem' }, { value: 'EDIT', label: 'Xem & sửa' }]} onChange={(v) => setF((x) => ({ ...x, level: v }))} /></Field>
        <Field label="Lý do (ít nhất 5 ký tự)" htmlFor="ar"><Input id="ar" value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
        <Field label="Đến ngày" htmlFor="at"><DatePicker id="at" value={f.validTo} onChange={(v) => setF((x) => ({ ...x, validTo: v }))} clearable /></Field>
      </div>
    </DialogContent>
  );
}

function ReturnForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [note, setNote] = useState('');
  const save = async () => { if (await run(() => api(`/api/legal/matters/${id}/assessment/return`, { method: 'POST', body: { note } }), 'Đã trả lại nhận định')) onDone(); };
  return (
    <DialogContent title="Trả lại nhận định" footer={<Button variant="danger" disabled={note.trim().length < 5} onClick={save}><RotateCcw />Trả lại</Button>}>
      <Field label="Lý do" htmlFor="rn"><Textarea id="rn" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}
