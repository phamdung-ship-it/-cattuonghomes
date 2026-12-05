'use client';

import { api, Badge, Button, Checkbox, confirm, DatePicker, Dialog, DialogContent, Field, Input, MultiSelect, PageHeader, prompt, SearchSelect, Select, Skeleton, Textarea, toast, useData, type Option } from '@home/ui';
import { ArrowLeft, Ban, Check, CheckCheck, FileDown, FolderInput, Hash, ListPlus, Pencil, Reply, Send, Sparkles, Stamp, Trash2, UserCheck } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Attachments } from '@/components/attachments';
import { KIND, KIND_OPTIONS, loadPeople, regNo, REPLACE_MODE, statusOf, SUPERSEDED, type LetterKind, type LetterRow, type LetterStatus } from '@/lib/office';
import { vnDate } from '@/lib/schedule';

interface Ref { id: string; number: string; subject: string; status: LetterStatus; direction: 'IN' | 'OUT'; seq: number | null; year: number | null }
interface Detail extends LetterRow {
  overdue: boolean;
  assignee: { id: string; name: string } | null; helpers: { id: string; name: string }[]; assignedBy: string | null; createdBy: string;
  replyTo: Ref | null; replies: Ref[]; record: { id: string; code: string; title: string } | null;
  suggested: { seat: string; title: string; reason: string; due: string; people: Option[] } | null;
  initials: { label: string; by: string; at: string | null; note: string; legal: boolean }[];
  signedScans: number;
  voids: { number: string; reason: string; voidedAt: string }[];
  replaces: { id: string; number: string; subject: string } | null;
  supersededBy: { id: string; number: string; subject: string } | null;
  tasks: Task[];
  can: Record<'addTask' | 'edit' | 'read' | 'assign' | 'done' | 'reply' | 'submit' | 'remove' | 'issue' | 'file' | 'attach' | 'number' | 'voidNumber' | 'signedScan', boolean>;
}
interface Task { id: string; assignee: { id: string; name: string }; department: string; ask: string; due: string; contribution: string; submittedAt: string | null; mine: boolean; canSubmit: boolean }
type Open = 'edit' | 'assign' | 'done' | 'issue' | 'file' | 'task' | Task | null;

const today = () => new Date().toISOString().slice(0, 10);
const refLabel = (r: Ref) => (r.direction === 'IN' ? `số đến ${regNo(r)}` : r.number || 'dự thảo');

/** One letter: what it is, who handles it, and the next step the person looking at it can take. */
export function LetterScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: l, reload } = useData<Detail>(`/api/office/letters/${id}`);
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  if (!l) return <><PageHeader title="Văn thư" /><Skeleton className="h-96" /></>;

  const post = async (path: string, ok: string, ask?: string) => {
    if (ask && !(await confirm(ask))) return;
    setBusy(true);
    try { await api(`/api/office/letters/${id}${path}`, { method: 'POST' }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  const remove = async () => {
    if (!(await confirm('Xoá dự thảo này?', { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/office/letters/${id}`, { method: 'DELETE' }); toast.success('Đã xoá'); router.push('/van-thu?tab=out'); } catch (e) { toast.error((e as Error).message); }
  };
  const done = () => { setOpen(null); reload(); };
  const voidNumber = async () => {
    const reason = await prompt(`Lý do hủy số ${l.number}`, { title: 'Hủy số', confirmLabel: 'Hủy số' });
    if (!reason) return;
    try { await api(`/api/office/letters/${id}/void-number`, { method: 'POST', body: { reason } }); toast.success('Đã hủy số, số này giữ trong sổ và không cấp lại'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const st = statusOf(l);
  const title = l.direction === 'IN' ? `Văn bản đến số ${regNo(l)}` : l.number || `Dự thảo ${KIND[l.kind].toLowerCase()}`;
  return (
    <>
      <PageHeader
        title={title}
        description={l.subject}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={l.overdue ? 'danger' : st.tone}>{l.overdue ? 'Quá hạn' : st.label}</Badge>
            {l.can.read && <Button size="sm" disabled={busy} onClick={() => post('/read', 'AI đã đọc xong')}><Sparkles />{l.read ? 'AI đọc lại' : 'AI đọc văn bản'}</Button>}
            {l.can.edit && <Button size="sm" onClick={() => (l.direction === 'IN' ? setOpen('edit') : router.push(`/van-thu/soan?id=${id}`))}><Pencil />Sửa</Button>}
            {l.can.remove && <Button size="sm" onClick={remove}><Trash2 />Xoá</Button>}
            {l.can.file && <Button size="sm" onClick={() => setOpen('file')}><FolderInput />Lưu vào hồ sơ</Button>}
            {l.can.reply && <Button size="sm" onClick={() => router.push(`/van-thu/soan?reply=${id}`)}><Reply />Soạn văn bản trả lời</Button>}
            {l.can.done && <Button size="sm" onClick={() => setOpen('done')}><CheckCheck />Xử lý xong</Button>}
            {l.can.assign && <Button size="sm" variant="primary" onClick={() => setOpen('assign')}><UserCheck />{l.assignee ? 'Giao lại' : 'Phân công'}</Button>}
            {l.can.submit && <Button size="sm" variant="primary" disabled={busy} onClick={() => post('/submit', 'Đã trình ký', `Trình ký ${KIND[l.kind].toLowerCase()} gửi ${l.counterpart}?`)}><Send />Trình ký</Button>}
            {l.direction === 'OUT' && <Button size="sm" onClick={() => window.open(`/api/office/letters/${id}/docx`, '_blank')}><FileDown />Tải Word</Button>}
            {l.can.voidNumber && <Button size="sm" onClick={voidNumber}><Ban />Hủy số</Button>}
            {l.can.number && <Button size="sm" variant={l.can.issue ? 'secondary' : 'primary'} disabled={busy} onClick={() => post('/number', 'Đã cấp số', 'Cấp số cho văn bản này? Số đã cấp chỉ hủy được, không cấp lại.')}><Hash />Cấp số</Button>}
            {l.can.issue && <Button size="sm" variant="primary" onClick={() => setOpen('issue')}><Stamp />{l.number ? 'Phát hành' : 'Cấp số, phát hành'}</Button>}
            <Button size="sm" onClick={() => router.push(`/van-thu?tab=${l.direction === 'IN' ? 'in' : 'out'}`)}><ArrowLeft />Văn thư</Button>
          </div>
        }
      />
      {l.direction === 'OUT' && <Progress l={l} />}
      {l.supersededBy && l.supersededMode && (
        <div className="mb-4 rounded-lg border border-warning/40 bg-warning/5 p-4 text-sm">
          <span className="font-medium text-navy">{SUPERSEDED[l.supersededMode]} từ {vnDate(l.supersededOn)}</span>
          <span className="text-muted"> bởi </span>
          <Link className="text-primary underline" href={`/van-thu/${l.supersededBy.id}`}>{l.supersededBy.number} · {l.supersededBy.subject}</Link>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="flex flex-col gap-4">
          {l.suggested && l.status === 'NEW' && l.can.assign && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-info/30 bg-info/5 p-4 text-sm">
              <div><span className="font-medium text-navy">AI đề xuất giao {l.suggested.title}</span><span className="text-muted"> · {l.suggested.reason}</span></div>
              <Button size="sm" onClick={() => setOpen('assign')}><UserCheck />Giao theo đề xuất</Button>
            </div>
          )}
          {l.summary && (
            <section className="rounded-lg border border-border bg-card p-4 text-sm">
              <h3 className="mb-1 flex items-center gap-1.5 font-semibold text-navy"><Sparkles className="size-4" />Tóm tắt</h3>
              <p className="whitespace-pre-line">{l.summary}</p>
            </section>
          )}
          {l.body && (
            <section className="rounded-lg border border-border bg-card p-4 text-sm">
              <h3 className="mb-1 font-semibold text-navy">Nội dung</h3>
              <p className="whitespace-pre-line">{l.body}</p>
            </section>
          )}
          {(l.tasks.length > 0 || l.can.addTask) && <Tasks l={l} onAdd={() => setOpen('task')} onSubmit={(t) => setOpen(t)} onChange={reload} />}
          {l.note && (
            <section className="rounded-lg border border-border bg-card p-4 text-sm">
              <h3 className="mb-1 font-semibold text-navy">Chỉ đạo, kết quả</h3>
              <p className="whitespace-pre-line">{l.note}</p>
            </section>
          )}
          <section className="rounded-lg border border-border bg-card p-4">
            <h3 className="mb-2 text-sm font-semibold text-navy">{l.direction === 'IN' ? 'Bản scan, tài liệu kèm' : 'Bản dự thảo, tài liệu kèm'}</h3>
            <Attachments ownerType="letter" ownerId={id} canEdit={l.can.attach} />
          </section>
          {l.direction === 'OUT' && (l.status === 'SIGNED' || l.status === 'CLOSED') && (
            <section className="rounded-lg border border-border bg-card p-4">
              <h3 className="mb-2 text-sm font-semibold text-navy">Bản đã ký (PDF scan hoặc file ký số)</h3>
              <Attachments ownerType="lettersigned" ownerId={id} canEdit={l.can.signedScan} onChange={reload} />
            </section>
          )}
        </div>
        <aside className="flex flex-col gap-2 self-start rounded-lg border border-border bg-card p-4 text-sm">
          <Info label="Loại">{KIND[l.kind]}</Info>
          {l.direction === 'IN' ? <Info label="Số đến">{regNo(l)} · {vnDate(l.receivedOn)}</Info> : null}
          <Info label="Số, ký hiệu">{l.number || '—'}</Info>
          <Info label="Ngày văn bản">{vnDate(l.issuedOn)}</Info>
          <Info label={l.direction === 'IN' ? 'Nơi gửi' : 'Nơi nhận'}>{l.counterpart}</Info>
          {l.entityCode && <Info label="Pháp nhân ban hành">{l.entityCode}</Info>}
          {l.projectCode && <Info label="Dự án">{l.projectCode}</Info>}
          {(l.urgent || l.confidential || l.fromState || l.legalReview) && (
            <div className="flex flex-wrap gap-1 py-1">
              {l.urgent && <Badge tone="danger">Khẩn</Badge>}
              {l.confidential && <Badge tone="violet">Mật</Badge>}
              {l.fromState && <Badge tone="info">Cơ quan nhà nước</Badge>}
              {l.legalReview && <Badge tone="info">Rà soát pháp lý</Badge>}
            </div>
          )}
          {l.routedAt && <Info label="Đã chuyển Pháp lý dự án, Pháp chế">{vnDate(l.routedAt.slice(0, 10))}</Info>}
          {l.assignee && <Info label="Chủ trì xử lý">{l.assignee.name}</Info>}
          {l.helpers.length > 0 && <Info label="Phối hợp">{l.helpers.map((h) => h.name).join(', ')}</Info>}
          {l.replyDue && <Info label="Hạn xử lý">{vnDate(l.replyDue)}</Info>}
          {l.assignedBy && <Info label="Người giao">{l.assignedBy}</Info>}
          <Info label={l.direction === 'IN' ? 'Người vào sổ' : 'Người soạn'}>{l.createdBy}</Info>
          {l.replaces && l.replaceMode && <Info label={REPLACE_MODE[l.replaceMode]}><Link className="text-primary underline" href={`/van-thu/${l.replaces.id}`}>{l.replaces.number} · {l.replaces.subject}</Link>{l.effectiveOn ? ` · hiệu lực ${vnDate(l.effectiveOn)}` : ''}</Info>}
          {l.voids.map((v) => <Info key={v.number} label="Số đã hủy">{v.number} · {v.reason}</Info>)}
          {l.requestId && <Info label="Trình ký"><Link className="text-primary underline" href={`/phe-duyet/${l.requestId}`}>Xem các bước duyệt</Link></Info>}
          {l.direction === 'OUT' && l.status === 'CLOSED' && <Info label="Phát hành">{l.stamped ? 'Đóng dấu' : 'Ký số'}</Info>}
          {l.replyTo && <Info label="Trả lời"><Link className="text-primary underline" href={`/van-thu/${l.replyTo.id}`}>{refLabel(l.replyTo)} · {l.replyTo.subject}</Link></Info>}
          {l.replies.map((r) => <Info key={r.id} label="Văn bản trả lời"><Link className="text-primary underline" href={`/van-thu/${r.id}`}>{refLabel(r)} · {statusOf(r).label}</Link></Info>)}
          {l.record && <Info label="Hồ sơ lưu trữ"><Link className="text-primary underline" href={`/ho-so-luu-tru/${l.record.id}`}>{l.record.code} · {l.record.title}</Link></Info>}
        </aside>
      </div>
      <Dialog open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open === 'edit' && <EditIn l={l} onDone={done} />}
        {open === 'assign' && <Assign l={l} onDone={done} />}
        {open === 'done' && <Done id={id} onDone={done} />}
        {open === 'issue' && <Issue l={l} onDone={done} />}
        {open === 'file' && <FileTo l={l} onDone={done} />}
        {open === 'task' && <AddTask l={l} onDone={done} />}
        {typeof open === 'object' && open && <SubmitTask t={open} onDone={done} />}
      </Dialog>
    </>
  );
}

/**
 * Legal spec v3 §2.5: checked, signed, numbered and issued are four different facts (QA 04/12: the number comes after the signature), each with who and when; the initials
 * (ký nháy) of the head and of Pháp chế are shown by name so nobody mistakes Pháp chế's check for the leader's signature.
 */
function Progress({ l }: { l: Detail }) {
  const signed = l.status === 'SIGNED' || l.status === 'CLOSED';
  const steps = [
    { label: 'Dự thảo', done: l.status !== 'DRAFT', note: l.createdBy },
    { label: 'Đã kiểm tra, ký nháy', done: l.initials.length > 0 || signed, note: l.initials.map((i) => `${i.by} (${i.legal ? 'Pháp chế' : i.label})`).join(', ') },
    { label: 'Đã ký', done: signed, note: l.signedAt ? `${vnDate(l.signedAt.slice(0, 10))}${l.signedScans ? ' · có bản ký' : ''}` : '' },
    { label: 'Đã cấp số', done: !!l.number, note: l.number },
    { label: 'Đã phát hành', done: l.status === 'CLOSED', note: l.status === 'CLOSED' ? vnDate(l.issuedOn) : '' },
  ];
  return (
    <ol className="mb-4 grid gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-5">
      {steps.map((s, i) => (
        <li key={s.label} className="flex items-start gap-2 text-sm">
          <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-xs ${s.done ? 'bg-success text-white' : 'border border-border text-muted'}`}>{s.done ? <Check className="size-3" /> : i + 1}</span>
          <span className="min-w-0"><span className={s.done ? 'font-medium text-navy' : 'text-muted'}>{s.label}</span>{s.done && s.note && <span className="block truncate text-xs text-muted" title={s.note}>{s.note}</span>}</span>
        </li>
      ))}
    </ol>
  );
}

/** L18: what each department was asked for and what it handed in; the reply is compiled once all are in. */
function Tasks({ l, onAdd, onSubmit, onChange }: { l: Detail; onAdd: () => void; onSubmit: (t: Task) => void; onChange: () => void }) {
  const remove = async (t: Task) => {
    if (!(await confirm(`Xoá việc giao ${t.department || t.assignee.name}?`, { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/office/letter-tasks/${t.id}`, { method: 'DELETE' }); toast.success('Đã xoá'); onChange(); } catch (e) { toast.error((e as Error).message); }
  };
  const left = l.tasks.filter((t) => !t.submittedAt).length;
  return (
    <section className="rounded-lg border border-border bg-card p-4 text-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-navy">Phòng ban cung cấp số liệu{l.tasks.length > 0 && <span className="font-normal text-muted"> · {left ? `còn ${left}/${l.tasks.length} phần chờ nộp` : 'đã nộp đủ'}</span>}</h3>
        {l.can.addTask && <Button size="sm" onClick={onAdd}><ListPlus />Giao phòng ban</Button>}
      </div>
      <ul className="flex flex-col divide-y divide-border">
        {l.tasks.map((t) => (
          <li key={t.id} className="flex flex-col gap-1 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span><span className="font-medium text-navy">{t.department || t.assignee.name}</span><span className="text-muted"> · {t.assignee.name} · hạn {vnDate(t.due)}</span></span>
              <span className="flex items-center gap-2">
                <Badge tone={t.submittedAt ? 'success' : 'warning'}>{t.submittedAt ? 'Đã nộp' : 'Chờ nộp'}</Badge>
                {t.canSubmit && <Button size="sm" variant={t.submittedAt ? 'secondary' : 'primary'} onClick={() => onSubmit(t)}><Send />{t.submittedAt ? 'Nộp lại' : 'Nộp số liệu'}</Button>}
                {l.can.addTask && !t.submittedAt && <Button size="sm" onClick={() => remove(t)}><Trash2 />Xoá</Button>}
              </span>
            </div>
            <div className="text-muted">{t.ask}</div>
            {t.contribution && <p className="whitespace-pre-line text-navy">{t.contribution}</p>}
            {(t.submittedAt || t.mine) && <Attachments ownerType="lettertask" ownerId={t.id} canEdit={t.canSubmit} />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function AddTask({ l, onDone }: { l: Detail; onDone: () => void }) {
  const [f, setF] = useState({ assigneeId: '', assignee: '', department: '', ask: '', due: l.replyDue ?? '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/office/letters/${l.id}/tasks`, { method: 'POST', body: { assigneeId: f.assigneeId, department: f.department, ask: f.ask, due: f.due } }); toast.success('Đã giao, phòng ban đã có thông báo'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Giao phòng ban cung cấp số liệu" footer={<Button variant="primary" disabled={busy || !f.assigneeId || !f.due || f.ask.trim().length < 2} onClick={save}>Giao</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Người phụ trách" htmlFor="ta"><SearchSelect id="ta" value={f.assigneeId} label={f.assignee} load={loadPeople} onChange={(v, o) => setF((x) => ({ ...x, assigneeId: v ?? '', assignee: o?.label ?? '' }))} /></Field>
        <Field label="Phòng ban" htmlFor="td"><Input id="td" placeholder="Kế toán, Kinh doanh…" value={f.department} onChange={(e) => setF((x) => ({ ...x, department: e.target.value }))} /></Field>
        <Field label="Nội dung cần cung cấp" htmlFor="tk"><Textarea id="tk" rows={3} value={f.ask} onChange={(e) => setF((x) => ({ ...x, ask: e.target.value }))} /></Field>
        <Field label="Hạn nộp" htmlFor="tu"><DatePicker id="tu" value={f.due} onChange={(v) => setF((x) => ({ ...x, due: v }))} /></Field>
      </div>
    </DialogContent>
  );
}

function SubmitTask({ t, onDone }: { t: Task; onDone: () => void }) {
  const [text, setText] = useState(t.contribution);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/office/letter-tasks/${t.id}/submit`, { method: 'POST', body: { contribution: text } }); toast.success('Đã nộp, người giao việc đã có thông báo'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Nộp số liệu" footer={<Button variant="primary" disabled={busy || text.trim().length < 2} onClick={save}><Send />Nộp</Button>}>
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">{t.ask}</p>
        <Field label="Số liệu, báo cáo" htmlFor="tc"><Textarea id="tc" rows={8} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Attachments ownerType="lettertask" ownerId={t.id} canEdit />
      </div>
    </DialogContent>
  );
}

function Info({ label, children }: { label: string; children: ReactNode }) {
  return <div><div className="text-xs text-muted">{label}</div><div className="text-navy">{children}</div></div>;
}

function EditIn({ l, onDone }: { l: Detail; onDone: () => void }) {
  const { data: projects } = useData<{ code: string; name: string; displayName?: string | null }[]>('/api/schedule/projects?all=1');
  const [f, setF] = useState({ receivedOn: l.receivedOn ?? l.issuedOn, number: l.number, issuedOn: l.issuedOn, counterpart: l.counterpart, subject: l.subject, kind: l.kind, projectCode: l.projectCode ?? '', fromState: l.fromState, urgent: l.urgent, confidential: l.confidential, note: l.note });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const save = async () => {
    setBusy(true);
    try { await api(`/api/office/letters/${l.id}/in`, { method: 'PUT', body: { ...f, projectCode: f.projectCode || null } }); toast.success('Đã lưu'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Sửa văn bản đến" size="lg" footer={<Button variant="primary" disabled={busy || f.counterpart.trim().length < 2 || f.subject.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Ngày đến" htmlFor="rv"><DatePicker id="rv" value={f.receivedOn} onChange={(v) => set({ receivedOn: v })} /></Field>
        <Field label="Loại văn bản" htmlFor="kd"><Select id="kd" value={f.kind} options={KIND_OPTIONS} onChange={(v) => set({ kind: v as LetterKind })} /></Field>
        <Field label="Số, ký hiệu" htmlFor="nb"><Input id="nb" value={f.number} onChange={(e) => set({ number: e.target.value })} /></Field>
        <Field label="Ngày văn bản" htmlFor="is"><DatePicker id="is" value={f.issuedOn} onChange={(v) => set({ issuedOn: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Nơi gửi" htmlFor="cp"><Input id="cp" value={f.counterpart} onChange={(e) => set({ counterpart: e.target.value })} /></Field></div>
        <div className="sm:col-span-2"><Field label="Trích yếu" htmlFor="sj"><Input id="sj" value={f.subject} onChange={(e) => set({ subject: e.target.value })} /></Field></div>
        <Field label="Dự án" htmlFor="pj"><Select id="pj" value={f.projectCode} options={[{ value: '', label: 'Không thuộc dự án' }, ...(projects ?? []).map((p) => ({ value: p.code, label: p.displayName ?? p.name, hint: p.code }))]} onChange={(v) => set({ projectCode: v })} /></Field>
        <div className="flex flex-wrap items-end gap-4 pb-2">
          <Checkbox checked={f.fromState} onChange={(v) => set({ fromState: v })}>Cơ quan nhà nước</Checkbox>
          <Checkbox checked={f.urgent} onChange={(v) => set({ urgent: v })}>Khẩn</Checkbox>
          <Checkbox checked={f.confidential} onChange={(v) => set({ confidential: v })}>Mật</Checkbox>
        </div>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="nt"><Textarea id="nt" rows={3} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
    </DialogContent>
  );
}

/** Step 2: the handler, those who help, and the date; the AI's choice is filled in when nobody has been named yet. */
function Assign({ l, onDone }: { l: Detail; onDone: () => void }) {
  const { data: people } = useData<Option[]>('/api/meetings/people?q=');
  const first = l.assignee ?? (l.suggested?.people[0] ? { id: l.suggested.people[0].value, name: l.suggested.people[0].label } : null);
  const [f, setF] = useState({ assigneeId: first?.id ?? '', assignee: first?.name ?? '', helperIds: l.helpers.map((h) => h.id), due: l.replyDue ?? l.suggested?.due ?? '', note: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/office/letters/${l.id}/assign`, { method: 'POST', body: { assigneeId: f.assigneeId, helperIds: f.helperIds, due: f.due, note: f.note } }); toast.success('Đã giao, người xử lý đã có thông báo'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Phân công xử lý" footer={<Button variant="primary" disabled={busy || !f.assigneeId || !f.due} onClick={save}>Giao</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Chủ trì xử lý" htmlFor="as"><SearchSelect id="as" value={f.assigneeId} label={f.assignee} load={loadPeople} onChange={(v, o) => setF((x) => ({ ...x, assigneeId: v ?? '', assignee: o?.label ?? '' }))} /></Field>
        <Field label="Phối hợp" htmlFor="hp"><MultiSelect id="hp" value={f.helperIds} options={(people ?? []).filter((p) => p.value !== f.assigneeId)} onChange={(v) => setF((x) => ({ ...x, helperIds: v }))} /></Field>
        <Field label="Hạn xử lý" htmlFor="du"><DatePicker id="du" value={f.due} onChange={(v) => setF((x) => ({ ...x, due: v }))} /></Field>
        <Field label="Ý kiến chỉ đạo" htmlFor="no"><Textarea id="no" rows={3} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
      </div>
    </DialogContent>
  );
}

function Done({ id, onDone }: { id: string; onDone: () => void }) {
  const [result, setResult] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/office/letters/${id}/done`, { method: 'POST', body: { result } }); toast.success('Đã đóng văn bản'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Xử lý xong" footer={<Button variant="primary" disabled={busy || result.trim().length < 2} onClick={save}>Lưu</Button>}>
      <Field label="Kết quả xử lý" htmlFor="rs"><Textarea id="rs" rows={4} value={result} onChange={(e) => setResult(e.target.value)} /></Field>
    </DialogContent>
  );
}

/** Step 4: sealed (into the seal book) or signed digitally; numbered now unless Hành chính numbered it before the signature. */
function Issue({ l, onDone }: { l: Detail; onDone: () => void }) {
  const [f, setF] = useState({ issuedOn: today(), stamped: true, copies: '1' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ number: string }>(`/api/office/letters/${l.id}/issue`, { method: 'POST', body: { issuedOn: f.issuedOn, stamped: f.stamped, copies: Number(f.copies) } }); toast.success(`Đã phát hành ${r.number}`); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title={l.number ? `Phát hành ${l.number}` : 'Cấp số, phát hành'} footer={<Button variant="primary" disabled={busy} onClick={save}><Stamp />Phát hành</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Ngày phát hành" htmlFor="io"><DatePicker id="io" value={f.issuedOn} onChange={(v) => setF((x) => ({ ...x, issuedOn: v }))} /></Field>
        <Field label="Hình thức" htmlFor="ik"><Select id="ik" value={f.stamped ? 'stamp' : 'digital'} options={[{ value: 'stamp', label: 'Bản giấy, đóng dấu' }, { value: 'digital', label: 'Ký số' }]} onChange={(v) => setF((x) => ({ ...x, stamped: v === 'stamp' }))} /></Field>
        {f.stamped && <Field label="Số bản đóng dấu" htmlFor="ic"><Input id="ic" type="number" min={1} value={f.copies} onChange={(e) => setF((x) => ({ ...x, copies: e.target.value }))} /></Field>}
      </div>
    </DialogContent>
  );
}

function FileTo({ l, onDone }: { l: Detail; onDone: () => void }) {
  const year = Number((l.receivedOn ?? l.issuedOn).slice(0, 4));
  const { data } = useData<{ records: { id: string; code: string; title: string; state: string }[] }>(`/api/office/records?year=${year}`);
  const [recordId, setRecordId] = useState(l.recordId ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/office/letters/${l.id}/record`, { method: 'PUT', body: { recordId: recordId || null } }); toast.success(recordId ? 'Đã lưu vào hồ sơ' : 'Đã gỡ khỏi hồ sơ'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  const options = (data?.records ?? []).filter((r) => r.state === 'OPEN' || r.id === l.recordId).map((r) => ({ value: r.id, label: r.title, hint: r.code }));
  return (
    <DialogContent title="Lưu vào hồ sơ" footer={<Button variant="primary" disabled={busy} onClick={save}>Lưu</Button>}>
      <Field label={`Hồ sơ năm ${year}`} htmlFor="rc"><Select id="rc" value={recordId} options={[{ value: '', label: 'Chưa lưu vào hồ sơ' }, ...options]} onChange={setRecordId} /></Field>
    </DialogContent>
  );
}
