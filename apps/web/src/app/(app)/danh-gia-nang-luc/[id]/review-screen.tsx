'use client';

import { api, Badge, Button, confirm, DataTable, Field, Input, PageHeader, Select, Skeleton, Textarea, toast, useData, type Column, type Tone } from '@home/ui';
import { ArrowLeft, Save, Send, Undo2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { LEVEL_OPTIONS, REVIEW_STATE, type Group, type ReviewState } from '@/lib/competency';
import { vnDate } from '@/lib/schedule';

interface Row { competencyId: string; code: string; name: string; group: Group; groupLabel: string; definition: string; levels: Record<string, string>; required: number; self: number | null; evidence: string; manager: number | null; final: number | null }
interface Review {
  id: string; year: number; name: string; seat: string; state: ReviewState; roundState: string; selfDue: string; managerDue: string; managerName: string; managerNote: string;
  score: number | null; verdict: { label: string; tone: Tone } | null; can: { self: boolean; manager: boolean; calibrate: boolean; reopen: boolean }; rows: Row[];
}
type Mode = 'self' | 'manager' | 'final' | null;

/** One review: the person rates themself with evidence, the head rates, HR calibrates (Phụ lục A §7.2, §7.5). */
export function ReviewScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data, reload } = useData<Review>(`/api/competency/reviews/${id}`);
  if (!data) return <><PageHeader title="Phiếu đánh giá năng lực" /><Skeleton className="h-96" /></>;
  return <Form key={`${data.state}-${data.score}`} r={data} reload={reload} back={() => router.back()} />;
}

function Form({ r, reload, back }: { r: Review; reload: () => void; back: () => void }) {
  const mode: Mode = r.can.self ? 'self' : r.can.manager ? 'manager' : r.can.calibrate ? 'final' : null;
  const [levels, setLevels] = useState<Record<string, number | null>>(() => Object.fromEntries(r.rows.map((x) => [x.competencyId, mode ? x[mode] : null])));
  const [evidence, setEvidence] = useState<Record<string, string>>(() => Object.fromEntries(r.rows.map((x) => [x.competencyId, x.evidence])));
  const [note, setNote] = useState(r.managerNote);
  const [busy, setBusy] = useState(false);
  const complete = r.rows.every((x) => levels[x.competencyId]);
  const save = async (submit: boolean) => {
    if (submit && !(await confirm(mode === 'self' ? 'Gửi phiếu cho trưởng bộ phận? Sau khi gửi không sửa được.' : 'Gửi kết quả đánh giá? Phiếu chuyển sang hiệu chuẩn.'))) return;
    setBusy(true);
    try {
      const rows = r.rows.map((x) => ({ competencyId: x.competencyId, level: levels[x.competencyId] ?? null, ...(mode === 'self' && { evidence: evidence[x.competencyId] }) }));
      const path = mode === 'final' ? 'calibrate' : mode;
      await api(`/api/competency/reviews/${r.id}/${path}`, { method: 'PUT', body: { rows, submit, ...(mode === 'manager' && { note }) } });
      toast.success(submit ? 'Đã gửi' : 'Đã lưu');
      reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  const reopen = async () => {
    if (!(await confirm('Trả phiếu về bước trước?'))) return;
    try { await api(`/api/competency/reviews/${r.id}/reopen`, { method: 'POST' }); toast.success('Đã trả phiếu'); reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const pick = (x: Row) => <Select className="w-40" value={levels[x.competencyId] ? String(levels[x.competencyId]) : undefined} placeholder="Chấm mức" options={LEVEL_OPTIONS} onChange={(v) => setLevels((l) => ({ ...l, [x.competencyId]: Number(v) }))} />;
  const shown = (v: number | null, x: Row) => (v === null ? '' : <span className={v < x.required ? 'font-semibold text-danger' : undefined}>{v}</span>);
  const cols: Column<Row>[] = [
    { id: 'name', header: 'Năng lực', value: (x) => `${x.name}: ${x.definition}`, cell: (x) => <div><div className="font-medium text-navy">{x.code ? `${x.code} ` : ''}{x.name}</div><div className="text-xs text-muted">{x.definition}</div></div> },
    { id: 'req', header: 'Yêu cầu', kind: 'number', value: (x) => String(x.required) },
    { id: 'self', header: 'Tự đánh giá', cell: (x) => (mode === 'self' ? pick(x) : shown(x.self, x)) },
    { id: 'ev', header: 'Bằng chứng', cell: (x) => (mode === 'self' ? <Input value={evidence[x.competencyId]} onChange={(e) => setEvidence((v) => ({ ...v, [x.competencyId]: e.target.value }))} /> : <span className="text-xs">{x.evidence}</span>) },
    ...(r.state !== 'SELF' || mode === 'manager' ? [{ id: 'mgr', header: 'Trưởng bộ phận', cell: (x: Row) => (mode === 'manager' ? pick(x) : shown(x.manager, x)) }] : []),
    ...(r.state === 'DONE' ? [{ id: 'final', header: 'Chốt', cell: (x: Row) => (mode === 'final' ? pick(x) : shown(x.final, x)) }] : []),
  ];
  return (
    <>
      <PageHeader
        title={`Năng lực năm ${r.year} · ${r.name}`}
        description={r.seat}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {r.verdict && <Badge tone={r.verdict.tone}>{r.score}% · {r.verdict.label}</Badge>}
            <Badge tone={REVIEW_STATE[r.state].tone}>{REVIEW_STATE[r.state].label}</Badge>
            {r.can.reopen && <Button size="sm" onClick={reopen}><Undo2 />Trả về</Button>}
            <Button size="sm" onClick={back}><ArrowLeft />Quay lại</Button>
          </div>
        }
      />
      {mode === 'self' && <p className="mb-3 text-sm text-muted">Hạn {vnDate(r.selfDue)}</p>}
      {mode === 'manager' && <p className="mb-3 text-sm text-muted">Hạn {vnDate(r.managerDue)}</p>}
      {/* short list: the competencies of one seat, about a dozen. */}
      <DataTable columns={cols} rows={r.rows} rowKey={(x) => x.competencyId} />
      {(mode === 'manager' || r.managerNote) && (
        <div className="mt-4 max-w-3xl"><Field label={`Nhận xét của trưởng bộ phận${r.managerName ? ` (${r.managerName})` : ''}`} htmlFor="note"><Textarea id="note" rows={3} disabled={mode !== 'manager'} value={note} onChange={(e) => setNote(e.target.value)} /></Field></div>
      )}
      {mode && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => save(false)}><Save />{mode === 'final' ? 'Lưu hiệu chuẩn' : 'Lưu nháp'}</Button>
          {mode !== 'final' && <Button variant="primary" disabled={busy || !complete} onClick={() => save(true)}><Send />Gửi</Button>}
        </div>
      )}
    </>
  );
}
