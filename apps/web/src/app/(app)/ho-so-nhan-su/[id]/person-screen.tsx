'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, SearchSelect, Select, Skeleton, Tabs, Textarea, toast, useData, type Column, SuggestInput } from '@home/ui';
import { Pencil, Plus, Save, Trash2, Undo2, UserMinus } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Attachments } from '@/components/attachments';
import { METHOD } from '@/lib/competency';
import { ID_ISSUERS } from '@/lib/banks';
import { loadEntities } from '@/lib/catalog';
import { vnDate } from '@/lib/schedule';

interface Record_ {
  birthDate: string | null; gender: string; idNumber: string; idIssuedOn: string | null; idIssuedBy: string; address: string; personalEmail: string; emergencyContact: string;
  education: string; socialInsuranceNo: string; joinedOn: string | null; probationUntil: string | null; note: string; leftOn: string | null; leaveReason: string;
  handover: { work: boolean; records: boolean; assets: boolean; access: boolean };
}
interface Contract { id: string; kind: string; kindLabel: string; number: string; signedOn: string; startsOn: string; endsOn: string | null; position: string; note: string; legalEntityCode: string | null; current: boolean }
interface Certificate { id: string; name: string; number: string; issuer: string; issuedOn: string | null; expiresOn: string | null; required: boolean; expired: boolean; expiring: boolean }
interface Training { id: string; course: string; provider: string; fromDay: string; toDay: string; hours: number | null; cost: number | null; committedUntil: string | null; result: string; planItemId: string | null; evaluation: string; evaluatedOn: string | null; contract: 'APPROVED' | 'PENDING' | 'REFUSED' | null }
interface Grade { id: string; grade: string; step: number; effectiveOn: string; decision: string; reason: string }
interface Revision { id: string; at: string; by: string; reason: string; changes: { field: string; label: string; from: string; to: string }[] }
interface Person {
  userId: string; name: string; code: string; email: string; phone: string; active: boolean; canEdit: boolean; canGrade: boolean; mine: boolean;
  seats: { title: string; startsOn: string; endsOn: string | null; current: boolean }[]; record: Record_; contracts: Contract[]; certificates: Certificate[]; trainings: Training[]; grades: Grade[]; revisions: Revision[]; canConfirmHandover: boolean;
  leaving: {
    kind: string; kindLabel: string; noticeOn: string; notice: { required: number; given: number }; receiverId: string | null; receiver: string; plan: string; decision: string;
    handoverConfirmedAt: string | null; handoverConfirmedBy: string; settlement: Settlement | null; settlementTotal: number | null; settlementState: string; settleBy: string;
    exit: { reasons: string; feedback: string; wouldReturn: boolean; successor: string } | null; exitOn: string | null; exitBy: string;
  } | null;
}
type Tab = 'info' | 'contracts' | 'certificates' | 'trainings' | 'grades' | 'idp' | 'leave' | 'history';

const KINDS = [{ value: 'PROBATION', label: 'Thử việc' }, { value: 'FIXED', label: 'Xác định thời hạn' }, { value: 'INDEFINITE', label: 'Không xác định thời hạn' }, { value: 'SERVICE', label: 'Dịch vụ, cộng tác' }];
const GRADES = ['N1', 'N2', 'N3', 'N4', 'N5'].map((g) => ({ value: g, label: g }));
const STEPS = [1, 2, 3, 4, 5].map((s) => ({ value: String(s), label: `Bậc ${s}` }));
const d = (v: string | null) => (v ? vnDate(v) : '');
const fmt = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? vnDate(v) : v);

async function send(path: string, method: string, body: object | undefined, ok: string) {
  try {
    await api(path, { method, body });
    toast.success(ok);
    return true;
  } catch (e) {
    toast.error((e as Error).message);
    return false;
  }
}

/** OP-01: one person's staff file: details, labour contracts, certificates, training, grade history and leaving (QT-NS-05). */
export function PersonScreen({ id }: { id: string }) {
  const { data: p, reload } = useData<Person>(`/api/staff/${id}`);
  const [tab, setTab] = useState<Tab>(() => { const t = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('tab') : null; return t === 'idp' || t === 'contracts' ? t : 'info'; });
  const [dialog, setDialog] = useState<ReactNode>(null);
  const base = `/api/staff/${p?.userId ?? id}`;
  const close = () => { setDialog(null); reload(); };
  const remove = async (path: string, what: string) => { if ((await confirm(`Xoá ${what}?`, { danger: true, confirmLabel: 'Xoá' })) && (await send(`${base}/${path}`, 'DELETE', undefined, 'Đã xoá'))) reload(); };

  if (!p) return <><PageHeader title="Hồ sơ nhân sự" /><Skeleton className="h-96" /></>;
  const seat = p.seats.find((s) => s.current) ?? p.seats[0];
  const tabs: { value: Tab; label: string }[] = [
    { value: 'info', label: 'Thông tin' }, { value: 'contracts', label: 'Hợp đồng lao động' }, { value: 'certificates', label: 'Chứng chỉ' }, { value: 'trainings', label: 'Đào tạo' }, { value: 'grades', label: 'Ngạch, bậc' }, { value: 'idp', label: 'Kế hoạch phát triển' },
    ...(p.canEdit || p.canConfirmHandover ? [{ value: 'leave' as Tab, label: 'Nghỉ việc' }] : []),
    ...(p.revisions.length ? [{ value: 'history' as Tab, label: 'Lịch sử sửa' }] : []),
  ];
  const edit = (node: ReactNode) => setDialog(node);
  const actions = (onEdit: () => void, onRemove: () => void) => p.canEdit && <div className="flex gap-1"><RowAction label="Sửa" icon={<Pencil />} onClick={onEdit} /><RowAction label="Xoá" icon={<Trash2 />} danger onClick={onRemove} /></div>;

  const contractCols: Column<Contract>[] = [
    { id: 'kind', header: 'Loại', value: (c) => c.kindLabel },
    { id: 'number', header: 'Số', kind: 'code', value: (c) => c.number },
    { id: 'from', header: 'Từ ngày', kind: 'date', value: (c) => d(c.startsOn) },
    { id: 'to', header: 'Đến ngày', kind: 'date', value: (c) => d(c.endsOn) || 'Không thời hạn' },
    { id: 'position', header: 'Chức danh', value: (c) => c.position },
    { id: 'state', header: '', kind: 'status', cell: (c) => (c.current ? <Badge tone="success">Đang hiệu lực</Badge> : null) },
    { id: 'row', header: '', kind: 'actions', cell: (c) => actions(() => edit(<ContractForm base={base} row={c} onDone={close} />), () => remove(`contracts/${c.id}`, `hợp đồng ${c.number || c.kindLabel}`)) },
  ];
  const certCols: Column<Certificate>[] = [
    { id: 'name', header: 'Chứng chỉ', cell: (c) => <span>{c.name}{c.required && <Badge tone="info" className="ml-2">Bắt buộc với vị trí</Badge>}</span> },
    { id: 'number', header: 'Số', kind: 'code', value: (c) => c.number },
    { id: 'issuer', header: 'Nơi cấp', value: (c) => c.issuer },
    { id: 'expires', header: 'Hết hạn', kind: 'date', value: (c) => d(c.expiresOn) || 'Không thời hạn' },
    { id: 'state', header: '', kind: 'status', cell: (c) => (c.expired ? <Badge tone="danger">Đã hết hạn</Badge> : c.expiring ? <Badge tone="warning">Sắp hết hạn</Badge> : null) },
    { id: 'row', header: '', kind: 'actions', cell: (c) => actions(() => edit(<CertificateForm base={base} row={c} onDone={close} />), () => remove(`certificates/${c.id}`, `chứng chỉ ${c.name}`)) },
  ];
  const trainingCols: Column<Training>[] = [
    { id: 'course', header: 'Khoá học', cell: (t) => <div><div>{t.course}</div><div className="text-xs text-muted">{t.provider}</div></div> },
    { id: 'when', header: 'Thời gian', value: (t) => `${d(t.fromDay)} – ${d(t.toDay)}` },
    { id: 'hours', header: 'Số giờ', kind: 'number', value: (t) => (t.hours === null ? null : String(t.hours)) },
    { id: 'cost', header: 'Chi phí', kind: 'money', value: (t) => t.cost },
    { id: 'commit', header: 'Cam kết đến', kind: 'date', value: (t) => d(t.committedUntil) },
    { id: 'result', header: 'Kết quả, đánh giá sau 3 tháng', value: (t) => [t.result, t.evaluation].filter(Boolean).join(' · ') },
    { id: 'contract', header: 'Hợp đồng đào tạo', kind: 'status', cell: (t) => (t.contract ? <Badge tone={t.contract === 'APPROVED' ? 'success' : t.contract === 'PENDING' ? 'warning' : 'danger'}>{t.contract === 'APPROVED' ? 'Đã duyệt' : t.contract === 'PENDING' ? 'Chờ Giám đốc duyệt' : 'Bị từ chối, lưu lại để trình lại'}</Badge> : null) },
    { id: 'row', header: '', kind: 'actions', cell: (t) => actions(() => edit(<TrainingForm base={base} row={t} onDone={close} />), () => remove(`trainings/${t.id}`, `khoá ${t.course}`)) },
  ];
  const gradeCols: Column<Grade>[] = [
    { id: 'grade', header: 'Ngạch – bậc', value: (g) => `${g.grade} – bậc ${g.step}` },
    { id: 'from', header: 'Hiệu lực từ', kind: 'date', value: (g) => d(g.effectiveOn) },
    { id: 'decision', header: 'Quyết định', kind: 'code', value: (g) => g.decision },
    { id: 'reason', header: 'Lý do', value: (g) => g.reason },
    { id: 'row', header: '', kind: 'actions', cell: (g) => p.canGrade && <RowAction label="Xoá" icon={<Trash2 />} danger onClick={() => remove(`grades/${g.id}`, `quyết định ${g.decision || g.grade}`)} /> },
  ];
  const historyCols: Column<Revision>[] = [
    { id: 'at', header: 'Lúc', kind: 'date', value: (r) => new Date(r.at).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) },
    { id: 'by', header: 'Người sửa', value: (r) => r.by },
    { id: 'reason', header: 'Lý do', value: (r) => r.reason },
    { id: 'changes', header: 'Thay đổi', cell: (r) => <ul className="text-xs">{r.changes.map((c) => <li key={c.field}><span className="text-muted">{c.label}:</span> {c.from ? <>{fmt(c.from)} → </> : null}{fmt(c.to) || '(bỏ trống)'}</li>)}</ul> },
  ];
  const add = { contracts: () => edit(<ContractForm base={base} onDone={close} />), certificates: () => edit(<CertificateForm base={base} onDone={close} />), trainings: () => edit(<TrainingForm base={base} onDone={close} />), grades: () => edit(<GradeForm base={base} onDone={close} />) };
  const canAdd = (tab === 'grades' ? p.canGrade : p.canEdit) && tab in add;

  return (
    <>
      <PageHeader
        title={p.name}
        description={[p.code, seat?.title].filter(Boolean).join(' · ')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {p.record.leftOn ? <Badge tone="neutral">Nghỉ từ {vnDate(p.record.leftOn)}</Badge> : p.record.probationUntil && p.record.probationUntil >= new Date().toISOString().slice(0, 10) ? <Badge tone="info">Thử việc đến {vnDate(p.record.probationUntil)}</Badge> : <Badge tone="success">Đang làm</Badge>}
            {canAdd && <Button size="sm" variant="primary" onClick={add[tab as keyof typeof add]}><Plus />Thêm</Button>}
          </div>
        }
      />
      <div className="mb-3"><Tabs tabs={tabs} value={tab} onChange={setTab} /></div>
      {p.canEdit && tab === 'contracts' && <OpenOnce when="them" run={add.contracts} />}
      {tab === 'info' && <Info p={p} base={base} onSaved={reload} />}
      {/* short list: one person's contracts, certificates and courses. */}
      {tab === 'contracts' && <DataTable columns={contractCols} rows={p.contracts} rowKey={(c) => c.id} onRowClick={(c) => edit(<ContractForm base={base} row={c} onDone={close} readOnly={!p.canEdit} />)} emptyText="Chưa có hợp đồng lao động" />}
      {tab === 'certificates' && <DataTable columns={certCols} rows={p.certificates} rowKey={(c) => c.id} onRowClick={(c) => edit(<CertificateForm base={base} row={c} onDone={close} readOnly={!p.canEdit} />)} emptyText="Chưa có chứng chỉ" />}
      {tab === 'trainings' && <DataTable columns={trainingCols} rows={p.trainings} rowKey={(t) => t.id} onRowClick={(t) => edit(<TrainingForm base={base} row={t} onDone={close} readOnly={!p.canEdit} />)} emptyText="Chưa có khoá đào tạo" />}
      {tab === 'grades' && <DataTable columns={gradeCols} rows={p.grades} rowKey={(g) => g.id} emptyText="Chưa có quyết định xếp, nâng bậc" />}
      {tab === 'idp' && <Idp who={p.mine ? 'me' : p.userId} mine={p.mine} />}
      {tab === 'leave' && <Leave p={p} base={base} onChanged={reload} />}
      {tab === 'history' && <DataTable columns={historyCols} rows={p.revisions} rowKey={(r) => r.id} emptyText="Chưa sửa lần nào" />}
      <Dialog open={!!dialog} onOpenChange={(v) => !v && setDialog(null)}>{dialog}</Dialog>
    </>
  );
}

function Info({ p, base, onSaved }: { p: Person; base: string; onSaved: () => void }) {
  const [f, setF] = useState(p.record);
  const [reason, setReason] = useState('');
  const set = (patch: Partial<Record_>) => setF((x) => ({ ...x, ...patch }));
  const ro = !p.canEdit;
  const kept = p.revisions.length > 0;
  const text = (k: keyof Record_, label: string) => <Field label={label} htmlFor={k}><Input id={k} disabled={ro} value={f[k] as string} onChange={(e) => set({ [k]: e.target.value })} /></Field>;
  const date = (k: keyof Record_, label: string) => <Field label={label} htmlFor={k}><DatePicker id={k} disabled={ro} value={(f[k] as string | null) ?? ''} onChange={(v) => set({ [k]: v || null })} /></Field>;
  const save = async () => { const { leftOn: _, leaveReason: __, handover: ___, ...body } = f; if (await send(base, 'PUT', { ...body, reason }, 'Đã lưu hồ sơ')) { setReason(''); onSaved(); } };
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-2 xl:grid-cols-4">
        <Field label="Email công việc" htmlFor="email"><Input id="email" disabled value={p.email} /></Field>
        <Field label="Điện thoại" htmlFor="phone"><Input id="phone" disabled value={p.phone} /></Field>
        {date('joinedOn', 'Ngày vào làm')}
        {date('probationUntil', 'Thử việc đến')}
        {date('birthDate', 'Ngày sinh')}
        <Field label="Giới tính" htmlFor="gender"><Select id="gender" value={f.gender} options={[{ value: '', label: 'Chưa ghi' }, { value: 'Nam', label: 'Nam' }, { value: 'Nữ', label: 'Nữ' }]} onChange={(v) => !ro && set({ gender: v })} /></Field>
        {text('idNumber', 'Số CCCD')}
        {date('idIssuedOn', 'Ngày cấp')}
        {text('idIssuedBy', 'Nơi cấp')}
        {text('socialInsuranceNo', 'Số sổ BHXH')}
        {text('personalEmail', 'Email cá nhân')}
        {text('emergencyContact', 'Người liên hệ khẩn cấp')}
        <div className="sm:col-span-2 xl:col-span-4">{text('address', 'Địa chỉ')}</div>
        <div className="sm:col-span-2"><Field label="Học vấn, bằng cấp" htmlFor="edu"><Textarea id="edu" rows={3} disabled={ro} value={f.education} onChange={(e) => set({ education: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={3} disabled={ro} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
      {p.canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          {kept && <div className="w-full sm:w-96"><Field label="Lý do sửa" htmlFor="reason"><Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>}
          <Button variant="primary" disabled={kept && !reason.trim()} onClick={save}><Save />Lưu hồ sơ</Button>
        </div>
      )}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-navy">Quá trình giữ vị trí</h3>
        <DataTable columns={[{ id: 't', header: 'Vị trí', value: (s) => s.title }, { id: 'f', header: 'Từ ngày', kind: 'date', value: (s) => d(s.startsOn) }, { id: 'e', header: 'Đến ngày', kind: 'date', value: (s) => d(s.endsOn) }]} rows={p.seats} rowKey={(s) => s.title + s.startsOn} emptyText="Chưa giữ vị trí nào" />
      </section>
    </div>
  );
}

function FormShell({ title, readOnly, busy, ok, onSave, owner, children }: { title: string; readOnly?: boolean; busy: boolean; ok: boolean; onSave: () => void; owner?: { type: string; id: string }; children: ReactNode }) {
  return (
    <DialogContent title={title} size="lg" footer={!readOnly && <Button variant="primary" disabled={busy || !ok} onClick={onSave}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {children}
        {owner && <Attachments ownerType={owner.type} ownerId={owner.id} canEdit={!readOnly} />}
      </div>
    </DialogContent>
  );
}

function useForm<T>(initial: T, path: string, method: string, ok: string, onDone: () => void) {
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<T>) => setF((x) => ({ ...x, ...patch }));
  const save = async (body: object) => { setBusy(true); if (await send(path, method, body, ok)) onDone(); setBusy(false); };
  return { f, set, busy, save };
}

function ContractForm({ base, row, onDone, readOnly }: { base: string; row?: Contract; onDone: () => void; readOnly?: boolean }) {
  const { f, set, busy, save } = useForm({ kind: row?.kind ?? 'FIXED', number: row?.number ?? '', signedOn: row?.signedOn ?? '', startsOn: row?.startsOn ?? '', endsOn: row?.endsOn ?? '', position: row?.position ?? '', note: row?.note ?? '', legalEntityCode: (row?.legalEntityCode ?? null) as string | null }, row ? `${base}/contracts/${row.id}` : `${base}/contracts`, row ? 'PUT' : 'POST', 'Đã lưu hợp đồng', onDone);
  const ok = !!f.signedOn && !!f.startsOn && (f.kind === 'INDEFINITE' || !!f.endsOn);
  return (
    <FormShell title={row ? `Hợp đồng ${row.number || row.kindLabel}` : 'Hợp đồng lao động mới'} readOnly={readOnly} busy={busy} ok={ok} onSave={() => save({ ...f, endsOn: f.kind === 'INDEFINITE' ? null : f.endsOn })} owner={row && { type: 'labourcontract', id: row.id }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại hợp đồng" htmlFor="kind"><Select id="kind" value={f.kind} options={KINDS} onChange={(v) => !readOnly && set({ kind: v })} /></Field>
        <Field label="Pháp nhân ký HĐ" htmlFor="entity"><SearchSelect id="entity" value={f.legalEntityCode} label={f.legalEntityCode} load={loadEntities} disabled={readOnly} clearable onChange={(v) => set({ legalEntityCode: v })} /></Field>
        <Field label="Số hợp đồng" htmlFor="num"><Input id="num" disabled={readOnly} value={f.number} onChange={(e) => set({ number: e.target.value })} /></Field>
        <Field label="Ngày ký" htmlFor="signed"><DatePicker id="signed" disabled={readOnly} value={f.signedOn} onChange={(v) => set({ signedOn: v })} /></Field>
        <Field label="Chức danh" htmlFor="pos"><Input id="pos" disabled={readOnly} value={f.position} onChange={(e) => set({ position: e.target.value })} /></Field>
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" disabled={readOnly} value={f.startsOn} onChange={(v) => set({ startsOn: v })} /></Field>
        {f.kind !== 'INDEFINITE' && <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" disabled={readOnly} value={f.endsOn} onChange={(v) => set({ endsOn: v })} /></Field>}
      </div>
      <Field label="Ghi chú" htmlFor="cnote"><Textarea id="cnote" rows={2} disabled={readOnly} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field>
    </FormShell>
  );
}

function CertificateForm({ base, row, onDone, readOnly }: { base: string; row?: Certificate; onDone: () => void; readOnly?: boolean }) {
  const { f, set, busy, save } = useForm({ name: row?.name ?? '', number: row?.number ?? '', issuer: row?.issuer ?? '', issuedOn: row?.issuedOn ?? '', expiresOn: row?.expiresOn ?? '', required: row?.required ?? false }, row ? `${base}/certificates/${row.id}` : `${base}/certificates`, row ? 'PUT' : 'POST', 'Đã lưu chứng chỉ', onDone);
  return (
    <FormShell title={row ? row.name : 'Chứng chỉ mới'} readOnly={readOnly} busy={busy} ok={f.name.trim().length >= 2} onSave={() => save({ ...f, issuedOn: f.issuedOn || null, expiresOn: f.expiresOn || null })} owner={row && { type: 'certificate', id: row.id }}>
      <Field label="Tên chứng chỉ" htmlFor="cn"><Input id="cn" disabled={readOnly} placeholder="Chứng chỉ hành nghề giám sát hạng II, Kế toán trưởng…" value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Số" htmlFor="cno"><Input id="cno" disabled={readOnly} value={f.number} onChange={(e) => set({ number: e.target.value })} /></Field>
        <Field label="Nơi cấp" htmlFor="ci"><SuggestInput id="ci" disabled={readOnly} value={f.issuer} options={ID_ISSUERS} onChange={(v) => set({ issuer: v })} /></Field>
        <Field label="Ngày cấp" htmlFor="cio"><DatePicker id="cio" disabled={readOnly} value={f.issuedOn} onChange={(v) => set({ issuedOn: v })} /></Field>
        <Field label="Hết hạn" htmlFor="ce"><DatePicker id="ce" disabled={readOnly} value={f.expiresOn} onChange={(v) => set({ expiresOn: v })} /></Field>
      </div>
      <Checkbox checked={f.required} onChange={(v) => !readOnly && set({ required: v })}>Bắt buộc với vị trí</Checkbox>
    </FormShell>
  );
}

function TrainingForm({ base, row, onDone, readOnly }: { base: string; row?: Training; onDone: () => void; readOnly?: boolean }) {
  const { data: plan } = useData<{ items: { id: string; title: string; quarter: number }[] }>(readOnly ? null : `/api/training/plans/${(row?.fromDay ?? new Date().toISOString()).slice(0, 4)}`);
  const { f, set, busy, save } = useForm({ course: row?.course ?? '', provider: row?.provider ?? '', fromDay: row?.fromDay ?? '', toDay: row?.toDay ?? '', hours: row?.hours === null || row?.hours === undefined ? '' : String(row.hours), cost: row?.cost ?? null, committedUntil: row?.committedUntil ?? '', result: row?.result ?? '', planItemId: row?.planItemId ?? '' }, row ? `${base}/trainings/${row.id}` : `${base}/trainings`, row ? 'PUT' : 'POST', 'Đã lưu khoá đào tạo', onDone);
  const needsCommit = (f.cost ?? 0) >= 10_000_000;
  const ok = f.course.trim().length >= 2 && !!f.fromDay && !!f.toDay && (!needsCommit || !!f.committedUntil);
  return (
    <FormShell title={row ? row.course : 'Khoá đào tạo mới'} readOnly={readOnly} busy={busy} ok={ok} onSave={() => save({ ...f, hours: f.hours ? Number(f.hours) : null, committedUntil: f.committedUntil || null, planItemId: f.planItemId || null })} owner={row && { type: 'training', id: row.id }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Khoá học" htmlFor="tc"><Input id="tc" disabled={readOnly} value={f.course} onChange={(e) => set({ course: e.target.value })} /></Field>
        <Field label="Đơn vị đào tạo" htmlFor="tp"><Input id="tp" disabled={readOnly} value={f.provider} onChange={(e) => set({ provider: e.target.value })} /></Field>
        <Field label="Từ ngày" htmlFor="tf"><DatePicker id="tf" disabled={readOnly} value={f.fromDay} onChange={(v) => set({ fromDay: v })} /></Field>
        <Field label="Đến ngày" htmlFor="tt"><DatePicker id="tt" disabled={readOnly} value={f.toDay} onChange={(v) => set({ toDay: v })} /></Field>
        <Field label="Số giờ" htmlFor="th"><Input id="th" type="number" min={0} disabled={readOnly} value={f.hours} onChange={(e) => set({ hours: e.target.value })} /></Field>
        <Field label="Chi phí" htmlFor="tco"><MoneyInput id="tco" disabled={readOnly} value={f.cost} onChange={(v) => set({ cost: v })} /></Field>
        {!readOnly && plan && plan.items.length > 0 && <Field label="Thuộc kế hoạch đào tạo năm" htmlFor="tpi"><Select id="tpi" value={f.planItemId || ''} options={[{ value: '', label: 'Ngoài kế hoạch' }, ...plan.items.map((i) => ({ value: i.id, label: `Q${i.quarter} · ${i.title}` }))]} onChange={(v) => set({ planItemId: v })} /></Field>}
        {needsCommit && <Field label="Cam kết làm việc đến (khoá từ 10 triệu)" htmlFor="tu"><DatePicker id="tu" disabled={readOnly} value={f.committedUntil} onChange={(v) => set({ committedUntil: v })} /></Field>}
      </div>
      <Field label="Kết quả, đánh giá sau đào tạo" htmlFor="tr"><Textarea id="tr" rows={2} disabled={readOnly} value={f.result} onChange={(e) => set({ result: e.target.value })} /></Field>
      {f.cost ? <p className="text-sm text-muted">Chi phí {formatMoney(f.cost)}</p> : null}
    </FormShell>
  );
}

function GradeForm({ base, onDone }: { base: string; onDone: () => void }) {
  const { f, set, busy, save } = useForm({ grade: 'N3', step: '1', effectiveOn: new Date().toISOString().slice(0, 10), decision: '', reason: '' }, `${base}/grades`, 'POST', 'Đã ghi quyết định; hồ sơ lương theo ngạch, bậc mới từ ngày hiệu lực', onDone);
  return (
    <FormShell title="Xếp, nâng bậc" busy={busy} ok={f.reason.trim().length >= 2 && !!f.effectiveOn} onSave={() => save({ ...f, step: Number(f.step) })}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ngạch" htmlFor="gg"><Select id="gg" value={f.grade} options={GRADES} onChange={(v) => set({ grade: v })} /></Field>
        <Field label="Bậc" htmlFor="gs"><Select id="gs" value={f.step} options={STEPS} onChange={(v) => set({ step: v })} /></Field>
        <Field label="Hiệu lực từ" htmlFor="ge"><DatePicker id="ge" value={f.effectiveOn} onChange={(v) => set({ effectiveOn: v })} /></Field>
        <Field label="Số quyết định" htmlFor="gd"><Input id="gd" value={f.decision} onChange={(e) => set({ decision: e.target.value })} /></Field>
      </div>
      <Field label="Lý do" htmlFor="gr"><Textarea id="gr" rows={2} value={f.reason} onChange={(e) => set({ reason: e.target.value })} /></Field>
    </FormShell>
  );
}

const HANDOVER = [['work', 'Bàn giao công việc đang làm'], ['records', 'Bàn giao hồ sơ, hợp đồng đang quản lý'], ['assets', 'Thu hồi tài sản, thiết bị, thẻ'], ['access', 'Thu hồi tài khoản, chữ ký số, mật khẩu dùng chung']] as const;

interface Settlement { salaryDays: number; salary: number; leaveDays: number; leave: number; advance: number; trainingRefund: number; other: number; note: string; insuranceClosed: boolean }
const SEPARATION = [{ value: 'RESIGN', label: 'Xin nghỉ việc' }, { value: 'DISMISS', label: 'Công ty chấm dứt hợp đồng' }, { value: 'END_CONTRACT', label: 'Hết hạn hợp đồng' }, { value: 'TRANSFER', label: 'Điều chuyển' }];
const STATE_BADGE: Record<string, { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }> = {
  APPROVED: { label: 'Giám đốc đã duyệt', tone: 'success' }, PENDING: { label: 'Chờ Giám đốc duyệt', tone: 'warning' }, REFUSED: { label: 'Bị từ chối', tone: 'danger' },
  DRAFT: { label: 'Chưa trình', tone: 'neutral' }, PAID: { label: 'Đã chi', tone: 'success' },
};

/** QT-NS-05: the decision with its notice and handover plan, the handover the head confirms, the settlement and the exit interview. */
function Leave({ p, base, onChanged }: { p: Person; base: string; onChanged: () => void }) {
  const l = p.leaving;
  const { data: staff } = useData<{ userId: string; name: string; state: string }[]>(p.canEdit && !l ? '/api/staff' : null);
  const [f, setF] = useState({ kind: 'RESIGN', noticeOn: new Date().toISOString().slice(0, 10), leftOn: '', reason: '', receiverId: '', plan: '' });
  const [hand, setHand] = useState(p.record.handover);
  const record = async () => { if ((await confirm(`Ghi ${p.name} nghỉ việc, làm việc đến hết ${vnDate(f.leftOn)}? Vị trí kết thúc ngày đó, tài khoản khoá lúc 18:00 ngày đó.`)) && (await send(`${base}/leave`, 'POST', { ...f, receiverId: f.receiverId || null }, 'Đã ghi nghỉ việc, trình Giám đốc duyệt'))) onChanged(); };
  const cancel = async () => { if ((await confirm('Huỷ ghi nghỉ việc? Các vị trí được giữ lại như cũ.')) && (await send(`${base}/leave/cancel`, 'POST', {}, 'Đã huỷ ghi nghỉ việc'))) onChanged(); };
  const tick = async (k: keyof Record_['handover'], v: boolean) => { const next = { ...hand, [k]: v }; setHand(next); await send(`${base}/handover`, 'PUT', next, 'Đã lưu bàn giao'); };
  const confirmHandover = async () => { if ((await confirm('Xác nhận đã bàn giao đủ công việc, hồ sơ, tài sản?')) && (await send(`${base}/handover/confirm`, 'POST', {}, 'Đã xác nhận bàn giao'))) onChanged(); };
  if (!l) {
    if (!p.canEdit) return null;
    const people = (staff ?? []).filter((x) => x.userId !== p.userId && x.state !== 'LEFT').map((x) => ({ value: x.userId, label: x.name }));
    return (
      <div className="flex max-w-3xl flex-col gap-3 rounded-lg border border-border bg-card p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Hình thức" htmlFor="lk"><Select id="lk" value={f.kind} options={SEPARATION} onChange={(v) => setF((x) => ({ ...x, kind: v }))} /></Field>
          <Field label="Ngày nhận đơn, quyết định" htmlFor="ln"><DatePicker id="ln" value={f.noticeOn} onChange={(v) => setF((x) => ({ ...x, noticeOn: v }))} /></Field>
          <Field label="Ngày làm việc cuối" htmlFor="left"><DatePicker id="left" value={f.leftOn} onChange={(v) => setF((x) => ({ ...x, leftOn: v }))} /></Field>
        </div>
        <Field label="Người nhận bàn giao" htmlFor="lr"><Select id="lr" value={f.receiverId || undefined} placeholder="Chọn người" options={people} onChange={(v) => setF((x) => ({ ...x, receiverId: v }))} /></Field>
        <Field label="Kế hoạch bàn giao" htmlFor="lp"><Textarea id="lp" rows={3} value={f.plan} onChange={(e) => setF((x) => ({ ...x, plan: e.target.value }))} /></Field>
        <Field label="Lý do" htmlFor="why"><Textarea id="why" rows={2} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
        <div><Button variant="primary" disabled={!f.leftOn || f.reason.trim().length < 2 || f.plan.trim().length < 5 || p.mine} onClick={record}><UserMinus />Ghi nghỉ việc, trình duyệt</Button></div>
      </div>
    );
  }
  const short = l.notice.given < l.notice.required;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-navy">{l.kindLabel}</h3>
          <Badge tone={STATE_BADGE[l.decision]!.tone}>{STATE_BADGE[l.decision]!.label}</Badge>
        </div>
        <div>Nhận đơn {vnDate(l.noticeOn)} · làm việc đến hết {vnDate(p.record.leftOn!)}</div>
        {l.notice.required > 0 && <div className={short ? 'text-danger' : 'text-muted'}>Báo trước {l.notice.given} ngày, luật yêu cầu {l.notice.required} ngày</div>}
        <div>Người nhận bàn giao: {l.receiver || '–'}</div>
        <div className="whitespace-pre-line text-muted">{l.plan}</div>
        {p.canEdit && <div className="pt-2"><Button size="sm" onClick={cancel}><Undo2 />Huỷ ghi nghỉ việc</Button></div>}
      </section>
      <section className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-navy">Bàn giao</h3>
          {l.handoverConfirmedAt ? <Badge tone="success">{l.handoverConfirmedBy} đã xác nhận</Badge> : p.canConfirmHandover && <Button size="sm" variant="primary" onClick={confirmHandover}>Xác nhận bàn giao</Button>}
        </div>
        {HANDOVER.map(([k, label]) => <Checkbox key={k} checked={hand[k]} onChange={(v) => p.canEdit && tick(k, v)}>{label}</Checkbox>)}
        {!p.active && <p className="text-sm text-muted">Tài khoản đã khoá.</p>}
      </section>
      {l.settlement && <SettlementCard l={l} base={base} canEdit={p.canEdit} onChanged={onChanged} />}
      {p.canEdit && <ExitCard l={l} base={base} onChanged={onChanged} />}
    </div>
  );
}

function SettlementCard({ l, base, canEdit, onChanged }: { l: NonNullable<Person['leaving']>; base: string; canEdit: boolean; onChanged: () => void }) {
  const [f, setF] = useState<Settlement>(l.settlement!);
  const editable = canEdit && (l.settlementState === 'DRAFT' || l.settlementState === 'REFUSED');
  const total = f.salary + f.leave - f.advance - f.trainingRefund - f.other;
  const money = (k: keyof Settlement, label: string) => <Field label={label} htmlFor={k}><MoneyInput id={k} disabled={!editable} value={f[k] as number} onChange={(v) => setF((x) => ({ ...x, [k]: v ?? 0 }))} /></Field>;
  const submit = async () => { if ((await confirm(`Trình quyết toán ${total < 0 ? 'thu lại' : 'chi'} ${formatMoney(Math.abs(total))}?`)) && (await send(`${base}/settlement`, 'PUT', f, 'Đã trình Kế toán trưởng kiểm, Giám đốc duyệt'))) onChanged(); };
  const paid = async () => { if (await send(`${base}/settlement/paid`, 'POST', {}, 'Đã ghi nhận chi')) onChanged(); };
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Quyết toán, hạn {vnDate(l.settleBy)}</h3>
        <Badge tone={STATE_BADGE[l.settlementState]!.tone}>{STATE_BADGE[l.settlementState]!.label}</Badge>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ngày công chưa trả lương" htmlFor="sd"><Input id="sd" type="number" step="0.5" disabled={!editable} value={String(f.salaryDays)} onChange={(e) => setF((x) => ({ ...x, salaryDays: Number(e.target.value) || 0 }))} /></Field>
        {money('salary', 'Tiền lương')}
        <Field label="Ngày phép chưa nghỉ" htmlFor="ld"><Input id="ld" type="number" step="0.5" disabled={!editable} value={String(f.leaveDays)} onChange={(e) => setF((x) => ({ ...x, leaveDays: Number(e.target.value) || 0 }))} /></Field>
        {money('leave', 'Tiền phép')}
        {money('advance', 'Trừ tạm ứng chưa hoàn')}
        {money('trainingRefund', 'Trừ hoàn phí đào tạo')}
        {money('other', 'Khấu trừ khác')}
      </div>
      <Checkbox checked={f.insuranceClosed} onChange={(v) => editable && setF((x) => ({ ...x, insuranceClosed: v }))}>Đã chốt sổ BHXH</Checkbox>
      <Field label="Ghi chú" htmlFor="snote"><Textarea id="snote" rows={2} disabled={!editable} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold text-navy">{total < 0 ? 'Thu lại' : 'Chi trả'} {formatMoney(Math.abs(total))}</span>
        {editable && <Button size="sm" variant="primary" onClick={submit}>Trình duyệt quyết toán</Button>}
        {l.settlementState === 'APPROVED' && <Button size="sm" onClick={paid}>Đã chi</Button>}
      </div>
    </section>
  );
}

function ExitCard({ l, base, onChanged }: { l: NonNullable<Person['leaving']>; base: string; onChanged: () => void }) {
  const [f, setF] = useState({ reasons: l.exit?.reasons ?? '', feedback: l.exit?.feedback ?? '', wouldReturn: l.exit?.wouldReturn ?? false, successor: l.exit?.successor ?? '' });
  return (
    <section className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy">Phỏng vấn thôi việc, hạn {vnDate(l.exitBy)}</h3>
        {l.exitOn && <Badge tone="success">Đã phỏng vấn {vnDate(l.exitOn)}</Badge>}
      </div>
      <Field label="Lý do nghỉ" htmlFor="er"><Textarea id="er" rows={2} value={f.reasons} onChange={(e) => setF((x) => ({ ...x, reasons: e.target.value }))} /></Field>
      <Field label="Góp ý cho Khối" htmlFor="ef"><Textarea id="ef" rows={2} value={f.feedback} onChange={(e) => setF((x) => ({ ...x, feedback: e.target.value }))} /></Field>
      <Field label="Người kế nhiệm, tuyển thay thế" htmlFor="es"><Input id="es" value={f.successor} onChange={(e) => setF((x) => ({ ...x, successor: e.target.value }))} /></Field>
      <Checkbox checked={f.wouldReturn} onChange={(v) => setF((x) => ({ ...x, wouldReturn: v }))}>Sẵn sàng quay lại làm việc</Checkbox>
      <div><Button size="sm" variant="primary" disabled={f.reasons.trim().length < 2} onClick={async () => { if (await send(`${base}/exit`, 'PUT', f, 'Đã lưu phỏng vấn thôi việc')) onChanged(); }}>Lưu</Button></div>
    </section>
  );
}

interface Goal { id: string; year: number | null; competencyId: string | null; title: string; method: keyof typeof METHOD; dueOn: string; evidence: string; doneOn: string | null; late: boolean }
const METHODS = Object.entries(METHOD).map(([value, label]) => ({ value, label }));

/** Phụ lục A §7.3: goals from the review's gaps, each with a method, a deadline and the proof it was reached. */
function Idp({ who, mine }: { who: string; mine: boolean }) {
  const { data, reload } = useData<{ canEdit: boolean; goals: Goal[] }>(`/api/competency/idp/${who}`);
  const [open, setOpen] = useState<Goal | 'new' | null>(null);
  if (!data) return <Skeleton className="h-48" />;
  const cols: Column<Goal>[] = [
    { id: 'title', header: 'Mục tiêu', value: (g) => g.title },
    { id: 'method', header: 'Cách học', value: (g) => METHOD[g.method] },
    { id: 'due', header: 'Hạn', kind: 'date', value: (g) => d(g.dueOn) },
    { id: 'evidence', header: 'Bằng chứng', value: (g) => g.evidence },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (g) => (g.doneOn ? <Badge tone="success">Đạt {d(g.doneOn)}</Badge> : g.late ? <Badge tone="danger">Quá hạn</Badge> : <Badge tone="info">Đang thực hiện</Badge>) },
  ];
  return (
    <div className="flex flex-col gap-3">
      {data.canEdit && <div><Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Thêm mục tiêu</Button></div>}
      <DataTable columns={cols} rows={data.goals} rowKey={(g) => g.id} onRowClick={data.canEdit || mine ? (g) => setOpen(g) : undefined} emptyText="Chưa có mục tiêu phát triển" />
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <GoalForm who={who} row={open === 'new' ? undefined : open} full={data.canEdit} onDone={() => { setOpen(null); reload(); }} />}
      </Dialog>
    </div>
  );
}

function GoalForm({ who, row, full, onDone }: { who: string; row?: Goal; full: boolean; onDone: () => void }) {
  const inSix = new Date(Date.now() + 182 * 86_400_000).toISOString().slice(0, 10);
  const { f, set, busy, save } = useForm({ title: row?.title ?? '', method: row?.method ?? 'ON_JOB', dueOn: row?.dueOn ?? inSix, evidence: row?.evidence ?? '', doneOn: row?.doneOn ?? '' }, row ? `/api/competency/idp/goal/${row.id}` : `/api/competency/idp/${who}`, row ? 'PUT' : 'POST', 'Đã lưu mục tiêu', onDone);
  return (
    <FormShell title={row ? row.title : 'Mục tiêu phát triển mới'} busy={busy} ok={f.title.trim().length >= 2 && !!f.dueOn} onSave={() => save({ ...f, competencyId: row?.competencyId ?? null, doneOn: f.doneOn || null })}>
      <Field label="Mục tiêu" htmlFor="gt"><Input id="gt" disabled={!full} value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Cách học" htmlFor="gm"><Select id="gm" value={f.method} options={METHODS} onChange={(v) => full && set({ method: v as Goal['method'] })} /></Field>
        <Field label="Hạn" htmlFor="gdue"><DatePicker id="gdue" disabled={!full} value={f.dueOn} onChange={(v) => set({ dueOn: v })} /></Field>
        <Field label="Ngày đạt" htmlFor="gdone"><DatePicker id="gdone" value={f.doneOn} onChange={(v) => set({ doneOn: v })} /></Field>
      </div>
      <Field label="Bằng chứng hoàn thành" htmlFor="gev"><Textarea id="gev" rows={2} value={f.evidence} onChange={(e) => set({ evidence: e.target.value })} /></Field>
    </FormShell>
  );
}

/** «Tạo mới» on the contracts list lands here with ?them=1: the new-contract form opens once. */
function OpenOnce({ when, run }: { when: string; run: () => void }) {
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (!q.get(when)) return;
    q.delete(when);
    window.history.replaceState(null, '', `${window.location.pathname}?${q}`);
    run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
