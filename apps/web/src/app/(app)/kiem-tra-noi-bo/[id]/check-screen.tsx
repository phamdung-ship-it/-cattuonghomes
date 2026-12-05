'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Checkbox, confirm, DataTable, DatePicker, ExcelImportSheet, Field, formatDate, Input, PageHeader, RecordSheet, RowAction, Select, Sheet, Skeleton, Tabs, Textarea, toast, useData, withRowActions, type Column } from '@home/ui';
import { ArrowLeft, CheckCircle2, ClipboardCheck, FileDown, FileUp, Megaphone, Pencil, Play, Plus, Send, XCircle } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Attachments } from '@/components/attachments';
import { ACTION_STATUS, CHECK_STATUS, METHOD, SEVERITY, SEVERITY_OPTIONS, useSeatOptions } from '@/lib/control';
import { ActionSheet } from '../../theo-doi-kien-nghi/actions-screen';
import { CheckForm, type CheckRow } from '../checks-screen';

interface ChecklistRow { group: string; item: string; result: '' | 'PASS' | 'FAIL' | 'NA'; note: string }
interface Finding { id: string; title: string; detail: string; severity: string; evidence: string; anomalyId: string | null }
interface Action { id: string; content: string; ownerSeat: string; ownerTitle: string; dueOn: string; status: string; findingId: string | null; late: boolean; updates: { at: string; text: string }[] }
interface Check extends CheckRow {
  checklist: ChecklistRow[]; workNotes: string; noticeOn: string | null; draftReport: string; draftSentAt: string | null; feedbackDue: string | null; feedback: string; conclusion: string; concludedAt: string | null;
  material: boolean; findings: Finding[]; actions: Action[]; canWork: boolean; canAnswer: boolean;
  names: { unit: string | null; related: string[]; leader: string | null; members: string[]; risks: string[] };
}
type Tab = 'info' | 'work' | 'findings' | 'actions' | 'report';
const RESULTS = [{ value: '', label: 'Chưa kiểm' }, { value: 'PASS', label: 'Đạt' }, { value: 'FAIL', label: 'Không đạt' }, { value: 'NA', label: 'Không áp dụng' }];

/** IC-03 / QT-KS-01: one check, from notice to conclusion; the unit checked reads the draft here and answers. */
export function CheckScreen({ id }: { id: string }) {
  const { data: c, reload } = useData<Check>(`/api/control/checks/${id}`);
  const [tab, setTab] = useState<Tab>((useSearchParams().get('tab') as Tab) || 'info');
  const [editing, setEditing] = useState(false);
  if (!c) return <Skeleton className="h-96" />;
  const work = c.canWork;
  const running = !['CONCLUDED', 'CANCELLED'].includes(c.status);
  const step = async (path: string, done: string, body?: unknown) => {
    try { await api(`/api/control/checks/${id}/${path}`, { method: 'POST', body }); toast.success(done); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cancel = async () => { if (await confirm(`Huỷ cuộc kiểm tra ${c.code}?`)) await step('cancel', 'Đã huỷ cuộc kiểm tra'); };
  const tabs: { value: Tab; label: string; count?: number }[] = [
    { value: 'info', label: 'Thông tin' },
    ...(work ? [{ value: 'work' as const, label: 'Danh mục kiểm tra, giấy tờ làm việc' }] : []),
    { value: 'findings', label: 'Phát hiện', count: c.findings.length },
    { value: 'actions', label: 'Kiến nghị', count: c.actions.length },
    { value: 'report', label: 'Dự thảo, kết luận' },
  ];
  return (
    <>
      <PageHeader
        title={`${c.code} · ${c.title}`}
        description={`${CHECK_STATUS[c.status]}${c.unitTitle ? ` · ${c.unitTitle}` : ''}`}
        actions={<div className="flex flex-wrap gap-2">
          {work && <Button size="sm" asChild><Link href="/kiem-tra-noi-bo"><ArrowLeft />Danh sách</Link></Button>}
          {work && running && <Button size="sm" onClick={() => setEditing(true)}><Pencil />Sửa</Button>}
          {work && <Button size="sm" onClick={() => window.open(`/api/control/checks/${id}/docx`, '_blank')}><FileDown />Tải Word</Button>}
          {work && c.status === 'PLANNED' && <Button size="sm" variant="primary" onClick={() => step('notify', 'Đã gửi thông báo kiểm tra')}><Megaphone />Thông báo kiểm tra</Button>}
          {work && (c.status === 'NOTIFIED' || (c.adHoc && c.status === 'PLANNED')) && <Button size="sm" variant="primary" onClick={() => step('start', 'Đã bắt đầu kiểm tra')}><Play />Bắt đầu kiểm tra</Button>}
          {work && running && <Button size="sm" onClick={cancel}><XCircle />Huỷ cuộc kiểm tra</Button>}
        </div>}
      />
      <div className="mb-4"><Tabs tabs={tabs} value={tab} onChange={setTab} /></div>
      {tab === 'info' && <Info c={c} />}
      {tab === 'work' && work && <Work c={c} reload={reload} />}
      {tab === 'findings' && <Findings c={c} reload={reload} />}
      {tab === 'actions' && <Actions c={c} reload={reload} />}
      {tab === 'report' && <Report c={c} step={step} />}
      <Sheet open={editing} onOpenChange={setEditing}>
        {editing && <CheckForm check={c} onDone={() => { setEditing(false); reload(); }} />}
      </Sheet>
    </>
  );
}

function Info({ c }: { c: Check }) {
  const line = (label: string, value: React.ReactNode) => <div><div className="text-xs text-muted">{label}</div>{value || '—'}</div>;
  return (
    <Card>
      <CardContent className="grid gap-3 pt-4 text-sm sm:grid-cols-3">
        {line('Loại', c.adHoc ? 'Đột xuất' : c.item ? `Kế hoạch ${c.item.year} · Quý ${c.item.quarter} · ${c.item.title}` : '')}
        {line('Đơn vị được kiểm tra', c.unitTitle)}
        {line('Dự án', c.projectCode)}
        {line('Thời gian kiểm tra', c.startOn ? `${formatDate(c.startOn)} – ${formatDate(c.endOn)}` : '')}
        {line('Ngày thông báo', c.noticeOn ? formatDate(c.noticeOn) : '')}
        {line('Hạn kết luận', c.concludeBy ? <span className={c.concludeLate ? 'text-danger' : ''}>{formatDate(c.concludeBy)}</span> : '')}
        {line('Lĩnh vực', c.area)}
        {line('Đơn vị, vị trí liên quan', c.names.related.join(', '))}
        {line('Hình thức', METHOD[c.method])}
        {line('Kỳ dữ liệu', c.dataFrom || c.dataTo ? `${formatDate(c.dataFrom)} – ${formatDate(c.dataTo)}` : '')}
        {line('Trưởng đoàn', c.names.leader)}
        {line('Thành viên đoàn', c.names.members.join(', '))}
        {line('Rủi ro trọng tâm', c.names.risks.join(', '))}
        {[['Mục đích', c.purpose], ['Căn cứ', c.basis], ['Phạm vi, nội dung kiểm tra', c.scope], ['Tài liệu yêu cầu đơn vị chuẩn bị', c.requestedDocs], ['Ghi chú', c.note], ['Nội dung kế hoạch', c.planText]].map(([label, text]) => (
          <div key={label} className="sm:col-span-3">{line(label, text && <p className="whitespace-pre-line">{text.replace(/\*\*/g, '')}</p>)}</div>
        ))}
      </CardContent>
    </Card>
  );
}

function Work({ c, reload }: { c: Check; reload: () => void }) {
  const [rows, setRows] = useState<ChecklistRow[]>(c.checklist);
  const [notes, setNotes] = useState(c.workNotes);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  useEffect(() => { setRows(c.checklist); setNotes(c.workNotes); }, [c]);
  const running = !['CONCLUDED', 'CANCELLED'].includes(c.status);
  const edit = (i: number, patch: Partial<ChecklistRow>) => setRows((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = async () => {
    setBusy(true);
    try { await api(`/api/control/checks/${c.id}/work`, { method: 'POST', body: { checklist: rows, workNotes: notes } }); toast.success('Đã lưu giấy tờ làm việc'); reload(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const columns: Column<ChecklistRow & { i: number }>[] = [
    { id: 'group', header: 'Nhóm', value: (r) => r.group || null },
    { id: 'item', header: 'Nội dung kiểm tra', value: (r) => r.item },
    { id: 'result', header: 'Kết quả', cell: (r) => <Select value={r.result} options={RESULTS} onChange={(v) => edit(r.i, { result: v as ChecklistRow['result'] })} /> },
    { id: 'note', header: 'Ghi chú', cell: (r) => <Input aria-label="Ghi chú" value={r.note} onChange={(e) => edit(r.i, { note: e.target.value })} /> },
  ];
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader title="Checklist" actions={running && <div className="flex gap-2"><Button size="sm" onClick={() => setImporting(true)}><FileUp />Nhập kết quả từ Excel</Button><Button size="sm" variant="primary" loading={busy} onClick={save}>Lưu</Button></div>} />
        <CardContent>
          {/* short list: one check's checklist, copied from its template. */}
          <DataTable columns={columns} rows={rows.map((r, i) => ({ ...r, i }))} rowKey={(r) => String(r.i)} emptyText="Cuộc kiểm tra không dùng mẫu danh mục kiểm tra" />
          <div className="mt-2"><Button size="sm" disabled={!running} onClick={() => setRows((xs) => [...xs, { group: xs.at(-1)?.group ?? '', item: 'Mục kiểm tra thêm', result: '', note: '' }])}><Plus />Thêm mục</Button></div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Giấy tờ làm việc" />
        <CardContent className="grid gap-3">
          <Textarea aria-label="Giấy tờ làm việc" rows={6} value={notes} disabled={!running} onChange={(e) => setNotes(e.target.value)} />
          <Attachments ownerType="controlcheck" ownerId={c.id} canEdit={running} />
        </CardContent>
      </Card>
      <Sheet open={importing} onOpenChange={setImporting}>
        {importing && <ExcelImportSheet title={`Nhập kết quả kiểm tra ${c.code} từ Excel`} description="File mẫu có sẵn danh mục của cuộc kiểm tra này. Dòng trùng Nhóm và Nội dung thì cập nhật Kết quả, Ghi chú; dòng khác thành mục mới." base={`/api/control/checks/${c.id}/import`} onDone={() => { setImporting(false); reload(); }} />}
      </Sheet>
    </div>
  );
}

function Findings({ c, reload }: { c: Check; reload: () => void }) {
  const [open, setOpen] = useState<Finding | 'new' | null>(null);
  const can = c.canWork && !['CONCLUDED', 'CANCELLED'].includes(c.status);
  const columns: Column<Finding>[] = [
    { id: 'title', header: 'Phát hiện', cell: (f) => <div><div className="font-medium text-navy">{f.title}</div>{f.detail && <div className="text-xs text-muted">{f.detail}</div>}</div> },
    { id: 'severity', header: 'Mức độ', kind: 'status', cell: (f) => <Badge tone={f.severity === 'HIGH' ? 'danger' : 'neutral'}>{SEVERITY[f.severity]}</Badge> },
    { id: 'evidence', header: 'Bằng chứng', value: (f) => f.evidence || null },
    { id: 'source', header: 'Nguồn', value: (f) => (f.anomalyId ? 'Cảnh báo tự động' : null) },
  ];
  return (
    <Card>
      <CardHeader title="Phát hiện" actions={can && <Button size="sm" onClick={() => setOpen('new')}><Plus />Thêm phát hiện</Button>} />
      <CardContent>
        {/* short list: the findings of one check. */}
        <DataTable
          columns={withRowActions(columns, can, { onEdit: setOpen, onDelete: (f) => api(`/api/control/checks/${c.id}/findings/${f.id}`, { method: 'DELETE' }), deleteQuestion: (f) => `Xoá phát hiện «${f.title}»?`, onDeleted: reload })}
          rows={c.findings}
          rowKey={(f) => f.id}
          onRowClick={can ? setOpen : undefined}
          emptyText="Chưa có phát hiện"
        />
      </CardContent>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <FindingForm checkId={c.id} finding={open === 'new' ? null : open} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
    </Card>
  );
}

function FindingForm({ checkId, finding, onDone }: { checkId: string; finding: Finding | null; onDone: () => void }) {
  const [f, setF] = useState({ title: finding?.title ?? '', detail: finding?.detail ?? '', severity: finding?.severity ?? 'MEDIUM', evidence: finding?.evidence ?? '' });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  return (
    <RecordSheet
      title={finding ? 'Sửa phát hiện' : 'Thêm phát hiện'}
      canSave={f.title.trim().length >= 2}
      onSave={() => (finding ? api(`/api/control/checks/${checkId}/findings/${finding.id}`, { method: 'PATCH', body: f }) : api(`/api/control/checks/${checkId}/findings`, { method: 'POST', body: f }))}
      saved="Đã lưu phát hiện"
      onDone={onDone}
    >
      <Field label="Phát hiện" htmlFor="ft"><Input id="ft" value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
      <Field label="Mức độ" htmlFor="fs"><Select id="fs" value={f.severity} options={SEVERITY_OPTIONS} onChange={(v) => set({ severity: v })} /></Field>
      <Field label="Mô tả" htmlFor="fd"><Textarea id="fd" rows={4} value={f.detail} onChange={(e) => set({ detail: e.target.value })} /></Field>
      <Field label="Bằng chứng" htmlFor="fe"><Textarea id="fe" rows={2} value={f.evidence} onChange={(e) => set({ evidence: e.target.value })} /></Field>
    </RecordSheet>
  );
}

function Actions({ c, reload }: { c: Check; reload: () => void }) {
  const [open, setOpen] = useState<Action | 'new' | null>(null);
  const [follow, setFollow] = useState<string | null>(null);
  const can = c.canWork && c.status !== 'CANCELLED';
  const columns: Column<Action>[] = [
    { id: 'content', header: 'Kiến nghị', cell: (a) => <div><div className="font-medium text-navy">{a.content}</div>{a.updates.length > 0 && <div className="text-xs text-muted">{formatDate(a.updates.at(-1)!.at)} · {a.updates.at(-1)!.text}</div>}</div> },
    { id: 'owner', header: 'Chịu trách nhiệm', value: (a) => a.ownerTitle },
    { id: 'dueOn', header: 'Hạn', kind: 'date', cell: (a) => <span className={a.late ? 'font-medium text-danger' : ''}>{formatDate(a.dueOn)}</span> },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (a) => <Badge tone={a.late ? 'danger' : 'neutral'}>{a.late ? 'Quá hạn' : ACTION_STATUS[a.status]}</Badge> },
    ...(c.status === 'CONCLUDED' ? [{ id: 'follow', header: '', kind: 'actions' as const, cell: (a: Action) => <span onClick={(e) => e.stopPropagation()}><RowAction label="Theo dõi khắc phục" icon={<ClipboardCheck />} onClick={() => setFollow(a.id)} /></span> }] : []),
  ];
  return (
    <Card>
      <CardHeader title="Kiến nghị" actions={can && <Button size="sm" onClick={() => setOpen('new')}><Plus />Thêm kiến nghị</Button>} />
      <CardContent>
        {/* short list: the recommendations of one check. */}
        <DataTable
          columns={withRowActions(columns, can, { onEdit: setOpen, editBlocked: (a) => (a.status !== 'OPEN' ? 'Kiến nghị đã báo hoàn thành, cập nhật ở «Theo dõi khắc phục»' : undefined), onDelete: (a) => api(`/api/control/checks/${c.id}/actions/${a.id}`, { method: 'DELETE' }), deleteQuestion: (a) => `Xoá kiến nghị «${a.content}»?`, deleteBlocked: (a) => (a.status !== 'OPEN' || a.updates.length ? 'Kiến nghị đã có cập nhật' : undefined), onDeleted: reload })}
          rows={c.actions}
          rowKey={(a) => a.id}
          onRowClick={c.status === 'CONCLUDED' ? (a) => setFollow(a.id) : can ? (a) => a.status === 'OPEN' && setOpen(a) : undefined}
          emptyText="Chưa có kiến nghị"
        />
      </CardContent>
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && <ActionForm c={c} action={open === 'new' ? null : open} onDone={() => { setOpen(null); reload(); }} />}
      </Sheet>
      <Sheet open={!!follow} onOpenChange={(v) => { if (!v) { setFollow(null); reload(); } }}>
        {follow && <ActionSheet id={follow} canWork={c.canWork} onDone={() => { setFollow(null); reload(); }} />}
      </Sheet>
    </Card>
  );
}

function ActionForm({ c, action, onDone }: { c: Check; action: Action | null; onDone: () => void }) {
  const seats = useSeatOptions();
  const [f, setF] = useState({ content: action?.content ?? '', ownerSeat: action?.ownerSeat ?? c.unitSeat ?? '', dueOn: action?.dueOn.slice(0, 10) ?? '', findingId: action?.findingId ?? '' });
  const set = (patch: Partial<typeof f>) => setF((x) => ({ ...x, ...patch }));
  const body = { ...f, findingId: f.findingId || null };
  return (
    <RecordSheet
      title={action ? 'Sửa kiến nghị' : 'Thêm kiến nghị'}
      canSave={f.content.trim().length >= 2 && !!f.ownerSeat && !!f.dueOn}
      onSave={() => (action ? api(`/api/control/checks/${c.id}/actions/${action.id}`, { method: 'PATCH', body }) : api(`/api/control/checks/${c.id}/actions`, { method: 'POST', body }))}
      saved="Đã lưu kiến nghị"
      onDone={onDone}
    >
      <Field label="Kiến nghị" htmlFor="ac"><Textarea id="ac" rows={3} value={f.content} onChange={(e) => set({ content: e.target.value })} /></Field>
      <Field label="Chịu trách nhiệm" htmlFor="ao"><Select id="ao" value={f.ownerSeat} options={seats} onChange={(v) => set({ ownerSeat: v })} /></Field>
      <Field label="Hạn khắc phục" htmlFor="ad"><DatePicker id="ad" value={f.dueOn} onChange={(v) => set({ dueOn: v })} /></Field>
      <Field label="Theo phát hiện" htmlFor="af"><Select id="af" value={f.findingId} options={[{ value: '', label: 'Không gắn phát hiện' }, ...c.findings.map((x) => ({ value: x.id, label: x.title }))]} onChange={(v) => set({ findingId: v })} /></Field>
    </RecordSheet>
  );
}

function Report({ c, step }: { c: Check; step: (path: string, done: string, body?: unknown) => Promise<void> }) {
  const [draft, setDraft] = useState(c.draftReport);
  const [feedback, setFeedback] = useState(c.feedback);
  const [conclusion, setConclusion] = useState(c.conclusion || c.draftReport);
  const [material, setMaterial] = useState(c.material);
  const work = c.canWork;
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader title="Dự thảo kết luận" description={c.draftSentAt ? `Gửi đơn vị ${formatDate(c.draftSentAt)} · phản hồi trước ${formatDate(c.feedbackDue)}` : undefined} />
        <CardContent className="grid gap-3">
          <Textarea aria-label="Dự thảo kết luận" rows={8} value={draft} disabled={!work || !['FIELDWORK', 'DRAFT_REPORT'].includes(c.status)} onChange={(e) => setDraft(e.target.value)} />
          {work && ['FIELDWORK', 'DRAFT_REPORT'].includes(c.status) && <div><Button size="sm" variant="primary" disabled={draft.trim().length < 2} onClick={() => step('draft', 'Đã gửi dự thảo cho đơn vị', { text: draft })}><Send />Gửi dự thảo cho đơn vị</Button></div>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader title="Phản hồi của đơn vị" />
        <CardContent className="grid gap-3">
          {c.canAnswer ? (
            <>
              <Textarea aria-label="Phản hồi" rows={8} value={feedback} onChange={(e) => setFeedback(e.target.value)} />
              <div><Button size="sm" variant="primary" disabled={feedback.trim().length < 2} onClick={() => step('feedback', 'Đã gửi phản hồi', { text: feedback })}>Gửi phản hồi</Button></div>
            </>
          ) : <p className="whitespace-pre-line text-sm">{c.feedback || '—'}</p>}
        </CardContent>
      </Card>
      <Card className="xl:col-span-2">
        <CardHeader title="Kết luận chính thức" description={c.concludedAt ? `Kết luận ${formatDate(c.concludedAt)}` : c.concludeBy ? `Hạn ${formatDate(c.concludeBy)}` : undefined} />
        <CardContent className="grid gap-3">
          {c.status === 'CONCLUDED' || !work ? <p className="whitespace-pre-line text-sm">{c.conclusion || '—'}</p> : (
            <>
              <Textarea aria-label="Kết luận" rows={8} value={conclusion} disabled={c.status !== 'DRAFT_REPORT'} onChange={(e) => setConclusion(e.target.value)} />
              <Checkbox checked={material} onChange={setMaterial}>Vụ việc trọng yếu, báo Ban Kiểm soát Tập đoàn</Checkbox>
              <div><Button size="sm" variant="primary" disabled={c.status !== 'DRAFT_REPORT' || conclusion.trim().length < 2} onClick={() => step('conclude', 'Đã kết luận, kiến nghị đã gửi người chịu trách nhiệm', { conclusion, material })}><CheckCircle2 />Ban hành kết luận</Button></div>
            </>
          )}
          {c.material && c.status === 'CONCLUDED' && <Badge tone="warning">Vụ việc trọng yếu</Badge>}
        </CardContent>
      </Card>
    </div>
  );
}
