'use client';

import { api, Badge, Button, Checkbox, confirm, DataTable, DatePicker, Dialog, DialogContent, Field, Input, MultiSelect, PageHeader, prompt, RecordSheet, RowAction, SearchSelect, Select, Sheet, Skeleton, Textarea, toast, useData, type Column, type Option } from '@home/ui';
import { Check, ChevronLeft, Pencil, Plus, Send, Trash2, Undo2, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CAUSES, COLOR, isoWeekLabel, MS_STATUS, UPDATE_KIND, UPDATE_STATUS, type Color, type Milestone, type MsStatus } from '@/lib/milestones';
import { RELIABILITY } from '@/lib/register';
import { useProject, vnDate } from '@/lib/schedule';

interface Line {
  id: string; milestoneId: string; code: string; name: string; color: Color; current: { status: MsStatus; forecastOn: string | null; actualStartOn: string | null; actualOn: string | null; proof: { id: string; label: string } | null };
  unchanged: boolean; status: MsStatus | null; forecastOn: string | null; actualStartOn: string | null; actualOn: string | null; proof: boolean; reason: string; cause: string | null; noForecastReason: string; reliability: string;
  proofId: string | null; proofLabel: string | null; proofPending: boolean; issues: string; problems: string[];
}
interface Update { id: string; code: string; kind: string; week: string | null; dataOn: string; note: string; status: string; decisionNote: string; appliedAt: string | null; by: string | null; decidedBy: string | null; lines: Line[]; canEdit: boolean; canDecide: boolean }
type Draft = Omit<Line, 'code' | 'name' | 'color' | 'current' | 'problems' | 'id' | 'proof' | 'proofPending'>;
const d = (v: string | null) => (v ? vnDate(v) : '—');
const toDraft = (l: Line): Draft => ({ milestoneId: l.milestoneId, unchanged: l.unchanged, status: l.status, forecastOn: l.forecastOn, actualStartOn: l.actualStartOn, actualOn: l.actualOn, reason: l.reason, cause: l.cause, noForecastReason: l.noForecastReason, reliability: l.reliability, proofId: l.proofId, proofLabel: l.proofLabel, issues: l.issues });

/** One «lần cập nhật»: current → new per milestone, the checks the customer's app runs, then submit and check. */
export function UpdateScreen({ id }: { id: string }) {
  const project = useProject();
  const base = project.code ? `/api/projects/${project.code}/milestone-updates/${id}` : null;
  const { data: u, reload } = useData<Update>(base);
  const { data: all } = useData<{ milestones: Milestone[] }>(project.code ? `/api/projects/${project.code}/milestones` : null);
  const [line, setLine] = useState<Line | null>(null);
  const [adding, setAdding] = useState(false);
  // Arriving from «Nhập dòng mốc» (a draft row, a new batch): open the first line to edit, or the picker when there is none.
  const straight = useSearchParams().get('nhap') === '1';
  const opened = useRef(false);
  useEffect(() => {
    if (!straight || opened.current || !u?.canEdit) return;
    opened.current = true;
    if (u.lines.length) setLine(u.lines.find((l) => l.unchanged) ?? u.lines[0]!); else setAdding(true);
  }, [straight, u]);
  if (!u || !base) return <Skeleton className="h-96" />;
  // proofLabel is only for the picker; the API refuses keys it does not know, so it never travels. Throws after the toast
  // so a line sheet stays open on a refusal instead of reporting «Đã lưu».
  const save = async (lines: Draft[], ok: string) => {
    try { await api(`${base}/lines`, { method: 'PUT', body: { lines: lines.map(({ proofLabel: _, ...l }) => l) } }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); throw e; }
  };
  const act = async (path: string, ok: string, body?: object) => { try { await api(`${base}/${path}`, { method: 'POST', body }); toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); } };
  const columns: Column<Line>[] = [
    { id: 'm', header: 'Mốc', cell: (l) => <span className="min-w-0 truncate"><b className="text-navy">{l.code}</b> {l.name}</span> },
    { id: 'status', header: 'Trạng thái: hiện hành → mới', value: (l) => (l.unchanged ? `${MS_STATUS[l.current.status]} (không đổi)` : `${MS_STATUS[l.current.status]} → ${MS_STATUS[l.status ?? l.current.status]}`) },
    { id: 'forecast', header: 'Dự báo', value: (l) => (l.unchanged || !l.forecastOn ? d(l.current.forecastOn) : `${d(l.current.forecastOn)} → ${d(l.forecastOn)}`) },
    { id: 'actual', header: 'Thực tế', value: (l) => (l.unchanged || !l.actualOn ? d(l.current.actualOn) : `${d(l.current.actualOn)} → ${d(l.actualOn)}`) },
    { id: 'color', header: 'Màu hiện hành', kind: 'status', cell: (l) => <Badge tone={COLOR[l.color].tone}>{COLOR[l.color].label}</Badge> },
    { id: 'reason', header: 'Lý do, nhóm nguyên nhân', value: (l) => [l.reason, CAUSES.find((c) => c.value === l.cause)?.label].filter(Boolean).join(' · ') || null },
    { id: 'issues', header: 'Vướng mắc', optional: true, value: (l) => l.issues || null },
    { id: 'rel', header: 'Nguồn, độ tin cậy', value: (l) => RELIABILITY[l.reliability]?.label ?? l.reliability },
    { id: 'warn', header: 'Cảnh báo', cell: (l) => (l.problems.length ? <Badge tone="danger">{l.problems[0]}</Badge> : l.proofPending ? <Badge tone="warning">Văn bản chờ kiểm tra</Badge> : '—') },
    { id: 'act', header: '', kind: 'actions', cell: (l) => (u.canEdit ? (
      <div className="flex gap-1">
        <RowAction label="Sửa dòng" icon={<Pencil />} onClick={() => setLine(l)} />
        <RowAction label="Bỏ dòng" icon={<Trash2 />} onClick={async () => (await confirm(`Bỏ ${l.code} khỏi lần cập nhật?`, { danger: true })) && save(u.lines.filter((x) => x.id !== l.id).map(toDraft), 'Đã bỏ dòng').catch(() => undefined)} />
      </div>
    ) : null) },
  ];
  const inside = new Set(u.lines.map((l) => l.milestoneId));
  return (
    <>
      <PageHeader title={`Lần cập nhật ${u.code}`} description={[UPDATE_KIND[u.kind], u.week ? isoWeekLabel(u.week) : null, `Ngày số liệu ${vnDate(u.dataOn)}`, u.by ? `Người nhập ${u.by}` : null].filter(Boolean).join(' · ')} actions={
        <div className="flex flex-wrap gap-2">
          <Link href={`/tien-do/cap-nhat?project=${project.code}`} className="inline-flex h-8 items-center gap-1 text-sm text-primary hover:underline"><ChevronLeft className="size-4" />Cập nhật tiến độ</Link>
          {u.canEdit && <Button size="sm" onClick={() => setAdding(true)}><Plus />Thêm mốc vào lần cập nhật</Button>}
          {u.canEdit && <Button size="sm" variant="primary" onClick={() => act('submit', 'Đã gửi kiểm tra')}><Send />Gửi kiểm tra</Button>}
          {u.canEdit && <Button size="sm" variant="ghost" onClick={async () => (await confirm('Hủy lần cập nhật này?', { danger: true })) && act('cancel', 'Đã hủy')}><X />Hủy</Button>}
          {u.canDecide && <Button size="sm" onClick={async () => { const n = await prompt('Lý do trả lại'); if (n) await act('return', 'Đã trả lại', { note: n }); }}><Undo2 />Trả lại</Button>}
          {u.canDecide && <Button size="sm" variant="primary" onClick={() => act('approve', 'Đã kiểm tra đạt và áp dụng', {})}><Check />Kiểm tra đạt và áp dụng</Button>}
        </div>
      } />
      <Steps u={u} />
      {/* short list: the milestones of one batch */}
      <DataTable columns={columns} rows={u.lines} rowKey={(l) => l.id} onRowClick={u.canEdit ? setLine : undefined} emptyText="Chưa có dòng mốc nào"
        emptyAction={u.canEdit && <Button variant="primary" onClick={() => setAdding(true)}><Plus />Thêm mốc vào lần cập nhật</Button>} />
      <Sheet open={!!line} onOpenChange={(v) => !v && setLine(null)}>{line && <LineForm line={line} kind={u.kind} dataOn={u.dataOn} project={project.code!} onSave={(x) => save(u.lines.map((l) => (l.id === line.id ? x : toDraft(l))), 'Đã lưu nháp dòng')} onDone={() => setLine(null)} />}</Sheet>
      <AddDialog open={adding} options={(all?.milestones ?? []).filter((m) => m.applicable && !inside.has(m.id)).map((m) => ({ value: m.id, label: `${m.code} · ${m.name}` }))} onClose={() => setAdding(false)}
        onAdd={async (ids) => { await save([...u.lines.map(toDraft), ...ids.map((milestoneId) => ({ milestoneId, unchanged: true, status: null, forecastOn: null, actualStartOn: null, actualOn: null, reason: '', cause: null, noForecastReason: '', reliability: 'NHAP_TRUC_TIEP', proofId: null, proofLabel: null, issues: '' }))], 'Đã thêm mốc').then(() => setAdding(false), () => undefined); }} />
    </>
  );
}

const STEPS = [{ key: 'DRAFT', label: 'Nháp' }, { key: 'PENDING', label: 'Chờ kiểm tra' }, { key: 'APPROVED', label: 'Đã duyệt' }];

/** Where the batch is in Nháp → Chờ kiểm tra → Đã duyệt, and what the person looking at it does next. */
function Steps({ u }: { u: Update }) {
  const at = u.status === 'RETURNED' ? 0 : STEPS.findIndex((s) => s.key === u.status);
  const next = u.status === 'CANCELLED' ? 'Lần cập nhật đã hủy.'
    : u.status === 'APPROVED' ? `Đã áp dụng vào mốc${u.appliedAt ? ` ngày ${vnDate(u.appliedAt.slice(0, 10))}` : ''}${u.decidedBy ? ` · ${u.decidedBy} kiểm tra` : ''}.`
    : u.status === 'PENDING' ? (u.canDecide ? 'Xem từng dòng, rồi bấm «Kiểm tra đạt và áp dụng» hoặc «Trả lại» kèm lý do.' : 'Đang chờ Giám đốc dự án kiểm tra; người lập không tự kiểm tra lần của mình.')
    : u.canEdit ? 'Bấm vào từng dòng để ghi trạng thái, ngày dự báo hoặc thực tế mới (hoặc «Không đổi»), rồi bấm «Gửi kiểm tra».'
    : `Chỉ người lập${u.by ? ` (${u.by})` : ''} nhập và gửi được lần này.`;
  return (
    <div className="mb-4 rounded-lg border border-border bg-card p-4 shadow-card">
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        {STEPS.map((s, i) => (
          <li key={s.key} className="flex items-center gap-2">
            {i > 0 && <span className="h-px w-6 bg-border-strong" />}
            <span className={i === at && u.status !== 'CANCELLED' ? 'rounded-full bg-primary-soft px-3 py-1 font-semibold text-primary' : i < at ? 'rounded-full px-3 py-1 text-success' : 'rounded-full px-3 py-1 text-muted'}>{i + 1}. {s.label}</span>
          </li>
        ))}
        <li className="ml-auto"><Badge tone={UPDATE_STATUS[u.status]!.tone}>{UPDATE_STATUS[u.status]!.label}</Badge></li>
      </ol>
      <p className="mt-2 text-sm text-text-2">{next}</p>
      {(u.decisionNote || u.note) && <p className="mt-1 text-sm text-muted">{u.decisionNote && `Ý kiến: ${u.decisionNote}`}{u.decisionNote && u.note && ' · '}{u.note}</p>}
    </div>
  );
}

function AddDialog({ open, options, onClose, onAdd }: { open: boolean; options: Option[]; onClose: () => void; onAdd: (ids: string[]) => void }) {
  const [ids, setIds] = useState<string[]>([]);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      {open && <DialogContent title="Thêm mốc vào lần cập nhật" footer={<Button variant="primary" disabled={!ids.length} onClick={() => onAdd(ids)}>Thêm</Button>}><MultiSelect value={ids} options={options} onChange={setIds} placeholder="Chọn mốc…" /></DialogContent>}
    </Dialog>
  );
}

function LineForm({ line, kind, dataOn, project, onSave, onDone }: { line: Line; kind: string; dataOn: string; project: string; onSave: (l: Draft) => Promise<void>; onDone: () => void }) {
  const [f, setF] = useState<Draft>(toDraft(line));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((x) => ({ ...x, [k]: v, unchanged: k === 'unchanged' ? (v as boolean) : false }));
  const to = f.status ?? line.current.status;
  const statuses = (Object.keys(MS_STATUS) as MsStatus[]).filter((s) => s !== 'NOT_APPLICABLE' && (line.current.status !== 'DONE' || s === 'DONE' || (kind === 'ADHOC' && s === 'IN_PROGRESS')));
  const loadDocs = async (q: string) => (await api<{ items: { id: string; number: string; code: string; summary: string }[] }>(`/api/projects/${project}/register?size=20&q=${encodeURIComponent(q)}`)).items.map((x) => ({ value: x.id, label: `${x.number || x.code} · ${x.summary}` }));
  return (
    <RecordSheet title={`${line.code} · ${line.name}`} description={`Hiện hành: ${MS_STATUS[line.current.status]} · dự báo ${d(line.current.forecastOn)} · thực tế ${d(line.current.actualOn)}`} onSave={() => onSave(f)} saveLabel="Lưu nháp" onDone={onDone}>
      <Checkbox checked={f.unchanged} onChange={(v) => set('unchanged', v)}>Không đổi (xác nhận)</Checkbox>
      {!f.unchanged && <>
        <Field label="Trạng thái mới" htmlFor="l-st"><Select id="l-st" value={to} options={statuses.map((s) => ({ value: s, label: MS_STATUS[s] }))} onChange={(v) => set('status', v as MsStatus)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          {to !== 'DONE' && <Field label="Ngày dự báo mới" htmlFor="l-fc"><DatePicker id="l-fc" value={f.forecastOn ?? ''} onChange={(v) => set('forecastOn', v || null)} clearable /></Field>}
          {line.current.status === 'NOT_STARTED' && <Field label="Ngày bắt đầu thực tế" htmlFor="l-as"><DatePicker id="l-as" value={f.actualStartOn ?? ''} onChange={(v) => set('actualStartOn', v || null)} clearable /></Field>}
          {to === 'DONE' && <Field label="Ngày thực tế" htmlFor="l-ac"><DatePicker id="l-ac" value={f.actualOn ?? ''} onChange={(v) => set('actualOn', v || null)} clearable /></Field>}
        </div>
        {to === 'DONE' && <Field label="Văn bản chứng minh" htmlFor="l-proof"><SearchSelect id="l-proof" value={f.proofId} label={f.proofLabel ?? line.current.proof?.label ?? null} load={loadDocs} onChange={(v, o) => setF((x) => ({ ...x, proofId: v, proofLabel: o?.label ?? null, unchanged: false }))} placeholder="Tìm trong sổ văn bản" clearable /></Field>}
        {kind === 'INITIAL' && to !== 'DONE' && !f.forecastOn && <Field label="Lý do chưa có ngày dự báo" htmlFor="l-nofc"><Input id="l-nofc" value={f.noForecastReason} onChange={(e) => set('noForecastReason', e.target.value)} /></Field>}
        <Field label="Lý do (đổi dự báo, mở lại, lệch ngày văn bản)" htmlFor="l-reason"><Textarea id="l-reason" rows={2} value={f.reason} onChange={(e) => set('reason', e.target.value)} /></Field>
        <Field label="Nhóm nguyên nhân" htmlFor="l-cause"><Select id="l-cause" value={f.cause ?? undefined} options={CAUSES} onChange={(v) => set('cause', v)} /></Field>
        <Field label="Vướng mắc (đưa vào báo cáo tuần)" htmlFor="l-issues"><Textarea id="l-issues" rows={2} value={f.issues} onChange={(e) => set('issues', e.target.value)} /></Field>
        <Field label="Nguồn, độ tin cậy" htmlFor="l-rel"><Select id="l-rel" value={f.reliability} options={Object.entries(RELIABILITY).map(([value, r]) => ({ value, label: r.label }))} onChange={(v) => set('reliability', v)} /></Field>
      </>}
      {line.problems.length > 0 && <ul className="list-disc pl-5 text-sm text-danger">{line.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <p className="text-xs text-muted">Ngày số liệu {vnDate(dataOn)}</p>
    </RecordSheet>
  );
}
