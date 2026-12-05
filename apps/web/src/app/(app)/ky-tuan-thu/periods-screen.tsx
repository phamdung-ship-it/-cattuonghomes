'use client';

import { Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, RowAction, Select, Sheet, SheetContent, Skeleton, StatCard, Tabs, Textarea, api, buttonVariants, useData, type Tone } from '@home/ui';
import { AlarmClock, BellRing, BookMarked, Sparkles, Wrench, FileDown, Printer, CheckCheck, CircleSlash, FileCheck2, FileUp, Inbox, ListChecks, RotateCcw, Send, ShieldAlert, ShieldCheck, ShieldX } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState } from 'react';
import { PendingFiles, uploadPending } from '@/components/attachments';
import { FileLink } from '@/components/file-link';
import { Line, run, todayVn } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';

export interface State { label: string; tone: Tone }
export interface Period {
  id: string; periodKey: string; periodLabel: string; dueOn: string; internalDueOn: string | null; status: string; statusLabel: string; late: boolean; lateInternal: boolean;
  receipt: State; verdict: State; cycle: string; submittedOn: string | null; receiptNo: string; files: number; submissions: number; reviewNote: string; mine: boolean;
  task: { id: string; code: string | null; title: string; authority: string; owner: string; entityCode: string | null; entity: string | null };
}
type Filter = 'all' | 'waiting' | 'received' | 'missing' | 'ACCEPTED' | 'FAILED' | 'late';

export const MATCH: Record<Filter, (p: Period) => boolean> = {
  all: () => true,
  waiting: (p) => p.status === 'OPEN' && !p.submittedOn,
  received: (p) => p.status === 'SUBMITTED' || p.status === 'CHECKING',
  missing: (p) => p.status === 'NEEDS_INFO',
  ACCEPTED: (p) => p.status === 'ACCEPTED',
  FAILED: (p) => p.status === 'FAILED',
  late: (p) => p.late,
};

/** CTG One SCR-P05-03 «Kỳ tuân thủ»: every period with «Tiếp nhận hồ sơ» and «Kết luận tuân thủ» kept apart (KT11). */
export function PeriodsScreen({ canCheck }: { canCheck: boolean }) {
  const { data, reload } = useData<{ items: Period[] }>('/api/legal/periods');
  const params = useSearchParams();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('all');
  const [tab, setTab] = useState<'list' | 'calendar' | 'summary'>('list');
  if (!data) return <><PageHeader title="Kỳ tuân thủ" /><Skeleton className="h-96" /></>;
  const n = (f: Filter) => data.items.filter(MATCH[f]).length;
  const card = (f: Filter) => () => setFilter(filter === f ? 'all' : f);
  const go = (p: Period) => router.push(`/ky-tuan-thu?id=${p.id}`);
  const openId = params.get('id');
  return (
    <>
      <PageHeader title="Kỳ tuân thủ" />
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: 'list', label: 'Danh sách kỳ' }, { value: 'calendar', label: 'Lịch tuân thủ' }, ...(canCheck ? [{ value: 'summary' as const, label: 'Tổng hợp' }] : [])]} />
      {tab === 'list' && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Chưa nhận hồ sơ" value={String(n('waiting'))} icon={Inbox} tone="neutral" onClick={card('waiting')} active={filter === 'waiting'} />
            <StatCard label="Đã nhận — chưa xác nhận tuân thủ" value={String(n('received'))} icon={FileCheck2} tone="warning" onClick={card('received')} active={filter === 'received'} />
            <StatCard label="Thiếu minh chứng" value={String(n('missing'))} icon={RotateCcw} tone="warning" onClick={card('missing')} active={filter === 'missing'} />
            <StatCard label="Đã tuân thủ (đã xác nhận)" value={String(n('ACCEPTED'))} icon={ShieldCheck} tone="success" onClick={card('ACCEPTED')} active={filter === 'ACCEPTED'} />
            <StatCard label="Không đạt (đã xác nhận)" value={String(n('FAILED'))} icon={ShieldX} tone="danger" onClick={card('FAILED')} active={filter === 'FAILED'} />
            <StatCard label="Quá hạn" value={String(n('late'))} icon={ShieldAlert} tone="danger" onClick={card('late')} active={filter === 'late'} />
          </div>
          <PeriodTable rows={data.items.filter(MATCH[filter])} onOpen={go} />
        </>
      )}
      {tab === 'calendar' && <CalendarView items={data.items} onOpen={go} />}
      {tab === 'summary' && <Summary items={data.items} onOpen={go} />}
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/ky-tuan-thu')}>
        {openId && <PeriodSheet id={openId} onChanged={reload} />}
      </Sheet>
    </>
  );
}

function PeriodTable({ rows, onOpen }: { rows: Period[]; onOpen: (p: Period) => void }) {
  return (
    <DataTable
      columns={[
        { id: 'key', header: 'Kỳ', value: (p) => p.periodLabel },
        { id: 'entity', header: 'Pháp nhân', value: (p) => p.task.entityCode ?? 'Toàn Khối' },
        { id: 'task', header: 'Nghĩa vụ', cell: (p) => <div><div className="font-medium text-navy">{[p.task.code, p.task.title].filter(Boolean).join(' — ')}</div><div className="text-xs text-muted">{p.task.owner}</div></div>, value: (p) => p.task.title },
        { id: 'internal', header: 'Hạn nội bộ', cell: (p) => <span className={p.lateInternal ? 'font-medium text-warning' : ''}>{p.internalDueOn ? vnDate(p.internalDueOn) : ''}</span>, value: (p) => p.internalDueOn },
        { id: 'due', header: 'Hạn pháp định', cell: (p) => <span className={p.late ? 'font-medium text-danger' : ''}>{vnDate(p.dueOn)}</span>, value: (p) => p.dueOn },
        { id: 'receipt', header: 'Tiếp nhận hồ sơ', kind: 'status', cell: (p) => <Badge tone={p.receipt.tone}>{p.receipt.label}</Badge>, value: (p) => p.receipt.label },
        { id: 'verdict', header: 'Kết luận tuân thủ', kind: 'status', cell: (p) => <Badge tone={p.verdict.tone}>{p.verdict.label}</Badge>, value: (p) => p.verdict.label },
        { id: 'act', header: '', kind: 'actions', cell: (p) => <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label={p.status === 'SUBMITTED' || p.status === 'CHECKING' ? 'Kiểm tra hồ sơ' : 'Mở kỳ'} icon={<FileCheck2 />} onClick={() => onOpen(p)} /></span> },
      ]}
      rows={rows} paging="local" rowKey={(p) => p.id} onRowClick={onOpen} emptyText="Không có kỳ nào" />
  );
}

/** «Lịch tuân thủ»: the periods due in a window, month by month. */
function CalendarView({ items, onOpen }: { items: Period[]; onOpen: (p: Period) => void }) {
  const [from, setFrom] = useState(todayVn());
  const [to, setTo] = useState(new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10));
  const months = useMemo(() => {
    const m = new Map<string, Period[]>();
    for (const p of items.filter((x) => x.dueOn >= from && x.dueOn <= to)) m.set(p.dueOn.slice(0, 7), [...(m.get(p.dueOn.slice(0, 7)) ?? []), p]);
    return [...m.entries()];
  }, [items, from, to]);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid max-w-md grid-cols-2 gap-3">
        <Field label="Từ ngày" htmlFor="cf"><DatePicker id="cf" value={from} onChange={(v) => setFrom(v || todayVn())} /></Field>
        <Field label="Đến ngày" htmlFor="ct"><DatePicker id="ct" value={to} onChange={(v) => setTo(v || to)} /></Field>
      </div>
      {!months.length && <p className="text-sm text-muted">Không có kỳ nào tới hạn trong khoảng này.</p>}
      {months.map(([m, rows]) => (
        <Card key={m}>
          <CardHeader title={`Tháng ${m.slice(5)}/${m.slice(0, 4)}`} description={`${rows.length} kỳ`} />
          {/* short list: the periods due in one month */}
          <DataTable
            columns={[
              { id: 'due', header: 'Hạn', cell: (p) => <span className={p.late ? 'font-medium text-danger' : ''}>{vnDate(p.dueOn)}</span> },
              { id: 'task', header: 'Nghĩa vụ', value: (p) => [p.task.code, p.task.title].filter(Boolean).join(' — ') },
              { id: 'key', header: 'Kỳ', value: (p) => p.periodLabel },
              { id: 'cycle', header: 'Lịch', value: (p) => p.cycle },
              { id: 'entity', header: 'Pháp nhân', value: (p) => p.task.entityCode ?? 'Toàn Khối' },
              { id: 'owner', header: 'Người phụ trách', value: (p) => p.task.owner },
              { id: 'st', header: 'Trạng thái', kind: 'status', cell: (p) => <Badge tone={p.late ? 'danger' : p.verdict.tone === 'neutral' ? p.receipt.tone : p.verdict.tone}>{p.late ? 'Quá hạn' : p.verdict.tone === 'neutral' ? p.receipt.label : p.verdict.label}</Badge> },
            ]}
            rows={rows} rowKey={(p) => p.id} onRowClick={onOpen} />
        </Card>
      ))}
    </div>
  );
}

/** «Tổng hợp»: completion and on-time rates by unit, by duty and by month, and what needs handling. */
export function Summary({ items, onOpen }: { items: Period[]; onOpen: (p: Period) => void }) {
  const year = todayVn().slice(0, 4);
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const [by, setBy] = useState<'owner' | 'task' | 'month' | 'todo'>('owner');
  // «Lập báo cáo» keeps the range's summary as issued, so a later filing does not rewrite a report already sent.
  const reports = useData<{ canIssue: boolean; items: Issued[] }>('/api/legal/compliance-reports');
  const rows = items.filter((p) => p.dueOn >= from && p.dueOn <= to);
  const done = (p: Period) => p.status === 'ACCEPTED';
  const onTime = (p: Period) => done(p) && !!p.submittedOn && p.submittedOn <= p.dueOn;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  const group = (key: (p: Period) => string) => {
    const m = new Map<string, Period[]>();
    for (const p of rows) m.set(key(p), [...(m.get(key(p)) ?? []), p]);
    return [...m.entries()].map(([label, ps]) => ({ label, total: ps.length, done: ps.filter(done).length, onTime: ps.filter(onTime).length, late: ps.filter((p) => p.late).length, missing: ps.filter(MATCH.missing).length }));
  };
  const total = { total: rows.length, done: rows.filter(done).length, onTime: rows.filter(onTime).length, late: rows.filter((p) => p.late).length, missing: rows.filter(MATCH.missing).length };
  const grouped = by === 'owner' ? group((p) => p.task.owner) : by === 'task' ? group((p) => [p.task.code, p.task.title].filter(Boolean).join(' — ')) : group((p) => `${p.dueOn.slice(5, 7)}/${p.dueOn.slice(0, 4)}`);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <div className="w-44"><Field label="Từ ngày" htmlFor="sf"><DatePicker id="sf" value={from} onChange={(v) => setFrom(v || from)} /></Field></div>
        <div className="w-44"><Field label="Đến ngày" htmlFor="st"><DatePicker id="st" value={to} onChange={(v) => setTo(v || to)} /></Field></div>
        <a className={buttonVariants({ variant: 'secondary' })} href={`/api/legal/compliance-report.docx?from=${from}&to=${to}`} download><FileDown />Tải Word</a>
        <Button onClick={() => window.print()}><Printer />In / PDF</Button>
        {reports.data?.canIssue && <Button variant="primary" onClick={async () => { if (await run(() => api('/api/legal/compliance-reports', { method: 'POST', body: { from, to } }), 'Đã lập báo cáo và lưu vào sổ')) reports.reload(); }}><BookMarked />Lập báo cáo</Button>}
      </div>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tỷ lệ hoàn thành" value={pct(total.done, total.total)} hint={`${total.total} kỳ`} icon={CheckCheck} tone="success" />
        <StatCard label="Nộp đúng hạn" value={pct(total.onTime, total.done)} icon={AlarmClock} tone="info" />
        <StatCard label="Quá hạn" value={String(total.late)} icon={ShieldAlert} tone="danger" />
        <StatCard label="Thiếu hồ sơ" value={String(total.missing)} icon={RotateCcw} tone="warning" />
      </div>
      <Tabs value={by} onChange={setBy} tabs={[{ value: 'owner', label: 'Theo đơn vị' }, { value: 'task', label: 'Theo nghĩa vụ' }, { value: 'month', label: 'Theo kỳ' }, { value: 'todo', label: 'Cần xử lý', count: rows.filter((p) => p.late || MATCH.missing(p)).length }]} />
      {by === 'todo' ? <PeriodTable rows={rows.filter((p) => p.late || MATCH.missing(p))} onOpen={onOpen} /> : (
        <DataTable
          columns={[
            { id: 'l', header: by === 'owner' ? 'Đơn vị' : by === 'task' ? 'Nghĩa vụ' : 'Tháng', value: (r) => r.label },
            { id: 't', header: 'Tổng', kind: 'number', value: (r) => r.total },
            { id: 'd', header: 'Hoàn thành', kind: 'number', value: (r) => r.done },
            { id: 'dp', header: 'Tỷ lệ hoàn thành', kind: 'number', value: (r) => pct(r.done, r.total) },
            { id: 'o', header: 'Đúng hạn', kind: 'number', value: (r) => r.onTime },
            { id: 'op', header: 'Tỷ lệ đúng hạn', kind: 'number', value: (r) => pct(r.onTime, r.done) },
            { id: 'la', header: 'Quá hạn', kind: 'number', value: (r) => r.late },
            { id: 'm', header: 'Thiếu hồ sơ', kind: 'number', value: (r) => r.missing },
          ]}
          rows={grouped} paging="local" rowKey={(r) => r.label} emptyText="Không có kỳ nào trong khoảng này" />
      )}
      <IssuedReports items={reports.data?.items ?? []} />
    </div>
  );
}

interface Issued { id: string; code: string; from: string; to: string; note: string; issuedAt: string; issuedBy: string; total: number; done: number; late: number; needsInfo: number }

function IssuedReports({ items }: { items: Issued[] }) {
  return (
    <div className="print:hidden">
      <h3 className="mb-2 text-sm font-semibold text-navy">Sổ báo cáo đã lập</h3>
      <DataTable
        columns={[
          { id: 'code', header: 'Số', kind: 'code', value: (r) => r.code },
          { id: 'range', header: 'Khoảng ngày', value: (r) => `${vnDate(r.from)} – ${vnDate(r.to)}` },
          { id: 'at', header: 'Lập ngày', value: (r) => new Date(r.issuedAt).toLocaleDateString('vi-VN') },
          { id: 'by', header: 'Người lập', value: (r) => r.issuedBy },
          { id: 't', header: 'Tổng kỳ', kind: 'number', value: (r) => r.total },
          { id: 'd', header: 'Hoàn thành', kind: 'number', value: (r) => r.done },
          { id: 'l', header: 'Quá hạn', kind: 'number', value: (r) => r.late },
          { id: 'act', header: '', kind: 'actions', cell: (r) => <a className={buttonVariants({ variant: 'ghost', size: 'sm' })} href={`/api/legal/compliance-reports/${r.id}/docx`} download><FileDown />Tải Word</a> },
        ]}
        rows={items} paging="local" rowKey={(r) => r.id} emptyText="Chưa lập báo cáo nào" />
    </div>
  );
}

interface CheckItem { id: string; name: string; required: boolean; evidenceLabel: string; checkRule: string; submissions: number; result: string | null; resultLabel: string | null; checkedBy: string | null; checkedAt: string | null; ai: { result: string; resultLabel: string; note: string; at: string } | null }
interface Correction { id: string; action: string; dueOn: string; ownerSeat: string; status: string; statusLabel: string; report: string; reportedBy: string | null; recheckNote: string; recheckedBy: string | null; mine: boolean }
const CORRECTION_TONE: Record<string, Tone> = { OPEN: 'warning', DONE: 'info', PASSED: 'success', FAILED: 'danger' };
interface Detail {
  id: string; periodKey: string; periodLabel: string; dueOn: string; internalDueOn: string | null; status: string; receipt: State; verdict: State; requestedAt: string | null; reminderCount: number;
  submittedOn: string | null; reviewNote: string; reviewedAt: string | null; reviewedBy: string | null; checkResults: Record<string, string>;
  task: { id: string; code: string | null; title: string; authority: string; basis: string; receiver: string; channel: string; formName: string; receiptRequired: boolean; entityCode: string | null };
  checklist: CheckItem[];
  corrections: Correction[];
  submissions: { id: string; submittedOn: string | null; by: string; item: string | null; receiptNo: string; docNo: string; submitterName: string; note: string; createdAt: string; files: { id: string; name: string }[] }[];
  can: { request: boolean; remind: boolean; submit: boolean; check: boolean; conclude: boolean; confirm: boolean; confirmReason: string | null; risk: boolean; aiCheck: boolean; correct: boolean; recheck: boolean };
}
type Ask = null | 'submit' | 'check' | 'correct' | 'NEEDS_INFO' | 'FAILED' | 'EXEMPT' | 'ACCEPTED' | { report: Correction } | { recheck: Correction };

/** SCR-P05-04: the period — two status cards, the filings on the left, the checklist with each check on the right. */
export function PeriodSheet({ id, onChanged }: { id: string; onChanged: () => void }) {
  const router = useRouter();
  const { data: d, reload } = useData<Detail>(`/api/legal/periods/${id}`);
  const [ask, setAsk] = useState<Ask>(null);
  const [reading, setReading] = useState(false);
  if (!d) return <SheetContent title="Kỳ tuân thủ"><Skeleton className="h-64" /></SheetContent>;
  const done = () => { setAsk(null); reload(); onChanged(); };
  const post = async (path: string, ok: string) => { if (await run(() => api(`/api/legal/periods/${id}/${path}`, { method: 'POST', body: {} }), ok)) done(); };
  const aiCheck = async () => { setReading(true); await post('ai-check', 'Jessica đã nhận xét từng thành phần (chưa xác minh)'); setReading(false); };
  return (
    <SheetContent title={`${d.task.title} — ${d.periodLabel}`} description={[d.task.code, d.task.entityCode ?? 'Toàn Khối'].filter(Boolean).join(' · ')} size="xl"
      footer={<div className="flex flex-wrap justify-end gap-2">
        {d.can.request && <Button onClick={() => post('request', 'Đã ghi nhận gửi yêu cầu bằng chứng')}><Send />Ghi nhận đã gửi yêu cầu</Button>}
        {d.can.remind && <Button onClick={() => post('remind', 'Đã ghi nhận một lần nhắc')}><BellRing />Ghi nhận nhắc</Button>}
        {d.can.submit && <Button variant={d.can.conclude ? 'secondary' : 'primary'} onClick={() => setAsk('submit')}><FileUp />Nộp hồ sơ</Button>}
        {d.can.aiCheck && <Button disabled={reading} onClick={aiCheck}><Sparkles />Jessica nhận xét</Button>}
        {d.can.check && <Button onClick={() => setAsk('check')}><ListChecks />Kiểm tra checklist</Button>}
        {d.can.correct && <Button onClick={() => setAsk('correct')}><Wrench />Lập kiến nghị khắc phục</Button>}
        {d.can.conclude && <Button onClick={() => setAsk('NEEDS_INFO')}><RotateCcw />Yêu cầu bổ sung</Button>}
        {d.can.conclude && <Button variant="danger" onClick={() => setAsk('FAILED')}><ShieldX />Không đạt</Button>}
        {d.can.risk && <Button onClick={() => router.push(`/the-rui-ro?new=PERIOD:${d.id}&title=${encodeURIComponent(`Lỗi tuân thủ ${d.task.code ?? ''} kỳ ${d.periodLabel}`)}`)}><ShieldAlert />Lập thẻ rủi ro</Button>}
        {d.can.conclude && <Button variant="primary" disabled={!d.can.confirm} title={d.can.confirmReason ?? undefined} onClick={() => setAsk('ACCEPTED')}><ShieldCheck />Xác nhận tuân thủ</Button>}
      </div>}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-2">
          <Card><CardContent>
            <div className="mb-1 text-xs text-muted">Tiếp nhận hồ sơ</div>
            <Badge tone={d.receipt.tone}>{d.receipt.label}</Badge>
            <p className="mt-2 text-sm text-muted">{[d.requestedAt && `Gửi yêu cầu ${new Date(d.requestedAt).toLocaleString('vi-VN')}.`, d.reminderCount ? `Đã nhắc ${d.reminderCount} lần.` : '', d.submittedOn ? `Nhận hồ sơ lần gần nhất ${vnDate(d.submittedOn)}.` : 'Chưa nhận hồ sơ.'].filter(Boolean).join(' ')}</p>
          </CardContent></Card>
          <Card><CardContent>
            <div className="mb-1 text-xs text-muted">Kết luận tuân thủ</div>
            <Badge tone={d.verdict.tone}>{d.verdict.label}</Badge>
            <p className="mt-2 text-sm text-muted">{d.reviewedBy && d.reviewedAt && ['ACCEPTED', 'FAILED', 'EXEMPT'].includes(d.status) ? `${d.reviewedBy} xác nhận ${new Date(d.reviewedAt).toLocaleString('vi-VN')}.` : 'Chưa có người xác nhận.'}</p>
            {d.reviewNote && <p className="mt-1 text-sm">Ý kiến: “{d.reviewNote}”</p>}
          </CardContent></Card>
        </div>
        <Card><CardContent>
          <Line label="Hạn nội bộ">{d.internalDueOn ? vnDate(d.internalDueOn) : '—'}</Line>
          <Line label="Hạn pháp định">{vnDate(d.dueOn)}</Line>
          <Line label="Nộp cho">{[d.task.authority, d.task.receiver].filter(Boolean).join(' — ') || '—'}</Line>
          <Line label="Kênh nộp, biểu mẫu">{[d.task.channel, d.task.formName].filter(Boolean).join(' · ') || '—'}</Line>
          <Line label="Căn cứ">{d.task.basis || '—'}</Line>
        </CardContent></Card>
        {d.can.conclude && !d.can.confirm && d.can.confirmReason && <p className="rounded-lg bg-warning-soft px-3 py-2 text-sm text-warning">Chưa xác nhận tuân thủ được: {d.can.confirmReason}</p>}
        <div className="grid gap-4 xl:grid-cols-[22rem_1fr]">
          <Card>
            <CardHeader title="Các lần nộp" description={`${d.submissions.length} lần`} />
            <CardContent className="flex flex-col gap-3">
              {!d.submissions.length && <p className="text-sm text-muted">Chưa nộp.</p>}
              {d.submissions.map((s) => (
                <div key={s.id} className="border-b border-border pb-2 text-sm last:border-0">
                  <div className="font-medium">{s.item ?? 'Hồ sơ của kỳ'}</div>
                  <div className="text-xs text-muted">{[s.submittedOn && `Nộp ${vnDate(s.submittedOn)}`, s.submitterName || s.by, s.receiptNo && `Biên nhận ${s.receiptNo}`, s.docNo && `Số ${s.docNo}`].filter(Boolean).join(' · ')}</div>
                  {s.note && <div className="text-xs">“{s.note}”</div>}
                  {s.files.map((f) => <FileLink key={f.id} id={f.id} name={f.name} />)}
                </div>
              ))}
            </CardContent>
          </Card>
          <DataTable
            columns={[
              { id: 'name', header: 'Thành phần', cell: (m) => <span>{m.name}{m.required && <span className="ml-1 text-danger">*</span>}</span>, value: (m) => m.name },
              { id: 'n', header: 'Đã nộp', value: (m) => (m.submissions ? `${m.submissions} lần` : 'Chưa') },
              ...(d.checklist.some((m) => m.ai) ? [{ id: 'ai', header: 'Nhận xét Jessica (chưa xác minh)', cell: (m: CheckItem) => (m.ai ? <div><Badge tone="violet">{m.ai.resultLabel}</Badge><div className="text-xs text-muted">{m.ai.note}</div></div> : null), value: (m: CheckItem) => m.ai?.note ?? '' }] : []),
              { id: 'r', header: 'Kết luận người kiểm tra', cell: (m) => (m.result ? <div><Badge tone={m.result === 'PASS' ? 'success' : m.result === 'UNCHECKED' ? 'neutral' : 'danger'}>{m.resultLabel}</Badge><div className="text-xs text-muted">{m.checkedBy}{m.checkedAt ? ` · ${vnDate(m.checkedAt.slice(0, 10))}` : ''}</div></div> : <Badge tone="neutral">Chưa kiểm</Badge>) },
            ]}
            rows={d.checklist} rowKey={(m) => m.id} emptyText="Nghĩa vụ không có checklist: một lần nộp có biên nhận hoặc tệp là đủ để xác nhận" />
        </div>
        {(d.corrections.length > 0 || d.can.correct) && (
          <Card>
            <CardHeader title="Khắc phục" description="Kiến nghị sau kết luận «Không đạt», báo khắc phục và tái kiểm tra" />
            <CardContent className="flex flex-col gap-3">
              {!d.corrections.length && <p className="text-sm text-muted">Chưa có kiến nghị khắc phục.</p>}
              {d.corrections.map((c) => (
                <div key={c.id} className="rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex-1 font-medium">{c.action}</span>
                    <Badge tone={CORRECTION_TONE[c.status]}>{c.statusLabel}</Badge>
                    {c.mine && c.status === 'OPEN' && <Button size="sm" onClick={() => setAsk({ report: c })}>Báo đã khắc phục</Button>}
                    {d.can.recheck && c.status === 'DONE' && <Button size="sm" variant="primary" onClick={() => setAsk({ recheck: c })}>Tái kiểm tra</Button>}
                  </div>
                  <div className="text-xs text-muted">Hạn {vnDate(c.dueOn)} · {c.ownerSeat}</div>
                  {c.report && <p className="mt-1">Đã khắc phục{c.reportedBy ? ` (${c.reportedBy})` : ''}: {c.report}</p>}
                  {c.recheckNote && <p className="mt-1">Tái kiểm tra{c.recheckedBy ? ` (${c.recheckedBy})` : ''}: {c.recheckNote}</p>}
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
      <Dialog open={!!ask} onOpenChange={(v) => !v && setAsk(null)}>
        {ask === 'submit' && <SubmitForm d={d} onDone={done} />}
        {ask === 'check' && <CheckForm d={d} onDone={done} />}
        {ask === 'correct' && <CorrectionForm periodId={id} onDone={done} />}
        {ask && typeof ask === 'object' && <CorrectionStep step={ask} onDone={done} />}
        {typeof ask === 'string' && !['submit', 'check', 'correct'].includes(ask) && <Verdict id={id} verdict={ask} onDone={done} />}
      </Dialog>
    </SheetContent>
  );
}

/** «Nộp hồ sơ tuân thủ»: one component at a time, with its file, receipt, document number, date and who filed it. */
function SubmitForm({ d, onDone }: { d: Detail; onDone: () => void }) {
  const [f, setF] = useState({ itemId: d.checklist.find((m) => !m.submissions)?.id ?? d.checklist[0]?.id ?? '', receiptNo: '', docNo: '', submittedOn: todayVn(), submitterName: '', note: '' });
  const [files, setFiles] = useState<File[]>([]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const save = async () => {
    let r: { id: string; missing: string[] } | null = null;
    const ok = await run(async () => { r = await api<{ id: string; missing: string[] }>(`/api/legal/periods/${d.id}/submit`, { method: 'POST', body: { ...f, itemId: f.itemId || null, withFiles: files.length > 0 } }); }, 'Đã nộp — Pháp chế sẽ kiểm tra');
    if (!ok || !r) return;
    if (files.length) await uploadPending('compliancesubmission', (r as { id: string }).id, files);
    if ((r as { missing: string[] }).missing.length) await run(() => Promise.reject(new Error(`Còn thiếu: ${(r as { missing: string[] }).missing.join('; ')}`)));
    onDone();
  };
  const ready = f.submittedOn && (files.length || f.receiptNo || f.docNo || f.note.trim()) && (!d.task.receiptRequired || f.receiptNo);
  return (
    <DialogContent title="Nộp hồ sơ tuân thủ" description="Nộp từng thành phần theo checklist. Nộp xong là «Đã nhận hồ sơ», chưa phải «Đã tuân thủ»." footer={<Button variant="primary" disabled={!ready} onClick={save}><FileUp />Nộp</Button>}>
      <div className="grid gap-3 md:grid-cols-2">
        {d.checklist.length > 0 && <div className="md:col-span-2"><Field label="Thành phần" htmlFor="si"><Select id="si" value={f.itemId} options={d.checklist.map((m) => ({ value: m.id, label: `${m.name}${m.required ? ' *' : ''}${m.submissions ? ` (đã nộp ${m.submissions})` : ''}` }))} onChange={set('itemId')} /></Field></div>}
        <div className="md:col-span-2"><Field label="Tệp" htmlFor="sp"><PendingFiles id="sp" files={files} onChange={setFiles} /></Field></div>
        <Field label={d.task.receiptRequired ? 'Số biên nhận (bắt buộc)' : 'Số biên nhận'} htmlFor="sr"><Input id="sr" value={f.receiptNo} onChange={(e) => set('receiptNo')(e.target.value)} /></Field>
        <Field label="Số văn bản" htmlFor="sd"><Input id="sd" value={f.docNo} onChange={(e) => set('docNo')(e.target.value)} /></Field>
        <Field label="Ngày nộp" htmlFor="so"><DatePicker id="so" value={f.submittedOn} onChange={set('submittedOn')} /></Field>
        <Field label="Người nộp" htmlFor="sn"><Input id="sn" value={f.submitterName} onChange={(e) => set('submitterName')(e.target.value)} placeholder="Để trống: tài khoản đang đăng nhập" /></Field>
        <div className="md:col-span-2"><Field label="Ghi chú" htmlFor="sg"><Textarea id="sg" rows={2} value={f.note} onChange={(e) => set('note')(e.target.value)} /></Field></div>
      </div>
    </DialogContent>
  );
}

/** «Kiểm tra hồ sơ theo checklist»: complete, right period, right unit, figures match. */
function CheckForm({ d, onDone }: { d: Detail; onDone: () => void }) {
  const [r, setR] = useState<Record<string, string>>(() => Object.fromEntries(d.checklist.map((m) => [m.id, m.result ?? 'UNCHECKED'])));
  const options = Object.entries(d.checkResults).map(([value, label]) => ({ value, label }));
  const save = async () => { if (await run(() => api(`/api/legal/periods/${d.id}/check`, { method: 'POST', body: { results: Object.entries(r).map(([itemId, result]) => ({ itemId, result })) } }), 'Đã ghi kết quả kiểm tra')) onDone(); };
  return (
    <DialogContent title="Kiểm tra hồ sơ theo checklist" description="Người xác nhận tuân thủ sau đó phải là người khác." footer={<Button variant="primary" onClick={save}><CheckCheck />Lưu kết quả</Button>}>
      <div className="flex flex-col gap-2">
        {d.checklist.map((m) => (
          <div key={m.id} className="grid items-center gap-2 md:grid-cols-[1fr_14rem]">
            <span className="text-sm">{m.name}{m.required && <span className="ml-1 text-danger">*</span>}{m.checkRule && <span className="block text-xs text-muted">{m.checkRule}</span>}</span>
            <Select id={`ck-${m.id}`} value={r[m.id]!} options={options} onChange={(v) => setR((x) => ({ ...x, [m.id]: v }))} />
          </div>
        ))}
      </div>
    </DialogContent>
  );
}

const VERDICT: Record<string, { title: string; text: string; button: string; icon: React.ReactNode; needNote: boolean }> = {
  ACCEPTED: { title: 'Xác nhận Đã tuân thủ', text: 'Mọi thành phần bắt buộc đã được kiểm Đạt. Người xác nhận và thời điểm được ghi lại.', button: 'Xác nhận tuân thủ', icon: <ShieldCheck />, needNote: false },
  NEEDS_INFO: { title: 'Yêu cầu bổ sung hồ sơ', text: 'Kỳ quay về bộ phận phụ trách; họ nộp bổ sung thành phần còn thiếu.', button: 'Yêu cầu bổ sung', icon: <RotateCcw />, needNote: true },
  FAILED: { title: 'Kết luận Không đạt', text: 'Kết luận cuối của kỳ, ghi người và thời điểm xác nhận.', button: 'Kết luận Không đạt', icon: <ShieldX />, needNote: true },
  EXEMPT: { title: 'Miễn kỳ', text: 'Kỳ này không phải nộp; ghi rõ căn cứ miễn.', button: 'Miễn kỳ', icon: <CircleSlash />, needNote: true },
};

function Verdict({ id, verdict, onDone }: { id: string; verdict: string; onDone: () => void }) {
  const v = VERDICT[verdict]!;
  const [note, setNote] = useState('');
  const save = async () => {
    const ok = await run(async () => {
      const r = await api<{ ok: boolean; missing?: string[] }>(`/api/legal/periods/${id}/conclude`, { method: 'POST', body: { verdict, note } });
      // Missing evidence: the server moved the period to «Yêu cầu bổ sung» instead of closing it.
      if (r.ok === false) throw new Error(`Chưa hoàn thành — thiếu minh chứng: ${(r.missing ?? []).join('; ')}`);
    }, 'Đã ghi kết luận kỳ');
    onDone();
    return ok;
  };
  return (
    <DialogContent title={v.title} description={v.text} footer={<Button variant={verdict === 'FAILED' ? 'danger' : 'primary'} disabled={v.needNote && note.trim().length < 5} onClick={save}>{v.icon}{v.button}</Button>}>
      <Field label={v.needNote ? 'Ý kiến (bắt buộc)' : 'Ý kiến'} htmlFor="vn"><Textarea id="vn" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}

function CorrectionForm({ periodId, onDone }: { periodId: string; onDone: () => void }) {
  const [f, setF] = useState({ action: '', dueOn: '' });
  const save = async () => { if (await run(() => api(`/api/legal/periods/${periodId}/corrections`, { method: 'POST', body: f }), 'Đã lập kiến nghị khắc phục và báo bộ phận phụ trách')) onDone(); };
  return (
    <DialogContent title="Lập kiến nghị khắc phục" description="Bộ phận phụ trách báo khắc phục, Pháp chế tái kiểm tra." footer={<Button variant="primary" disabled={f.action.trim().length < 5 || !f.dueOn} onClick={save}><Wrench />Lập kiến nghị</Button>}>
      <div className="flex flex-col gap-3">
        <Field label="Kiến nghị khắc phục" htmlFor="ca"><Textarea id="ca" rows={3} value={f.action} onChange={(e) => setF((x) => ({ ...x, action: e.target.value }))} /></Field>
        <Field label="Hạn khắc phục" htmlFor="cd"><DatePicker id="cd" value={f.dueOn} onChange={(v) => setF((x) => ({ ...x, dueOn: v }))} /></Field>
      </div>
    </DialogContent>
  );
}

function CorrectionStep({ step, onDone }: { step: { report: Correction } | { recheck: Correction }; onDone: () => void }) {
  const report = 'report' in step;
  const c = report ? step.report : step.recheck;
  const [text, setText] = useState('');
  const [result, setResult] = useState('PASSED');
  const save = async () => {
    const ok = await run(() => api(`/api/legal/corrections/${c.id}/${report ? 'report' : 'recheck'}`, { method: 'POST', body: report ? { report: text } : { result, note: text } }), report ? 'Đã báo khắc phục, chờ Pháp chế tái kiểm tra' : 'Đã ghi kết quả tái kiểm tra');
    if (ok) onDone();
  };
  return (
    <DialogContent title={report ? 'Báo đã khắc phục' : 'Tái kiểm tra'} description={c.action} footer={<Button variant="primary" disabled={text.trim().length < 5} onClick={save}>Lưu</Button>}>
      <div className="flex flex-col gap-3">
        {!report && <Field label="Kết quả" htmlFor="rr"><Select id="rr" value={result} options={[{ value: 'PASSED', label: 'Đạt' }, { value: 'FAILED', label: 'Không đạt' }]} onChange={setResult} /></Field>}
        <Field label={report ? 'Nội dung đã khắc phục' : 'Ý kiến tái kiểm tra'} htmlFor="rt"><Textarea id="rt" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      </div>
    </DialogContent>
  );
}
