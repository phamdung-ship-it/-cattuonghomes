'use client';

import { api, Badge, Button, DatePicker, Field, Input, Select, toast } from '@home/ui';
import { CheckCheck, Paperclip, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { today } from '@/lib/finance';
import { useProject, vnDate } from '@/lib/schedule';

export interface LoanCondition { id: string; text: string; dueOn: string | null; metOn: string | null }
export interface ProjectShare { projectCode: string; percent: number }

/** FI-05: the bank's disbursement conditions and how the loan's interest is charged to projects, for a credit line or a term loan. */
export function LoanExtras({ owner, id, conditions, shares, canEdit, onChange }: { owner: 'limit' | 'term'; id: string; conditions: LoanCondition[]; shares: ProjectShare[]; canEdit: boolean; onChange: () => void }) {
  return (
    <div className="flex flex-col gap-5 border-t border-border pt-4">
      <Conditions owner={owner} id={id} rows={conditions} canEdit={canEdit} onChange={onChange} />
      <Shares path={owner === 'limit' ? `/api/finance/loans/limits/${id}` : `/api/finance/loans/terms/${id}`} initial={shares} canEdit={canEdit} onChange={onChange} />
    </div>
  );
}

function Conditions({ owner, id, rows, canEdit, onChange }: { owner: 'limit' | 'term'; id: string; rows: LoanCondition[]; canEdit: boolean; onChange: () => void }) {
  const [text, setText] = useState('');
  const [dueOn, setDueOn] = useState('');
  const [files, setFiles] = useState<string | null>(null);
  const run = async (write: () => Promise<unknown>, done: string) => {
    try { await write(); toast.success(done); onChange(); } catch (e) { toast.error((e as Error).message); }
  };
  const add = () => run(async () => {
    await api('/api/finance/loans/conditions', { method: 'POST', body: { [owner === 'limit' ? 'limitId' : 'termLoanId']: id, text, dueOn: dueOn || null } });
    setText(''); setDueOn('');
  }, 'Đã thêm điều kiện');
  const now = today();
  return (
    <div className="flex flex-col gap-2">
      <b className="text-navy">Điều kiện giải ngân</b>
      {!rows.length && <p className="text-sm text-muted">Chưa có điều kiện</p>}
      {rows.map((c) => {
        const late = !c.metOn && !!c.dueOn && c.dueOn < now;
        return (
          <div key={c.id} className="rounded-md border border-border p-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex-1 text-sm">{c.text}{c.dueOn && <span className="block text-xs text-muted">Hạn {vnDate(c.dueOn)}</span>}</span>
              {c.metOn ? <Badge tone="success">Đáp ứng {vnDate(c.metOn)}</Badge> : late ? <Badge tone="danger">Quá hạn</Badge> : <Badge tone="neutral">Chưa đáp ứng</Badge>}
              <Button size="sm" variant="ghost" aria-label="Hồ sơ" onClick={() => setFiles(files === c.id ? null : c.id)}><Paperclip /></Button>
              {canEdit && !c.metOn && <Button size="sm" onClick={() => run(() => api(`/api/finance/loans/conditions/${c.id}`, { method: 'PATCH', body: { metOn: now } }), 'Đã ghi đáp ứng')}><CheckCheck />Đã đáp ứng</Button>}
              {canEdit && <Button size="sm" variant="ghost" aria-label="Xoá điều kiện" onClick={() => run(() => api(`/api/finance/loans/conditions/${c.id}`, { method: 'DELETE' }), 'Đã xoá điều kiện')}><Trash2 /></Button>}
            </div>
            {files === c.id && <div className="mt-2"><Attachments ownerType="loan-condition" ownerId={c.id} canEdit={canEdit} /></div>}
          </div>
        );
      })}
      {canEdit && (
        <div className="grid grid-cols-[1fr_10rem_auto] items-end gap-2">
          <Field label="Điều kiện" htmlFor={`cond-${id}`}><Input id={`cond-${id}`} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <Field label="Hạn đáp ứng" htmlFor={`due-${id}`}><DatePicker id={`due-${id}`} value={dueOn} onChange={setDueOn} /></Field>
          <Button size="sm" disabled={!text.trim()} onClick={add}><Plus />Thêm</Button>
        </div>
      )}
    </div>
  );
}

function Shares({ path, initial, canEdit, onChange }: { path: string; initial: ProjectShare[]; canEdit: boolean; onChange: () => void }) {
  const project = useProject();
  const [rows, setRows] = useState<{ projectCode: string; percent: string }[]>(initial.map((s) => ({ projectCode: s.projectCode, percent: String(s.percent) })));
  const [busy, setBusy] = useState(false);
  const total = rows.reduce((s, r) => s + (Number(r.percent) || 0), 0);
  const ok = !rows.length || (Math.round(total * 100) === 10_000 && rows.every((r) => r.projectCode));
  const set = (i: number, patch: Partial<(typeof rows)[number]>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  async function save() {
    setBusy(true);
    try {
      await api(path, { method: 'PATCH', body: { projectShares: rows.map((r) => ({ projectCode: r.projectCode, percent: Number(r.percent) })) } });
      toast.success('Đã lưu phân bổ lãi vay');
      onChange();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  }
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <b className="text-navy">Phân bổ lãi vay theo dự án</b>
        {canEdit && <Button size="sm" onClick={() => setRows((rs) => [...rs, { projectCode: '', percent: rs.length ? '' : '100' }])}><Plus />Thêm dự án</Button>}
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
          <Field label="Dự án" htmlFor={`sp-${i}`}><Select id={`sp-${i}`} value={r.projectCode || undefined} options={project.options} onChange={(v) => canEdit && set(i, { projectCode: v })} placeholder="Chọn dự án" /></Field>
          <Field label="Tỷ lệ (%)" htmlFor={`pc-${i}`}><Input id={`pc-${i}`} inputMode="decimal" value={r.percent} disabled={!canEdit} onChange={(e) => set(i, { percent: e.target.value.replace(',', '.') })} /></Field>
          {canEdit && <Button size="sm" variant="ghost" aria-label="Bỏ dự án" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}><Trash2 /></Button>}
        </div>
      ))}
      {rows.length > 0 && <p className={`text-right text-sm ${ok ? '' : 'text-danger'}`}>Tổng {total.toLocaleString('vi-VN')}%</p>}
      {canEdit && <div className="flex justify-end"><Button size="sm" variant="primary" disabled={busy || !ok} onClick={save}>Lưu phân bổ</Button></div>}
    </div>
  );
}
