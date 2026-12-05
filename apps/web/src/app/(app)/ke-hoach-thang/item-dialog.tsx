'use client';

import { api, Button, DatePicker, DialogContent, Field, Input, MultiSelect, Select, Textarea, toast, useData, type Option } from '@home/ui';
import { useState } from 'react';
import { codedOption } from '@/lib/catalog';
import { vnDate } from '@/lib/schedule';
import { daysIn, weeksOf, weekRange } from '@/lib/workplan';

export interface ItemDraft { id?: string; title: string; result: string; dueOn: string; week: number | null; goal: number | null; collaboratorIds: string[]; actionId?: string | null; projectCode?: string | null }
interface DeptOption { value: string; label: string; quarter: number | null }
interface MeetingAction { id: string; content: string; dueOn: string | null; meeting: string }

const NONE = 'none';
const weekOfDay = (d: string) => Math.min(5, Math.ceil(Number(d.slice(8, 10)) / 7));

/**
 * Adds or edits a deliverable. In one's own plan it can be taken from a meeting conclusion handed to you;
 * a head handing work down picks the person.
 */
export function ItemDialog({ month, draft, goals, team, ownerId, onDone }: { month: string; draft?: ItemDraft; goals: string[]; team?: Option[]; ownerId?: string; onDone: () => void }) {
  const editing = !!draft?.id;
  const [f, setF] = useState<ItemDraft>(draft ?? { title: '', result: '', dueOn: `${month}-${String(Math.min(7, daysIn(month))).padStart(2, '0')}`, week: null, goal: null, collaboratorIds: [] });
  const [userId, setUserId] = useState<string | undefined>(ownerId);
  const [action, setAction] = useState(NONE);
  const [busy, setBusy] = useState(false);
  const { data: people } = useData<Option[]>('/api/work-plans/people');
  const { data: actions } = useData<MeetingAction[]>(editing || team ? null : '/api/work-plans/meeting-actions');
  // Phụ lục L 5.1: the month's work is taken from the department plan of the person who does it.
  const { data: dept } = useData<DeptOption[]>(team && !userId ? null : `/api/work-plans/dept-actions?month=${month}${userId ? `&userId=${userId}` : ''}`);
  const { data: projects } = useData<{ code: string; name: string; displayName?: string | null }[]>('/api/schedule/projects');
  const { data: works } = useData<{ code: string; name: string }[]>('/api/work-projects');
  // L48: a head hands down project work too, not only the department plan's.
  const [source, setSource] = useState<'plan' | 'project'>(draft?.projectCode ? 'project' : 'plan');
  const set = (p: Partial<ItemDraft>) => setF((x) => ({ ...x, ...p }));
  const week = f.week ?? (f.dueOn.startsWith(month) ? weekOfDay(f.dueOn) : 1);

  function pickAction(id: string) {
    setAction(id);
    const a = actions?.find((x) => x.id === id);
    if (a) set({ title: a.content.slice(0, 300), dueOn: a.dueOn?.startsWith(month) ? a.dueOn : f.dueOn, week: null });
  }

  async function save() {
    setBusy(true);
    const payload = { title: f.title, result: f.result, dueOn: f.dueOn, week, goal: f.goal, collaboratorIds: f.collaboratorIds, actionId: source === 'plan' ? f.actionId ?? null : null, projectCode: source === 'project' ? f.projectCode ?? null : null };
    try {
      if (editing) await api(`/api/work-plans/items/${draft!.id}`, { method: 'PUT', body: payload });
      else await api('/api/work-plans/items', { method: 'POST', body: { ...payload, month, ...(userId ? { userId } : {}), ...(action !== NONE ? { meetingActionId: action } : {}) } });
      toast.success(editing ? 'Đã lưu việc' : team ? 'Đã giao việc' : 'Đã thêm việc');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function pickDept(id: string) {
    const a = dept?.find((x) => x.value === id);
    const before = dept?.find((x) => x.value === f.actionId);
    set({ actionId: a ? a.value : null, ...(a && (!f.title.trim() || f.title === before?.label.slice(0, 300)) ? { title: a.label.slice(0, 300) } : {}) });
  }

  const ok = f.title.trim().length >= 2 && f.dueOn.startsWith(month) && (!team || !!userId) && (source === 'plan' || !!f.projectCode);
  return (
    <DialogContent
      title={editing ? 'Sửa việc' : team ? 'Giao việc trong tháng' : 'Thêm việc phải xong'}
      size="lg"
      footer={<Button variant="primary" disabled={busy || !ok} onClick={save}>{editing ? 'Lưu' : team ? 'Giao việc' : 'Thêm'}</Button>}
    >
      <div className="flex flex-col gap-3">
        {team && <Field label="Người làm" htmlFor="who"><Select id="who" value={userId} options={team} onChange={(v) => { setUserId(v); set({ actionId: null }); }} placeholder="Chọn người trong bộ phận…" /></Field>}
        <Field label="Nguồn việc" htmlFor="source">
          <Select id="source" value={source} onChange={(v) => setSource(v as 'plan' | 'project')} options={[{ value: 'plan', label: 'Kế hoạch phòng, việc trong tháng' }, { value: 'project', label: 'Dự án' }]} />
        </Field>
        {source === 'project' && (
          <Field label="Dự án" htmlFor="project"><Select id="project" value={f.projectCode ?? undefined} options={[...(works ?? []).map((w) => ({ value: w.code, label: w.name, hint: 'Dự án công việc' })), ...(projects ?? []).map(codedOption)]} onChange={(v) => set({ projectCode: v })} placeholder="Chọn dự án…" /></Field>
        )}
        {source === 'plan' && !!dept?.length && (
          <Field label="Lấy từ kế hoạch phòng" htmlFor="dept">
            <Select id="dept" value={f.actionId ?? NONE} onChange={(v) => pickDept(v === NONE ? '' : v)} options={[{ value: NONE, label: 'Không, việc phát sinh' }, ...dept.map((a) => ({ value: a.value, label: `${a.quarter ? `Quý ${a.quarter}` : 'Hằng tháng'} · ${a.label}` }))]} />
          </Field>
        )}
        {!!actions?.length && (
          <Field label="Lấy từ kết luận họp" htmlFor="from">
            <Select id="from" value={action} onChange={pickAction} options={[{ value: NONE, label: 'Không, việc mới' }, ...actions.map((a) => ({ value: a.id, label: `${a.content} · ${a.meeting}${a.dueOn ? ` · hạn ${vnDate(a.dueOn)}` : ''}` }))]} />
          </Field>
        )}
        <Field label="Tên việc" htmlFor="title"><Input id="title" value={f.title} maxLength={300} onChange={(e) => set({ title: e.target.value })} /></Field>
        <Field label="Kết quả cần có" htmlFor="result"><Textarea id="result" rows={2} value={f.result} onChange={(e) => set({ result: e.target.value })} placeholder="Ví dụ: biên bản đối chiếu đã ký" /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Hạn" htmlFor="due"><DatePicker id="due" value={f.dueOn} onChange={(v) => set({ dueOn: v, week: null })} /></Field>
          <Field label="Tuần" htmlFor="week"><Select id="week" value={String(week)} options={weeksOf(month).map((w) => ({ value: String(w), label: `Tuần ${w} (${weekRange(month, w)})` }))} onChange={(v) => set({ week: Number(v) })} /></Field>
        </div>
        {goals.length > 0 && (
          <Field label="Thuộc mục tiêu" htmlFor="goal">
            <Select id="goal" value={f.goal === null ? NONE : String(f.goal)} options={[{ value: NONE, label: 'Không gắn mục tiêu' }, ...goals.map((g, i) => ({ value: String(i), label: g }))]} onChange={(v) => set({ goal: v === NONE ? null : Number(v) })} />
          </Field>
        )}
        <Field label="Người phối hợp" htmlFor="with"><MultiSelect id="with" value={f.collaboratorIds} options={people ?? []} onChange={(v) => set({ collaboratorIds: v })} placeholder="Chọn người phối hợp…" /></Field>
      </div>
    </DialogContent>
  );
}
