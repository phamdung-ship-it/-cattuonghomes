'use client';

import { Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, api, confirm, prompt, toast, useData, type Column, type Option, type Tone } from '@home/ui';
import { AiButton } from '@/components/ai-button';
import { BadgeCheck, CheckCheck, FileSearch, Inbox, Loader, MessageCircleQuestion, Plus, Send, Sparkles, UserPlus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { Attachments, PendingFiles, uploadPending } from '@/components/attachments';
import { Line, printText, run, todayVn } from '@/lib/legal-office';
import { useEntities } from '@/lib/loans';
import { vnDate } from '@/lib/schedule';

type Status = 'NEW' | 'IN_PROGRESS' | 'NEEDS_INFO' | 'AWAITING_APPROVAL' | 'ANSWERED' | 'CANCELLED';
interface Row {
  id: string; code: string; question: string; entityCode: string | null; entity: string; topic: string; topicLabel: string; occurredOn: string; wantedBy: string | null;
  priority: string; status: Status; statusLabel: string; late: boolean; requestedBy: string; assignee: string; mine?: boolean;
}
interface ListData { canHandle: boolean; canAssign: boolean; topics: Record<string, string>; items: Row[] }
interface Letter { title: string; summary: string; analysis: string; verdict: string; advice: string }
interface Detail extends Row {
  facts: string; infoNote: string; cancelNote: string; returnNote: string; conclusion: string; concludedAt: string | null;
  thread: { role: 'legal' | 'ai'; text: string; at: string; by: string | null }[]; letter: Letter | null;
  steps: { label: string; status: string; decidedAt: string | null; note: string | null }[];
  legal: boolean; aiReady: boolean; canEdit: boolean; canCancel: boolean; canAssign: boolean; canWork: boolean; canAskInfo: boolean;
}

const STATUS_TONE: Record<Status, Tone> = { NEW: 'info', IN_PROGRESS: 'warning', NEEDS_INFO: 'warning', AWAITING_APPROVAL: 'violet', ANSWERED: 'success', CANCELLED: 'neutral' };
const STATUSES: Status[] = ['NEW', 'IN_PROGRESS', 'NEEDS_INFO', 'AWAITING_APPROVAL', 'ANSWERED', 'CANCELLED'];
const PRIORITY: Record<string, { label: string; tone: Tone }> = { NORMAL: { label: 'Thường', tone: 'neutral' }, HIGH: { label: 'Cao', tone: 'warning' }, URGENT: { label: 'Khẩn', tone: 'danger' } };
const PRIORITY_OPTIONS: Option[] = Object.entries(PRIORITY).map(([value, p]) => ({ value, label: p.label }));
type Filter = 'all' | 'mine' | Status;

/** Spec v3 §3 «Yêu cầu tư vấn»: anyone asks Pháp chế; the letter reaches them once the head of Pháp chế approves it. */
export function AdviceScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const { data, reload } = useData<ListData>('/api/legal/advice');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [asking, setAsking] = useState(false);
  const [assigning, setAssigning] = useState<Row | null>(null);
  const openId = params.get('id');
  const rows = useMemo(() => (data?.items ?? []).filter((r) => {
    if (q && !`${r.code} ${r.question} ${r.requestedBy} ${r.entity}`.toLowerCase().includes(q.toLowerCase())) return false;
    return filter === 'all' || (filter === 'mine' ? r.mine : r.status === filter);
  }), [data, filter, q]);
  if (!data) return <><PageHeader title="Yêu cầu tư vấn" /><Skeleton className="h-96" /></>;
  const count = (s: Status) => data.items.filter((r) => r.status === s).length;
  const legal = data.canHandle || data.canAssign;
  const open = (r: Row) => router.push(`/tu-van-phap-ly?id=${r.id}`);
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'q', header: 'Câu hỏi', cell: (r) => <div className="truncate font-medium text-navy">{r.question}</div>, value: (r) => r.question },
    { id: 'topic', header: 'Loại', value: (r) => r.topicLabel, filter: true },
    { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity, optional: true, filter: true },
    { id: 'pr', header: 'Ưu tiên', kind: 'status', cell: (r) => <Badge tone={PRIORITY[r.priority]?.tone ?? 'neutral'}>{PRIORITY[r.priority]?.label ?? r.priority}</Badge> },
    ...(legal ? [{ id: 'by', header: 'Người hỏi', value: (r: Row) => r.requestedBy }] : []),
    { id: 'as', header: 'Pháp chế phụ trách', value: (r) => r.assignee || '' },
    { id: 'occ', header: 'Phát sinh', value: (r) => vnDate(r.occurredOn) },
    { id: 'due', header: 'Hạn mong muốn', cell: (r) => <span className={r.late ? 'font-medium text-danger' : ''}>{r.wantedBy ? vnDate(r.wantedBy) : ''}</span> },
    { id: 'st', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={r.late ? 'danger' : STATUS_TONE[r.status]}>{r.late ? 'Quá hạn mong muốn' : r.statusLabel}</Badge> },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => (
        <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
          {data.canAssign && r.status === 'NEW' ? <RowAction label="Giao chuyên viên" icon={<UserPlus />} onClick={() => setAssigning(r)} /> : <RowAction label="Mở hồ sơ" icon={<Inbox />} onClick={() => open(r)} />}
        </span>
      ),
    },
  ];
  const card = (f: Filter) => () => setFilter(filter === f ? 'all' : f);
  return (
    <>
      <PageHeader title="Yêu cầu tư vấn" actions={<Button size="sm" variant="primary" onClick={() => setAsking(true)}><Plus />Gửi yêu cầu tư vấn</Button>} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Mới gửi" value={String(count('NEW'))} icon={Inbox} tone="info" onClick={card('NEW')} active={filter === 'NEW'} />
        <StatCard label="Đang xử lý" value={String(count('IN_PROGRESS') + count('NEEDS_INFO'))} hint={count('NEEDS_INFO') ? `${count('NEEDS_INFO')} chờ người hỏi bổ sung` : undefined} icon={Loader} tone="warning" onClick={card('IN_PROGRESS')} active={filter === 'IN_PROGRESS'} />
        <StatCard label="Chờ duyệt thư" value={String(count('AWAITING_APPROVAL'))} icon={BadgeCheck} tone="violet" onClick={card('AWAITING_APPROVAL')} active={filter === 'AWAITING_APPROVAL'} />
        <StatCard label="Đã trả lời" value={String(count('ANSWERED'))} icon={CheckCheck} tone="success" onClick={card('ANSWERED')} active={filter === 'ANSWERED'} />
      </div>
      <Tabs className="mb-3" value={filter} onChange={setFilter} tabs={[
        ...(data.canHandle ? [{ value: 'mine' as Filter, label: 'Tôi phụ trách', count: data.items.filter((r) => r.mine).length }] : []),
        { value: 'all' as Filter, label: 'Tất cả', count: data.items.length },
        ...STATUSES.map((s) => ({ value: s as Filter, label: LABEL[s], count: count(s) })),
      ]} />
      <DataTable columns={cols} rows={rows} paging="local" rowKey={(r) => r.id} search={{ value: q, onChange: setQ, placeholder: 'Tìm mã, câu hỏi, người hỏi…' }} onRowClick={open} emptyText="Chưa có yêu cầu tư vấn nào. Bấm «Gửi yêu cầu tư vấn» ở góc trên để gửi câu hỏi cho Pháp chế." />
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/tu-van-phap-ly')}>
        {openId && <AdviceSheet id={openId} topics={data.topics} onChanged={reload} />}
      </Sheet>
      <Dialog open={asking} onOpenChange={setAsking}>{asking && <AskForm topics={data.topics} onDone={(id) => { setAsking(false); reload(); router.push(`/tu-van-phap-ly?id=${id}`); }} />}</Dialog>
      <Dialog open={!!assigning} onOpenChange={(v) => !v && setAssigning(null)}>{assigning && <AssignForm row={assigning} onDone={() => { setAssigning(null); reload(); }} />}</Dialog>
    </>
  );
}

const LABEL: Record<Status, string> = { NEW: 'Mới gửi', IN_PROGRESS: 'Đang xử lý', NEEDS_INFO: 'Cần bổ sung', AWAITING_APPROVAL: 'Chờ duyệt thư', ANSWERED: 'Đã trả lời', CANCELLED: 'Đã hủy' };

function AdviceSheet({ id, topics, onChanged }: { id: string; topics: Record<string, string>; onChanged: () => void }) {
  const { data: a, reload } = useData<Detail>(`/api/legal/advice/${id}`);
  const [tab, setTab] = useState<'file' | 'ai' | 'letter'>('file');
  const [editing, setEditing] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const done = () => { reload(); onChanged(); };
  if (!a) return <SheetContent title="Yêu cầu tư vấn"><Skeleton className="h-64" /></SheetContent>;
  const askInfo = async () => {
    const note = await prompt('Nội dung cần người hỏi bổ sung', { title: 'Hỏi bổ sung', confirmLabel: 'Gửi người hỏi' });
    if (note && await run(() => api(`/api/legal/advice/${id}/ask-info`, { method: 'POST', body: { note } }), 'Đã gửi người hỏi')) done();
  };
  const cancel = async () => {
    const note = await prompt('Lý do hủy', { title: 'Hủy yêu cầu tư vấn', confirmLabel: 'Hủy yêu cầu', danger: true });
    if (note && await run(() => api(`/api/legal/advice/${id}/cancel`, { method: 'POST', body: { note } }), 'Đã hủy yêu cầu')) done();
  };
  const tabs = [{ value: 'file' as const, label: 'Hồ sơ yêu cầu' }, ...(a.legal ? [{ value: 'ai' as const, label: 'Trao đổi AI', count: a.thread.length / 2 || undefined }] : []), { value: 'letter' as const, label: 'Thư tư vấn' }];
  return (
    <SheetContent title={`${a.code} · ${a.topicLabel}`} description={a.statusLabel} size="xl"
      footer={<div className="flex flex-wrap gap-2">
        {a.canEdit && <Button onClick={() => setEditing(true)}>{a.status === 'NEEDS_INFO' ? 'Bổ sung và gửi lại' : 'Sửa yêu cầu'}</Button>}
        {a.canAssign && <Button onClick={() => setAssigning(true)}><UserPlus />{a.assignee ? 'Giao lại' : 'Giao chuyên viên'}</Button>}
        {a.canAskInfo && <Button onClick={askInfo}><MessageCircleQuestion />Hỏi bổ sung</Button>}
        {a.canCancel && <Button variant="danger" onClick={cancel}>Hủy yêu cầu</Button>}
      </div>}>
      <Tabs className="mb-3" value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'file' && (
        <div className="flex flex-col gap-4">
          {a.status === 'NEEDS_INFO' && a.infoNote && <Card><CardHeader title="Pháp chế cần bổ sung" /><CardContent><p className="whitespace-pre-wrap text-sm">{a.infoNote}</p></CardContent></Card>}
          {a.status === 'CANCELLED' && a.cancelNote && <Line label="Lý do hủy">{a.cancelNote}</Line>}
          <div>
            <Line label="Người hỏi">{a.requestedBy}</Line>
            {a.entity && <Line label="Pháp nhân">{a.entity}</Line>}
            <Line label="Lĩnh vực">{a.topicLabel}</Line>
            <Line label="Ngày phát sinh">{vnDate(a.occurredOn)}</Line>
            {a.wantedBy && <Line label="Hạn mong muốn"><span className={a.late ? 'text-danger' : ''}>{vnDate(a.wantedBy)}</span></Line>}
            <Line label="Mức ưu tiên"><Badge tone={PRIORITY[a.priority]?.tone ?? 'neutral'}>{PRIORITY[a.priority]?.label}</Badge></Line>
            <Line label="Pháp chế phụ trách">{a.assignee || 'Chưa giao'}</Line>
          </div>
          <Card><CardHeader title="Câu hỏi" /><CardContent><p className="whitespace-pre-wrap text-sm">{a.question}</p></CardContent></Card>
          {a.facts && <Card><CardHeader title="Dữ kiện" /><CardContent><p className="whitespace-pre-wrap text-sm">{a.facts}</p></CardContent></Card>}
          <Attachments ownerType="legaladvice" ownerId={a.id} canEdit={a.canEdit || a.canWork} />
        </div>
      )}
      {tab === 'ai' && <Research advice={a} onDone={done} />}
      {tab === 'letter' && <LetterTab advice={a} onDone={done} />}
      <Dialog open={editing} onOpenChange={setEditing}>{editing && <AskForm topics={topics} advice={a} onDone={() => { setEditing(false); done(); }} />}</Dialog>
      <Dialog open={assigning} onOpenChange={setAssigning}>{assigning && <AssignForm row={a} onDone={() => { setAssigning(false); done(); }} />}</Dialog>
    </SheetContent>
  );
}

/** §3.4: the specialist's thread with the AI, then the one option settled for the letter. Without AI the conclusion is typed. */
function Research({ advice: a, onDone }: { advice: Detail; onDone: () => void }) {
  const [question, setQuestion] = useState('');
  const [reading, setReading] = useState(false);
  const [conclusion, setConclusion] = useState(a.conclusion);
  const readFiles = async () => {
    setReading(true);
    const ok = await run(() => api(`/api/legal/advice/${a.id}/read-files`, { method: 'POST' }), 'AI đã đọc tệp đính kèm. Kết quả ở trao đổi AI, chưa gửi người hỏi.');
    setReading(false);
    if (ok) onDone();
  };
  const ask = async () => {
    if (await run(() => api(`/api/legal/advice/${a.id}/ai`, { method: 'POST', body: { question } }))) { setQuestion(''); onDone(); }
  };
  const settle = async () => { if (await run(() => api(`/api/legal/advice/${a.id}/conclude`, { method: 'POST', body: { conclusion } }), 'Đã chốt phương án')) onDone(); };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        {a.thread.length === 0 && <p className="text-sm text-muted">{a.aiReady ? 'Chưa trao đổi với AI' : 'Chưa cấu hình dịch vụ AI: nghiên cứu và ghi phương án thủ công'}</p>}
        {a.thread.map((t, i) => (
          <div key={i} className={t.role === 'ai' ? 'rounded-lg border border-border bg-surface-2 p-3' : 'ml-auto max-w-[85%] rounded-lg bg-primary-soft p-3'}>
            <div className="mb-1 text-xs text-muted">{t.role === 'ai' ? 'Trợ lý AI' : t.by} · {new Date(t.at).toLocaleString('vi-VN')}</div>
            <p className="whitespace-pre-wrap text-sm">{t.text}</p>
            {t.role === 'ai' && a.canWork && <Button size="sm" variant="ghost" className="mt-1" onClick={() => setConclusion(t.text)}>Dùng làm phương án</Button>}
          </div>
        ))}
        {a.canWork && (
          <div className="flex flex-col gap-2">
            <Textarea aria-label="Hỏi AI" rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Hỏi tiếp, phản biện hoặc yêu cầu thêm phương án" />
            <div className="flex flex-wrap gap-2">
              <AiButton ready={a.aiReady} disabled={question.trim().length < 3} onClick={ask}><Sparkles />Hỏi AI</AiButton>
              <AiButton ready={a.aiReady} disabled={reading} onClick={readFiles}>{reading ? <Loader className="animate-spin" /> : <FileSearch />}AI đọc tệp đính kèm</AiButton>
            </div>
          </div>
        )}
      </div>
      <Card>
        <CardHeader title="Phương án đã chốt" />
        <CardContent className="flex flex-col gap-3">
          {a.canWork ? (
            <>
              <Textarea aria-label="Phương án đã chốt" rows={6} value={conclusion} onChange={(e) => setConclusion(e.target.value)} placeholder="Phương án được chọn, căn cứ, rủi ro, điều kiện áp dụng" />
              <div><Button variant="primary" disabled={conclusion.trim().length < 10 || conclusion === a.conclusion} onClick={settle}><CheckCheck />Chốt phương án</Button></div>
            </>
          ) : <p className="whitespace-pre-wrap text-sm">{a.conclusion || 'Chưa chốt'}</p>}
          {a.concludedAt && <p className="text-xs text-muted">Chốt lúc {new Date(a.concludedAt).toLocaleString('vi-VN')}</p>}
        </CardContent>
      </Card>
    </div>
  );
}

const EMPTY_LETTER: Letter = { title: '', summary: '', analysis: '', verdict: '', advice: '' };
const SECTIONS: [keyof Letter, string, number][] = [['summary', 'Tóm tắt dữ kiện, tài liệu', 3], ['analysis', 'Căn cứ và phân tích pháp lý', 8], ['verdict', 'Kết luận', 4], ['advice', 'Kiến nghị', 3]];

function LetterTab({ advice: a, onDone }: { advice: Detail; onDone: () => void }) {
  const [l, setL] = useState<Letter>(a.letter ?? EMPTY_LETTER);
  useEffect(() => setL(a.letter ?? EMPTY_LETTER), [a.letter]);
  if (!a.letter) return <p className="text-sm text-muted">{a.status === 'CANCELLED' ? 'Yêu cầu đã hủy' : 'Thư tư vấn hiện ở đây khi Pháp chế trả lời'}</p>;
  const set = (k: keyof Letter) => (e: { target: { value: string } }) => setL((x) => ({ ...x, [k]: e.target.value }));
  const dirty = JSON.stringify(l) !== JSON.stringify(a.letter);
  const save = () => run(() => api(`/api/legal/advice/${a.id}/letter`, { method: 'PUT', body: l }), 'Đã lưu thư');
  const draft = async () => { if (await run(() => api(`/api/legal/advice/${a.id}/letter/draft`, { method: 'POST' }), 'AI đã soạn thư từ phương án đã chốt')) onDone(); };
  const submit = async () => {
    if (dirty && !(await save())) return;
    if (await confirm('Trình Trưởng phòng duyệt thư tư vấn này?', { confirmLabel: 'Trình duyệt' }) && await run(() => api(`/api/legal/advice/${a.id}/submit`, { method: 'POST' }), 'Đã trình duyệt thư')) onDone();
  };
  const text = [l.title.toUpperCase(), ...SECTIONS.filter(([k]) => l[k]).map(([k, label]) => `${label.toUpperCase()}\n${l[k]}`)].join('\n\n');
  return (
    <div className="flex flex-col gap-4">
      {a.returnNote && a.canWork && <Card><CardHeader title="Trưởng phòng trả lại" /><CardContent><p className="whitespace-pre-wrap text-sm">{a.returnNote}</p></CardContent></Card>}
      {a.canWork ? (
        <>
          <Field label="Tiêu đề thư" htmlFor="lt"><Input id="lt" value={l.title} onChange={set('title')} /></Field>
          {SECTIONS.map(([k, label, rows]) => <Field key={k} label={label} htmlFor={`l-${k}`}><Textarea id={`l-${k}`} rows={rows} value={l[k]} onChange={set(k)} /></Field>)}
          <div className="flex flex-wrap gap-2">
            <AiButton ready={a.aiReady} disabled={!a.conclusion} onClick={draft}><Sparkles />AI soạn từ phương án đã chốt</AiButton>
            <Button disabled={!dirty || l.title.trim().length < 3} onClick={async () => { if (await save()) onDone(); }}>Lưu thư</Button>
            <Button variant="primary" disabled={l.title.trim().length < 3 || l.analysis.trim().length < 10 || l.verdict.trim().length < 5} onClick={submit}><Send />Trình duyệt thư</Button>
          </div>
        </>
      ) : (
        <Card>
          <CardHeader title={a.letter.title || 'Thư tư vấn'} actions={a.letter.title ? <Button size="sm" onClick={() => printText(a.letter!.title, text)}>In, lưu PDF</Button> : undefined} />
          <CardContent className="flex flex-col gap-3 text-sm">
            {SECTIONS.filter(([k]) => a.letter![k]).map(([k, label]) => <div key={k}><div className="mb-1 font-medium text-navy">{label}</div><p className="whitespace-pre-wrap">{a.letter![k]}</p></div>)}
          </CardContent>
        </Card>
      )}
      {a.steps.length > 0 && (
        <Card>
          <CardHeader title="Phê duyệt thư" />
          <CardContent>{a.steps.map((s, i) => <Line key={i} label={s.label}>{s.status === 'APPROVED' ? `Đã duyệt ${s.decidedAt ? new Date(s.decidedAt).toLocaleDateString('vi-VN') : ''}` : s.status === 'REJECTED' ? 'Trả lại' : 'Đang chờ'}</Line>)}</CardContent>
        </Card>
      )}
    </div>
  );
}

function AskForm({ topics, advice, onDone }: { topics: Record<string, string>; advice?: Detail; onDone: (id: string) => void }) {
  const entities = useEntities();
  const [f, setF] = useState({ question: advice?.question ?? '', entityCode: advice?.entityCode ?? '', topic: advice?.topic ?? '', occurredOn: advice?.occurredOn ?? todayVn(), wantedBy: advice?.wantedBy ?? '', priority: advice?.priority ?? 'NORMAL', facts: advice?.facts ?? '' });
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      const body = { ...f, entityCode: f.entityCode || undefined, wantedBy: f.wantedBy || undefined };
      const r = await api<{ id: string }>(advice ? `/api/legal/advice/${advice.id}` : '/api/legal/advice', { method: advice ? 'PATCH' : 'POST', body });
      if (files.length) await uploadPending('legaladvice', r.id, files);
      toast.success(advice ? 'Đã gửi lại Pháp chế' : 'Đã gửi Pháp chế');
      onDone(r.id);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={advice ? `Sửa yêu cầu ${advice.code}` : 'Gửi yêu cầu tư vấn'} size="lg"
      footer={<Button variant="primary" disabled={busy || f.question.trim().length < 5 || !f.topic || !f.occurredOn} onClick={save}><Send />Gửi Pháp chế</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2"><Field label="Câu hỏi, vấn đề cần tư vấn" htmlFor="aq"><Textarea id="aq" rows={3} value={f.question} onChange={(e) => set('question')(e.target.value)} /></Field></div>
        <Field label="Pháp nhân" htmlFor="ae"><Select id="ae" value={f.entityCode} options={entities} onChange={set('entityCode')} placeholder="Chọn pháp nhân" /></Field>
        <Field label="Lĩnh vực" htmlFor="at"><Select id="at" value={f.topic} options={Object.entries(topics).map(([value, label]) => ({ value, label }))} onChange={set('topic')} /></Field>
        <Field label="Ngày phát sinh" htmlFor="ao"><DatePicker id="ao" value={f.occurredOn} onChange={set('occurredOn')} /></Field>
        <Field label="Hạn mong muốn" htmlFor="aw"><DatePicker id="aw" value={f.wantedBy} onChange={set('wantedBy')} clearable /></Field>
        <Field label="Mức ưu tiên" htmlFor="ap"><Select id="ap" value={f.priority} options={PRIORITY_OPTIONS} onChange={set('priority')} /></Field>
        <div className="md:col-span-2"><Field label="Dữ kiện" htmlFor="af"><Textarea id="af" rows={5} value={f.facts} onChange={(e) => set('facts')(e.target.value)} placeholder="Diễn biến, các bên, tài liệu liên quan" /></Field></div>
        {!advice && <div className="md:col-span-2"><Field label="Tài liệu đính kèm" htmlFor="aa"><PendingFiles id="aa" files={files} onChange={setFiles} /></Field></div>}
      </div>
    </DialogContent>
  );
}

function AssignForm({ row, onDone }: { row: { id: string; code: string }; onDone: () => void }) {
  const [people, setPeople] = useState<Option[]>([]);
  const [who, setWho] = useState('');
  useEffect(() => { void api<Option[]>('/api/legal/advice/specialists').then(setPeople, () => setPeople([])); }, []);
  const save = async () => { if (await run(() => api(`/api/legal/advice/${row.id}/assign`, { method: 'POST', body: { assigneeId: who } }), 'Đã giao chuyên viên')) onDone(); };
  return (
    <DialogContent title={`Giao yêu cầu ${row.code}`} footer={<Button variant="primary" disabled={!who} onClick={save}><UserPlus />Giao việc</Button>}>
      <Field label="Chuyên viên Pháp chế" htmlFor="as"><Select id="as" value={who} options={people} onChange={setWho} placeholder={people.length ? 'Chọn chuyên viên' : 'Chưa có ai giữ vị trí Chuyên viên Pháp chế'} /></Field>
    </DialogContent>
  );
}
