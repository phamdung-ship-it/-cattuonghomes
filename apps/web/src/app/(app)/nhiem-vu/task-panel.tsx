'use client';

import { api, Badge, Button, buttonVariants, cn, DatePicker, Field, SheetContent, Textarea, toast } from '@home/ui';
import { AlertTriangle, CalendarClock, Check, CircleCheck, FileUp, Play, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { vnDate } from '@/lib/schedule';
import { TASK_STATUS, type MyTask } from '@/lib/tasks';

/** A project task: its facts, the papers it needs, and moving it on (spec 6.11). */
export function TaskPanel({ task, onDone }: { task: MyTask; onDone: () => void }) {
  const [note, setNote] = useState(task.stateNote ?? '');
  const [busy, setBusy] = useState(false);
  const [newEnd, setNewEnd] = useState('');
  const closed = task.status === 'done';

  async function send(path: string, body: object, ok: string) {
    setBusy(true);
    try {
      const r = await api<{ applied?: boolean }>(path.startsWith('/') ? path : `/api/tasks/${task.id}/${path}`, { method: 'POST', body });
      toast.success(path === 'extend' && r.applied ? 'Đã lùi hạn' : ok);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const facts: [string, string][] = [
    ['Dự án', task.project.name],
    ['Gói', task.lot ? `${task.lot.code} · ${task.lot.name}` : 'Chung toàn dự án'],
    ['Thời gian', `${vnDate(task.startsOn)} → ${vnDate(task.endsOn)}`],
    ['Vị trí chủ trì', task.owner.title],
    ...(task.doer ? [['Thực hiện', task.doer] as [string, string]] : []),
    ...(task.aiStaff ? [['Nhân sự số soạn nháp', task.aiStaff] as [string, string]] : []),
    ...(task.actualFinish ? [['Hoàn thành ngày', vnDate(task.actualFinish)] as [string, string]] : []),
  ];
  return (
    <SheetContent title={`${task.code ?? task.wbs} · ${task.name}`} description={TASK_STATUS[task.status].label} size="lg">
      <div className="flex flex-col gap-5">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {facts.map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-foreground">{v}</dd></div>
          ))}
        </dl>
        {task.before.length > 0 && (
          <section>
            <h3 className="mb-1.5 text-sm font-semibold text-navy">Việc đi trước</h3>
            <ul className="flex flex-col gap-1 text-sm">
              {task.before.map((b, i) => (
                <li key={i} className="flex items-center gap-2"><CircleCheck className={cn('size-4', b.done ? 'text-success' : 'text-faint')} />{b.code ? `${b.code} · ` : ''}{b.name}</li>
              ))}
            </ul>
          </section>
        )}
        <section>
          <h3 className="mb-1.5 text-sm font-semibold text-navy">Tài liệu cần nộp</h3>
          <p className="mb-2 flex flex-wrap items-center gap-1.5 text-sm">
            {task.paper.label}
            {task.paper.total !== null && <Badge tone="info">Đã có {task.paper.done}/{task.paper.total}</Badge>}
          </p>
          {task.paper.auto
            ? !closed && task.paper.href && <Link href={task.paper.href} className={buttonVariants({ variant: 'primary', size: 'sm' })}><FileUp />Nộp tài liệu</Link>
            : <Attachments ownerType="task" ownerId={task.id} canEdit={!closed} />}
        </section>
        {!closed && (
          <section className="flex flex-col gap-3 border-t border-border pt-4">
            <Field label="Ghi chú" htmlFor="note"><Textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Kết quả, hoặc vướng mắc cần cấp trên xử lý" /></Field>
            <div className="flex flex-wrap justify-end gap-2">
              {task.state !== 'DOING' && <Button disabled={busy} onClick={() => send('state', { state: 'DOING' }, 'Đã chuyển sang Đang làm')}><Play />Đang làm</Button>}
              <Button disabled={busy || !note.trim()} onClick={() => send('state', { state: 'STUCK', note }, 'Đã báo vướng mắc cho Trưởng phòng')}><AlertTriangle />Vướng mắc</Button>
              {!task.paper.auto && <Button variant="primary" disabled={busy} onClick={() => send('done', { note }, 'Đã nộp tài liệu, việc hoàn thành')}><Check />Nộp và hoàn thành</Button>}
            </div>
            {task.extension ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
                <span>Đang xin lùi hạn tới <b>{vnDate(task.extension.endsOn)}</b>: {task.extension.reason}</span>
                <Button size="sm" disabled={busy} onClick={() => send(`/api/approvals/${task.extension!.requestId}/cancel`, {}, 'Đã rút đề nghị lùi hạn')}><Undo2 />Rút đề nghị</Button>
              </div>
            ) : task.endsOn && (
              <div className="flex flex-wrap items-end justify-end gap-2">
                <Field label="Hạn mới" htmlFor="new-end"><DatePicker id="new-end" value={newEnd} onChange={setNewEnd} /></Field>
                <Button disabled={busy || !newEnd || newEnd <= task.endsOn || !note.trim()} onClick={() => send('extend', { endsOn: newEnd, reason: note }, 'Đã gửi đề nghị lùi hạn')}><CalendarClock />Xin lùi hạn</Button>
              </div>
            )}
          </section>
        )}
      </div>
    </SheetContent>
  );
}
