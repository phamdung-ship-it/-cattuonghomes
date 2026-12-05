'use client';

import { api, Badge, Button, confirm, formatDateTime, SheetContent, Skeleton, Textarea, toast, useData } from '@home/ui';
import { Ban, Check, Pencil, Play, Send, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { vnDate } from '@/lib/schedule';
import { ITEM_STATE, type ItemDetail } from '@/lib/workplan';

/** One deliverable: its facts, what to do next with it, the thread with the head and collaborators, and its output files. */
export function ItemSheet({ id, onChanged, onEdit, onClose }: { id: string; onChanged: () => void; onEdit?: (i: ItemDetail) => void; onClose: () => void }) {
  const { data: item, reload } = useData<ItemDetail>(`/api/work-plans/items/${id}`);
  const [note, setNote] = useState('');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(path: string, payload: object, ok: string, method: 'POST' | 'DELETE' = 'POST') {
    setBusy(true);
    try {
      await api(path, { method, body: payload });
      toast.success(ok);
      setNote('');
      setReply('');
      reload();
      onChanged();
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const move = (state: string, ok: string) => run(`/api/work-plans/items/${id}/state`, { state, note }, ok);

  if (!item) return <SheetContent title="Việc trong tháng" size="lg"><Skeleton className="h-64" /></SheetContent>;
  const c = item.can;
  const facts: [string, string][] = [
    ['Người làm', item.plan.owner],
    ['Hạn', `${vnDate(item.dueOn)} · tuần ${item.week}`],
    ...(item.result ? [['Kết quả cần có', item.result] as [string, string]] : []),
    ...(item.goal !== null && item.plan.goals[item.goal] ? [['Mục tiêu', item.plan.goals[item.goal]!] as [string, string]] : []),
    ...(item.collaborators.length ? [['Phối hợp', item.collaborators.join(', ')] as [string, string]] : []),
    ['Nguồn', item.action ? `Kế hoạch phòng · ${item.action.quarter ? `Quý ${item.action.quarter}` : 'Hằng tháng'}: ${item.action.title}` : item.source],
    ['Giao bởi', item.assignedBy],
    ...(item.doneNote ? [['Kết quả đã làm', item.doneNote] as [string, string]] : []),
    ...(item.acceptedBy ? [['Nghiệm thu', item.acceptedBy] as [string, string]] : []),
  ];
  const needsNote = c.report || c.reopen || c.cancel;

  return (
    <SheetContent title={item.title} description={`Kế hoạch tháng ${Number(item.plan.month.slice(5))}/${item.plan.month.slice(0, 4)}`} size="lg">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={ITEM_STATE[item.state].tone}>{ITEM_STATE[item.state].label}</Badge>
          {item.overdue && <Badge tone="danger">Quá hạn</Badge>}
          {item.carried && <Badge tone="neutral">Từ tháng trước</Badge>}
          {c.edit && onEdit && <Button size="sm" className="ml-auto" onClick={() => onEdit(item)}><Pencil />Sửa</Button>}
          {c.remove && (
            <Button size="sm" className={c.edit && onEdit ? '' : 'ml-auto'} disabled={busy} onClick={async () => { if (await confirm('Xoá việc này khỏi kế hoạch?', { danger: true })) { if (await run(`/api/work-plans/items/${id}`, {}, 'Đã xoá việc', 'DELETE')) onClose(); } }}>
              <Trash2 />Xoá
            </Button>
          )}
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
          {facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line text-foreground">{v}</dd></div>)}
        </dl>

        {(c.start || needsNote || c.accept) && (
          <section className="flex flex-col gap-2 border-t border-border pt-4">
            {needsNote && <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={c.reopen ? 'Cần làm lại gì, hoặc kết quả đã đạt' : 'Kết quả đã làm, hoặc lý do huỷ'} aria-label="Ghi chú" />}
            <div className="flex flex-wrap justify-end gap-2">
              {c.start && <Button disabled={busy} onClick={() => move('DOING', 'Đã chuyển sang Đang làm')}><Play />Bắt đầu</Button>}
              {c.cancel && <Button disabled={busy || !note.trim()} onClick={() => move('CANCELLED', 'Đã huỷ việc')}><Ban />Huỷ việc</Button>}
              {c.reopen && <Button disabled={busy || !note.trim()} onClick={() => move('DOING', 'Đã trả lại để làm tiếp')}><Undo2 />Làm lại</Button>}
              {c.accept && <Button variant="primary" disabled={busy} onClick={() => move('DONE', 'Đã nghiệm thu')}><Check />Nghiệm thu</Button>}
              {c.report && <Button variant="primary" disabled={busy || !note.trim()} onClick={() => move('REVIEW', 'Đã báo xong, chờ nghiệm thu')}><Check />Báo xong</Button>}
            </div>
          </section>
        )}

        <section className="border-t border-border pt-4">
          <h3 className="mb-2 text-sm font-semibold text-navy">Tệp kết quả</h3>
          <Attachments ownerType="work-item" ownerId={item.id} canEdit={c.files} />
        </section>

        <section className="border-t border-border pt-4">
          <h3 className="mb-2 text-sm font-semibold text-navy">Trao đổi</h3>
          <ul className="mb-3 flex flex-col gap-3">
            {item.comments.length === 0 && <li className="text-sm text-muted">Chưa có trao đổi</li>}
            {item.comments.map((m) => (
              <li key={m.id} className="rounded-md bg-surface-2 px-3 py-2 text-sm">
                <div className="mb-0.5 flex items-center gap-2 text-xs text-muted">
                  <span className="font-medium text-foreground">{m.by}</span>
                  <span>{formatDateTime(m.at)}</span>
                  {m.mine && <button type="button" className="ml-auto hover:text-danger" aria-label="Xoá bình luận" onClick={() => run(`/api/work-plans/comments/${m.id}`, {}, 'Đã xoá', 'DELETE')}><Trash2 className="size-3.5" /></button>}
                </div>
                <p className="whitespace-pre-line">{m.body}</p>
              </li>
            ))}
          </ul>
          {c.comment && (
            <div className="flex items-end gap-2">
              <Textarea rows={2} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Viết trao đổi…" aria-label="Trao đổi" />
              <Button aria-label="Gửi" disabled={busy || !reply.trim()} onClick={() => run(`/api/work-plans/items/${id}/comments`, { body: reply }, 'Đã gửi')}><Send /></Button>
            </div>
          )}
        </section>
      </div>
    </SheetContent>
  );
}
