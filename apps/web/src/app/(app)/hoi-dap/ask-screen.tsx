'use client';

import { api, Badge, Button, CopyButton, DataTable, DatePicker, Dialog, DialogContent, Field, PageHeader, Select, Tabs, Textarea, toast, useData, useList, type Column, type Tone } from '@home/ui';
import { AlertTriangle, Flag, Loader2, Send } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';
import { ScreenTabs } from '@/components/screen-tabs';

interface Answer {
  id: string; code: string; status: 'OK' | 'REFUSED' | 'FALLBACK' | 'ERROR'; refusal: string | null; answer: string;
  passages: { code: string; title: string; kind: string; href: string; text: string; expired: boolean }[]; expired: { title: string; href: string }[]; sources: { label: string; href: string }[];
}
interface Turn { id: string; code: string; createdAt: string; question: string; status: string; refusal: string | null; projectCode: string | null; referenceOn: string | null; sourceCount: number }

const REFUSAL: Record<string, string> = { NO_BASIS: 'Không có căn cứ', PERSONAL_DATA: 'Dữ liệu cá nhân', OUT_OF_SCOPE: 'Ngoài phạm vi', QUOTA: 'Hết lượt hôm nay', NO_KEY: 'Chưa cấu hình AI' };
const STATUS: Record<string, { label: string; tone: Tone }> = { OK: { label: 'Đã trả lời', tone: 'success' }, FALLBACK: { label: 'Chỉ tra cứu', tone: 'info' }, REFUSED: { label: 'Từ chối', tone: 'warning' }, ERROR: { label: 'Lỗi dịch vụ', tone: 'danger' } };
const FEEDBACK = [
  { value: 'WRONG_CONTENT', label: 'Sai nội dung' }, { value: 'WRONG_SOURCE', label: 'Nguồn không đúng' }, { value: 'EXPIRED_SOURCE', label: 'Dẫn văn bản hết hiệu lực' },
  { value: 'MISSING_SOURCE', label: 'Thiếu nguồn cần có' }, { value: 'LEAK', label: 'Lộ dữ liệu cá nhân hoặc giá Hạn chế' }, { value: 'OTHER', label: 'Khác' },
];
const NONE = '-';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
const AI_LABEL = 'Nội dung do Trợ lý AI tổng hợp, cần kiểm tra trước khi dùng.';

/** SCR-AI-01 «Trợ lý AI»: a question at a reference date, answered from cited passages valid that day, with my history. */
export function AskScreen() {
  const [tab, setTab] = useState<'ask' | 'history'>('ask');
  return (
    <>
      <PageHeader title="Trợ lý AI" />
      <ScreenTabs />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'ask', label: 'Hỏi đáp' }, { value: 'history', label: 'Lịch sử của tôi' }]} />
      {tab === 'ask' ? <Ask /> : <History />}
    </>
  );
}

function Ask() {
  const project = useProject();
  const { data: quick, reload } = useData<{ questions: string[]; used: number; quota: number }>('/api/ask/quick');
  const [scope, setScope] = useState<string | null>(null);
  const projectCode = scope === NONE ? null : scope ?? project.code;
  const [referenceOn, setReferenceOn] = useState(today());
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [answers, setAnswers] = useState<(Answer & { question: string })[]>([]);
  const [report, setReport] = useState<string | null>(null);
  async function ask(text = question) {
    if (text.trim().length < 3) return;
    setBusy(true);
    try {
      const a = await api<Answer>('/api/ask', { method: 'POST', body: { projectCode, question: text, referenceOn } });
      setAnswers((cur) => [{ question: text, ...a }, ...cur]);
      setQuestion('');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
        <Field label="Phạm vi" htmlFor="scope"><Select id="scope" value={projectCode ?? NONE} onChange={setScope} options={[{ value: NONE, label: 'Không theo dự án' }, ...project.options]} /></Field>
        <Field label="Ngày tham chiếu" htmlFor="ref"><DatePicker id="ref" value={referenceOn} onChange={(v) => setReferenceOn(v || today())} /></Field>
        {quick && <Badge tone={quick.used >= quick.quota ? 'danger' : 'neutral'}>Đã dùng {quick.used}/{quick.quota} lượt hôm nay</Badge>}
      </div>
      <div className="flex gap-2">
        <Textarea rows={2} value={question} autoFocus maxLength={1000} aria-label="Câu hỏi" placeholder="Ví dụ: phương án bồi thường đợt 1 duyệt theo quyết định nào?" onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(); } }} />
        <Button variant="primary" disabled={busy || question.trim().length < 3} onClick={() => ask()} aria-label="Hỏi">{busy ? <Loader2 className="animate-spin" /> : <Send />}</Button>
      </div>
      {quick && <div className="flex flex-wrap gap-2">{quick.questions.map((q) => <Button key={q} size="sm" variant="ghost" disabled={busy} onClick={() => ask(q)}>{q}</Button>)}</div>}
      {busy && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="size-4 animate-spin" />Đang tra cứu…</p>}
      {answers.map((a) => (
        <section key={a.id} className="rounded-lg border border-border bg-card p-4">
          <div className="mb-2 flex items-start justify-between gap-2">
            <p className="font-semibold text-navy">{a.question}</p>
            <Badge tone={STATUS[a.status].tone}>{a.refusal ? REFUSAL[a.refusal] ?? a.refusal : STATUS[a.status].label}</Badge>
          </div>
          {a.answer && <p className="whitespace-pre-line text-sm">{a.answer}</p>}
          {a.expired.length > 0 && (
            <p className="mt-2 flex items-start gap-2 rounded-md bg-warning/10 p-2 text-sm text-warning"><AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>Cảnh báo — văn bản đã hết hiệu lực: {a.expired.map((e, i) => <span key={e.href}>{i > 0 && ', '}<Link href={e.href} className="underline">{e.title}</Link></span>)}</span></p>
          )}
          {a.passages.length > 0 && (
            <div className="mt-3 border-t border-border pt-2">
              <p className="mb-1 text-sm font-medium">Kết quả tra cứu</p>
              <ul className="flex flex-col gap-2 text-sm">
                {a.passages.map((p) => <li key={p.code}><Link href={p.href} className="font-medium text-primary hover:underline">{p.title}</Link><p className="line-clamp-3 whitespace-pre-line text-muted">{p.text}</p></li>)}
              </ul>
            </div>
          )}
          {a.sources.length > 0 && a.status === 'OK' && (
            <ul className="mt-3 flex flex-col gap-1 border-t border-border pt-2 text-sm">
              {a.sources.map((s, j) => <li key={j}><Link href={s.href} className="text-primary hover:underline">{s.label}</Link></li>)}
            </ul>
          )}
          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-2 text-xs text-muted">
            <span>{a.code} · AI · ngày tham chiếu {vnDate(referenceOn)}</span>
            <span className="flex gap-1">
              {(a.answer || a.passages.length > 0) && <CopyButton text={`${a.answer}\n${a.passages.map((p) => `- ${p.title}`).join('\n')}\n\n${AI_LABEL}`} label="Sao chép kèm nhãn AI" />}
              <Button size="sm" variant="ghost" onClick={() => setReport(a.id)}><Flag />Báo sai</Button>
            </span>
          </div>
        </section>
      ))}
      <Dialog open={!!report} onOpenChange={(v) => !v && setReport(null)}>{report && <Report id={report} onDone={() => setReport(null)} />}</Dialog>
    </div>
  );
}

function Report({ id, onDone }: { id: string; onDone: () => void }) {
  const [kind, setKind] = useState('WRONG_CONTENT');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      await api(`/api/ask/${id}/feedback`, { method: 'POST', body: { kind, description } });
      toast.success('Đã gửi báo sai');
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <DialogContent title="Báo sai" footer={<Button variant="primary" disabled={busy || description.trim().length < 10} onClick={send}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Gửi</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Loại" htmlFor="kind"><Select id="kind" value={kind} onChange={setKind} options={FEEDBACK} /></Field>
        <Field label="Mô tả (ít nhất 10 ký tự)" htmlFor="desc"><Textarea id="desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}

function History() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const list = useList<Turn>('/api/ask/history', { id: 'createdAt', dir: 'desc' }, { from: from || undefined, to: to || undefined });
  const columns: Column<Turn>[] = [
    { id: 'createdAt', header: 'Thời điểm', kind: 'datetime', sortable: true, value: (t) => t.createdAt },
    { id: 'question', header: 'Câu hỏi (đã che)', cell: (t) => <span className="block truncate">{t.question}</span> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (t) => <Badge tone={STATUS[t.status]?.tone ?? 'neutral'}>{t.refusal ? REFUSAL[t.refusal] ?? t.refusal : STATUS[t.status]?.label ?? t.status}</Badge> },
    { id: 'project', header: 'Dự án', value: (t) => t.projectCode ?? 'Không theo dự án' },
    { id: 'referenceOn', header: 'Ngày tham chiếu', kind: 'date', value: (t) => t.referenceOn },
    { id: 'sourceCount', header: 'Số nguồn', kind: 'number', value: (t) => t.sourceCount },
  ];
  return (
    <>
      <div className="mb-3 flex flex-wrap gap-3">
        <Field label="Từ ngày" htmlFor="from"><DatePicker id="from" value={from} onChange={setFrom} clearable /></Field>
        <Field label="Đến ngày" htmlFor="to"><DatePicker id="to" value={to} onChange={setTo} clearable /></Field>
      </div>
      {/* read only: my own past questions. */}
      <DataTable columns={columns} rows={list.rows} rowKey={(t) => t.id} loading={list.loading}
        search={{ ...list.search, placeholder: 'Tìm câu hỏi…' }}
        filters={[{ id: 'status', label: 'Trạng thái', options: Object.entries(STATUS).map(([value, s]) => ({ value, label: s.label })), ...list.filter('status') }]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa hỏi câu nào" />
    </>
  );
}
