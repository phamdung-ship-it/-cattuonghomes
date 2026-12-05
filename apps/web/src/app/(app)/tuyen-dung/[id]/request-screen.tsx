'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, DialogContent, Field, formatMoney, Input, PageHeader, RowAction, Skeleton, Textarea, toast, useData, type Column } from '@home/ui';
import { Ban, Plus, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { HIRING_STATE, STAGE, type HiringState, type Stage } from '@/lib/hiring';
import { vnDate } from '@/lib/schedule';

interface Cand { id: string; fullName: string; phone: string; email: string; source: string; stage: Stage; screening: { fit: number } | null; passed: boolean | null }
interface Req {
  id: string; code: string; seat: string; headcount: number; reason: string; budget: number | null; neededBy: string; state: HiringState; due: string | null; canHr: boolean; candidates: Cand[]; requestId: string | null; waiting: { label: string; canDecide: boolean } | null;
}

/** One request: what was asked and approved, and its applicants by stage. */
export function RequestScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data, reload } = useData<Req>(`/api/hiring/${id}`);
  const [adding, setAdding] = useState(false);
  if (!data) return <><PageHeader title="Tuyển dụng" /><Skeleton className="h-96" /></>;
  const close = async () => {
    if (!(await confirm(data.state === 'PENDING' ? 'Rút đề nghị tuyển dụng?' : 'Đóng đề nghị, dừng tuyển?'))) return;
    try { await api(`/api/hiring/${id}/close`, { method: 'POST' }); toast.success('Đã đóng'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Cand>[] = [
    { id: 'name', header: 'Ứng viên', cell: (c) => <div><div className="font-medium text-navy">{c.fullName}</div><div className="text-xs text-muted">{[c.phone, c.email].filter(Boolean).join(' · ')}</div></div> },
    { id: 'source', header: 'Nguồn', value: (c) => c.source },
    { id: 'fit', header: 'Đánh giá hồ sơ (máy chấm)', kind: 'number', value: (c) => (c.screening ? `${Math.round(c.screening.fit * 100)}%` : '') },
    { id: 'passed', header: 'Phỏng vấn', cell: (c) => (c.passed === null ? null : <Badge tone={c.passed ? 'success' : 'danger'}>{c.passed ? 'Đạt điều kiện tuyển' : 'Chưa đạt'}</Badge>) },
    { id: 'stage', header: 'Bước', kind: 'status', cell: (c) => <Badge tone={STAGE[c.stage].tone}>{STAGE[c.stage].label}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (c) => (data.canHr && !['HIRED', 'REJECTED', 'OFFER'].includes(c.stage) ? (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <RowAction label="Không chọn" icon={<Ban />} onClick={async () => {
            if (!(await confirm(`Không chọn ${c.fullName}?`))) return;
            const base = `/api/hiring/candidates/${c.id}`;
            try {
              // The update replaces the whole record, and the list row carries no note, so read it first.
              const full = await api<{ fullName: string; phone: string; email: string; source: string; note: string }>(base);
              await api(base, { method: 'PUT', body: { fullName: full.fullName, phone: full.phone, email: full.email, source: full.source, note: full.note, stage: 'REJECTED' } });
              toast.success('Đã ghi không chọn');
              reload();
            } catch (e) { toast.error((e as Error).message); }
          }} />
        </span>
      ) : null),
    },
  ];
  const open = data.state === 'PENDING' || data.state === 'APPROVED';
  return (
    <>
      <PageHeader
        title={`${data.code} · ${data.seat}`}
        description={`Cần ${data.headcount} người trước ${vnDate(data.neededBy)}${data.due ? ` · hạn tuyển 45 ngày đến ${vnDate(data.due)}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={HIRING_STATE[data.state].tone}>{data.waiting ? `Chờ ${data.waiting.label} duyệt` : HIRING_STATE[data.state].label}</Badge>
            {data.requestId && <Link className="text-sm text-link" href={`/phe-duyet/${data.requestId}`}>Các bước duyệt</Link>}
            {data.canHr && data.state === 'APPROVED' && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Thêm ứng viên</Button>}
            {open && <Button size="sm" onClick={close}><XCircle />{data.state === 'PENDING' ? 'Rút đề nghị' : 'Dừng tuyển'}</Button>}
          </div>
        }
      />
      <div className="mb-4 rounded-lg border border-border bg-card p-4 text-sm">
        <div className="whitespace-pre-line">{data.reason}</div>
        {data.budget ? <div className="mt-2 text-muted">Lương dự kiến {formatMoney(data.budget)}/người/tháng</div> : null}
      </div>
      <DataTable columns={cols} rows={data.candidates} paging="local" rowKey={(c) => c.id} onRowClick={data.canHr ? (c) => router.push(`/tuyen-dung/ung-vien/${c.id}`) : undefined} emptyText={data.state === 'PENDING' ? 'Chờ duyệt đề nghị' : 'Chưa có ứng viên'} />
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <AddCandidate hiringId={id} onDone={(cid) => { setAdding(false); router.push(`/tuyen-dung/ung-vien/${cid}`); }} />}</Dialog>
    </>
  );
}

function AddCandidate({ hiringId, onDone }: { hiringId: string; onDone: (id: string) => void }) {
  const [f, setF] = useState({ fullName: '', phone: '', email: '', source: '', note: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ id: string }>(`/api/hiring/${hiringId}/candidates`, { method: 'POST', body: f }); onDone(r.id); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Ứng viên mới" footer={<Button variant="primary" disabled={busy || f.fullName.trim().length < 2} onClick={save}>Lưu</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Họ tên" htmlFor="cn"><Input id="cn" value={f.fullName} onChange={set('fullName')} /></Field>
        <Field label="Nguồn" htmlFor="cs"><Input id="cs" placeholder="TopCV, giới thiệu nội bộ…" value={f.source} onChange={set('source')} /></Field>
        <Field label="Điện thoại" htmlFor="cp"><Input id="cp" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="Email" htmlFor="ce"><Input id="ce" value={f.email} onChange={set('email')} /></Field>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="cno"><Textarea id="cno" rows={2} value={f.note} onChange={set('note')} /></Field></div>
      </div>
    </DialogContent>
  );
}
