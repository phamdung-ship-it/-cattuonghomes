'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, formatMoney, Input, MoneyInput, PageHeader, RowAction, Select, Skeleton, Tabs, Textarea, toast, useData, type Column } from '@home/ui';
import { ClipboardCheck, Plus, XCircle } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { GRADE_OPTIONS, HIRING_STATE, ONBOARDING, RESULT, STEP_OPTIONS, type HiringState, type Scale } from '@/lib/hiring';
import { vnDate } from '@/lib/schedule';

interface Row { id: string; code: string; seat: string; headcount: number; neededBy: string; state: HiringState; candidates: number; hired: number; late: boolean; waiting?: { label: string; canDecide: boolean } | null }
interface OnProbation {
  userId: string; name: string; seat: string; joinedOn: string | null; probationUntil: string; onboarding: Record<string, boolean>; canReview: boolean;
  review: { result: keyof typeof RESULT; note: string; grade: string | null; step: number | null; approved: boolean } | null;
}
interface Data { canHr: boolean; canAsk: boolean; rows: Row[]; probation: OnProbation[] }

/** QT-NS-01: requests for people and where each stands; people on probation with their onboarding and review. */
export function HiringScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<Data>('/api/hiring');
  const [tab, setTab] = useState<'requests' | 'probation'>(params.get('tab') === 'probation' ? 'probation' : 'requests');
  const [asking, setAsking] = useState(false);
  const [person, setPerson] = useState<OnProbation | null>(null);
  if (!data) return <><PageHeader title="Quản lý tuyển dụng" /><Skeleton className="h-96" /></>;
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (r) => r.code },
    { id: 'seat', header: 'Vị trí', value: (r) => r.seat },
    { id: 'n', header: 'Đã nhận / cần', kind: 'number', value: (r) => `${r.hired}/${r.headcount}` },
    { id: 'cand', header: 'Ứng viên', kind: 'number', value: (r) => String(r.candidates) },
    { id: 'need', header: 'Cần trước', kind: 'date', value: (r) => vnDate(r.neededBy) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <div className="flex gap-1"><Badge tone={HIRING_STATE[r.state].tone}>{r.waiting ? `Chờ ${r.waiting.label} duyệt` : HIRING_STATE[r.state].label}</Badge>{r.late && <Badge tone="danger">Quá 45 ngày</Badge>}</div> },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (r.state === 'PENDING' || r.state === 'APPROVED' ? (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          <RowAction label={r.state === 'PENDING' ? 'Rút đề nghị' : 'Dừng tuyển'} icon={<XCircle />} danger onClick={async () => {
            if (!(await confirm(r.state === 'PENDING' ? 'Rút đề nghị tuyển dụng?' : 'Đóng đề nghị, dừng tuyển?'))) return;
            try { await api(`/api/hiring/${r.id}/close`, { method: 'POST' }); toast.success('Đã đóng'); reload(); } catch (e) { toast.error((e as Error).message); }
          }} />
        </span>
      ) : null),
    },
  ];
  const done = (p: OnProbation) => ONBOARDING.filter(([k]) => p.onboarding[k]).length;
  const probationCols: Column<OnProbation>[] = [
    { id: 'name', header: 'Họ tên', cell: (p) => <div><div className="font-medium text-navy">{p.name}</div><div className="text-xs text-muted">{p.seat}</div></div> },
    { id: 'joined', header: 'Vào làm', kind: 'date', value: (p) => (p.joinedOn ? vnDate(p.joinedOn) : '') },
    { id: 'until', header: 'Hết thử việc', kind: 'date', value: (p) => vnDate(p.probationUntil) },
    { id: 'onb', header: 'Hội nhập', kind: 'number', value: (p) => `${done(p)}/${ONBOARDING.length}` },
    { id: 'review', header: 'Đánh giá thử việc', kind: 'status', cell: (p) => (p.review ? <Badge tone={p.review.approved ? 'success' : 'warning'}>{RESULT[p.review.result]}{p.review.approved ? '' : ' · chờ duyệt'}</Badge> : <Badge tone="neutral">Chưa đánh giá</Badge>) },
    // The review takes a result and a note, so the row's step opens the probation dialog.
    { id: 'act', header: '', kind: 'actions', cell: (p) => (p.canReview && !p.review ? <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Đánh giá thử việc" icon={<ClipboardCheck />} onClick={() => setPerson(p)} /></span> : null) },
  ];
  return (
    <>
      <PageHeader title="Quản lý tuyển dụng" actions={data.canAsk && <Button size="sm" variant="primary" onClick={() => setAsking(true)}><Plus />Đề nghị tuyển dụng</Button>} />
      <div className="mb-3"><Tabs tabs={[{ value: 'requests', label: 'Đề nghị tuyển dụng' }, { value: 'probation', label: `Thử việc (${data.probation.length})` }]} value={tab} onChange={setTab} /></div>
      {tab === 'requests'
        ? <DataTable columns={cols} rows={data.rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/tuyen-dung/${r.id}`)} emptyText="Chưa có đề nghị tuyển dụng" />
        : <DataTable columns={probationCols} rows={data.probation} rowKey={(p) => p.userId} onRowClick={(p) => setPerson(p)} emptyText="Không có ai đang thử việc" />}
      <Dialog open={asking} onOpenChange={setAsking}>{asking && <Ask onDone={(id) => { setAsking(false); router.push(`/tuyen-dung/${id}`); }} />}</Dialog>
      <Dialog open={!!person} onOpenChange={(v) => !v && setPerson(null)}>{person && <Probation p={person} onDone={() => { setPerson(null); reload(); }} />}</Dialog>
    </>
  );
}

function Ask({ onDone }: { onDone: (id: string) => void }) {
  const { data } = useData<{ seats: { code: string; title: string }[]; scale: Scale[] }>('/api/hiring/seats');
  const [f, setF] = useState({ positionCode: '', headcount: '1', reason: '', budget: null as number | null, neededBy: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api<{ id: string; code: string }>('/api/hiring', { method: 'POST', body: { ...f, headcount: Number(f.headcount) } }); toast.success(`Đã trình duyệt ${r.code}`); onDone(r.id); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Đề nghị tuyển dụng" footer={<Button variant="primary" disabled={busy || !f.positionCode || f.reason.trim().length < 5 || !f.neededBy} onClick={save}>Trình duyệt</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Vị trí" htmlFor="pos"><Select id="pos" value={f.positionCode || undefined} options={(data?.seats ?? []).map((s) => ({ value: s.code, label: s.title }))} onChange={(v) => setF((x) => ({ ...x, positionCode: v }))} /></Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Số người" htmlFor="hc"><Input id="hc" type="number" min={1} value={f.headcount} onChange={(e) => setF((x) => ({ ...x, headcount: e.target.value }))} /></Field>
          <Field label="Lương dự kiến/người/tháng" htmlFor="bg"><MoneyInput id="bg" value={f.budget} onChange={(v) => setF((x) => ({ ...x, budget: v }))} /></Field>
          <Field label="Cần trước ngày" htmlFor="nb"><DatePicker id="nb" value={f.neededBy} onChange={(v) => setF((x) => ({ ...x, neededBy: v }))} /></Field>
        </div>
        <Field label="Lý do" htmlFor="rs"><Textarea id="rs" rows={3} value={f.reason} onChange={(e) => setF((x) => ({ ...x, reason: e.target.value }))} /></Field>
        {f.budget ? <p className="text-sm text-muted">Tổng {formatMoney(f.budget * Number(f.headcount || 1))}/tháng</p> : null}
      </div>
    </DialogContent>
  );
}

function Probation({ p, onDone }: { p: OnProbation; onDone: () => void }) {
  const [onb, setOnb] = useState(p.onboarding);
  const [f, setF] = useState({ result: 'PASS' as keyof typeof RESULT, note: '', grade: 'N4', step: '1' });
  const [busy, setBusy] = useState(false);
  const pending = p.review && !p.review.approved;
  const tick = async (k: string, v: boolean) => {
    const next = { ...onb, [k]: v };
    setOnb(next);
    try { await api(`/api/hiring/onboarding/${p.userId}`, { method: 'PUT', body: next }); } catch (e) { toast.error((e as Error).message); }
  };
  const send = async () => {
    setBusy(true);
    try { await api(`/api/hiring/probation/${p.userId}`, { method: 'POST', body: { result: f.result, note: f.note, ...(f.result === 'PASS' && { grade: f.grade, step: Number(f.step) }) } }); toast.success('Đã trình Giám đốc duyệt'); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title={`${p.name} · thử việc đến ${vnDate(p.probationUntil)}`} size="lg" footer={p.canReview && !pending && <Button variant="primary" disabled={busy || f.note.trim().length < 5} onClick={send}>Trình duyệt kết quả</Button>}>
      <div className="flex flex-col gap-4">
        <section>
          <h3 className="mb-2 text-sm font-semibold text-navy">Hội nhập 2 tuần</h3>
          <div className="grid gap-2 sm:grid-cols-2">{ONBOARDING.map(([k, label]) => <Checkbox key={k} checked={!!onb[k]} onChange={(v) => p.canReview && tick(k, v)}>{label}</Checkbox>)}</div>
        </section>
        <section>
          <h3 className="mb-2 text-sm font-semibold text-navy">Đánh giá thử việc</h3>
          {pending || p.review?.approved
            ? <div className="text-sm"><Badge tone={p.review!.approved ? 'success' : 'warning'}>{RESULT[p.review!.result]}{p.review!.grade ? ` · ${p.review!.grade} bậc ${p.review!.step}` : ''}</Badge><p className="mt-2 whitespace-pre-line">{p.review!.note}</p></div>
            : p.canReview && (
              <div className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Kết quả" htmlFor="rr"><Select id="rr" value={f.result} options={Object.entries(RESULT).map(([value, label]) => ({ value, label }))} onChange={(v) => setF((x) => ({ ...x, result: v as keyof typeof RESULT }))} /></Field>
                  {f.result === 'PASS' && <Field label="Ngạch" htmlFor="rg"><Select id="rg" value={f.grade} options={GRADE_OPTIONS} onChange={(v) => setF((x) => ({ ...x, grade: v }))} /></Field>}
                  {f.result === 'PASS' && <Field label="Bậc" htmlFor="rs2"><Select id="rs2" value={f.step} options={STEP_OPTIONS} onChange={(v) => setF((x) => ({ ...x, step: v }))} /></Field>}
                </div>
                <Field label="Nhận xét" htmlFor="rn"><Textarea id="rn" rows={3} value={f.note} onChange={(e) => setF((x) => ({ ...x, note: e.target.value }))} /></Field>
              </div>
            )}
        </section>
      </div>
    </DialogContent>
  );
}
