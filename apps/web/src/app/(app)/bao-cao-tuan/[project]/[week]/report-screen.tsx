'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, DataTable, Field, formatDateTime, PageHeader, RecordSheet, Sheet, Skeleton, StatCard, Tabs, Textarea, toast, type Column } from '@home/ui';
import { AlertTriangle, Camera, Check, ClipboardList, FileSpreadsheet, PencilLine, Printer, RefreshCw, Send, TrendingUp, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { projectLabel } from '@/lib/catalog';
import { percent, TRACK_LABEL, vnDate, type Track } from '@/lib/schedule';
import { REPORT_STATUS, type ReportStatus } from '../../report-status';
import { WeeklyPrint, type Sections } from './weekly-print';

interface Line {
  id: string;
  name: string;
  track: Track;
  workCode: string | null;
  workName?: string | null;
  target: number;
  actual: number;
  gap: number;
  note: string | null;
}

export interface Report {
  week: string;
  project: { code: string; name: string; displayName: string | null };
  end: string;
  deadline: string;
  frozen: boolean;
  planned: number;
  actual: number;
  late: number;
  missing: number;
  photos: number;
  draft?: string;
  lines: Line[];
  qlda: Sections;
  report: {
    status: ReportStatus;
    issues: string;
    proposals: string;
    decisions: string;
    code: string | null;
    version: number;
    cutoffAt: string | null;
    onTime: boolean | null;
    versions: { version: number; publishedAt: string | null }[];
    decisionNote?: string | null;
    submittedBy?: string | null;
    submittedById?: string | null;
    submittedAt?: string | null;
    decidedBy?: string | null;
    decidedAt?: string | null;
  };
}

const LATE = 5;

const COLUMNS: Column<Line>[] = [
  { id: 'name', header: 'Hạng mục / công việc', value: (l) => l.name },
  { id: 'track', header: 'Nhóm', filter: true, value: (l) => TRACK_LABEL[l.track] },
  { id: 'work', header: 'Công trình', filter: true, value: (l) => l.workName ?? l.workCode },
  { id: 'target', header: 'Kế hoạch', kind: 'number', cell: (l) => percent(l.target) },
  { id: 'actual', header: 'Thực tế', kind: 'number', cell: (l) => percent(l.actual) },
  { id: 'gap', header: 'Chênh lệch', kind: 'status', cell: (l) => <Badge tone={l.gap < -LATE ? 'danger' : l.gap < 0 ? 'warning' : 'success'}>{l.gap > 0 ? '+' : ''}{l.gap} điểm</Badge> },
  { id: 'note', header: 'Nguyên nhân, tài liệu chờ', value: (l) => l.note },
];

type Tab = 'content' | 'print' | 'versions';
const TEXT = [{ key: 'issues', label: 'Vướng mắc' }, { key: 'proposals', label: 'Đề xuất' }, { key: 'decisions', label: 'Việc cần Lãnh đạo quyết' }] as const;
type Text = Record<(typeof TEXT)[number]['key'], string>;

/** SCR-T1-08 detail: the frozen figures, the three hand-written boxes, the A4 print, and the GDDA's «Xác nhận và phát hành». */
export function ReportScreen({ project, week, selfId, canUpdate, canApprove }: { project: string; week: string; selfId: string; canUpdate: boolean; canApprove: boolean }) {
  const [data, setData] = useState<Report>();
  const [text, setText] = useState<Text>({ issues: '', proposals: '', decisions: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);
  const [tab, setTab] = useState<Tab>('content');
  const base = `/api/weekly-reports/${project}/${week}`;
  const load = () => api<Report>(base).then((r) => {
    setData(r);
    const open = r.report.status === 'DRAFT' || r.report.status === 'RETURNED';
    setText({ issues: r.report.issues || (open ? r.draft ?? '' : ''), proposals: r.report.proposals ?? '', decisions: r.report.decisions ?? '' });
  }, (e: Error) => toast.error(e.message));
  useEffect(() => { void load(); }, [base]);

  async function act(kind: string, run: () => Promise<unknown>, done: string) {
    setBusy(kind);
    try {
      await run();
      toast.success(done);
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!data) return <Skeleton className="h-96" />;
  const r = data.report;
  const open = r.status === 'DRAFT' || r.status === 'RETURNED';
  const mine = r.submittedById === selfId;
  const behind = data.actual - data.planned;
  const changed = TEXT.some((t) => text[t.key] !== (r[t.key] ?? ''));
  const save = () => api(base, { method: 'PUT', body: text });

  return (
    <>
      <PageHeader
        title={`Báo cáo tuần ${data.qlda.period} (${vnDate(data.week)} – ${vnDate(data.end)})`}
        description={`${projectLabel(data.project)} · ${r.code ?? ''} · phiên bản ${r.version}`}
        actions={
          <>
            <Badge tone={REPORT_STATUS[r.status].tone}>{REPORT_STATUS[r.status].label}</Badge>
            {r.onTime !== null && <Badge tone={r.onTime ? 'success' : 'danger'}>{r.onTime ? 'Đúng hạn' : 'Phát hành trễ'}</Badge>}
            {canUpdate && open && <Button loading={busy === 'refresh'} onClick={() => act('refresh', () => api(`${base}/refresh`, { method: 'POST' }), 'Đã làm mới số liệu')}><RefreshCw />Làm mới số liệu</Button>}
            {canUpdate && open && <Button variant="primary" loading={busy === 'submit'} onClick={() => act('submit', async () => { await save(); await api(`${base}/submit`, { method: 'POST' }); }, 'Đã gửi xác nhận')}><Send />Gửi xác nhận</Button>}
            {r.status === 'SUBMITTED' && mine && <Button loading={busy === 'recall'} onClick={() => act('recall', () => api(`${base}/recall`, { method: 'POST' }), 'Đã rút lại báo cáo')}><Undo2 />Rút lại để sửa</Button>}
            {canApprove && r.status === 'SUBMITTED' && !mine && (
              <>
                <Button onClick={() => setReturning(true)}><Undo2 />Trả lại</Button>
                <Button variant="primary" loading={busy === 'approve'} onClick={() => act('approve', () => api(`${base}/approve`, { method: 'POST', body: {} }), 'Đã phát hành báo cáo')}><Check />Xác nhận và phát hành</Button>
              </>
            )}
            {canUpdate && r.status === 'APPROVED' && <Button loading={busy === 'revise'} onClick={() => act('revise', () => api(`${base}/revise`, { method: 'POST' }), 'Đã mở phiên bản mới')}><PencilLine />Điều chỉnh</Button>}
            <Button onClick={() => { window.location.href = `${base}/xlsx`; }}><FileSpreadsheet />Tải XLSX</Button>
            <Button onClick={() => { setTab('print'); setTimeout(() => window.print(), 50); }}><Printer />In / Tải PDF</Button>
          </>
        }
      />
      {r.status === 'RETURNED' && r.decisionNote && <p className="mb-4 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger print:hidden">Bị trả lại{r.decidedBy ? ` bởi ${r.decidedBy}` : ''}: {r.decisionNote}</p>}
      <p className="mb-4 rounded-md bg-surface-2 px-3 py-2 text-sm text-text-2 print:hidden">
        {data.frozen && r.cutoffAt ? `Số liệu chốt lúc ${formatDateTime(r.cutoffAt)} — khóa khi gửi` : `Số liệu tạm, đọc tại ${vnDate(data.qlda.on)} — chốt khi gửi`} · hạn phát hành {formatDateTime(data.deadline)}
      </p>
      <Tabs className="mb-4 print:hidden" tabs={[{ value: 'content', label: 'Nội dung' }, { value: 'print', label: 'Bản in A4' }, { value: 'versions', label: 'Phiên bản', count: r.versions.length + 1 }]} value={tab} onChange={setTab} />
      {tab === 'print' && <WeeklyPrint data={data} text={text} />}
      {tab === 'versions' && (
        // short list: one row per published version of a single weekly report.
        <DataTable<{ version: number; publishedAt: string | null; current: boolean }>
          columns={[
            { id: 'version', header: 'Phiên bản', kind: 'number', value: (v) => v.version },
            { id: 'publishedAt', header: 'Phát hành', kind: 'datetime', value: (v) => v.publishedAt },
            { id: 'current', header: 'Trạng thái', kind: 'status', cell: (v) => (v.current ? <Badge tone={REPORT_STATUS[r.status].tone}>{REPORT_STATUS[r.status].label}</Badge> : <Badge tone="neutral">Bị thay thế</Badge>) },
          ]}
          rows={[...r.versions.map((v) => ({ ...v, current: false })), { version: r.version, publishedAt: r.status === 'APPROVED' ? r.decidedAt ?? null : null, current: true }].reverse()}
          rowKey={(v) => String(v.version)}
          emptyText="Chưa có phiên bản"
        />
      )}
      {tab === 'content' && (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <StatCard label="Thực tế / kế hoạch lũy kế" value={`${percent(data.actual)} / ${percent(data.planned)}`} hint={`${behind >= 0 ? '+' : ''}${(Math.round(behind * 10) / 10).toLocaleString('vi-VN')} điểm so với kế hoạch`} icon={TrendingUp} tone={behind < -LATE ? 'danger' : 'success'} />
            <StatCard label="Việc chậm" value={String(data.late)} icon={AlertTriangle} tone={data.late ? 'danger' : 'success'} />
            <StatCard label="Tài liệu đến hạn chưa nộp" value={String(data.missing)} icon={ClipboardList} tone={data.missing ? 'warning' : 'success'} />
            <StatCard label="Ảnh hiện trường" value={String(data.photos)} icon={Camera} tone="violet" />
          </div>
          <div className="grid gap-5 2xl:grid-cols-[1fr_26rem]">
            <DataTable
              columns={data.lines.some((l) => l.workName ?? l.workCode) ? COLUMNS : COLUMNS.filter((c) => c.id !== 'work')}
              rows={data.lines}
              rowKey={(l) => l.id}
              paging="local"
              emptyText="Tuần này không có việc nào theo kế hoạch"
            />
            <Card className="self-start">
              <CardHeader title="Mục 10 — nhập tay" />
              <CardContent className="flex flex-col gap-3">
                {TEXT.map((t) => (canUpdate && open
                  ? <Field key={t.key} label={t.label} htmlFor={`t-${t.key}`}><Textarea id={`t-${t.key}`} rows={t.key === 'issues' ? 5 : 3} maxLength={t.key === 'issues' ? 4000 : 2000} value={text[t.key]} onChange={(e) => setText((x) => ({ ...x, [t.key]: e.target.value }))} /></Field>
                  : <div key={t.key}><p className="text-sm text-muted">{t.label}</p><p className="whitespace-pre-wrap text-base text-text-2">{r[t.key] || '—'}</p></div>))}
                {canUpdate && open && <Button className="self-end" loading={busy === 'save'} disabled={!changed} onClick={() => act('save', save, 'Đã lưu')}>Lưu</Button>}
                {data.qlda.lineIssues.length > 0 && (
                  <div className="border-t border-border pt-3">
                    <p className="text-sm text-muted">Vướng mắc từ dòng cập nhật trong kỳ</p>
                    <ul className="list-disc pl-5 text-sm text-text-2">{data.qlda.lineIssues.map((l, i) => <li key={i}><b>{l.code}</b>: {l.text}</li>)}</ul>
                  </div>
                )}
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-border pt-3 text-sm">
                  <dt className="text-muted">Người lập</dt><dd className="text-navy">{r.submittedBy ?? '—'}{r.submittedAt ? ` · ${formatDateTime(r.submittedAt)}` : ''}</dd>
                  <dt className="text-muted">Phát hành</dt><dd className="text-navy">{r.status === 'APPROVED' || r.status === 'RETURNED' ? `${r.decidedBy ?? '—'} · ${formatDateTime(r.decidedAt ?? null)}` : '—'}</dd>
                </dl>
              </CardContent>
            </Card>
          </div>
        </>
      )}
      <Sheet open={returning} onOpenChange={setReturning}>
        {returning && <ReturnForm base={base} onDone={() => { setReturning(false); void load(); }} />}
      </Sheet>
    </>
  );
}

function ReturnForm({ base, onDone }: { base: string; onDone: () => void }) {
  const [note, setNote] = useState('');
  return (
    <RecordSheet title="Trả lại báo cáo" canSave={!!note.trim()} onSave={() => api(`${base}/return`, { method: 'POST', body: { note } })} saved="Đã trả lại báo cáo" onDone={onDone}>
      <Field label="Lý do" htmlFor="note"><Textarea id="note" autoFocus value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </RecordSheet>
  );
}
