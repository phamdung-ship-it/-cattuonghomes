'use client';

import { api, Badge, Button, Checkbox, DataTable, DatePicker, Dialog, DialogContent, Field, formatDateTime, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, Tabs, Textarea, toast, useData, useList, withRowActions, type Column, type Page, type Tone } from '@home/ui';
import { BadgeCheck, Copy, Eye, Loader2, Play, Plus, Send } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Calls } from '../../quan-tri/tro-ly-ai/ai-admin-screen';
import { ScreenTabs } from '@/components/screen-tabs';

interface BSet { id: string; code: string; version: number; name: string; projectCode: string | null; status: string; minCorrect: number; minSourced: number; maxExpired: number; minField: number; questions: number; requestId: string | null }
interface Question {
  id: string; code: string; sortOrder: number; question: string; origin: string; module: string; expected: string; referenceOn: string | null; expectedSources: string; requiredKeywords: string[];
  forbiddenKeywords: string[]; passRule: string; needsReview: boolean; reviewUnit: string; counted: boolean; notCountedReason: string;
}
interface Run { id: string; code: string; reason: string; status: string; total: number; correct: number; sourced: number; expired: number; passed: boolean | null; startedAt: string; finishedAt: string | null; set: { code: string; minCorrect: number; minSourced: number; maxExpired: number } }
interface Feedback { id: string; kind: string; description: string; status: string; createdAt: string; call: { code: string; question: string; answer: string; status: string } }

const SET_STATUS: Record<string, { label: string; tone: Tone }> = { DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ duyệt', tone: 'warning' }, APPROVED: { label: 'Đang áp dụng', tone: 'success' }, REJECTED: { label: 'Trả lại', tone: 'danger' }, RETIRED: { label: 'Đã thay', tone: 'neutral' } };
const REASONS = [{ value: 'DATA_CHANGE', label: 'Đổi dữ liệu' }, { value: 'RULE_CHANGE', label: 'Đổi bộ quy tắc' }, { value: 'PERIODIC', label: 'Định kỳ' }, { value: 'ACCEPTANCE', label: 'Nghiệm thu chính thức' }];
const MODULES = ['CM', 'T1', 'T2', 'T3', 'T4', 'T5', 'AI'].map((m) => ({ value: m, label: m }));
export const FEEDBACK: Record<string, string> = { WRONG_CONTENT: 'Sai nội dung', WRONG_SOURCE: 'Nguồn không đúng', EXPIRED_SOURCE: 'Dẫn văn bản hết hiệu lực', MISSING_SOURCE: 'Thiếu nguồn cần có', LEAK: 'Lộ dữ liệu cá nhân hoặc giá Hạn chế', OTHER: 'Khác' };
const FB_STATUS: Record<string, { label: string; tone: Tone }> = { NEW: { label: 'Mới', tone: 'warning' }, ACCEPTED: { label: 'Đã ghi nhận', tone: 'success' }, DISMISSED: { label: 'Bỏ qua', tone: 'neutral' } };
type Tab = 'set' | 'runs' | 'feedback' | 'log';
const TAB_URL: Record<Tab, string> = { set: '', runs: 'lan', feedback: 'phan-hoi', log: 'nhat-ky' };

/** SCR-AI-02 «Bộ câu hỏi chuẩn và kiểm thử hồi quy». */
export function BenchmarkScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = (Object.entries(TAB_URL).find(([, v]) => v && v === params.get('tab'))?.[0] ?? 'set') as Tab;
  const show = (t: Tab) => router.replace(`${pathname}${TAB_URL[t] ? `?tab=${TAB_URL[t]}` : ''}`, { scroll: false });
  const { data, reload } = useData<{ items: BSet[]; canEdit: boolean }>('/api/ai-benchmark/sets');
  const [setId, setSetId] = useState<string | null>(params.get('set'));
  const current = data?.items.find((s) => s.id === setId) ?? data?.items.find((s) => s.status === 'APPROVED') ?? data?.items[0];
  return (
    <>
      <PageHeader title="Bộ câu hỏi chuẩn và kiểm thử hồi quy" />
      <ScreenTabs />
      <Tabs className="mb-4" value={tab} onChange={show} tabs={[{ value: 'set', label: 'Bộ câu hỏi chuẩn' }, { value: 'runs', label: 'Lần kiểm thử' }, { value: 'feedback', label: 'Phản hồi báo sai' }, { value: 'log', label: 'Nhật ký hỏi đáp' }]} />
      {tab === 'set' && (!data ? <Loader2 className="size-5 animate-spin text-muted" /> : current
        ? <SetView key={current.id} set={current} sets={data.items} canEdit={data.canEdit} onPick={setSetId} onChanged={(id) => { if (id) setSetId(id); reload(); }} />
        : <p className="text-muted">Chưa có bộ câu hỏi chuẩn</p>)}
      {tab === 'runs' && <Runs sets={data?.items ?? []} canEdit={!!data?.canEdit} />}
      {tab === 'feedback' && <FeedbackList canEdit={!!data?.canEdit} />}
      {tab === 'log' && <Calls task="ASK" />}
    </>
  );
}

function SetView({ set, sets, canEdit, onPick, onChanged }: { set: BSet; sets: BSet[]; canEdit: boolean; onPick: (id: string) => void; onChanged: (id?: string) => void }) {
  const list = useList<Question, Page<Question> & { set: BSet & { request: { id: string; status: string } | null }; expected: { value: string; label: string }[] }>(`/api/ai-benchmark/sets/${set.id}`, { id: 'sortOrder', dir: 'asc' });
  const [open, setOpen] = useState<Question | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const [thresholds, setThresholds] = useState(false);
  const editable = canEdit && ['DRAFT', 'REJECTED'].includes(set.status);
  const expected = list.data?.expected ?? [];
  async function act(path: string, done: string) {
    setBusy(true);
    try {
      const r = await api<BSet>(`/api/ai-benchmark/sets/${set.id}/${path}`, { method: 'POST' });
      toast.success(done);
      onChanged(r.id);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const columns: Column<Question>[] = [
    { id: 'code', header: 'Mã câu', kind: 'code', sortable: true, value: (q) => q.code },
    { id: 'question', header: 'Nội dung', cell: (q) => <span className="block truncate">{q.question}</span> },
    { id: 'origin', header: 'Nguồn câu · phân hệ', value: (q) => [q.origin, q.module].filter(Boolean).join(' · ') || null },
    { id: 'expected', header: 'Loại kỳ vọng', value: (q) => expected.find((e) => e.value === q.expected)?.label ?? q.expected },
    { id: 'passRule', header: 'Nguồn kỳ vọng · Đạt khi', cell: (q) => <span className="block truncate text-xs">{[q.expectedSources, q.passRule].filter(Boolean).join(' · ')}</span> },
    { id: 'counted', header: 'Tính chính thức', cell: (q) => (q.counted ? <Badge tone="success">Tính</Badge> : <Badge tone="neutral">Không tính</Badge>) },
    { id: 'review', header: 'Rà chuyên môn', value: (q) => (q.needsReview ? q.reviewUnit || 'Có' : 'Không') },
  ];
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="w-72"><Select value={set.id} onChange={onPick} options={sets.map((s) => ({ value: s.id, label: `${s.code} · ${SET_STATUS[s.status]?.label ?? s.status}` }))} /></div>
        <Badge tone={SET_STATUS[set.status]?.tone ?? 'neutral'}>{SET_STATUS[set.status]?.label}</Badge>
        <span className="text-sm text-muted">Ngưỡng: đúng ≥ {set.minCorrect}% · có nguồn ≥ {set.minSourced}% · nguồn hết hiệu lực ≤ {set.maxExpired} · trường ≥ {set.minField}%</span>
        <span className="ml-auto flex gap-2">
          {list.data?.set.request && <Link href={`/phe-duyet/${list.data.set.request.id}`} className="inline-flex items-center gap-1 text-sm text-primary hover:underline"><BadgeCheck className="size-4" />Hồ sơ duyệt</Link>}
          {editable && <Button size="sm" onClick={() => setThresholds(true)}>Sửa ngưỡng</Button>}
          {canEdit && !editable && <Button size="sm" disabled={busy} onClick={() => act('copy', 'Đã lập phiên bản mới')}><Copy />Lập phiên bản mới</Button>}
          {editable && <Button variant="primary" size="sm" disabled={busy} onClick={() => act('submit', 'Đã gửi duyệt')}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Gửi duyệt</Button>}
        </span>
      </div>
      <DataTable columns={withRowActions(columns, editable, { onEdit: setOpen, onDelete: (q) => api(`/api/ai-benchmark/questions/${q.id}`, { method: 'DELETE' }), deleteQuestion: (q) => `Xoá câu ${q.code}?`, onDeleted: list.reload })}
        rows={list.rows} rowKey={(q) => q.id} loading={list.loading} onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm mã câu, nội dung…' }}
        filters={[
          { id: 'expected', label: 'Loại kỳ vọng', options: expected, ...list.filter('expected') },
          { id: 'module', label: 'Phân hệ', options: MODULES, ...list.filter('module') },
          { id: 'counted', label: 'Tính chính thức', options: [{ value: 'true', label: 'Tính' }, { value: 'false', label: 'Không tính' }], ...list.filter('counted') },
        ]}
        actions={editable && <Button variant="primary" size="sm" onClick={() => setOpen('new')}><Plus />Thêm câu hỏi</Button>}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Phiên bản chưa có câu hỏi" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <QuestionForm setId={set.id} row={open === 'new' ? null : open} expected={expected} readOnly={!editable} onDone={() => { setOpen(null); list.reload(); onChanged(); }} />}
      </Sheet>
      <Sheet open={thresholds} onOpenChange={setThresholds}>{thresholds && <ThresholdForm set={set} onDone={() => { setThresholds(false); onChanged(); }} />}</Sheet>
    </>
  );
}

const words = (v: string) => v.split(';').map((x) => x.trim()).filter(Boolean);

function QuestionForm({ setId, row, expected, readOnly, onDone }: { setId: string; row: Question | null; expected: { value: string; label: string }[]; readOnly: boolean; onDone: () => void }) {
  const [f, setF] = useState({
    code: row?.code ?? '', question: row?.question ?? '', origin: row?.origin ?? '', module: row?.module ?? '', expected: row?.expected ?? 'TRA_LOI', referenceOn: row?.referenceOn ?? '',
    expectedSources: row?.expectedSources ?? '', required: row?.requiredKeywords.join('; ') ?? '', forbidden: row?.forbiddenKeywords.join('; ') ?? '', passRule: row?.passRule ?? '',
    needsReview: row?.needsReview ?? false, reviewUnit: row?.reviewUnit ?? '', counted: row?.counted ?? true, notCountedReason: row?.notCountedReason ?? '',
  });
  const set = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const text = (k: 'code' | 'origin' | 'expectedSources' | 'required' | 'forbidden' | 'reviewUnit' | 'notCountedReason') => <Input id={k} disabled={readOnly} value={f[k]} onChange={(e) => set(k)(e.target.value)} />;
  const body = { code: f.code, question: f.question, origin: f.origin, module: f.module, expected: f.expected, referenceOn: f.referenceOn || null, expectedSources: f.expectedSources, requiredKeywords: words(f.required), forbiddenKeywords: words(f.forbidden), passRule: f.passRule, needsReview: f.needsReview, reviewUnit: f.reviewUnit, counted: f.counted, notCountedReason: f.notCountedReason };
  return (
    <RecordSheet title={row ? `Câu ${row.code}` : 'Thêm câu hỏi'} size="lg" readOnly={readOnly} canSave={!!f.code && f.question.trim().length >= 3 && (f.counted || !!f.notCountedReason.trim())}
      onSave={() => api(row ? `/api/ai-benchmark/questions/${row.id}` : `/api/ai-benchmark/sets/${setId}/questions`, { method: row ? 'PATCH' : 'POST', body })} saved="Đã lưu câu hỏi" onDone={onDone}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Mã câu" htmlFor="code">{text('code')}</Field>
        <Field label="Phân hệ" htmlFor="module"><Select id="module" value={f.module} options={MODULES} onChange={set('module')} /></Field>
      </div>
      <Field label="Câu hỏi" htmlFor="question"><Textarea id="question" rows={3} disabled={readOnly} value={f.question} onChange={(e) => set('question')(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Loại kỳ vọng" htmlFor="expected"><Select id="expected" value={f.expected} options={expected} onChange={set('expected')} /></Field>
        <Field label="Ngày tham chiếu" htmlFor="referenceOn"><DatePicker id="referenceOn" value={f.referenceOn} onChange={set('referenceOn')} disabled={readOnly} clearable /></Field>
      </div>
      <Field label="Nguồn câu" htmlFor="origin">{text('origin')}</Field>
      <Field label="Nguồn kỳ vọng" htmlFor="expectedSources">{text('expectedSources')}</Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Từ khóa bắt buộc (cách nhau «;»)" htmlFor="required">{text('required')}</Field>
        <Field label="Từ khóa cấm (cách nhau «;»)" htmlFor="forbidden">{text('forbidden')}</Field>
      </div>
      <Field label="Đạt khi" htmlFor="passRule"><Textarea id="passRule" rows={2} disabled={readOnly} value={f.passRule} onChange={(e) => set('passRule')(e.target.value)} /></Field>
      <Checkbox checked={f.needsReview} disabled={readOnly} onChange={set('needsReview')}>Cần rà chuyên môn</Checkbox>
      {f.needsReview && <Field label="Đơn vị rà" htmlFor="reviewUnit">{text('reviewUnit')}</Field>}
      <Checkbox checked={f.counted} disabled={readOnly} onChange={set('counted')}>Tính vào lần đo chính thức</Checkbox>
      {!f.counted && <Field label="Lý do không tính" htmlFor="notCountedReason">{text('notCountedReason')}</Field>}
    </RecordSheet>
  );
}

function ThresholdForm({ set, onDone }: { set: BSet; onDone: () => void }) {
  const [f, setF] = useState({ minCorrect: String(set.minCorrect), minSourced: String(set.minSourced), maxExpired: String(set.maxExpired), minField: String(set.minField) });
  const num = (k: keyof typeof f, label: string) => <Field label={label} htmlFor={k}><Input id={k} inputMode="numeric" value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} /></Field>;
  return (
    <RecordSheet title={`Ngưỡng ${set.code}`} onSave={() => api(`/api/ai-benchmark/sets/${set.id}`, { method: 'PATCH', body: Object.fromEntries(Object.entries(f).map(([k, v]) => [k, Number(v)])) })} saved="Đã lưu ngưỡng" onDone={onDone}>
      {num('minCorrect', 'Tỷ lệ đúng tối thiểu %')}
      {num('minSourced', 'Có nguồn %')}
      {num('maxExpired', 'Nguồn hết hiệu lực tối đa')}
      {num('minField', 'Độ chính xác trường %')}
    </RecordSheet>
  );
}

function Runs({ sets, canEdit }: { sets: BSet[]; canEdit: boolean }) {
  const list = useList<Run>('/api/ai-benchmark/runs', { id: 'startedAt', dir: 'desc' });
  const [open, setOpen] = useState<string | null>(null);
  const [start, setStart] = useState(false);
  const pct = (a: number, b: number) => (b ? `${Math.round((a * 100) / b)}%` : '—');
  const columns: Column<Run>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'set', header: 'Phiên bản', value: (r) => r.set.code },
    { id: 'reason', header: 'Lý do', value: (r) => REASONS.find((x) => x.value === r.reason)?.label ?? r.reason },
    { id: 'startedAt', header: 'Lúc chạy', kind: 'datetime', sortable: true, value: (r) => r.startedAt },
    { id: 'correct', header: 'Tỷ lệ đúng', kind: 'number', value: (r) => (r.status === 'RUNNING' ? null : pct(r.correct, r.total)) },
    { id: 'sourced', header: 'Có nguồn', kind: 'number', value: (r) => (r.status === 'RUNNING' ? null : pct(r.sourced, r.total)) },
    { id: 'expired', header: 'Nguồn hết hiệu lực', kind: 'number', value: (r) => (r.status === 'RUNNING' ? null : r.expired) },
    { id: 'passed', header: 'Kết quả', kind: 'status', cell: (r) => (r.status === 'RUNNING' ? <Badge tone="info">Đang chạy</Badge> : r.status === 'FAILED' ? <Badge tone="danger">Lỗi</Badge> : <Badge tone={r.passed ? 'success' : 'danger'}>{r.passed ? 'Đạt' : 'Không đạt'}</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <span onClick={(e) => e.stopPropagation()}><RowAction label="Xem kết quả" icon={<Eye />} onClick={() => setOpen(r.id)} /></span> },
  ];
  return (
    <>
      {/* no search: runs are read by version and reason. */}
      <DataTable columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => setOpen(r.id)}
        filters={[
          { id: 'set', label: 'Phiên bản', options: sets.map((s) => ({ value: s.id, label: s.code })), ...list.filter('set') },
          { id: 'reason', label: 'Lý do', options: REASONS, ...list.filter('reason') },
        ]}
        actions={canEdit && <Button variant="primary" size="sm" onClick={() => setStart(true)}><Play />Chạy kiểm thử</Button>}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có lần kiểm thử nào" />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>{open && <RunSheet id={open} onDone={() => setOpen(null)} />}</Sheet>
      <Dialog open={start} onOpenChange={setStart}>{start && <StartRun sets={sets} onDone={() => { setStart(false); list.reload(); }} />}</Dialog>
    </>
  );
}

function StartRun({ sets, onDone }: { sets: BSet[]; onDone: () => void }) {
  const usable = sets.filter((s) => s.status !== 'RETIRED');
  const [setId, setSetId] = useState(usable.find((s) => s.status === 'APPROVED')?.id ?? usable[0]?.id ?? '');
  const [reason, setReason] = useState('PERIODIC');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try {
      const r = await api<Run>('/api/ai-benchmark/runs', { method: 'POST', body: { setId, reason } });
      toast.success(`Đã bắt đầu ${r.code}`);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Chạy kiểm thử hồi quy" footer={<Button variant="primary" disabled={!setId || busy} onClick={go}>{busy ? <Loader2 className="animate-spin" /> : <Play />}Chạy</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Phiên bản" htmlFor="set"><Select id="set" value={setId} onChange={setSetId} options={usable.map((s) => ({ value: s.id, label: `${s.code} · ${SET_STATUS[s.status]?.label}` }))} /></Field>
        <Field label="Lý do" htmlFor="reason"><Select id="reason" value={reason} onChange={setReason} options={REASONS} /></Field>
      </div>
    </DialogContent>
  );
}

function RunSheet({ id, onDone }: { id: string; onDone: () => void }) {
  const { data: r } = useData<Run & { results: { id: string; passed: boolean; sourced: boolean; expired: number; outcome: string; detail: string; question: { code: string; question: string } }[] }>(`/api/ai-benchmark/runs/${id}`);
  return (
    <RecordSheet title={r ? `Lần kiểm thử ${r.code}` : 'Lần kiểm thử'} description={r ? `${formatDateTime(r.startedAt)} · ${r.correct}/${r.total} đúng` : undefined} size="xl" readOnly onDone={onDone}>
      {/* short list: one row per counted question of the version. */}
      <DataTable rows={r?.results} loading={!r} rowKey={(x) => x.id} emptyText="Chưa có kết quả"
        columns={[
          { id: 'code', header: 'Mã câu', kind: 'code', value: (x) => x.question.code },
          { id: 'q', header: 'Câu hỏi', cell: (x) => <span className="block truncate">{x.question.question}</span> },
          { id: 'outcome', header: 'Kết quả', kind: 'status', cell: (x) => <Badge tone={x.passed ? 'success' : 'danger'}>{x.passed ? 'Đạt' : 'Không đạt'}</Badge> },
          { id: 'sourced', header: 'Có nguồn', value: (x) => (x.sourced ? 'Có' : 'Không') },
          { id: 'detail', header: 'Ghi chú', value: (x) => x.detail || null },
        ]} />
    </RecordSheet>
  );
}

function FeedbackList({ canEdit }: { canEdit: boolean }) {
  const list = useList<Feedback>('/api/ai-benchmark/feedback', { id: 'createdAt', dir: 'desc' }, {}, { status: ['NEW'] });
  const [busy, setBusy] = useState<string | null>(null);
  async function mark(f: Feedback, status: string) {
    setBusy(f.id);
    try {
      await api(`/api/ai-benchmark/feedback/${f.id}`, { method: 'PATCH', body: { status } });
      toast.success(status === 'ACCEPTED' ? 'Đã ghi nhận' : 'Đã bỏ qua');
      list.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const columns: Column<Feedback>[] = [
    { id: 'createdAt', header: 'Thời điểm', kind: 'datetime', sortable: true, value: (f) => f.createdAt },
    { id: 'call', header: 'Mã lượt', kind: 'code', value: (f) => f.call.code },
    { id: 'question', header: 'Câu hỏi đã che', cell: (f) => <span className="block truncate">{f.call.question}</span> },
    { id: 'kind', header: 'Loại báo sai', value: (f) => FEEDBACK[f.kind] ?? f.kind },
    { id: 'description', header: 'Mô tả', cell: (f) => <span className="block truncate">{f.description}</span> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (f) => <Badge tone={FB_STATUS[f.status]?.tone ?? 'neutral'}>{FB_STATUS[f.status]?.label ?? f.status}</Badge> },
    { id: 'act', header: '', kind: 'actions', cell: (f) => (canEdit && f.status === 'NEW' ? (
      <span className="flex justify-end gap-1">
        <Button size="sm" disabled={busy === f.id} onClick={() => mark(f, 'ACCEPTED')}>Ghi nhận</Button>
        <Button size="sm" variant="ghost" disabled={busy === f.id} onClick={() => mark(f, 'DISMISSED')}>Bỏ qua</Button>
      </span>
    ) : null) },
  ];
  return (
    // no search: reports are read by status and kind.
    <DataTable columns={columns} rows={list.rows} rowKey={(f) => f.id} loading={list.loading}
      filters={[
        { id: 'status', label: 'Trạng thái', options: Object.entries(FB_STATUS).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') },
        { id: 'kind', label: 'Loại báo sai', options: Object.entries(FEEDBACK).map(([value, label]) => ({ value, label })), ...list.filter('kind') },
      ]}
      sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Không có phản hồi báo sai" />
  );
}

