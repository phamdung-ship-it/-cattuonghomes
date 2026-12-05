'use client';

import { api, Badge, Button, DataTable, Field, QuantityInput, RowAction, Sheet, SheetContent, StatCard, Textarea, toast, type Column } from '@home/ui';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { Attachments } from './attachments';
import { FileLink } from './file-link';
import { GRADE, gradeOf, num, PERSPECTIVE, ScoreBadge, target, type CycleView, type Kpi, type Metric, type Reading } from '@/lib/ops';

/** A set of KPIs with the quarter's readings; rows the viewer may score open the reading form. */
export function KpiTable({ kpis, readings, metrics, editable, onEdit, perspective, empty, targetsOnly, cycle, onSaved }: {
  kpis: Kpi[]; readings: Reading[]; metrics?: Record<string, Metric>; editable?: (k: Kpi) => boolean; onEdit?: (k: Kpi) => void; perspective?: boolean; empty?: string;
  /** With a cycle, figures are typed straight into the row; the pencil still opens evidence and files. */
  cycle?: string; onSaved?: () => void;
  /** Before a quarter is open there is nothing measured yet: show what is aimed at only. */
  targetsOnly?: boolean;
}) {
  const of = new Map(readings.map((r) => [r.kpiId, r]));
  const all: Column<Kpi>[] = [
    {
      id: 'name', header: 'Chỉ tiêu', cell: (k) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-navy">{k.name}</span>
          {k.metric ? <Badge tone="info" title={metrics?.[k.metric]?.label}>Tự động</Badge> : k.qualitative ? <Badge tone="violet">Định tính</Badge> : null}
        </span>
      ),
    },
    ...(perspective ? [{ id: 'p', header: 'Khía cạnh', value: (k: Kpi) => PERSPECTIVE[k.perspective] } satisfies Column<Kpi>] : []),
    { id: 'target', header: 'Mục tiêu', kind: 'number', value: (k) => target(k) },
    { id: 'weight', header: 'Trọng số', kind: 'number', value: (k) => `${num(k.weight)} %` },
    {
      id: 'actual', header: 'Thực tế', kind: 'number',
      value: (k) => { const a = num(of.get(k.id)?.actual); return a === null ? null : `${a} ${k.unit}`; },
      ...(cycle ? { cell: (k: Kpi) => (editable?.(k) ? <InlineActual cycle={cycle} kpi={k} reading={of.get(k.id)} onChange={onSaved} /> : (() => { const a = num(of.get(k.id)?.actual); return a === null ? null : `${a} ${k.unit}`; })()) } : {}),
    },
    { id: 'score', header: 'Điểm', kind: 'status', cell: (k) => <ScoreBadge score={of.get(k.id)?.score ?? null} /> },
    {
      id: 'evidence', header: 'Bằng chứng', cell: (k) => {
        const r = of.get(k.id);
        return (
          <span className="flex flex-col gap-0.5">
            {r?.evidence && <span className="line-clamp-2 text-muted" title={r.evidence}>{r.evidence}</span>}
            {r?.files.map((f) => <FileLink key={f.id} id={f.id} name={f.name} className="text-sm" />)}
          </span>
        );
      },
    },
    { id: 'act', header: '', kind: 'actions', cell: (k) => (onEdit && editable?.(k) ? <span className="flex justify-end" onClick={(e) => e.stopPropagation()}><RowAction label="Nhập số KPI" icon={<Pencil />} onClick={() => onEdit(k)} /></span> : null) },
  ];
  const columns = targetsOnly ? all.filter((c) => !['actual', 'score', 'evidence'].includes(c.id)) : all;
  // short list: one KPI set, a few dozen indicators at most.
  return (
    <DataTable
      columns={columns}
      rows={kpis}
      rowKey={(k) => k.id}
      onRowClick={onEdit ? (k) => (editable?.(k) ? onEdit(k) : undefined) : undefined}
      emptyText={empty ?? 'Chưa có KPI'}
    />
  );
}

/** Saves on leaving the field and keeps the evidence already written, so a quarter's figures go in one pass. */
function InlineActual({ cycle, kpi, reading, onChange }: { cycle: string; kpi: Kpi; reading?: Reading; onChange?: () => void }) {
  const before = reading?.actual ?? '';
  const [actual, setActual] = useState(before);
  const save = () => {
    if (actual === before) return;
    void api(`/api/ops/cycles/${cycle}/readings/${kpi.id}`, { method: 'PUT', body: { actual: actual || null, evidence: reading?.evidence ?? '' } })
      .then(() => { toast.success(`Đã lưu ${kpi.name}`); onChange?.(); }, (e: Error) => { toast.error(e.message); setActual(before); });
  };
  return (
    <span className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
      <QuantityInput aria-label={`Thực tế ${kpi.name}`} className="w-28" value={actual} onChange={setActual} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      <span className="text-muted">{kpi.unit}</span>
    </span>
  );
}

/** Typing a figure the system cannot read, with what proves it (QC-06 Điều 3). */
export function ReadingSheet({ cycle, kpi, reading, onClose, onSaved }: { cycle: string; kpi: Kpi | null; reading?: Reading; onClose: () => void; onSaved: () => void }) {
  return (
    <Sheet open={!!kpi} onOpenChange={(v) => !v && onClose()}>
      {kpi && (
        <SheetContent title={kpi.name} description={`Mục tiêu ${target(kpi)}`}>
          <ReadingForm key={kpi.id} cycle={cycle} kpi={kpi} reading={reading} onSaved={() => { onSaved(); onClose(); }} onFiles={onSaved} />
        </SheetContent>
      )}
    </Sheet>
  );
}

function ReadingForm({ cycle, kpi, reading, onSaved, onFiles }: { cycle: string; kpi: Kpi; reading?: Reading; onSaved: () => void; onFiles: () => void }) {
  const [actual, setActual] = useState(reading?.actual ?? '');
  const [evidence, setEvidence] = useState(reading?.evidence ?? '');
  const save = () => api(`/api/ops/cycles/${cycle}/readings/${kpi.id}`, { method: 'PUT', body: { actual: actual || null, evidence } }).then(() => { toast.success('Đã lưu số KPI'); onSaved(); }, (e: Error) => toast.error(e.message));
  return (
    <div className="flex flex-col gap-4">
      <Field label={kpi.qualitative ? `Điểm chấm (${kpi.unit})` : `Thực tế (${kpi.unit})`} htmlFor="actual"><QuantityInput id="actual" autoFocus value={actual} onChange={setActual} /></Field>
      <Field label="Bằng chứng" htmlFor="evidence"><Textarea id="evidence" rows={3} value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder="Số liệu lấy từ đâu, văn bản nào" /></Field>
      {reading && <Attachments ownerType="kpi-reading" ownerId={reading.id} canEdit onChange={onFiles} />}
      <div className="flex justify-end"><Button variant="primary" onClick={save}>Lưu</Button></div>
    </div>
  );
}

/** One seat's quarter: its own KPIs and its department's, with the scores Phụ lục B 5.1 mixes from them. */
export function SeatScorecard({ view, seat, metrics, editable, onEdit, onSaved }: { view: CycleView; seat: string; metrics?: Record<string, Metric>; editable: (k: Kpi) => boolean; onEdit: (k: Kpi) => void; onSaved?: () => void }) {
  const s = view.seats.find((x) => x.code === seat);
  const score = view.scores.seats.find((x) => x.code === seat);
  if (!s) return null;
  const own = view.kpis.filter((k) => k.level === 'POSITION' && k.positionCode === seat);
  const dept = view.kpis.filter((k) => k.level === 'DEPARTMENT' && k.departmentCode === s.department);
  const head = s.level === 'L2';
  const unread = [...own, ...dept].filter((k) => !view.readings.some((r) => r.kpiId === k.id && r.actual !== null)).length;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Điểm quý" value={score?.score === null || !score ? '—' : `${num(score.score, 1)} %`} hint={unread ? `Tạm tính, còn ${unread} chỉ tiêu chưa có số` : head ? '70 % phòng + 30 % cá nhân' : '80 % cá nhân + 20 % phòng'} />
        <StatCard label="KPI cá nhân" value={score?.own === null || !score ? '—' : `${num(score.own, 1)} %`} />
        <StatCard label="KPI phòng" value={score?.department === null || !score ? '—' : `${num(score.department, 1)} %`} />
        <StatCard label="Gợi ý xếp loại" value={!unread && gradeOf(score?.score ?? null) ? GRADE[gradeOf(score!.score)!].label : '—'} hint={unread ? 'Chờ đủ số' : undefined} />
      </div>
      <h3 className="text-base font-semibold text-navy">KPI cá nhân</h3>
      <KpiTable kpis={own} readings={view.readings} metrics={metrics} editable={editable} onEdit={onEdit} perspective cycle={view.cycle.code} onSaved={onSaved} />
      <h3 className="text-base font-semibold text-navy">KPI phòng</h3>
      <KpiTable kpis={dept} readings={view.readings} metrics={metrics} editable={editable} onEdit={onEdit} perspective empty="Phòng chưa có KPI" cycle={view.cycle.code} onSaved={onSaved} />
    </div>
  );
}
