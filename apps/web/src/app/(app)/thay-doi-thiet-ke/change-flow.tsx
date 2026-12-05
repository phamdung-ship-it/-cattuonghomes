'use client';

import { api, Badge, Button, Checkbox, DatePicker, Field, Input, prompt, Select, Textarea, toast } from '@home/ui';
import { CircleCheck, OctagonPause, Play, Send, UserCog } from 'lucide-react';
import { useState } from 'react';
import { CHANGE_STAGE } from '@/lib/design-track';
import { vnDate } from '@/lib/schedule';

export interface FlowFields {
  id: string; status: string; location: string; foundOn: string | null; proposer: string; currentState: string; scopeChange: string; legalAnswers: { q: string; yes: boolean; note?: string }[];
  kind: 'MINOR' | 'MAJOR' | null; rereview: boolean; classifiedAt: string | null; halted: boolean; haltedAt: string | null; haltLiftedAt: string | null; haltLift: string | null;
  rereviewOn: string | null; rereviewDoc: string; rereviewResult: string; consultant: string; fixDueOn: string | null; investorNoticeOn: string | null; closedAt: string | null;
}
export type Board = Record<string, { needed: number; adjusted: number; stage: string; questions: string[] }>;
const day = (v: string | null) => (v ? vnDate(v.slice(0, 10)) : '—');

/** The Khối's steps after «Ghi nhận»: four legal questions, the GDDA's classification, the halt, re-review, the consultant's fix, closing. */
export function ChangeFlow({ change: c, board, canEdit, canClassify, onChanged }: { change: FlowFields; board?: Board[string]; canEdit: boolean; canClassify: boolean; onChanged: () => void }) {
  const questions = board?.questions ?? [];
  const [answers, setAnswers] = useState<boolean[]>([0, 1, 2, 3].map((i) => c.legalAnswers[i]?.yes ?? false));
  const [rereview, setRereview] = useState(c.rereview);
  const [rr, setRr] = useState({ on: c.rereviewOn?.slice(0, 10) ?? '', doc: c.rereviewDoc, result: c.rereviewResult });
  const [designer, setDesigner] = useState({ consultant: c.consultant, fixDueOn: c.fixDueOn?.slice(0, 10) ?? '' });
  const [notice, setNotice] = useState(c.investorNoticeOn?.slice(0, 10) ?? '');
  const call = async (path: string, body: unknown, ok: string, method = 'POST') => {
    try { await api(`/api/design-changes/${c.id}/${path}`, { method, body }); toast.success(ok); onChanged(); } catch (e) { toast.error((e as Error).message); }
  };
  const major = answers.some(Boolean);
  const closed = !!c.closedAt;
  const lift = async () => { const reason = await prompt('Lý do gỡ dừng thi công', { confirmLabel: 'Gỡ dừng' }); if (reason) await call('lift', { reason }, 'Đã gỡ dừng thi công'); };
  return (
    <section className="flex flex-col gap-4 rounded-md border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-semibold text-navy">Xử lý thay đổi</h3>
        {board && <Badge tone={CHANGE_STAGE[board.stage]?.tone ?? 'info'}>{CHANGE_STAGE[board.stage]?.label ?? board.stage}</Badge>}
        {c.kind && <Badge tone={c.kind === 'MAJOR' ? 'danger' : 'info'}>Thay đổi {c.kind === 'MAJOR' ? 'lớn' : 'nhỏ'}</Badge>}
        {c.halted && <Badge tone="danger"><OctagonPause className="size-3" />Dừng thi công từ {day(c.haltedAt)}</Badge>}
        {!c.halted && c.haltLiftedAt && <Badge tone="success">Đã gỡ dừng {c.haltLift === 'AUTO' ? 'tự động' : 'bằng tay'} {day(c.haltLiftedAt)}</Badge>}
        {board && board.needed > 0 && <span className="text-muted">Bản vẽ đã có Rev điều chỉnh: {board.adjusted} / {board.needed}</span>}
      </div>

      <div>
        <h4 className="mb-1 text-xs font-semibold uppercase text-muted">Bốn câu hỏi pháp lý</h4>
        {questions.map((q, i) => (
          <div key={q} className="flex items-start justify-between gap-3 border-b border-border py-1.5 last:border-0">
            <span>{q}</span>
            <Select value={answers[i] ? 'yes' : 'no'} options={[{ value: 'no', label: 'Không' }, { value: 'yes', label: 'Có' }]} onChange={(v) => setAnswers((a) => a.map((x, j) => (j === i ? v === 'yes' : x)))} className="w-28 shrink-0" />
          </div>
        ))}
        {canEdit && !closed && !c.classifiedAt && <Button size="sm" className="mt-2" onClick={() => call('record', { legalAnswers: answers.map((yes) => ({ yes })) }, 'Đã lưu câu trả lời', 'PATCH')}>Lưu câu trả lời</Button>}
      </div>

      {canClassify && !closed && (
        <div className="flex flex-wrap items-end gap-3">
          <span>Đề xuất: <b>thay đổi {major ? 'lớn' : 'nhỏ'}</b></span>
          {!major && <Checkbox checked={rereview} onChange={setRereview}>Cần thẩm tra lại</Checkbox>}
          <Button size="sm" variant="primary" onClick={async () => { await api(`/api/design-changes/${c.id}/record`, { method: 'PATCH', body: { legalAnswers: answers.map((yes) => ({ yes })) } }).catch(() => undefined); await call('classify', { kind: major ? 'MAJOR' : 'MINOR', rereview }, 'Đã xác nhận phân loại'); }}><CircleCheck />Xác nhận phân loại</Button>
          {c.kind === 'MAJOR' && !c.halted && <Button size="sm" variant="danger" onClick={() => call('halt', {}, 'Đã dừng thi công')}><OctagonPause />Dừng thi công</Button>}
          {c.halted && <Button size="sm" onClick={lift}><Play />Gỡ dừng thi công</Button>}
        </div>
      )}

      {c.rereview && (
        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase text-muted">Kết quả thẩm tra lại</h4>
          {canEdit && !closed ? (
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <Field label="Ngày" htmlFor="rr-on"><DatePicker id="rr-on" value={rr.on} onChange={(v) => setRr((x) => ({ ...x, on: v }))} /></Field>
              <Field label="Văn bản kết quả" htmlFor="rr-doc"><Input id="rr-doc" value={rr.doc} onChange={(e) => setRr((x) => ({ ...x, doc: e.target.value }))} /></Field>
              <div className="sm:col-span-2"><Field label="Kết luận" htmlFor="rr-res"><Textarea id="rr-res" rows={2} value={rr.result} onChange={(e) => setRr((x) => ({ ...x, result: e.target.value }))} /></Field></div>
              <div><Button size="sm" disabled={!rr.on || !rr.doc.trim() || !rr.result.trim()} onClick={() => call('rereview', rr, 'Đã ghi nhận kết quả thẩm tra lại')}>Ghi nhận kết quả</Button></div>
            </div>
          ) : <p>{c.rereviewOn ? `${day(c.rereviewOn)} · ${c.rereviewDoc} · ${c.rereviewResult}` : 'Chưa có kết quả'}</p>}
        </div>
      )}

      {c.kind && (c.kind === 'MINOR' || c.status === 'APPROVED') && (
        <div>
          <h4 className="mb-1 text-xs font-semibold uppercase text-muted">Giao tư vấn sửa</h4>
          {canEdit && !closed ? (
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Đơn vị tư vấn thiết kế" htmlFor="ds-c"><Input id="ds-c" value={designer.consultant} onChange={(e) => setDesigner((x) => ({ ...x, consultant: e.target.value }))} className="w-64" /></Field>
              <Field label="Hạn sửa" htmlFor="ds-due"><DatePicker id="ds-due" value={designer.fixDueOn} onChange={(v) => setDesigner((x) => ({ ...x, fixDueOn: v }))} /></Field>
              <Button size="sm" disabled={!designer.consultant.trim() || !designer.fixDueOn} onClick={() => call('designer', designer, 'Đã giao tư vấn sửa')}><UserCog />Giao tư vấn sửa</Button>
            </div>
          ) : <p>{c.consultant ? `${c.consultant} · hạn ${day(c.fixDueOn)}` : 'Chưa giao'}</p>}
        </div>
      )}

      {c.kind === 'MAJOR' && (
        <div className="flex flex-wrap items-end gap-3">
          <span className="text-muted">Văn bản báo người quyết định đầu tư:</span>
          {canEdit && !closed ? <>
            <DatePicker id="nt-on" value={notice} onChange={setNotice} />
            <Button size="sm" disabled={!notice} onClick={() => call('notice', { on: notice }, 'Đã ghi ngày báo')}><Send />Ghi ngày báo</Button>
          </> : <b>{day(c.investorNoticeOn)}</b>}
        </div>
      )}

      {canEdit && !closed && c.status === 'APPROVED' && <div><Button size="sm" variant="primary" disabled={c.halted || (!!board && board.adjusted < board.needed)} onClick={() => call('close', {}, 'Đã đóng thay đổi')}><CircleCheck />Đóng thay đổi</Button></div>}
      {closed && <p className="text-muted">Đã đóng {day(c.closedAt)}</p>}
    </section>
  );
}
