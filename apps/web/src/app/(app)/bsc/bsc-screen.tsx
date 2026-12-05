'use client';

import { api, Badge, BarsChart, Button, Card, CardContent, CardHeader, Dialog, DialogContent, Field, PageHeader, Select, Skeleton, StatCard, Textarea, toast, TrendChart, useData } from '@home/ui';
import { AiButton } from '@/components/ai-button';
import { Bot, CalendarPlus, Flag, Gauge, Lock, RefreshCw, Save } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { KpiTable, ReadingSheet } from '@/components/kpi-table';
import { confirmThen, num, PERSPECTIVE, PERSPECTIVES, STATUS, useCycle, type CycleView, type Kpi, type Metric, type Objective, type Perspective } from '@/lib/ops';
import { fiscalQuarterOf, fiscalYearOf, quarterMonths } from '@/lib/workplan';

/** BC-Q-01 part 1 / QC-06 Điều 1: the Khối BSC in four perspectives, target against actual, with each department's score. */
export function BscScreen({ canRun, canRate }: { canRun: boolean; canRate: boolean }) {
  const { cycles, code, picker, reloadCycles, pick } = useCycle();
  const view = useData<CycleView>(code ? `/api/ops/cycles/${code}` : null);
  const meta = useData<{ metrics: Record<string, Metric>; departments: { code: string; name: string }[] }>('/api/ops/kpis');
  const [editing, setEditing] = useState<Kpi | null>(null);
  const [opening, setOpening] = useState(false);
  const v = view.data;
  const live = v && (v.cycle.status === 'OPEN' || v.cycle.status === 'SCORING');
  const block = v?.kpis.filter((k) => k.level === 'BLOCK') ?? [];
  const deptName = new Map(meta.data?.departments.map((d) => [d.code, d.name]));
  const hist = v?.history ?? [];
  const prev = hist.length > 1 ? hist[hist.length - 2]! : null;
  const vsQuarter = (now: number | null, before: number | null | undefined) => (now !== null && before !== null && before !== undefined ? { now, before, vs: 'so với quý trước', points: true } : undefined);
  const depts = v ? Object.entries(v.scores.departments).filter(([d]) => v.kpis.some((k) => k.level === 'DEPARTMENT' && k.departmentCode === d)) : [];
  const deptRows = depts.map(([d, s]) => ({ name: deptName.get(d) ?? d, now: s ?? 0, before: prev?.departments[d] ?? null }));
  const blockTrend = hist.flatMap((h) => (h.block === null ? [] : [h.block]));
  const unread = block.filter((k) => !v?.readings.some((r) => r.kpiId === k.id && r.actual !== null)).length;
  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {picker}
      <Button size="sm" asChild><Link href="/muc-tieu-nam"><Flag />Mục tiêu năm</Link></Button>
      {canRun && <Button size="sm" onClick={() => setOpening(true)}><CalendarPlus />Mở quý</Button>}
      {canRun && live && <Button size="sm" onClick={() => api(`/api/ops/cycles/${code}/refresh`, { method: 'POST' }).then(() => { toast.success('Đã lấy lại số tự động'); view.reload(); }, (e: Error) => toast.error(e.message))}><RefreshCw />Cập nhật số tự động</Button>}
      {canRun && v?.cycle.status === 'OPEN' && (
        <Button size="sm" variant="primary" onClick={() => confirmThen(`Chốt số KPI quý ${v.cycle.quarter}/${v.cycle.year}? Cấp trên sẽ được nhắc chấm KPI định tính và đề xuất xếp loại.`, () => api(`/api/ops/cycles/${code}/close`, { method: 'POST' }), 'Đã chốt quý', () => { view.reload(); void reloadCycles(); })}><Lock />Chốt quý</Button>
      )}
    </div>
  );
  return (
    <>
      <PageHeader title="BSC Khối" actions={actions} />
      {cycles && !code ? <p className="text-muted">Chưa mở quý đánh giá nào.{canRun ? ' Bấm «Mở quý» để bắt đầu.' : ''}</p> : !v ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-base">
            <span className="text-muted">Quý {v.cycle.quarter}/{v.cycle.year}</span>
            <Badge tone={STATUS[v.cycle.status].tone}>{STATUS[v.cycle.status].label}</Badge>
            {v.cycle.status === 'OPEN' && unread > 0 && <span className="text-warning">Còn {unread}/{block.length} chỉ tiêu Khối chưa có số</span>}
          </div>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 min-[1600px]:grid-cols-6">
            <StatCard label="Điểm BSC Khối" value={v.scores.block === null ? '—' : `${num(v.scores.block, 1)} %`} change={vsQuarter(v.scores.block, prev?.block)} trend={blockTrend} icon={Gauge} tone={tone(v.scores.block)} />
            {depts.map(([d, s]) => (
              <StatCard key={d} label={deptName.get(d) ?? d} value={s === null ? '—' : `${num(s, 1)} %`} change={vsQuarter(s, prev?.departments[d])} tone={tone(s)} />
            ))}
          </div>
          {(deptRows.length > 0 || blockTrend.length > 1) && (
            <div className="mb-5 grid gap-5 xl:grid-cols-2">
              {deptRows.length > 0 && (
                <Card>
                  <CardHeader title="Điểm các phòng" description={depts.every(([, s]) => s === null) ? `Quý ${v.cycle.quarter}/${v.cycle.year} chưa có số` : prev ? `Quý ${v.cycle.quarter}/${v.cycle.year} so với quý ${prev.quarter}/${prev.year}` : undefined} />
                  <CardContent>
                    <BarsChart data={deptRows} x="name" horizontal series={prev ? [{ key: 'before', label: `Quý ${prev.quarter}/${prev.year}` }, { key: 'now', label: `Quý ${v.cycle.quarter}/${v.cycle.year}` }] : [{ key: 'now', label: 'Điểm' }]} format={(n) => `${num(n, 1)} %`} axisFormat={(n) => `${n}%`} reference={{ value: 100, label: 'Đạt 100%', tone: 'neutral' }} height={Math.max(180, deptRows.length * (prev ? 52 : 36))} />
                  </CardContent>
                </Card>
              )}
              {blockTrend.length > 1 && (
                <Card>
                  <CardHeader title="Điểm BSC Khối qua các quý" />
                  <CardContent>
                    <TrendChart data={hist.map((h) => ({ q: `Q${h.quarter}/${String(h.year).slice(2)}`, block: h.block }))} x="q" series={[{ key: 'block', label: 'Điểm BSC Khối' }]} format={(n) => `${num(n, 1)} %`} axisFormat={(n) => `${n}%`} reference={{ value: 100, label: 'Đạt 100%', tone: 'neutral' }} height={220} />
                  </CardContent>
                </Card>
              )}
            </div>
          )}
          <div className="grid gap-5 2xl:grid-cols-2">
            {PERSPECTIVES.map((p) => (
              <Card key={p}>
                <CardHeader title={PERSPECTIVE[p]} />
                <CardContent>
                  {block.some((k) => k.perspective === p) || !v.objectives.length
                    ? <KpiTable kpis={block.filter((k) => k.perspective === p)} readings={v.readings} metrics={meta.data?.metrics} editable={(k) => canRun && !!live && !k.metric} onEdit={setEditing} cycle={v.cycle.code} onSaved={view.reload} empty="Chưa có chỉ tiêu" />
                    : <ObjectiveList objectives={v.objectives} perspective={p} deptName={deptName} />}
                </CardContent>
              </Card>
            ))}
          </div>
          <QuarterSummary key={v.cycle.code} view={v} canEdit={canRate} onSaved={view.reload} />
          <ReadingSheet cycle={v.cycle.code} kpi={editing} reading={v.readings.find((r) => r.kpiId === editing?.id)} onClose={() => setEditing(null)} onSaved={view.reload} />
        </>
      )}
      <Dialog open={opening} onOpenChange={setOpening}>
        {opening && <OpenCycle onDone={(c) => { setOpening(false); void reloadCycles().then(() => pick(c)); }} />}
      </Dialog>
    </>
  );
}

/** BC-Q-01 parts 2 and 4: ADM-01 writes them, starting from an AI draft of the quarter's readings and notes. */
function QuarterSummary({ view, canEdit, onSaved }: { view: CycleView; canEdit: boolean; onSaved: () => void }) {
  const [causes, setCauses] = useState(view.cycle.causes);
  const [lessons, setLessons] = useState(view.cycle.lessons);
  const code = view.cycle.code;
  if (!canEdit && !view.cycle.causes && !view.cycle.lessons) return null;
  const draft = () => api<{ causes: string; lessons: string }>(`/api/ops/cycles/${code}/summary/ai`, { method: 'POST' }).then((a) => { setCauses(a.causes); setLessons(a.lessons); toast.success('AI đã soạn nháp tóm tắt quý'); }, (e: Error) => toast.error(e.message));
  const save = () => api(`/api/ops/cycles/${code}/summary`, { method: 'PUT', body: { causes, lessons } }).then(() => { toast.success('Đã lưu tóm tắt quý'); onSaved(); }, (e: Error) => toast.error(e.message));
  const changed = causes !== view.cycle.causes || lessons !== view.cycle.lessons;
  return (
    <Card className="mt-5">
      <CardHeader
        title="Tóm tắt quý"
        actions={canEdit && (
          <div className="flex gap-2">
            <AiButton ready={view.aiReady} size="sm" onClick={draft}><Bot />AI tóm tắt quý</AiButton>
            <Button size="sm" variant="primary" disabled={!changed} onClick={save}><Save />Lưu</Button>
          </div>
        )}
      />
      <CardContent>
        {canEdit ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Field label="Nguyên nhân chênh lệch lớn nhất" htmlFor="causes"><Textarea id="causes" rows={8} value={causes} onChange={(e) => setCauses(e.target.value)} /></Field>
            <Field label="Bài học và điều chỉnh quý tới" htmlFor="lessons"><Textarea id="lessons" rows={8} value={lessons} onChange={(e) => setLessons(e.target.value)} /></Field>
          </div>
        ) : (
          <div className="grid gap-4 text-sm lg:grid-cols-2">
            <section><h3 className="mb-1 font-semibold text-navy">Nguyên nhân chênh lệch lớn nhất</h3><p className="whitespace-pre-line">{view.cycle.causes || '—'}</p></section>
            <section><h3 className="mb-1 font-semibold text-navy">Bài học và điều chỉnh quý tới</h3><p className="whitespace-pre-line">{view.cycle.lessons || '—'}</p></section>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** L17: a Khối without a KPI set reads each front as its company objectives and the departments' key results under them. */
function ObjectiveList({ objectives, perspective, deptName }: { objectives: Objective[]; perspective: Perspective; deptName: Map<string, string> }) {
  const company = objectives.filter((o) => !o.departmentCode && o.perspective === perspective);
  if (!company.length) return <p className="text-sm text-faint">Chưa có mục tiêu</p>;
  return (
    <ul className="flex flex-col gap-3">
      {company.map((o) => {
        const krs = objectives.filter((k) => k.parentId === o.id);
        return (
          <li key={o.id} className="text-sm">
            <p className="font-medium text-foreground">{o.title}</p>
            {krs.length ? (
              <ul className="mt-1 flex flex-col gap-0.5 border-l border-border pl-3 text-muted">
                {krs.map((k) => <li key={k.id}><span className="text-foreground">{deptName.get(k.departmentCode!) ?? k.departmentCode}</span> · {k.title}</li>)}
              </ul>
            ) : <p className="mt-0.5 text-xs text-faint">Chưa phòng nào nhận</p>}
          </li>
        );
      })}
    </ul>
  );
}

const tone = (s: number | null) => (s === null ? 'neutral' : s >= 100 ? 'success' : s >= 80 ? 'warning' : 'danger');

function OpenCycle({ onDone }: { onDone: (code: string) => void }) {
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const fy = fiscalYearOf(today);
  const [year, setYear] = useState(String(fy));
  const [quarter, setQuarter] = useState(String(fiscalQuarterOf(today)));
  const years = [fy - 1, fy, fy + 1].map((y) => ({ value: String(y), label: `${y}–${y + 1}` }));
  return (
    <DialogContent title="Mở quý đánh giá" size="sm" footer={<Button variant="primary" onClick={() => api('/api/ops/cycles', { method: 'POST', body: { year: Number(year), quarter: Number(quarter) } }).then(() => { toast.success('Đã mở quý'); onDone(`${year}-Q${quarter}`); }, (e: Error) => toast.error(e.message))}>Mở quý</Button>}>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Năm" htmlFor="year"><Select id="year" value={year} options={years} onChange={setYear} /></Field>
        <Field label="Quý" htmlFor="quarter"><Select id="quarter" value={quarter} options={[1, 2, 3, 4].map((q) => ({ value: String(q), label: `Quý ${q} · ${quarterMonths(q)}` }))} onChange={setQuarter} /></Field>
      </div>
    </DialogContent>
  );
}
