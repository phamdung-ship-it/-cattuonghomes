'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, Checkbox, DataTable, DatePicker, Field, formatDateTime, Input, PageHeader, RecordSheet, Select, Sheet, Skeleton, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { ChevronLeft, Pencil, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PHASES } from '@/lib/legal-plan';
import { ALERT_LEVEL, ALERT_STATUS, COLOR, type Milestone } from '@/lib/milestones';
import { loadSeats, seatOptions } from '@/lib/people';
import { useProject, vnDate } from '@/lib/schedule';

type Detail = Milestone & {
  def: { code: string; name: string; proof: string; procedure: string; agency: string; prerequisite: string; gate: string; condition: string; docTypes: string[]; deadlineParams: string[] };
  constraints: { code: string; name: string; source: string; kind: string; params: string[]; brRefs: string }[];
  prerequisiteStates: { id: string; code: string; name: string; color: Milestone['color']; statusLabel: string }[];
  components: { id: string; code: string; name: string; color: Milestone['color']; statusLabel: string }[];
  history: { id: string; update: string; kind: string; at: string | null; dataOn: string | null; by: string | null; status: string | null; forecastOn: string | null; actualOn: string | null; proof: string | null; reason: string; cause: string | null; reliability: string; unchanged: boolean }[];
  alerts: { id: string; code: string; level: string; content: string; status: string; raisedAt: string }[];
  canEdit: boolean; canBaseline: boolean; canUpdate: boolean;
};
const d = (v: string | null | undefined) => (v ? vnDate(v.slice(0, 10)) : '—');

/** SCR-T1-04 «Chi tiết mốc»: status and three dates, legal clocks, library facts, update history, proof, prerequisites, alerts. */
export function MilestoneScreen({ id }: { id: string }) {
  const project = useProject();
  const base = project.code ? `/api/projects/${project.code}/milestones/${id}` : null;
  const { data: m, reload } = useData<Detail>(base);
  const [edit, setEdit] = useState(false);
  if (!m) return <Skeleton className="h-96" />;
  const KV = ({ rows }: { rows: [string, React.ReactNode][] }) => <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{rows.map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="text-navy">{v || '—'}</dd></div>)}</dl>;
  const historyCols: Column<Detail['history'][number]>[] = [
    { id: 'at', header: 'Thời điểm áp dụng', kind: 'date', value: (h) => (h.at ? formatDateTime(h.at) : null) },
    { id: 'update', header: 'Lần cập nhật', kind: 'code', value: (h) => h.update },
    { id: 'by', header: 'Người nhập', value: (h) => h.by },
    { id: 'status', header: 'Trạng thái', value: (h) => (h.unchanged ? 'Không đổi (xác nhận)' : h.status) },
    { id: 'forecast', header: 'Dự báo', kind: 'date', value: (h) => d(h.forecastOn) },
    { id: 'actual', header: 'Thực tế', kind: 'date', value: (h) => d(h.actualOn) },
    { id: 'proof', header: 'Văn bản', value: (h) => h.proof },
    { id: 'reason', header: 'Lý do · nhóm nguyên nhân', value: (h) => [h.reason, h.cause].filter(Boolean).join(' · ') || null },
    { id: 'rel', header: 'Độ tin cậy', value: (h) => h.reliability },
  ];
  return (
    <>
      <PageHeader title={`${m.code} · ${m.name}`} description={`${PHASES.find((p) => p.value === m.phase)?.label ?? m.phase}${m.wbsCode ? ` · nút ${m.wbsCode}` : ''}${m.owner ? ` · ${m.owner}` : ''}`} actions={
        <div className="flex flex-wrap gap-2">
          <Link href={`/moc?project=${project.code}`} className="inline-flex h-8 items-center gap-1 text-sm text-primary hover:underline"><ChevronLeft className="size-4" />Mốc</Link>
          {(m.canEdit || m.canBaseline) && <Button size="sm" onClick={() => setEdit(true)}><Pencil />Sửa mốc</Button>}
          {m.canUpdate && m.status !== 'NOT_APPLICABLE' && <Link href={`/tien-do/cap-nhat?project=${project.code}&moc=${m.id}`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary-grad px-3 text-sm font-medium text-primary-grad-foreground"><RefreshCw className="size-4" />Tạo lần cập nhật</Link>}
        </div>
      } />
      <div className="mb-4 flex flex-wrap gap-2">
        {m.critical && <Badge tone="danger">Găng {m.criticalOrder}</Badge>}
        {m.allowBatches && <Badge tone="neutral">Đợt {m.batch}</Badge>}
        <Badge tone={COLOR[m.color].tone}>{m.text}</Badge>
        {!m.complete && m.applicable && m.missing && <Badge tone="warning">{m.missing}</Badge>}
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <Card><CardHeader title="Tình trạng mốc" /><CardContent>
          <KV rows={[
            ['Trạng thái', m.statusLabel], ['Concept dự án', d(m.plannedOn)], ['Dự báo', `${d(m.forecastOn)}${m.lastUpdateAt ? ` · cập nhật ${formatDateTime(m.lastUpdateAt)}` : ''}`],
            ['Thực tế', d(m.actualOn)], ['Lệch so với Concept dự án', m.slip === null ? '—' : `${m.slip > 0 ? '+' : ''}${m.slip} ngày`],
            ['Ngày dự báo', m.staleDays !== null && m.staleDays > 5 ? `Đã ${m.staleDays} ngày làm việc chưa cập nhật` : m.noForecastReason || 'Đang cập nhật'],
          ]} />
        </CardContent></Card>
        <Card><CardHeader title="Các hạn của mốc" /><CardContent>
          <KV rows={[
            ['Hạn luật định', m.legalDeadline ? `${d(m.legalDeadline)} (${m.legalDeadlineRule})` : m.constraints.length ? 'Chưa tính được: mốc nguồn chưa hoàn thành' : 'Không có'],
            ['Hạn cam kết pháp lý', d(m.commitmentOn)], ['Văn bản cam kết', m.commitmentDoc], ['Tham số thời hạn', m.deadlineParam ?? m.def.deadlineParams.join(', ')],
            ['Căn cứ', m.constraints.map((c) => `${c.code} ${c.name}`).join('; ')],
          ]} />
        </CardContent></Card>
        <Card><CardHeader title="Thông tin mốc" /><CardContent>
          <KV rows={[
            ['Mốc thư viện', `${m.def.code} · ${m.def.name}`], ['Cổng', m.gates.join('; ')], ['Văn bản chứng minh theo thư viện', m.def.proof], ['Thủ tục', m.def.procedure],
            ['Cơ quan', m.def.agency], ['Tiền đề', m.def.prerequisite], ['Mục công việc', m.wbsCode], ['Áp dụng', m.applicable ? 'Có' : `Không — ${m.notApplicableReason}`], ['Ghi chú', m.note],
          ]} />
        </CardContent></Card>
        <Card><CardHeader title="Văn bản chứng minh" /><CardContent>
          {m.proof ? <p className="text-sm"><Link href={`/van-ban/${m.proof.id}?project=${project.code}`} className="font-medium text-primary hover:underline">{m.proof.label}</Link>{m.proof.issuedOn && ` · ${d(m.proof.issuedOn)}`} {m.proof.pending && <Badge tone="warning">Văn bản chờ kiểm tra</Badge>}</p>
            : <p className={m.status === 'DONE' ? 'text-sm text-danger' : 'text-sm text-muted'}>{m.status === 'DONE' ? 'Mốc đã hoàn thành nhưng chưa có văn bản chứng minh chính.' : 'Chưa có văn bản chứng minh.'}</p>}
        </CardContent></Card>
        <Card><CardHeader title="Mốc tiền đề" /><CardContent>
          {m.prerequisiteStates.length ? m.prerequisiteStates.map((x) => (
            <Link key={x.id} href={`/moc/${x.id}?project=${project.code}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2"><span className="min-w-0 flex-1 truncate"><b>{x.code}</b> {x.name}</span><Badge tone={COLOR[x.color].tone}>{x.statusLabel}</Badge></Link>
          )) : <p className="text-sm text-muted">Không có mốc tiền đề.</p>}
          {m.components.length > 0 && <><h4 className="mb-1 mt-3 text-xs font-semibold uppercase text-muted">Mốc thành phần</h4>{m.components.map((x) => <Link key={x.id} href={`/moc/${x.id}?project=${project.code}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2"><span className="min-w-0 flex-1 truncate"><b>{x.code}</b> {x.name}</span><Badge tone={COLOR[x.color].tone}>{x.statusLabel}</Badge></Link>)}</>}
        </CardContent></Card>
        <Card><CardHeader title="Cảnh báo" /><CardContent>
          {m.alerts.length ? m.alerts.map((a) => <Link key={a.id} href={`/canh-bao-du-an?project=${project.code}&id=${a.id}`} className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-surface-2"><Badge tone={ALERT_LEVEL[a.level]!.tone}>{ALERT_LEVEL[a.level]!.label}</Badge><span className="min-w-0 flex-1 truncate">{a.content}</span><Badge tone={ALERT_STATUS[a.status]!.tone}>{ALERT_STATUS[a.status]!.label}</Badge></Link>) : <p className="text-sm text-muted">Không có cảnh báo.</p>}
        </CardContent></Card>
      </div>
      <Card className="mt-5"><CardHeader title="Lịch sử cập nhật" />
        {/* short list: the applied updates of one milestone; read only: a log */}
        <DataTable columns={historyCols} rows={m.history} rowKey={(h) => h.id} emptyText="Chưa có lần cập nhật nào được duyệt" />
      </Card>
      <Sheet open={edit} onOpenChange={setEdit}>{edit && base && <MilestoneForm base={base} m={m} onDone={() => { setEdit(false); reload(); }} />}</Sheet>
    </>
  );
}

function MilestoneForm({ base, m, onDone }: { base: string; m: Detail; onDone: () => void }) {
  const [f, setF] = useState({ displayName: m.name, ownerPosition: m.ownerPosition ?? '', commitmentOn: m.commitmentOn ?? '', commitmentDoc: m.commitmentDoc, deadlineParam: m.deadlineParam ?? '', plannedOn: m.plannedOn ?? '', applicable: m.applicable, notApplicableReason: m.notApplicableReason, note: m.note });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [seats, setSeats] = useState<Option[]>([]);
  useEffect(() => { loadSeats().then((s) => setSeats(seatOptions(s)), () => setSeats([])); }, []);
  const body = m.canEdit
    ? { displayName: f.displayName, ownerPosition: f.ownerPosition || null, commitmentOn: f.commitmentOn || null, commitmentDoc: f.commitmentDoc, deadlineParam: f.deadlineParam || null, applicable: f.applicable, notApplicableReason: f.notApplicableReason, note: f.note, ...(m.canBaseline ? { plannedOn: f.plannedOn || null } : {}) }
    : { plannedOn: f.plannedOn || null };
  return (
    <RecordSheet title={`Sửa ${m.code}`} canSave={!!f.displayName.trim()} onSave={() => api(base, { method: 'PATCH', body })} saved="Đã lưu mốc" onDone={onDone}>
      {m.canEdit && <>
        <Field label="Tên hiển thị" htmlFor="ms-name"><Input id="ms-name" value={f.displayName} onChange={(e) => set('displayName', e.target.value)} /></Field>
        <Field label="Vai trò phụ trách" htmlFor="ms-owner"><Select id="ms-owner" value={f.ownerPosition || undefined} options={seats} onChange={(v) => set('ownerPosition', v)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hạn cam kết pháp lý" htmlFor="ms-commit"><DatePicker id="ms-commit" value={f.commitmentOn} onChange={(v) => set('commitmentOn', v)} clearable /></Field>
          <Field label="Văn bản cam kết" htmlFor="ms-doc"><Input id="ms-doc" value={f.commitmentDoc} onChange={(e) => set('commitmentDoc', e.target.value)} /></Field>
        </div>
        {m.def.deadlineParams.length > 0 && <Field label="Tham số thời hạn" htmlFor="ms-param"><Select id="ms-param" value={f.deadlineParam || undefined} options={m.def.deadlineParams.map((p) => ({ value: p, label: p }))} onChange={(v) => set('deadlineParam', v)} /></Field>}
        {!m.critical && <Checkbox checked={f.applicable} onChange={(v) => set('applicable', v)}>Áp dụng cho dự án</Checkbox>}
        {!f.applicable && <Field label="Lý do không áp dụng" htmlFor="ms-na"><Textarea id="ms-na" rows={2} value={f.notApplicableReason} onChange={(e) => set('notApplicableReason', e.target.value)} /></Field>}
        <Field label="Ghi chú" htmlFor="ms-note"><Textarea id="ms-note" rows={2} value={f.note} onChange={(e) => set('note', e.target.value)} /></Field>
      </>}
      {m.canBaseline && <Field label="Ngày theo Concept dự án" htmlFor="ms-plan"><DatePicker id="ms-plan" value={f.plannedOn} onChange={(v) => set('plannedOn', v)} clearable /></Field>}
    </RecordSheet>
  );
}
