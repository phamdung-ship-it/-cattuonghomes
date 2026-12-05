'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MultiSelect, prompt, RecordSheet, Select, Sheet, SheetContent, Skeleton, Textarea, toast, useData, type Option } from '@home/ui';
import { CalendarPlus, Check, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { FileLink } from '@/components/file-link';
import { DOC_KINDS, dueText, EXT_STATUS, ISSUE_KINDS, issueLabel, ITEM_KIND, ITEM_SOURCE, ITEM_STATE, isLate, lateText, PAPER_FORM, PHASES, sheetTitle, STEP_STATUS, type Extension, type Item, type ItemKind, type Step } from '@/lib/legal-plan';
import { loadSeats, seatOptions } from '@/lib/people';
import { vnDate } from '@/lib/schedule';

const d = (v: string | null | undefined) => (v ? vnDate(v) : '—');
const STATUS_OPTIONS: Option[] = Object.entries(STEP_STATUS).map(([value, s]) => ({ value, label: s.label }));
const KIND_OPTIONS: Option[] = Object.entries(ITEM_KIND).map(([value, label]) => ({ value, label }));

type Detail = Step & { depSteps: { id: string; name: string; status: Step['status'] }[]; nextSteps: { id: string; name: string; status: Step['status'] }[]; items: Item[]; extensions: Extension[]; canEdit: boolean; canApprove: boolean };

/** The step drawer every legal screen opens: dates, what it waits on, its papers, why it is stuck, extensions. */
export function StepSheet({ project, stepId, onClose, onOpen, onChanged }: { project: string; stepId: string | null; onClose: () => void; onOpen: (id: string) => void; onChanged: () => void }) {
  const base = `/api/projects/${project}/legal-plan`;
  const { data: s, reload } = useData<Detail>(stepId ? `${base}/steps/${stepId}` : null);
  const changed = () => { reload(); onChanged(); };
  return (
    <Sheet open={!!stepId} onOpenChange={(v) => !v && onClose()}>
      {stepId && (
        <SheetContent size="lg" title={s ? `${s.seq ? `${s.seq}. ` : ''}${s.name}` : 'Chi tiết công việc'} description={s ? [sheetTitle(s.sheet), s.section].filter(Boolean).join(' › ') : undefined}>
          {!s || s.id !== stepId ? <Skeleton className="h-96" /> : <Body s={s} base={base} onOpen={onOpen} onChanged={changed} onDeleted={() => { onClose(); onChanged(); }} />}
        </SheetContent>
      )}
    </Sheet>
  );
}

function Section({ title, actions, children }: { title: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <div className="mb-2 flex items-center gap-2"><h3 className="flex-1 text-sm font-semibold text-navy">{title}</h3>{actions}</div>
      {children}
    </section>
  );
}

function Body({ s, base, onOpen, onChanged, onDeleted }: { s: Detail; base: string; onOpen: (id: string) => void; onChanged: () => void; onDeleted: () => void }) {
  const [edit, setEdit] = useState(false);
  const [item, setItem] = useState<Item | 'new' | null>(null);
  const [cause, setCause] = useState(false);
  const [ext, setExt] = useState<{ itemId: string | null; name: string; due: string | null } | null>(null);
  const run = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); onChanged(); } catch (e) { toast.error((e as Error).message); } };
  const remove = async () => {
    const reason = await prompt('Lý do xoá công việc', { confirmLabel: 'Xoá', danger: true });
    if (reason) await run(api(`${base}/steps/${s.id}?reason=${encodeURIComponent(reason)}`, { method: 'DELETE' }).then(onDeleted), 'Đã xoá công việc');
  };
  const overdue = s.open && (isLate(s) || s.overdueN > 0);
  const pending = s.extensions.filter((e) => e.status === 'PENDING');
  const rows = [
    { k: 'Bắt đầu', plan: s.planStart, base: s.baselineStart, actual: s.actualStart },
    { k: 'Nộp hồ sơ', plan: s.planSubmit, base: null, actual: s.actualSubmit },
    { k: 'Có kết quả', plan: s.planEnd, base: s.baselineEnd, actual: s.actualEnd },
  ];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={STEP_STATUS[s.status].tone}>{STEP_STATUS[s.status].label}</Badge>
        {s.open && s.late > 0 && <Badge tone={isLate(s) ? 'danger' : 'warning'}>{lateText(s)}</Badge>}
        {s.fixed && <Badge tone="violet">Giữ cố định ngày</Badge>}
      </div>
      <Section title="Kế hoạch · gốc · thực tế" actions={s.canEdit && <><Button size="sm" onClick={() => setEdit(true)}><Pencil />Sửa công việc</Button>{s.status === 'TODO' && <Button size="sm" variant="ghost" onClick={remove}><Trash2 />Xoá</Button>}</>}>
        {/* short list: the three dates of one step */}
        <DataTable rows={rows} rowKey={(r) => r.k} columns={[
          { id: 'k', header: 'Mốc của công việc', value: (r) => r.k },
          { id: 'plan', header: 'Kế hoạch', kind: 'date', value: (r) => d(r.plan) },
          { id: 'base', header: 'Kế hoạch gốc', kind: 'date', value: (r) => d(r.base) },
          { id: 'actual', header: 'Thực tế', kind: 'date', value: (r) => d(r.actual) },
        ]} />
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted">Người phụ trách</dt><dd>{s.owner ?? 'Chưa giao'}</dd>
          <dt className="text-muted">Cơ quan</dt><dd>{s.agency || '—'}</dd>
          <dt className="text-muted">Thời hạn giải quyết</dt><dd>{s.procDays ? `${s.procDays} ${s.workdays ? 'ngày làm việc' : 'ngày'}` : '—'}</dd>
          <dt className="text-muted">Chuẩn bị hồ sơ</dt><dd>{s.prepDays ? `${s.prepDays} ngày` : '—'}</dd>
          <dt className="text-muted">Hồ sơ bắt buộc</dt><dd>{s.reqN ? `${s.reqOk}/${s.reqN} đã có` : 'Không có'}</dd>
          <dt className="text-muted">Giai đoạn</dt><dd>{PHASES.find((p) => p.value === s.phase)?.label ?? s.phase}</dd>
        </dl>
        {s.note && <p className="mt-2 text-sm text-text-2">{s.note}</p>}
      </Section>

      <Section title="Phải xong trước">
        {s.depSteps.length ? s.depSteps.map((x) => <LinkRow key={x.id} name={x.name} status={x.status} onClick={() => onOpen(x.id)} />) : <p className="text-sm text-muted">Không phụ thuộc công việc nào.</p>}
        {s.nextSteps.length > 0 && <p className="mt-2 text-xs text-muted">{s.nextSteps.length} công việc phía sau đang chờ: {s.nextSteps.map((x) => x.name).join('; ')}</p>}
      </Section>

      <Section title="Hồ sơ của công việc" actions={<><Link href={`/phap-ly/checklist?buoc=${s.id}`} className="text-sm text-primary hover:underline">Mở ở Checklist hồ sơ</Link>{s.canEdit && <Button size="sm" onClick={() => setItem('new')}><Plus />Thêm hồ sơ</Button>}</>}>
        {(['DRAFT', 'INPUT', 'RESULT'] as ItemKind[]).map((k) => {
          const L = s.items.filter((i) => i.kind === k);
          if (!L.length) return null;
          return (
            <div key={k} className="mb-3">
              <h4 className="mb-1 text-xs font-semibold uppercase text-muted">{ITEM_KIND[k]} ({L.filter((i) => i.ok).length}/{L.length})</h4>
              {L.map((i) => <PaperRow key={i.id} i={i} canEdit={s.canEdit} base={base} onChanged={onChanged} onEdit={() => setItem(i)} onExtend={s.open && i.state === 'OVERDUE' && i.ext?.status !== 'PENDING' && s.canEdit ? () => setExt({ itemId: i.id, name: i.name, due: i.due }) : undefined} />)}
            </div>
          );
        })}
        {!s.items.length && <p className="text-sm text-muted">Công việc chưa có danh mục hồ sơ.</p>}
      </Section>

      <Section title="Nguyên nhân quá hạn · vướng ở đâu" actions={s.canEdit && <Button size="sm" onClick={() => setCause(true)}><Pencil />{s.issueKind ? 'Sửa nguyên nhân' : 'Ghi nguyên nhân'}</Button>}>
        {s.issueKind ? (
          <p className="text-sm"><Badge tone="warning">{issueLabel(s.issueKind)}</Badge> {s.issueText}{s.issueSince && <span className="text-muted"> · từ {d(s.issueSince)}</span>}</p>
        ) : <p className={overdue ? 'text-sm text-danger' : 'text-sm text-muted'}>{overdue ? 'Đã quá hạn mà chưa ai ghi nguyên nhân.' : 'Chưa ghi vướng mắc.'}</p>}
        {s.items.filter((i) => i.issueKind).map((i) => <p key={i.id} className="mt-1 text-xs text-text-2">{i.name}: {issueLabel(i.issueKind)} {i.issueText}</p>)}
      </Section>

      <Section title="Gia hạn" actions={s.canEdit && s.open && !pending.some((e) => !e.itemId) && <Button size="sm" onClick={() => setExt({ itemId: null, name: `Cả công việc: ${s.name}`, due: s.planEnd })}><CalendarPlus />Đề xuất gia hạn cả công việc</Button>}>
        {s.extensions.length ? s.extensions.map((e) => <ExtensionRow key={e.id} e={e} base={base} onChanged={onChanged} />) : <p className="text-sm text-muted">Chưa có đề xuất gia hạn.</p>}
      </Section>

      <Sheet open={edit} onOpenChange={setEdit}>{edit && <StepForm base={base} step={s} onDone={() => { setEdit(false); onChanged(); }} />}</Sheet>
      <Sheet open={!!item} onOpenChange={(v) => !v && setItem(null)}>{item && <ItemForm base={base} stepId={s.id} item={item === 'new' ? null : item} onDone={() => { setItem(null); onChanged(); }} />}</Sheet>
      <CauseDialog open={cause} base={base} step={s} onDone={() => { setCause(false); onChanged(); }} onClose={() => setCause(false)} />
      <ExtendDialog target={ext} base={base} stepId={s.id} onClose={() => setExt(null)} onDone={() => { setExt(null); onChanged(); }} />
    </>
  );
}

function LinkRow({ name, status, onClick }: { name: string; status: Step['status']; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-2">
      <span className="min-w-0 flex-1 truncate">{name}</span><Badge tone={STEP_STATUS[status].tone}>{STEP_STATUS[status].label}</Badge>
    </button>
  );
}

/** One paper: tick it as on file, attach its scan, or see why it is late. A file on it counts as on file. */
export function PaperRow({ i, canEdit, base, onChanged, onEdit, onExtend, showStep }: { i: Item; canEdit: boolean; base: string; onChanged: () => void; onEdit?: () => void; onExtend?: () => void; showStep?: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const act = async (p: () => Promise<unknown>, ok: string) => { setBusy(true); try { await p(); toast.success(ok); onChanged(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  const upload = (files: FileList | null) => files?.length && act(async () => {
    for (const f of Array.from(files)) {
      const form = new FormData();
      form.set('ownerType', 'legalitem');
      form.set('ownerId', i.id);
      form.set('file', f);
      await api('/upload/files', { method: 'POST', body: form });
    }
    if (picker.current) picker.current.value = '';
  }, 'Đã tải hồ sơ lên');
  const unlink = async (f: { id: string; name: string }) => (await confirm(`Gỡ tệp «${f.name}» khỏi hồ sơ?`, { danger: true, confirmLabel: 'Gỡ tệp' })) && act(() => api(`/api/files/${f.id}`, { method: 'DELETE' }), 'Đã gỡ tệp');
  const st = ITEM_STATE[i.state];
  return (
    <div className="flex items-start gap-3 border-b border-border py-2 last:border-0">
      <div className="pt-0.5">{canEdit && !i.files.length ? <Checkbox checked={i.done} disabled={busy} onChange={(v) => act(() => api(`${base}/items/${i.id}/done`, { method: 'POST', body: { done: v } }), v ? 'Đã đánh dấu có' : 'Đã bỏ đánh dấu')}><span className="sr-only">Đã có</span></Checkbox>
        : <span className={i.ok ? 'text-success' : i.state === 'OVERDUE' ? 'text-danger' : 'text-faint'}>{i.ok ? <Check className="size-4" /> : <X className="size-4" />}</span>}</div>
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex flex-wrap items-center gap-1.5">
          {i.supplement && <Badge tone="info">Bổ sung</Badge>}
          <span className="font-medium text-navy">{i.name}</span>{!i.required && <span className="text-muted">(nếu có)</span>}
        </div>
        {showStep && <p className="truncate text-xs text-muted">{i.seq ? `${i.seq}. ` : ''}{i.step}</p>}
        <p className="text-xs text-text-2">{[ITEM_SOURCE[i.source], i.basis && `Căn cứ: ${i.basis}`, i.refText && `Văn bản đã có: ${i.refText}`].filter(Boolean).join(' · ')}</p>
        {i.supplement && <p className="text-xs text-text-2">Lý do: {i.reason}{i.requestedBy && ` · Yêu cầu: ${i.requestedBy}`}{i.startOn && ` · Làm từ ${d(i.startOn)}`}</p>}
        {i.issueText && <p className="text-xs text-warning">Vướng: {i.issueText}</p>}
        {i.files.map((f) => (
          <span key={f.id} className="mr-3 inline-flex items-center gap-1 text-xs"><FileLink id={f.id} name={f.name} />{canEdit && <button type="button" aria-label={`Gỡ tệp ${f.name}`} onClick={() => unlink(f)} className="text-faint hover:text-danger"><X className="size-3" /></button>}</span>
        ))}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <Badge tone={st.tone}>{dueText(i, vnDate)}</Badge>
        {!i.ok && i.ext?.status === 'PENDING' && <Badge tone="warning">Chờ duyệt gia hạn → {d(i.ext.newDue)}</Badge>}
        <div className="flex gap-1">
          {canEdit && <><input ref={picker} type="file" multiple hidden onChange={(e) => upload(e.target.files)} /><Button size="sm" variant="ghost" disabled={busy} onClick={() => picker.current?.click()}><Upload />{i.files.length ? 'Thêm tệp' : 'Tải hồ sơ'}</Button></>}
          {onExtend && <Button size="sm" variant="ghost" onClick={onExtend}><CalendarPlus />Gia hạn</Button>}
          {canEdit && onEdit && <Button size="sm" variant="ghost" aria-label={`Sửa hồ sơ ${i.name}`} onClick={onEdit}><Pencil /></Button>}
        </div>
      </div>
    </div>
  );
}

function ExtensionRow({ e, base, onChanged }: { e: Extension; base: string; onChanged: () => void }) {
  const [decide, setDecide] = useState(false);
  const withdraw = async () => {
    if (!(await confirm('Rút đề xuất gia hạn này?', { confirmLabel: 'Rút đề xuất' }))) return;
    try { await api(`${base}/extensions/${e.id}/withdraw`, { method: 'POST' }); toast.success('Đã rút đề xuất'); onChanged(); } catch (x) { toast.error((x as Error).message); }
  };
  return (
    <div className="border-b border-border py-2 text-sm last:border-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={EXT_STATUS[e.status].tone}>{EXT_STATUS[e.status].label}</Badge>
        <b className="text-navy">{e.item ?? 'Cả công việc'}</b>
        <span className="text-muted">{d(e.oldDue)} → {d(e.newDue)}{e.requester && ` · ${e.requester}`}</span>
      </div>
      <p className="text-xs text-text-2">Lý do: {e.reason}{e.decisionNote && ` · Ý kiến: ${e.decisionNote}`}</p>
      {(e.canDecide || e.canWithdraw) && <div className="mt-1 flex gap-2">{e.canWithdraw && <Button size="sm" variant="ghost" onClick={withdraw}>Rút đề xuất</Button>}{e.canDecide && <Button size="sm" variant="primary" onClick={() => setDecide(true)}>Duyệt / từ chối</Button>}</div>}
      <DecideDialog e={decide ? e : null} base={base} onClose={() => setDecide(false)} onDone={() => { setDecide(false); onChanged(); }} />
    </div>
  );
}

/** «Duyệt / từ chối»: the approver may set another new date; refusing needs a reason. */
export function DecideDialog({ e, base, onClose, onDone }: { e: Extension | null; base: string; onClose: () => void; onDone: () => void }) {
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setDue(e?.newDue ?? ''); setNote(''); }, [e]);
  const send = async (approve: boolean) => {
    setBusy(true);
    try { await api(`${base}/extensions/${e!.id}/decide`, { method: 'POST', body: { approve, newDue: approve ? due || null : null, note } }); toast.success(approve ? 'Đã duyệt gia hạn' : 'Đã từ chối gia hạn'); onDone(); } catch (x) { toast.error((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <Dialog open={!!e} onOpenChange={(v) => !v && onClose()}>
      {e && (
        <DialogContent title="Duyệt đề xuất gia hạn" description={`${e.item ?? 'Cả công việc'} · ${e.step}`} footer={<><Button disabled={busy || !note.trim()} onClick={() => send(false)}>Từ chối</Button><Button variant="primary" disabled={busy || !due} onClick={() => send(true)}>Duyệt</Button></>}>
          <p className="mb-3 text-sm text-text-2">Lý do: {e.reason}</p>
          <div className="grid gap-3">
            <Field label="Hạn mới" htmlFor="ext-due"><DatePicker id="ext-due" value={due} onChange={setDue} /></Field>
            <Field label="Ý kiến (bắt buộc khi từ chối)" htmlFor="ext-note"><Textarea id="ext-note" rows={3} value={note} onChange={(x) => setNote(x.target.value)} /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

function ExtendDialog({ target, base, stepId, onClose, onDone }: { target: { itemId: string | null; name: string; due: string | null } | null; base: string; stepId: string; onClose: () => void; onDone: () => void }) {
  const [due, setDue] = useState('');
  const [reason, setReason] = useState('');
  useEffect(() => { setDue(''); setReason(''); }, [target]);
  const send = async () => {
    try { await api(`${base}/extensions`, { method: 'POST', body: { stepId, itemId: target!.itemId, newDue: due, reason } }); toast.success('Đã gửi đề xuất gia hạn'); onDone(); } catch (x) { toast.error((x as Error).message); }
  };
  return (
    <Dialog open={!!target} onOpenChange={(v) => !v && onClose()}>
      {target && (
        <DialogContent title="Đề xuất gia hạn" description={`${target.name} · hạn hiện tại ${d(target.due)}`} footer={<Button variant="primary" disabled={!due || reason.trim().length < 5} onClick={send}>Gửi đề xuất</Button>}>
          <div className="grid gap-3">
            <Field label="Hạn mới" htmlFor="ext-new"><DatePicker id="ext-new" value={due} onChange={setDue} /></Field>
            <Field label="Giải trình" htmlFor="ext-why"><Textarea id="ext-why" rows={3} value={reason} onChange={(x) => setReason(x.target.value)} /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

function CauseDialog({ open, base, step, onClose, onDone }: { open: boolean; base: string; step: Step; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  useEffect(() => { setKind(step.issueKind ?? ''); setText(step.issueText); }, [open, step]);
  const save = async (k: string | null) => {
    try { await api(`${base}/issues`, { method: 'PUT', body: { stepId: step.id, issueKind: k, issueText: k ? text : '' } }); toast.success(k ? 'Đã ghi nguyên nhân' : 'Đã xoá nguyên nhân'); onDone(); } catch (x) { toast.error((x as Error).message); }
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      {open && (
        <DialogContent title="Nguyên nhân quá hạn · vướng ở đâu" footer={<>{step.issueKind && <Button onClick={() => save(null)}>Xoá nguyên nhân</Button>}<Button variant="primary" disabled={!kind} onClick={() => save(kind)}>Lưu</Button></>}>
          <div className="grid gap-3">
            <Field label="Nguyên nhân" htmlFor="cause-kind"><Select id="cause-kind" value={kind || undefined} options={ISSUE_KINDS} onChange={setKind} /></Field>
            <Field label="Vướng ở đâu / tình trạng" htmlFor="cause-text"><Textarea id="cause-text" rows={3} value={text} onChange={(x) => setText(x.target.value)} placeholder="VD: hồ sơ đang chờ UBND xã ký xác nhận" /></Field>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

/** «Thêm công việc» / «Sửa công việc». A step made from a template takes its authority, its time and its papers. */
export function StepForm({ base, step, steps, onDone }: { base: string; step: Step | null; steps?: Step[]; onDone: () => void }) {
  const [f, setF] = useState({
    name: step?.name ?? '', phase: step?.phase ?? 'GD1', status: step?.status ?? 'TODO', sheet: step?.sheet ?? '', section: step?.section ?? '', seq: step?.seq ?? '',
    procedureCode: step?.procedureCode ?? '', agency: step?.agency ?? '', ownerPosition: step?.ownerPosition ?? '', prepDays: String(step?.prepDays ?? 0), procDays: String(step?.procDays ?? 0),
    workdays: step?.workdays ?? false, fixed: step?.fixed ?? false, note: step?.note ?? '',
    planStart: step?.planStart ?? '', planSubmit: step?.planSubmit ?? '', planEnd: step?.planEnd ?? '', actualStart: step?.actualStart ?? '', actualSubmit: step?.actualSubmit ?? '', actualEnd: step?.actualEnd ?? '',
    deps: step?.deps ?? [],
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s)), () => setSeats([])); }, []);
  const { data: procs } = useData<{ items: { code: string; name: string }[] }>('/api/legal-procedures?size=100&active=true&sort=sortOrder:asc');
  const { data: plan } = useData<{ steps: Step[] }>(steps ? null : base);
  const all = steps ?? plan?.steps ?? [];
  const sections = [...new Set(all.map((s) => s.section).filter(Boolean))] as string[];
  const sheets = [...new Set(all.map((s) => s.sheet).filter(Boolean))] as string[];
  const n = (v: string) => Math.max(0, Math.min(3650, Number(v) || 0));
  const body = {
    ...f, sheet: f.sheet || null, section: f.section || null, seq: f.seq || null, procedureCode: f.procedureCode || null, ownerPosition: f.ownerPosition || null, prepDays: n(f.prepDays), procDays: n(f.procDays),
    planStart: f.planStart || null, planSubmit: f.planSubmit || null, planEnd: f.planEnd || null, actualStart: f.actualStart || null, actualSubmit: f.actualSubmit || null, actualEnd: f.actualEnd || null,
    ...(step ? {} : { status: undefined }),
  };
  const dateField = (k: 'planStart' | 'planSubmit' | 'planEnd' | 'actualStart' | 'actualSubmit' | 'actualEnd', label: string) => (
    <Field label={label} htmlFor={`st-${k}`}><DatePicker id={`st-${k}`} value={f[k]} onChange={(v) => set(k, v)} clearable /></Field>
  );
  return (
    <RecordSheet size="lg" title={step ? 'Sửa công việc' : 'Thêm công việc'} canSave={!!f.name.trim()} onSave={() => (step ? api(`${base}/steps/${step.id}`, { method: 'PATCH', body }) : api(`${base}/steps`, { method: 'POST', body }))} saved={step ? 'Đã lưu công việc' : 'Đã thêm công việc'} onDone={onDone}>
      <Field label="Tên công việc" htmlFor="st-name"><Input id="st-name" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Giai đoạn" htmlFor="st-phase"><Select id="st-phase" value={f.phase} options={PHASES} onChange={(v) => set('phase', v)} /></Field>
        {step && <Field label="Trạng thái" htmlFor="st-status"><Select id="st-status" value={f.status} options={STATUS_OPTIONS} onChange={(v) => set('status', v as Step['status'])} /></Field>}
        <Field label="Phần, giai đoạn lớn" htmlFor="st-sheet"><Select id="st-sheet" value={f.sheet || undefined} options={sheets.map((x) => ({ value: x, label: sheetTitle(x) }))} onChange={(v) => set('sheet', v)} /></Field>
        <Field label="Mục" htmlFor="st-section"><Select id="st-section" value={f.section || undefined} options={sections.map((x) => ({ value: x, label: x }))} onChange={(v) => set('section', v)} /></Field>
        {!step && <Field label="Theo thủ tục mẫu" htmlFor="st-proc"><Select id="st-proc" value={f.procedureCode || undefined} options={(procs?.items ?? []).map((p) => ({ value: p.code, label: p.name }))} onChange={(v) => set('procedureCode', v)} /></Field>}
        <Field label="Người phụ trách" htmlFor="st-owner"><Select id="st-owner" value={f.ownerPosition || undefined} options={seats} onChange={(v) => set('ownerPosition', v)} /></Field>
        <Field label="Cơ quan giải quyết" htmlFor="st-agency"><Input id="st-agency" value={f.agency} onChange={(e) => set('agency', e.target.value)} /></Field>
        <Field label="Số ngày chuẩn bị hồ sơ" htmlFor="st-prep"><Input id="st-prep" inputMode="numeric" value={f.prepDays} onChange={(e) => set('prepDays', e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Thời hạn giải quyết (ngày)" htmlFor="st-proc-days"><Input id="st-proc-days" inputMode="numeric" value={f.procDays} onChange={(e) => set('procDays', e.target.value.replace(/\D/g, ''))} /></Field>
        {dateField('planStart', 'Kế hoạch bắt đầu')}{dateField('actualStart', 'Thực tế bắt đầu')}
        {dateField('planSubmit', 'Kế hoạch nộp hồ sơ')}{dateField('actualSubmit', 'Thực tế nộp hồ sơ')}
        {dateField('planEnd', 'Kế hoạch có kết quả')}{dateField('actualEnd', 'Thực tế có kết quả')}
      </div>
      <Field label="Phải xong trước" htmlFor="st-deps"><MultiSelect id="st-deps" value={f.deps} options={all.filter((s) => s.id !== step?.id).map((s) => ({ value: s.id, label: `${s.seq ? `${s.seq}. ` : ''}${s.name}` }))} onChange={(v) => set('deps', v)} /></Field>
      <div className="flex flex-wrap gap-4">
        <Checkbox checked={f.workdays} onChange={(v) => set('workdays', v)}>Thời hạn tính theo ngày làm việc</Checkbox>
        <Checkbox checked={f.fixed} onChange={(v) => set('fixed', v)}>Giữ cố định ngày kế hoạch</Checkbox>
      </div>
      <Field label="Ghi chú" htmlFor="st-note"><Textarea id="st-note" rows={3} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
    </RecordSheet>
  );
}

/** A paper of a step; «Lập hồ sơ bổ sung» opens it with the supplement fields and, from the checklist, a step to pick. */
export function ItemForm({ base, stepId, item, supplement, steps, onDone }: { base: string; stepId: string | null; item: Item | null; supplement?: boolean; steps?: Option[]; onDone: () => void }) {
  const [f, setF] = useState({
    stepId: stepId ?? '', kind: item?.kind ?? 'INPUT', name: item?.name ?? '', docKind: item?.docKind ?? '', basis: item?.basis ?? '', reason: item?.reason ?? '', requestedBy: item?.requestedBy ?? '',
    startOn: item?.startOn ?? '', dueOn: item?.dueOn ?? '', refText: item?.refText ?? '', docNumber: item?.docNumber ?? '', issuer: item?.issuer ?? '', issuedOn: item?.issuedOn ?? '', paperForm: item?.paperForm ?? '', required: item?.required ?? true, notApplicable: item?.notApplicable ?? false, supplement: item?.supplement ?? !!supplement, note: item?.note ?? '',
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const { stepId: target, ...rest } = f;
  const body = { ...rest, docKind: f.docKind || null, startOn: f.startOn || null, dueOn: f.dueOn || null, issuedOn: f.issuedOn || null, paperForm: f.paperForm || null };
  return (
    <RecordSheet title={item ? 'Sửa hồ sơ' : f.supplement ? 'Lập hồ sơ bổ sung' : 'Thêm hồ sơ'} canSave={!!f.name.trim() && !!target && (!f.supplement || !!f.reason.trim())}
      onSave={() => (item ? api(`${base}/items/${item.id}`, { method: 'PATCH', body }) : api(`${base}/steps/${target}/items`, { method: 'POST', body }))}
      saved={item ? 'Đã lưu hồ sơ' : 'Đã thêm hồ sơ'}
      onDelete={item ? () => api(`${base}/items/${item.id}`, { method: 'DELETE' }) : undefined} deleteQuestion={item ? `Xoá hồ sơ «${item.name}»?` : undefined} deleted="Đã xoá hồ sơ" onDone={onDone}>
      {steps && <Field label="Công việc" htmlFor="it-step"><Select id="it-step" value={f.stepId || undefined} options={steps} onChange={(v) => set('stepId', v)} /></Field>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Loại hồ sơ" htmlFor="it-kind"><Select id="it-kind" value={f.kind} options={KIND_OPTIONS} onChange={(v) => set('kind', v as ItemKind)} /></Field>
        <Field label="Loại văn bản" htmlFor="it-doc"><Select id="it-doc" value={f.docKind || undefined} options={DOC_KINDS} onChange={(v) => set('docKind', v)} /></Field>
      </div>
      <Field label="Tên hồ sơ" htmlFor="it-name"><Input id="it-name" value={f.name} onChange={(e) => set('name', e.target.value)} /></Field>
      {f.supplement && (
        <>
          <Field label="Lý do bổ sung" htmlFor="it-reason"><Textarea id="it-reason" rows={2} value={f.reason} onChange={(e) => set('reason', e.target.value)} /></Field>
          <Field label="Cơ quan yêu cầu" htmlFor="it-by"><Input id="it-by" value={f.requestedBy} onChange={(e) => set('requestedBy', e.target.value)} /></Field>
        </>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Làm từ ngày" htmlFor="it-start"><DatePicker id="it-start" value={f.startOn} onChange={(v) => set('startOn', v)} clearable /></Field>
        <Field label="Hạn có hồ sơ" htmlFor="it-due"><DatePicker id="it-due" value={f.dueOn} onChange={(v) => set('dueOn', v)} clearable /></Field>
      </div>
      <Field label="Căn cứ" htmlFor="it-basis"><Input id="it-basis" value={f.basis} onChange={(e) => set('basis', e.target.value)} placeholder="VD: Luật Đất đai 2024 Điều 87" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Số văn bản" htmlFor="it-no"><Input id="it-no" value={f.docNumber} onChange={(e) => set('docNumber', e.target.value)} placeholder="VD: 125/QĐ-UBND" /></Field>
        <Field label="Ngày văn bản" htmlFor="it-on"><DatePicker id="it-on" value={f.issuedOn} onChange={(v) => set('issuedOn', v)} clearable /></Field>
        <Field label="Cơ quan ban hành" htmlFor="it-issuer"><Input id="it-issuer" value={f.issuer} onChange={(e) => set('issuer', e.target.value)} /></Field>
        <Field label="Hình thức lưu" htmlFor="it-form"><Select id="it-form" value={f.paperForm || undefined} options={Object.entries(PAPER_FORM).map(([value, label]) => ({ value, label }))} onChange={(v) => set('paperForm', v)} placeholder="Chọn bản gốc, bản sao…" /></Field>
      </div>
      <Field label="Ghi chú" htmlFor="it-note"><Textarea id="it-note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      <div className="flex flex-wrap gap-4">
        <Checkbox checked={f.required} onChange={(v) => set('required', v)}>Hồ sơ bắt buộc</Checkbox>
        <Checkbox checked={f.notApplicable} onChange={(v) => set('notApplicable', v)}>Không áp dụng cho dự án này</Checkbox>
      </div>
    </RecordSheet>
  );
}
