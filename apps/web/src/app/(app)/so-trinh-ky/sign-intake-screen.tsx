'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DateTimePicker, Dialog, DialogContent, Field, Input, PageHeader, RowAction, Select, Skeleton, StatCard, Textarea, toast, useData, type Column } from '@home/ui';
import { AlarmClock, ArrowRight, FileSignature, Inbox, Plus, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { vnTime } from '@/lib/assets';
import { vnDate } from '@/lib/schedule';

type Step = 'RECEIVED' | 'CLASSIFIED' | 'SUBMITTED' | 'NUMBERED' | 'SEALED' | 'RETURNED';
interface Row {
  id: string; kind: string; department: string; title: string; receivedAt: string; urgent: boolean; keepOriginal: boolean; slotAt: string; dueBack: string;
  step: Step; signer: string; letterId: string | null; number: string; overdue: boolean; steps: Record<Step, { by: string; at: string } | null>;
}

const KINDS: Record<string, string> = { LETTER_OUT: 'Công văn đi', REPORT: 'Báo cáo', EXTERNAL: 'Hồ sơ phát hành ngoài Tập đoàn', INTERNAL: 'Thông báo, đề xuất, hồ sơ hành chính nội bộ', CONTRACT: 'Hợp đồng', OTHER: 'Khác' };
const SIGNERS: Record<string, string> = { KSNB: 'Kiểm soát nội bộ', PC: 'Pháp chế', GD: 'Giám đốc' };
const STEP: Record<Step, string> = { RECEIVED: 'Đã tiếp nhận', CLASSIFIED: 'Đã phân loại', SUBMITTED: 'Đang trình ký', NUMBERED: 'Đã lấy số', SEALED: 'Đã đóng dấu, chờ trả', RETURNED: 'Đã trả' };
const NEXT: Partial<Record<Step, { step: Step; label: string }>> = {
  RECEIVED: { step: 'CLASSIFIED', label: 'Phân loại' }, CLASSIFIED: { step: 'SUBMITTED', label: 'Trình' }, SUBMITTED: { step: 'NUMBERED', label: 'Lấy số' },
  NUMBERED: { step: 'SEALED', label: 'Đóng dấu vào sổ' }, SEALED: { step: 'RETURNED', label: 'Trả hồ sơ' },
};
type Filter = 'all' | 'waiting' | 'signing' | 'back' | 'late';
const match: Record<Filter, (r: Row) => boolean> = {
  all: () => true, waiting: (r) => r.step === 'RECEIVED' || r.step === 'CLASSIFIED', signing: (r) => r.step === 'SUBMITTED', back: (r) => r.step === 'NUMBERED' || r.step === 'SEALED', late: (r) => r.overdue,
};
const nowLocal = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 16);

/** L19 «Quy định trình ký – đóng dấu hồ sơ»: every paper handed in for signature, where it is, and when it is due back. */
export function SignIntakeScreen({ canEdit }: { canEdit: boolean }) {
  const router = useRouter();
  const { data, reload } = useData<Row[]>('/api/office/sign-intake');
  const [filter, setFilter] = useState<Filter>('all');
  const [adding, setAdding] = useState(false);
  const [moving, setMoving] = useState<Row | null>(null);
  const rows = useMemo(() => (data ?? []).filter(match[filter]), [data, filter]);
  const count = (f: Filter) => String((data ?? []).filter(match[f]).length);

  const advance = async (r: Row) => {
    const next = NEXT[r.step]!;
    if (next.step === 'CLASSIFIED' || next.step === 'SEALED' || (next.step === 'NUMBERED' && !r.letterId)) return setMoving(r);
    if (!(await confirm(`${next.label}: ${r.title}?`, { confirmLabel: next.label }))) return;
    try { await api(`/api/office/sign-intake/${r.id}/next`, { method: 'POST', body: {} }); toast.success(STEP[next.step]); reload(); } catch (e) { toast.error((e as Error).message); }
  };

  const cols: Column<Row>[] = [
    { id: 'received', header: 'Tiếp nhận', kind: 'date', value: (r) => vnTime(r.receivedAt) },
    { id: 'title', header: 'Hồ sơ', cell: (r) => <span className="flex items-center gap-1">{r.urgent && <Badge tone="danger">Khẩn</Badge>}{r.keepOriginal && <Badge tone="info">Lưu bản gốc</Badge>}<span className="truncate">{r.title}</span></span>, value: (r) => r.title },
    { id: 'kind', header: 'Loại', value: (r) => KINDS[r.kind] ?? r.kind },
    { id: 'dept', header: 'Phòng gửi', value: (r) => r.department },
    { id: 'slot', header: 'Giờ trình ký', kind: 'date', value: (r) => vnTime(r.slotAt) },
    { id: 'signer', header: 'Nơi ký', value: (r) => SIGNERS[r.signer] ?? '' },
    { id: 'number', header: 'Số', kind: 'code', value: (r) => r.number },
    { id: 'due', header: 'Hạn trả', kind: 'date', value: (r) => vnDate(r.dueBack) },
    { id: 'step', header: 'Tình trạng', kind: 'status', cell: (r) => <Badge tone={r.overdue ? 'danger' : r.step === 'RETURNED' ? 'success' : 'info'}>{r.overdue ? `Quá hạn trả · ${STEP[r.step]}` : STEP[r.step]}</Badge>, value: (r) => (r.overdue ? 'Quá hạn trả' : STEP[r.step]) },
    { id: 'by', header: 'Người thực hiện', value: (r) => r.steps[r.step]?.by ?? '' },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          {canEdit && NEXT[r.step] && <RowAction label={NEXT[r.step]!.label} icon={r.step === 'SEALED' ? <Undo2 /> : <ArrowRight />} onClick={() => advance(r)} />}
          {r.letterId && <RowAction label="Mở văn bản" icon={<FileSignature />} onClick={() => router.push(`/van-thu/${r.letterId}`)} />}
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Sổ tiếp nhận trình ký" description="Trước 11:00 trình lúc 11:00 · 11:00–16:00 trình lúc 16:30 · sau 16:00 trình sáng ngày làm việc kế tiếp · trả sau 1 ngày làm việc" actions={canEdit && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Tiếp nhận hồ sơ</Button>} />
      {!data ? <Skeleton className="h-96" /> : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <StatCard label="Chờ trình" value={count('waiting')} icon={Inbox} tone="info" onClick={() => setFilter(filter === 'waiting' ? 'all' : 'waiting')} active={filter === 'waiting'} />
            <StatCard label="Đang trình ký" value={count('signing')} icon={FileSignature} tone="warning" onClick={() => setFilter(filter === 'signing' ? 'all' : 'signing')} active={filter === 'signing'} />
            <StatCard label="Chờ trả" value={count('back')} icon={Undo2} tone="violet" onClick={() => setFilter(filter === 'back' ? 'all' : 'back')} active={filter === 'back'} />
            <StatCard label="Quá hạn trả" value={count('late')} icon={AlarmClock} tone={count('late') === '0' ? 'success' : 'danger'} onClick={() => setFilter(filter === 'late' ? 'all' : 'late')} active={filter === 'late'} />
          </div>
          <DataTable columns={cols} rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => canEdit && NEXT[r.step] && advance(r)} emptyText="Chưa tiếp nhận hồ sơ nào" />
        </div>
      )}
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <Register onDone={() => { setAdding(false); reload(); }} />}</Dialog>
      <Dialog open={!!moving} onOpenChange={(v) => !v && setMoving(null)}>{moving && <Move r={moving} onDone={() => { setMoving(null); reload(); }} />}</Dialog>
    </>
  );
}

function Register({ onDone }: { onDone: () => void }) {
  const { data: letters } = useData<{ letters: { id: string; direction: string; status: string; number: string; subject: string }[] }>('/api/office/letters');
  const [f, setF] = useState({ kind: 'LETTER_OUT', department: '', title: '', receivedAt: nowLocal(), urgent: false, keepOriginal: true, letterId: '', note: '' });
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const outs = (letters?.letters ?? []).filter((l) => l.direction === 'OUT' && (l.status === 'PENDING' || l.status === 'SIGNED')).map((l) => ({ value: l.id, label: `${l.number || 'Chưa có số'} · ${l.subject}` }));
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ slotAt: string }>('/api/office/sign-intake', { method: 'POST', body: { ...f, receivedAt: `${f.receivedAt}:00+07:00`, letterId: f.letterId || null } });
      toast.success(`Đã tiếp nhận, trình ký lúc ${vnTime(r.slotAt)}`);
      onDone();
    } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Tiếp nhận hồ sơ trình ký" size="lg" footer={<Button variant="primary" disabled={busy || !f.receivedAt || f.department.trim().length < 1 || f.title.trim().length < 2} onClick={save}>Tiếp nhận</Button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Loại hồ sơ" htmlFor="sk"><Select id="sk" value={f.kind} options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))} onChange={(v) => set({ kind: v })} /></Field>
        <Field label="Thời điểm nhận" htmlFor="sr"><DateTimePicker id="sr" value={f.receivedAt} onChange={(v) => set({ receivedAt: v })} /></Field>
        <Field label="Phòng gửi" htmlFor="sd"><Input id="sd" value={f.department} onChange={(e) => set({ department: e.target.value })} /></Field>
        <Field label="Văn bản đi (để lấy số)" htmlFor="sl"><Select id="sl" value={f.letterId} options={[{ value: '', label: 'Không gắn văn bản đi' }, ...outs]} onChange={(v) => set({ letterId: v })} /></Field>
        <div className="sm:col-span-2"><Field label="Tên hồ sơ" htmlFor="st"><Input id="st" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
        <div className="flex flex-wrap gap-4 sm:col-span-2">
          <Checkbox checked={f.urgent} onChange={(v) => set({ urgent: v })}>Khẩn</Checkbox>
          <Checkbox checked={f.keepOriginal} onChange={(v) => set({ keepOriginal: v })}>Tổng hợp lưu bản gốc, phòng nhận bản sao đóng dấu</Checkbox>
        </div>
        <div className="sm:col-span-2"><Field label="Ghi chú" htmlFor="sn"><Textarea id="sn" rows={2} value={f.note} onChange={(e) => set({ note: e.target.value })} /></Field></div>
      </div>
    </DialogContent>
  );
}

function Move({ r, onDone }: { r: Row; onDone: () => void }) {
  const next = NEXT[r.step]!;
  const [f, setF] = useState({ signer: r.signer || 'GD', number: '', copies: '1' });
  const [busy, setBusy] = useState(false);
  const body = next.step === 'CLASSIFIED' ? { signer: f.signer } : next.step === 'NUMBERED' ? { number: f.number } : { copies: Number(f.copies) };
  const save = async () => {
    setBusy(true);
    try { await api(`/api/office/sign-intake/${r.id}/next`, { method: 'POST', body }); toast.success(STEP[next.step]); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title={`${next.label}: ${r.title}`} footer={<Button variant="primary" disabled={busy || (next.step === 'NUMBERED' && !f.number.trim())} onClick={save}>{next.label}</Button>}>
      {next.step === 'CLASSIFIED' && <Field label="Trình ký tại" htmlFor="ms"><Select id="ms" value={f.signer} options={Object.entries(SIGNERS).map(([value, label]) => ({ value, label }))} onChange={(v) => setF((x) => ({ ...x, signer: v }))} /></Field>}
      {next.step === 'NUMBERED' && <Field label="Số văn bản" htmlFor="mn"><Input id="mn" value={f.number} onChange={(e) => setF((x) => ({ ...x, number: e.target.value }))} /></Field>}
      {next.step === 'SEALED' && <Field label="Số bản đóng dấu" htmlFor="mc"><Input id="mc" type="number" min={1} value={f.copies} onChange={(e) => setF((x) => ({ ...x, copies: e.target.value }))} /></Field>}
    </DialogContent>
  );
}
