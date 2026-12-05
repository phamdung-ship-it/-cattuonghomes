'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, formatDateTime, Input, PageHeader, prompt, RecordSheet, RowAction, Select, Sheet, Textarea, toast, useData, type Column } from '@home/ui';
import { Check, Plus, Printer, Send, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { BRIEF_STATUS, options, STEP } from '@/lib/design-track';
import { printText } from '@/lib/print';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Brief { id: string; step: string; name: string; overview: string; scale: string; special: string; budgetText: string; deadlineText: string; questions: string; status: string; sentOn: string | null; sentTo: string; decisionNote: string; updatedAt: string; mine: boolean }
interface List { items: Brief[]; canEdit: boolean; canApprove: boolean }

/** SCR-T2-07 «Nhiệm vụ quy hoạch – thiết kế»: the brief of each step, approved by the GDDA and sent to the consultant. */
export function BriefsScreen() {
  const project = useProject();
  const { data, reload } = useData<List>(project.code ? `/api/projects/${project.code}/design-briefs` : null);
  const [form, setForm] = useState<Brief | 'new' | null>(null);
  const [sending, setSending] = useState<Brief | null>(null);
  const act = async (b: Brief, action: string, ok: string, body: unknown = {}) => { try { await api(`/api/design-briefs/${b.id}/${action}`, { method: 'POST', body }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); } };
  const giveBack = async (b: Brief) => { const note = await prompt('Lý do trả lại', { confirmLabel: 'Trả lại' }); if (note) await act(b, 'return', 'Đã trả lại nhiệm vụ', { note }); };
  const print = (b: Brief) => printText(b.name, [
    b.status === 'APPROVED' ? '' : 'BẢN NHÁP — CHƯA DUYỆT\n',
    `NHIỆM VỤ ${STEP[b.step]?.toUpperCase() ?? ''}`, `Dự án: ${project.current?.name ?? ''}`, `Tên nhiệm vụ: ${b.name}`, '',
    '1. Mô tả tổng quan', b.overview || '—', '', '2. Quy mô', b.scale || '—', '', '3. Yêu cầu đặc biệt', b.special || '—', '',
    `4. Ngân sách dự kiến: ${b.budgetText || '—'}`, `5. Thời hạn: ${b.deadlineText || '—'}`, '', '6. Điểm cần làm rõ', b.questions || '—',
  ].join('\n'));
  const columns: Column<Brief>[] = [
    { id: 'name', header: 'Nhiệm vụ', cell: (b) => <div className="min-w-0"><div className="truncate font-medium text-navy">{b.name}</div><div className="text-xs text-muted">{STEP[b.step] ?? b.step}</div></div> },
    { id: 'status', header: 'Trạng thái duyệt', kind: 'status', cell: (b) => <Badge tone={BRIEF_STATUS[b.status]?.tone ?? 'neutral'}>{BRIEF_STATUS[b.status]?.label ?? b.status}</Badge> },
    { id: 'sent', header: 'Đã gửi tư vấn', value: (b) => (b.sentOn ? `${vnDate(b.sentOn)} · ${b.sentTo}` : null) },
    { id: 'questions', header: 'Điểm cần làm rõ', value: (b) => b.questions || null },
    { id: 'at', header: 'Cập nhật', kind: 'datetime', value: (b) => formatDateTime(b.updatedAt) },
    { id: 'act', header: '', kind: 'actions', cell: (b) => (
      <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        {data?.canEdit && (b.status === 'DRAFT' || b.status === 'RETURNED') && <RowAction label="Gửi duyệt" icon={<Send />} onClick={() => act(b, 'submit', 'Đã gửi duyệt')} />}
        {data?.canApprove && b.status === 'PENDING' && !b.mine && <RowAction label="Duyệt" icon={<Check />} onClick={() => act(b, 'approve', 'Đã duyệt nhiệm vụ')} />}
        {data?.canApprove && b.status === 'PENDING' && !b.mine && <RowAction label="Trả lại" icon={<Undo2 />} onClick={() => giveBack(b)} />}
        {data?.canEdit && b.status === 'APPROVED' && !b.sentOn && <RowAction label="Đánh dấu đã gửi tư vấn" icon={<Send />} onClick={() => setSending(b)} />}
        <RowAction label="In" icon={<Printer />} onClick={() => print(b)} />
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Nhiệm vụ quy hoạch – thiết kế" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={data?.canEdit && <Button variant="primary" onClick={() => setForm('new')}><Plus />Lập nhiệm vụ</Button>} />
      <ScreenTabs />
      <DataTable columns={columns} rows={data?.items} rowKey={(b) => b.id} loading={!data} paging="local" onRowClick={(b) => setForm(b)} emptyText="Chưa có nhiệm vụ thiết kế" />
      <Sheet open={!!form} onOpenChange={(v) => !v && setForm(null)}>{form && project.code && <BriefForm project={project.code} row={form === 'new' ? null : form} readOnly={!data?.canEdit || (form !== 'new' && form.status !== 'DRAFT' && form.status !== 'RETURNED')} onDone={() => { setForm(null); reload(); }} />}</Sheet>
      <Dialog open={!!sending} onOpenChange={(v) => !v && setSending(null)}>{sending && <SentDialog brief={sending} onDone={() => { setSending(null); reload(); }} />}</Dialog>
    </>
  );
}

function BriefForm({ project, row, readOnly, onDone }: { project: string; row: Brief | null; readOnly: boolean; onDone: () => void }) {
  const [f, setF] = useState({ step: row?.step ?? '', name: row?.name ?? '', overview: row?.overview ?? '', scale: row?.scale ?? '', special: row?.special ?? '', budgetText: row?.budgetText ?? '', deadlineText: row?.deadlineText ?? '', questions: row?.questions ?? '' });
  const set = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const area = (k: keyof typeof f, label: string) => <Field label={label} htmlFor={`b-${k}`}><Textarea id={`b-${k}`} rows={3} value={f[k]} disabled={readOnly} onChange={(e) => set(k, e.target.value)} /></Field>;
  return (
    <RecordSheet title={row ? row.name : 'Thêm nhiệm vụ thiết kế'} description={row?.decisionNote ? `Lý do trả lại: ${row.decisionNote}` : undefined} size="lg" readOnly={readOnly} canSave={!!f.step && !!f.name.trim()}
      onSave={() => (row ? api(`/api/design-briefs/${row.id}`, { method: 'PATCH', body: f }) : api(`/api/projects/${project}/design-briefs`, { method: 'POST', body: f }))} saved="Đã lưu nhiệm vụ" onDone={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Bước thiết kế" htmlFor="b-step"><Select id="b-step" value={f.step || undefined} options={options(STEP)} onChange={(v) => set('step', v)} placeholder="Chọn bước" /></Field>
        <Field label="Tên nhiệm vụ" htmlFor="b-name"><Input id="b-name" value={f.name} disabled={readOnly} onChange={(e) => set('name', e.target.value)} /></Field>
      </div>
      {area('overview', 'Mô tả tổng quan của lãnh đạo')}
      {area('scale', 'Quy mô')}
      {area('special', 'Yêu cầu đặc biệt')}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Ngân sách dự kiến" htmlFor="b-budget"><Input id="b-budget" value={f.budgetText} disabled={readOnly} onChange={(e) => set('budgetText', e.target.value)} /></Field>
        <Field label="Thời hạn" htmlFor="b-deadline"><Input id="b-deadline" value={f.deadlineText} disabled={readOnly} onChange={(e) => set('deadlineText', e.target.value)} /></Field>
      </div>
      {area('questions', 'Điểm cần làm rõ')}
    </RecordSheet>
  );
}

function SentDialog({ brief, onDone }: { brief: Brief; onDone: () => void }) {
  const [on, setOn] = useState('');
  const [to, setTo] = useState('');
  const save = async () => { try { await api(`/api/design-briefs/${brief.id}/sent`, { method: 'POST', body: { sentOn: on, sentTo: to } }); toast.success('Đã đánh dấu gửi tư vấn'); onDone(); } catch (e) { toast.error((e as Error).message); } };
  return (
    <DialogContent title="Đánh dấu đã gửi tư vấn" description={brief.name} footer={<Button variant="primary" disabled={!on || !to.trim()} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-4">
        <Field label="Ngày gửi" htmlFor="s-on"><DatePicker id="s-on" value={on} onChange={setOn} /></Field>
        <Field label="Đơn vị nhận" htmlFor="s-to"><Input id="s-to" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
