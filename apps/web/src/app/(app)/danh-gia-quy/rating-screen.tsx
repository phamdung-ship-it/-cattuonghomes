'use client';

import { api, Badge, Button, buttonVariants, Card, CardContent, prompt, DataTable, downloadXlsx, Field, Input, PageHeader, Select, Sheet, SheetContent, Skeleton, StatCard, Textarea, toast, useData, type Column } from '@home/ui';
import { CalendarPlus, Download, Send } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ReadingSheet, SeatScorecard } from '@/components/kpi-table';
import { confirmThen, GRADE, GRADE_OPTIONS, GradeBadge, gradeOf, num, seatName, STATUS, useCycle, type CycleView, type Grade, type Kpi, type Metric, type Rating } from '@/lib/ops';

type Row = Rating & { title: string; holder: string | null; reportsTo: string | null };

/** QT-NS-03 steps 2–4 and BC-Q-01: superiors propose, ADM-01 calibrates within the 20 % cap, BOD-01 approves and answers complaints. */
export function RatingScreen({ canRate, canRun }: { canRate: boolean; canRun: boolean }) {
  const { cycles, code, picker, reloadCycles } = useCycle();
  const view = useData<CycleView>(code ? `/api/ops/cycles/${code}` : null);
  const meta = useData<{ metrics: Record<string, Metric> }>('/api/ops/kpis');
  const [open, setOpen] = useState<string | null>(null);
  const v = view.data;
  const seatOf = new Map(v?.seats.map((s) => [s.code, s]));
  // Before the quarter closes there are no ratings yet: the seats show with their running scores.
  const ratings: Rating[] = v?.ratings.length ? v.ratings : (v?.seats ?? []).filter((s) => s.rated).map((s) => {
    const score = v!.scores.seats.find((x) => x.code === s.code)?.score ?? null;
    return { id: s.code, positionCode: s.code, userId: s.holder?.id ?? null, score: score === null ? null : String(score), proposed: null, proposalNote: '', calibrated: null, final: null, p3Rate: null, complaint: null, complainedAt: null, answer: null };
  });
  const rows: Row[] = ratings.map((r) => ({ ...r, title: seatOf.get(r.positionCode)?.title ?? '', holder: seatOf.get(r.positionCode)?.holder?.fullName ?? null, reportsTo: seatOf.get(r.positionCode)?.reportsTo ?? null }))
    .sort((a, b) => (v?.seats.findIndex((s) => s.code === a.positionCode) ?? 0) - (v?.seats.findIndex((s) => s.code === b.positionCode) ?? 0));
  // A head works on the seats under them; the whole Khối is Hành chính's view.
  const mine = rows.filter((r) => (r.reportsTo && v!.mySeats.includes(r.reportsTo)) || v!.mySeats.includes(r.positionCode));
  const shown = canRate || !mine.length ? rows : mine;
  const status = v?.cycle.status;
  const calibrating = status === 'SCORING' || status === 'CALIBRATING';
  const pick = (r: Rating) => r.final ?? r.calibrated ?? r.proposed;
  const count = (g: Grade) => rows.filter((r) => pick(r) === g).length;
  const excellent = count('EXCELLENT');

  const grade = (r: Row, path: string, body: object, saved: string) => api(`/api/ops/cycles/${code}/ratings/${r.positionCode}/${path}`, { method: 'POST', body }).then(() => { toast.success(saved); view.reload(); }, (e: Error) => toast.error(e.message));

  // A badge alone reads as blank to the table, which would tuck the column away; the words keep it and feed the filter.
  const label = (g: Grade | null) => (g ? GRADE[g].label : null);
  const columns: Column<Row>[] = [
    { id: 'seat', header: 'Vị trí', cell: (r) => <span title={seatName(r.positionCode)} className="font-medium text-navy">{r.title}</span> },
    { id: 'holder', header: 'Người giữ', value: (r) => r.holder },
    { id: 'score', header: 'Điểm', kind: 'number', value: (r) => (r.score === null ? null : `${num(r.score, 1)} %`) },
    { id: 'hint', header: 'Gợi ý', kind: 'status', value: (r) => label(gradeOf(r.score === null ? null : Number(r.score))), cell: (r) => <GradeBadge grade={gradeOf(r.score === null ? null : Number(r.score))} /> },
    // The head picks each grade on the row; the sheet stays for the scorecard and a note.
    { id: 'proposed', header: 'Cấp trên đề xuất', kind: 'status', value: (r) => label(r.proposed), cell: (r) => (status === 'SCORING' && !!r.reportsTo && v!.mySeats.includes(r.reportsTo)
      ? <InlineGrade label={`Đề xuất xếp loại ${r.title}`} value={r.proposed} onChange={(g) => grade(r, 'propose', { grade: g, note: r.proposalNote }, 'Đã đề xuất xếp loại')} />
      : <GradeBadge grade={r.proposed} />) },
    { id: 'calibrated', header: 'Hiệu chuẩn', kind: 'status', value: (r) => label(r.calibrated), cell: (r) => (canRate && calibrating && r.proposed
      ? <InlineGrade label={`Hiệu chuẩn ${r.title}`} value={r.calibrated ?? r.proposed} onChange={(g) => grade(r, 'calibrate', { grade: g }, 'Đã hiệu chuẩn')} />
      : <GradeBadge grade={r.calibrated} />) },
    { id: 'final', header: 'Kết quả', kind: 'status', value: (r) => label(r.final), cell: (r) => <GradeBadge grade={r.final} /> },
    { id: 'p3', header: 'P3', kind: 'number', value: (r) => (r.p3Rate === null ? null : `${num(r.p3Rate, 1)} %`) },
    { id: 'complaint', header: 'Khiếu nại', kind: 'status', cell: (r) => (r.complaint ? <Badge tone={r.answer ? 'neutral' : 'danger'}>{r.answer ? 'Đã trả lời' : 'Chờ trả lời'}</Badge> : null) },
  ];

  const exportReport = () => downloadXlsx(`BC-Q-01-${code}`, ['Vị trí', 'Chức danh', 'Người giữ', 'Điểm', 'Cấp trên đề xuất', 'Hiệu chuẩn', 'Kết quả', 'P3 (%)', 'Khiếu nại'], rows.map((r) => [
    seatName(r.positionCode), r.title, r.holder ?? '', r.score ?? '', r.proposed ? GRADE[r.proposed].label : '', r.calibrated ? GRADE[r.calibrated].label : '', r.final ? GRADE[r.final].label : '', r.p3Rate ?? '', r.complaint ?? '',
  ]));

  return (
    <>
      <PageHeader
        title="Đánh giá quý"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            {picker}
            {v && rows.length > 0 && <Button size="sm" onClick={exportReport}><Download />Xuất Excel</Button>}
            {canRate && calibrating && (
              <Button size="sm" variant="primary" onClick={() => confirmThen(`Trình Giám đốc Khối duyệt xếp loại ${rows.length} vị trí quý ${v!.cycle.quarter}/${v!.cycle.year}?`, () => api(`/api/ops/cycles/${code}/submit`, { method: 'POST' }), 'Đã trình Giám đốc Khối', () => { view.reload(); void reloadCycles(); })}>
                <Send />Trình Giám đốc Khối duyệt
              </Button>
            )}
          </div>
        )}
      />
      {cycles && !code ? <NoCycle canRun={canRun} /> : !v ? <Skeleton className="h-96" /> : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-base">
            <span className="text-muted">Quý {v.cycle.quarter}/{v.cycle.year}</span>
            <Badge tone={STATUS[v.cycle.status].tone}>{STATUS[v.cycle.status].label}</Badge>
            {v.rejectedNote && <span className="text-danger">Giám đốc Khối trả lại: {v.rejectedNote}</span>}
          </div>
          {status !== 'OPEN' && (
            <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <StatCard label="Xuất sắc" value={`${excellent}/${v.excellentCap}`} hint="Tối đa 20 % vị trí" tone={excellent > v.excellentCap ? 'danger' : 'success'} />
              {(['GOOD', 'MEETS', 'IMPROVE', 'FAIL'] as Grade[]).map((g) => <StatCard key={g} label={GRADE[g].label} value={String(count(g))} tone={GRADE[g].tone} />)}
              <StatCard label="Chưa đề xuất" value={String(rows.filter((r) => !r.proposed).length)} tone="neutral" />
            </div>
          )}
          {/* read only: proposing, calibrating and answering each pick a grade beside the seat's scorecard, so none is a one-click row step */}
          <DataTable
            // no export: the screen has its own Excel button
            noExport
            columns={columns} rows={shown} paging="local" rowKey={(r) => r.positionCode} onRowClick={(r) => setOpen(r.positionCode)} emptyText="Chưa có vị trí được đánh giá" />
          <Sheet open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
            {open && <RatingSheet view={v} rating={ratings.find((r) => r.positionCode === open)!} seat={open} canRate={canRate} metrics={meta.data?.metrics} onChange={view.reload} />}
          </Sheet>
        </>
      )}
    </>
  );
}

function RatingSheet({ view, rating, seat, canRate, metrics, onChange }: { view: CycleView; rating: Rating; seat: string; canRate: boolean; metrics?: Record<string, Metric>; onChange: () => void }) {
  const s = view.seats.find((x) => x.code === seat)!;
  const status = view.cycle.status;
  const superior = !!s.reportsTo && view.mySeats.includes(s.reportsTo);
  const isBod = view.mySeats.includes('HOME-BOD-01');
  const [editing, setEditing] = useState<Kpi | null>(null);
  const live = status === 'OPEN' || status === 'SCORING';
  const editable = (k: Kpi) => live && !k.metric && k.level === 'POSITION' && superior;
  // Same window as «KPI của tôi»: five days after the grades are published.
  const canComplain = view.mySeats.includes(seat) && status === 'PUBLISHED' && !rating.complaint && !!view.cycle.publishedAt && Date.now() - Date.parse(view.cycle.publishedAt) <= 5 * 86_400_000;
  const waiting = status === 'SCORING' && !rating.proposed ? 'Chờ cấp trên đề xuất xếp loại' : rating.complaint && !rating.answer ? 'Chờ Giám đốc Khối trả lời khiếu nại' : null;
  const call = (path: string, body: object, saved: string) => api(`/api/ops/cycles/${view.cycle.code}/ratings/${seat}/${path}`, { method: 'POST', body }).then(() => { toast.success(saved); onChange(); }, (e: Error) => toast.error(e.message));
  return (
    <SheetContent title={s.title} description={s.holder?.fullName} size="xl">
      <div className="flex flex-col gap-5">
        {(waiting || canComplain) && (
          <div className="flex flex-wrap items-center gap-3">
            {waiting && <Badge tone="warning">{waiting}</Badge>}
            {canComplain && <Button size="sm" onClick={async () => { const text = await prompt('Nội dung khiếu nại xếp loại'); if (text) await call('complain', { text }, 'Đã gửi khiếu nại'); }}>Gửi khiếu nại</Button>}
          </div>
        )}
        {superior && status === 'SCORING' && (
          <Propose key={`p-${rating.proposed}`} initial={rating.proposed ?? gradeOf(rating.score === null ? null : Number(rating.score))} note={rating.proposalNote} onSave={(grade, note) => call('propose', { grade, note }, 'Đã đề xuất xếp loại')} />
        )}
        {rating.proposalNote && !(superior && status === 'SCORING') && <p className="text-base"><span className="text-muted">Cấp trên ghi:</span> {rating.proposalNote}</p>}
        {canRate && (status === 'SCORING' || status === 'CALIBRATING') && rating.proposed && (
          <Field label="Hiệu chuẩn" htmlFor="calibrate">
            <Select id="calibrate" value={rating.calibrated ?? rating.proposed} options={GRADE_OPTIONS} onChange={(g) => void call('calibrate', { grade: g }, 'Đã hiệu chuẩn')} className="max-w-xs" />
          </Field>
        )}
        {rating.complaint && (
          <div className="rounded-lg border border-border p-4 text-base">
            <p><span className="text-muted">Khiếu nại:</span> {rating.complaint}</p>
            {rating.answer ? <p className="mt-1"><span className="text-muted">Trả lời:</span> {rating.answer}</p> : isBod && <Answer current={rating.final!} onSave={(answer, grade) => call('answer', { answer, grade }, 'Đã trả lời khiếu nại')} />}
          </div>
        )}
        <SeatScorecard view={view} seat={seat} metrics={metrics} editable={editable} onEdit={setEditing} onSaved={onChange} />
        <ReadingSheet cycle={view.cycle.code} kpi={editing} reading={view.readings.find((r) => r.kpiId === editing?.id)} onClose={() => setEditing(null)} onSaved={onChange} />
      </div>
    </SheetContent>
  );
}

function InlineGrade({ label, value, onChange }: { label: string; value: Grade | null; onChange: (g: Grade) => unknown }) {
  return <span onClick={(e) => e.stopPropagation()}><Select aria-label={label} value={value ?? undefined} options={GRADE_OPTIONS} placeholder="Chọn" onChange={(g) => void onChange(g as Grade)} className="w-36" /></span>;
}

function Propose({ initial, note: before, onSave }: { initial: Grade | null; note: string; onSave: (grade: Grade, note: string) => Promise<unknown> }) {
  const [grade, setGrade] = useState<Grade | undefined>(initial ?? undefined);
  const [note, setNote] = useState(before);
  return (
    <div className="grid gap-3 md:grid-cols-[14rem_1fr_auto] md:items-end">
      <Field label="Đề xuất xếp loại" htmlFor="grade"><Select id="grade" value={grade} options={GRADE_OPTIONS} onChange={(g) => setGrade(g as Grade)} /></Field>
      <Field label="Nhận xét" htmlFor="note"><Input id="note" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Button variant="primary" disabled={!grade} onClick={() => onSave(grade!, note)}>Lưu đề xuất</Button>
    </div>
  );
}

function Answer({ current, onSave }: { current: Grade; onSave: (answer: string, grade: Grade) => Promise<unknown> }) {
  const [answer, setAnswer] = useState('');
  const [grade, setGrade] = useState<Grade>(current);
  return (
    <div className="mt-3 grid gap-3 md:grid-cols-[1fr_12rem_auto] md:items-end">
      <Field label="Trả lời" htmlFor="answer"><Textarea id="answer" rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} /></Field>
      <Field label="Xếp loại sau khiếu nại" htmlFor="final"><Select id="final" value={grade} options={GRADE_OPTIONS} onChange={(g) => setGrade(g as Grade)} /></Field>
      <Button variant="primary" disabled={!answer.trim()} onClick={() => onSave(answer, grade)}>Gửi trả lời</Button>
    </div>
  );
}

/** The rating only starts once a quarter is opened on another screen; without the path here people stop at an empty page. */
const STEPS = [
  { href: '/muc-tieu-nam', label: 'Mục tiêu năm', what: 'mục tiêu công ty và kết quả then chốt của phòng' },
  { href: '/bo-kpi', label: 'Bộ KPI năm', what: 'KPI Khối, phòng, vị trí với trọng số và chỉ tiêu' },
  { href: '/bsc', label: 'BSC Khối', what: 'mở quý, cập nhật số, chốt quý' },
];

function NoCycle({ canRun }: { canRun: boolean }) {
  return (
    <Card>
      <CardContent className="flex flex-col gap-4 py-6">
        <p className="font-semibold text-navy">Chưa mở quý đánh giá nào</p>
        <ol className="flex flex-col gap-2">
          {STEPS.map((s, i) => (
            <li key={s.href} className="flex items-center gap-3">
              <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-sm font-semibold">{i + 1}</span>
              <Link href={s.href} className="font-medium text-primary hover:underline">{s.label}</Link>
              <span className="text-muted">{s.what}</span>
            </li>
          ))}
          <li className="flex items-center gap-3">
            <span className="grid size-6 place-items-center rounded-full bg-surface-2 text-sm font-semibold">4</span>
            <span className="font-medium">Đánh giá quý</span>
            <span className="text-muted">trưởng phòng đề xuất, Hành chính hiệu chuẩn, Giám đốc Khối duyệt</span>
          </li>
        </ol>
        {canRun && <Link href="/bsc" className={buttonVariants({ variant: 'primary', size: 'sm', className: 'self-start' })}><CalendarPlus />Mở quý ở BSC Khối</Link>}
      </CardContent>
    </Card>
  );
}
