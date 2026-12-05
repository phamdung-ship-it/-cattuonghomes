'use client';

import { api, Badge, Button, confirm, DatePicker, Field, FilePicker, formatDateTime, Input, PageHeader, SearchSelect, Select, Skeleton, Textarea, toast, useData, type Option } from '@home/ui';
import { AiButton } from '@/components/ai-button';
import { Bot, Check, CheckCheck, Plus, Save, Trash2, Undo2, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { useProjectOptions } from '@/lib/catalog';
import { KIND, KIND_OPTIONS, type MeetingKind } from '@/lib/meetings';
import { vnDate } from '@/lib/schedule';

interface Action { id?: string; content: string; decision: boolean; ownerId: string | null; owner: string; unit: string | null; unitName?: string | null; dueOn: string | null; doneAt?: string | null; doneNote?: string; mine?: boolean }
interface Minutes {
  id: string; kind: MeetingKind; number: number; seriesId: string | null; projectCode: string | null; heldOn: string; startsAt: string; durationMin: number; chairId: string | null; chair: string;
  title: string; attendees: string; agenda: string; notes: string; status: 'DRAFT' | 'ISSUED'; confirmBy: string; createdBy: string; aiReady: boolean; canEdit: boolean; canConfirm: boolean; canReopen: boolean; actions: Action[];
}
interface Draft { kind: MeetingKind; seriesId: string | null; title: string; startsAt: string; durationMin: number; chairId: string | null; chair: string; attendees: string; agenda: string; carried: string; aiReady: boolean }

type Mode = 'person' | 'unit' | 'decision';
const MODES = [{ value: 'person', label: 'Giao người' }, { value: 'unit', label: 'Giao phòng' }, { value: 'decision', label: 'Quyết định' }];
const modeOf = (a: Action): Mode => (a.decision ? 'decision' : a.unit ? 'unit' : 'person');
const loadPeople = (q: string) => api<Option[]>(`/api/meetings/people?q=${encodeURIComponent(q)}`);
const today = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
const time = (iso: string) => formatDateTime(iso);

/** OP-07: one meeting's minutes; the conclusions are tasks from the moment they are saved, the chair confirms within two hours. */
export function MinutesScreen() {
  const params = useSearchParams();
  const id = params.get('id');
  const query = new URLSearchParams({ series: params.get('series') ?? '', kind: params.get('kind') ?? 'OTHER', date: params.get('date') ?? '' });
  const { data: saved, reload } = useData<Minutes>(id ? `/api/ops-meetings/${id}` : null);
  const { data: draft } = useData<Draft>(id ? null : `/api/ops-meetings/draft?${query}`);
  const router = useRouter();

  async function act(path: string, ok: string, method = 'POST', body: object = {}) {
    try {
      await api(path, { method, body });
      toast.success(ok);
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  if (id && !saved) return <><PageHeader title="Biên bản họp" /><Skeleton className="h-96" /></>;
  if (!id && !draft) return <><PageHeader title="Biên bản họp" /><Skeleton className="h-96" /></>;
  if (saved && !saved.canEdit) return <MinutesView m={saved} onAct={act} />;
  return <MinutesForm key={saved?.id ?? 'new'} saved={saved ?? null} draft={draft ?? null} heldOn={params.get('date') ?? today()} onAct={act} onCreated={(newId) => router.replace(`/lich-hop/bien-ban?id=${newId}`)} onSaved={reload} onDeleted={() => router.push('/lich-hop')} />;
}

function Status({ m }: { m: Minutes }) {
  if (m.status === 'ISSUED') return <Badge tone="success">Đã xác nhận</Badge>;
  return new Date(m.confirmBy) < new Date() ? <Badge tone="danger">Quá hạn xác nhận, hạn {time(m.confirmBy)}</Badge> : <Badge tone="warning">Chờ xác nhận trước {time(m.confirmBy)}</Badge>;
}

function MinutesView({ m, onAct }: { m: Minutes; onAct: (path: string, ok: string, method?: string, body?: object) => void }) {
  const decisions = m.actions.filter((a) => a.decision);
  const tasks = m.actions.filter((a) => !a.decision);
  return (
    <>
      <PageHeader
        title={`${m.title} · ${vnDate(m.heldOn)}`}
        description={`${KIND[m.kind].label}${m.startsAt ? ` · ${m.startsAt}, ${m.durationMin} phút` : ''}${m.chair ? ` · Chủ trì ${m.chair}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Status m={m} />
            {m.canConfirm && <Button size="sm" variant="primary" onClick={() => onAct(`/api/ops-meetings/${m.id}/confirm`, 'Đã xác nhận biên bản')}><CheckCheck />Xác nhận</Button>}
            {m.canReopen && <Button size="sm" onClick={() => onAct(`/api/ops-meetings/${m.id}/reopen`, 'Đã mở lại biên bản')}><Undo2 />Mở lại để sửa</Button>}
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-4 text-sm">
          {m.attendees && <p><span className="text-muted">Thành phần:</span> {m.attendees}</p>}
          {m.agenda && <section><h3 className="mb-1 font-semibold text-navy">Chương trình</h3><p className="whitespace-pre-line">{m.agenda}</p></section>}
          {m.notes && <section><h3 className="mb-1 font-semibold text-navy">Diễn biến, kết luận</h3><p className="whitespace-pre-line">{m.notes}</p></section>}
          <section>
            <h3 className="mb-1 font-semibold text-navy">Việc giao</h3>
            <ul className="flex flex-col divide-y divide-border rounded-md border border-border">
              {tasks.length === 0 && <li className="px-3 py-2 text-muted">Không có việc giao</li>}
              {tasks.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>{a.content} <span className="text-muted">· {a.owner}{a.unitName ? ` (${a.unitName})` : ''} · hạn {vnDate(a.dueOn!)}</span></span>
                  {a.doneAt
                    ? <span className="flex items-center gap-2"><Badge tone="success">Xong</Badge>{a.mine && <Button size="sm" onClick={() => onAct(`/api/meetings/actions/${a.id}/undo`, 'Đã chuyển lại chưa xong')}><Undo2 />Chưa xong</Button>}</span>
                    : <span className="flex items-center gap-2">{a.dueOn && a.dueOn < today() ? <Badge tone="danger">Quá hạn</Badge> : <Badge tone="info">Đang làm</Badge>}{a.mine && <Button size="sm" onClick={() => onAct(`/api/meetings/actions/${a.id}/done`, 'Đã báo xong')}><Check />Báo xong</Button>}</span>}
                </li>
              ))}
            </ul>
          </section>
          {decisions.length > 0 && (
            <section>
              <h3 className="mb-1 font-semibold text-navy">Quyết định</h3>
              <ul className="list-disc pl-5">{decisions.map((a) => <li key={a.id}>{a.content}</li>)}</ul>
            </section>
          )}
        </div>
        <Attachments ownerType="opsmeeting" ownerId={m.id} canEdit={m.canReopen || m.canEdit} />
      </div>
    </>
  );
}

function MinutesForm({ saved, draft, heldOn: initialDay, onAct, onCreated, onSaved, onDeleted }: {
  saved: Minutes | null; draft: Draft | null; heldOn: string;
  onAct: (path: string, ok: string, method?: string, body?: object) => void; onCreated: (id: string) => void; onSaved: () => void; onDeleted: () => void;
}) {
  const src = saved ?? draft!;
  const projects = useProjectOptions();
  const { data: units } = useData<Option[]>('/api/ops-meetings/units');
  const [kind, setKind] = useState<MeetingKind>(src.kind);
  const [heldOn, setHeldOn] = useState(saved?.heldOn ?? initialDay);
  const [startsAt, setStartsAt] = useState(src.startsAt);
  const [durationMin, setDuration] = useState(String(src.durationMin || ''));
  const [chair, setChair] = useState({ id: src.chairId ?? '', label: src.chair });
  const [projectCode, setProject] = useState(saved?.projectCode ?? '');
  const [title, setTitle] = useState(src.title);
  const [attendees, setAttendees] = useState(src.attendees);
  const [agenda, setAgenda] = useState(src.agenda);
  const [notes, setNotes] = useState(saved?.notes ?? (draft?.carried ? `Việc kỳ trước chưa xong:\n${draft.carried}` : ''));
  const [actions, setActions] = useState<Action[]>(saved?.actions ?? []);
  const [busy, setBusy] = useState(false);
  const [notesFile, setNotesFile] = useState<File | null>(null);

  const set = (i: number, patch: Partial<Action>) => setActions((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const setMode = (i: number, mode: Mode) => set(i, { decision: mode === 'decision', unit: mode === 'unit' ? units?.[0]?.value ?? null : null, ownerId: mode === 'person' ? actions[i]!.ownerId : null, owner: mode === 'person' ? actions[i]!.owner : '', dueOn: mode === 'decision' ? null : actions[i]!.dueOn });
  const ok = title.trim().length >= 2 && actions.every((a) => a.content.trim().length >= 2 && (a.decision || ((a.ownerId || a.unit) && a.dueOn)));

  async function save() {
    setBusy(true);
    try {
      const body = {
        kind, seriesId: saved?.seriesId ?? draft?.seriesId ?? null, projectCode: kind === 'PROJECT' ? projectCode || null : null, heldOn, startsAt: startsAt || undefined, durationMin: Number(durationMin) || 0,
        chairId: chair.id || null, title, attendees, agenda, notes,
        actions: actions.map((a) => ({ id: a.id, content: a.content, decision: a.decision, ownerId: a.unit ? null : a.ownerId, unit: a.unit, dueOn: a.dueOn })),
      };
      if (saved) {
        await api(`/api/ops-meetings/${saved.id}`, { method: 'PATCH', body });
        toast.success('Đã lưu biên bản, người nhận việc đã có thông báo');
        onSaved();
      } else {
        const r = await api<{ id: string }>('/api/ops-meetings', { method: 'POST', body });
        toast.success('Đã lưu biên bản, người nhận việc đã có thông báo');
        onCreated(r.id);
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function aiDraft() {
    const form = new FormData();
    form.append('text', notes);
    form.append('title', title);
    form.append('agenda', agenda);
    form.append('heldOn', heldOn);
    if (notesFile) form.append('file', notesFile);
    try {
      const r = await api<{ notes: string; actions: Action[] }>('/api/ops-meetings/ai-draft', { method: 'POST', body: form });
      setNotes(r.notes);
      setActions((xs) => [...xs.filter((x) => x.id || x.content.trim()), ...r.actions]);
      toast.success('AI đã soạn nháp biên bản');
    } catch (e) {
      toast.error((e as Error).message);
    }
  }
  async function remove() {
    if (!saved || !(await confirm('Xoá biên bản này?', { danger: true, confirmLabel: 'Xoá' }))) return;
    try { await api(`/api/ops-meetings/${saved.id}`, { method: 'DELETE' }); toast.success('Đã xoá'); onDeleted(); } catch (e) { toast.error((e as Error).message); }
  }

  return (
    <>
      <PageHeader
        title={saved ? `${saved.title} · ${vnDate(saved.heldOn)}` : 'Biên bản họp mới'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {saved && <Status m={saved} />}
            {saved?.canConfirm && <Button size="sm" onClick={() => onAct(`/api/ops-meetings/${saved.id}/confirm`, 'Đã xác nhận biên bản')}><CheckCheck />Xác nhận</Button>}
            {saved && <Button size="sm" onClick={remove}><Trash2 />Xoá</Button>}
            <Button size="sm" variant="primary" disabled={!ok || busy} onClick={save}><Save />Lưu biên bản</Button>
          </div>
        }
      />
      <div className={saved ? 'grid gap-4 lg:grid-cols-[1fr_22rem]' : 'grid gap-4'}>
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-4">
            <Field label="Loại họp" htmlFor="kind"><Select id="kind" value={kind} options={KIND_OPTIONS} onChange={(v) => setKind(v as MeetingKind)} /></Field>
            <Field label="Ngày họp" htmlFor="held"><DatePicker id="held" value={heldOn} onChange={setHeldOn} /></Field>
            <Field label="Giờ bắt đầu" htmlFor="time"><Input id="time" type="time" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></Field>
            <Field label="Thời lượng (phút)" htmlFor="dur"><Input id="dur" type="number" min={0} value={durationMin} onChange={(e) => setDuration(e.target.value)} /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tên cuộc họp" htmlFor="title"><Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label="Chủ trì (xác nhận biên bản)" htmlFor="chair"><SearchSelect id="chair" value={chair.id} label={chair.label} load={loadPeople} onChange={(v, o) => setChair({ id: v ?? '', label: o?.label ?? '' })} /></Field>
          </div>
          {kind === 'PROJECT' && <Field label="Dự án" htmlFor="project"><Select id="project" value={projectCode} options={projects} onChange={setProject} /></Field>}
          <Field label="Thành phần" htmlFor="att"><Input id="att" value={attendees} onChange={(e) => setAttendees(e.target.value)} /></Field>
          <Field label="Chương trình" htmlFor="agenda"><Textarea id="agenda" rows={3} value={agenda} onChange={(e) => setAgenda(e.target.value)} /></Field>
          <Field label="Diễn biến, kết luận" htmlFor="notes"><Textarea id="notes" rows={6} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          <div className="flex flex-wrap items-center gap-2">
            <FilePicker aria-label="Tệp ghi chép" accept=".txt,.docx,.pdf,.pptx" file={notesFile} onChange={setNotesFile} />
            <AiButton ready={src.aiReady} size="sm" disabled={!notes.trim() && !notesFile} onClick={aiDraft}><Bot />AI soạn biên bản</AiButton>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-navy">Kết luận</span>
            <Button size="sm" onClick={() => setActions((xs) => [...xs, { content: '', decision: false, ownerId: null, owner: '', unit: null, dueOn: null }])}><Plus />Thêm kết luận</Button>
          </div>
          {actions.map((a, i) => (
            <div key={a.id ?? `n${i}`} className="grid items-end gap-2 rounded-md border border-border p-2 sm:grid-cols-[9rem_1fr_10rem_auto]">
              <div className="sm:col-span-4"><Field label="Nội dung" htmlFor={`c${i}`}><Input id={`c${i}`} value={a.content} onChange={(e) => set(i, { content: e.target.value })} /></Field></div>
              <Field label="Loại" htmlFor={`m${i}`}><Select id={`m${i}`} value={modeOf(a)} options={MODES} onChange={(v) => setMode(i, v as Mode)} /></Field>
              {a.decision ? <span /> : a.unit !== null
                ? <Field label="Phòng (trưởng phòng nhận)" htmlFor={`u${i}`}><Select id={`u${i}`} value={a.unit} options={units ?? []} onChange={(v) => set(i, { unit: v })} /></Field>
                : <Field label="Người nhận" htmlFor={`o${i}`}><SearchSelect id={`o${i}`} value={a.ownerId ?? ''} label={a.owner} load={loadPeople} onChange={(v, o) => set(i, { ownerId: v ?? null, owner: o?.label ?? '' })} /></Field>}
              {a.decision ? <span /> : <Field label="Hạn" htmlFor={`d${i}`}><DatePicker id={`d${i}`} value={a.dueOn ?? ''} onChange={(v) => set(i, { dueOn: v })} /></Field>}
              {a.doneAt ? <Badge tone="success">Đã xong</Badge> : <Button size="sm" aria-label="Bỏ kết luận" onClick={() => setActions((xs) => xs.filter((_, j) => j !== i))}><X /></Button>}
            </div>
          ))}
        </div>
        {saved && <Attachments ownerType="opsmeeting" ownerId={saved.id} canEdit />}
      </div>
    </>
  );
}
