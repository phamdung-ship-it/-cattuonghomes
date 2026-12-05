'use client';

import { api, Button, buttonVariants, Card, CardContent, CardHeader, Dialog, DialogContent, Field, PageHeader, Skeleton, Textarea, toast, useData } from '@home/ui';
import { CalendarPlus, MessageSquareWarning } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { KpiTable, ReadingSheet, SeatScorecard } from '@/components/kpi-table';
import { GRADE, GradeBadge, num, useCycle, type CycleView, type Kpi, type Metric, type Rating, type Seat } from '@/lib/ops';
import { fiscalQuarterOf, fiscalYearOf, quarterMonths } from '@/lib/workplan';

const COMPLAINT_DAYS = 5;

/** QT-NS-03 for the person measured: the quarter's figures, the evidence for hand ones, the grade and a complaint. */
export function MyKpiScreen({ me, seats, canRun }: { me: string; seats: string[]; canRun: boolean }) {
  const { cycles, code, picker } = useCycle();
  const view = useData<CycleView>(code ? `/api/ops/cycles/${code}` : null);
  const meta = useData<{ metrics: Record<string, Metric> }>('/api/ops/kpis');
  const [editing, setEditing] = useState<Kpi | null>(null);
  const [complaining, setComplaining] = useState<Rating | null>(null);
  const v = view.data;
  const live = v && (v.cycle.status === 'OPEN' || v.cycle.status === 'SCORING');
  const mine = v?.seats.filter((s) => v.mySeats.includes(s.code) && s.rated) ?? [];
  const heads = new Set(v?.seats.filter((s) => s.level === 'L2' && v.mySeats.includes(s.code)).map((s) => s.department));
  const editable = (k: Kpi) => !!live && !k.metric && ((k.level === 'POSITION' && !k.qualitative && !!k.positionCode && v!.mySeats.includes(k.positionCode)) || (k.level === 'DEPARTMENT' && heads.has(k.departmentCode ?? '')));
  return (
    <>
      <PageHeader title="KPI quý của tôi" actions={picker} />
      {cycles && !code ? <YearKpis seats={seats} canRun={canRun} /> : !v ? <Skeleton className="h-96" /> : !mine.length ? <Card><CardContent className="py-10 text-center text-muted">Bạn không giữ vị trí nào có KPI quý. KPI quý gắn theo vị trí, do trưởng phòng giao ở Bộ KPI năm.</CardContent></Card> : (
        <div className="flex flex-col gap-5">
          {mine.map((s) => {
            const rating = v.ratings.find((r) => r.positionCode === s.code);
            const open = v.cycle.status === 'PUBLISHED' && rating?.userId === me && !rating.complaint && v.cycle.publishedAt && Date.now() - new Date(v.cycle.publishedAt).getTime() <= COMPLAINT_DAYS * 86_400_000;
            return (
              <Card key={s.code}>
                <CardHeader
                  title={s.title}
                  description={rating?.complaint ? `Khiếu nại: ${rating.complaint}${rating.answer ? ` · Trả lời: ${rating.answer}` : ' · Đang chờ Giám đốc Khối trả lời'}` : undefined}
                  actions={rating?.final && (
                    <div className="flex flex-wrap items-center gap-3 text-base">
                      <span className="flex items-center gap-1.5">Kết quả <GradeBadge grade={rating.final} /></span>
                      {rating.p3Rate !== null && <span>Lương hiệu quả P3: <b>{num(rating.p3Rate, 1)} %</b></span>}
                      {open && <Button size="sm" onClick={() => setComplaining(rating)}><MessageSquareWarning />Khiếu nại</Button>}
                    </div>
                  )}
                />
                <CardContent><SeatScorecard view={v} seat={s.code} metrics={meta.data?.metrics} editable={editable} onEdit={setEditing} onSaved={view.reload} /></CardContent>
              </Card>
            );
          })}
          <ReadingSheet cycle={v.cycle.code} kpi={editing} reading={v.readings.find((r) => r.kpiId === editing?.id)} onClose={() => setEditing(null)} onSaved={view.reload} />
        </div>
      )}
      <Dialog open={!!complaining} onOpenChange={(o) => !o && setComplaining(null)}>
        {complaining && v && <Complain cycle={v.cycle.code} rating={complaining} onDone={() => { setComplaining(null); view.reload(); }} />}
      </Dialog>
    </>
  );
}

/** No quarter is open yet: the person still sees the KPIs they signed for the year, what each aims at and how it is measured. */
function YearKpis({ seats, canRun }: { seats: string[]; canRun: boolean }) {
  const today = new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);
  const year = fiscalYearOf(today);
  const q = fiscalQuarterOf(today);
  const { data } = useData<{ kpis: Kpi[]; seats: Seat[]; metrics: Record<string, Metric> }>(`/api/ops/kpis?year=${year}`);
  if (!data) return <Skeleton className="h-96" />;
  const mine = data.seats.filter((s) => seats.includes(s.code) && data.kpis.some((k) => k.positionCode === s.code));
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="text-muted">Năm {year}–{year + 1} · Quý {q} ({quarterMonths(q, year)}) chưa mở đánh giá</span>
        {canRun && <Link href="/bsc" className={buttonVariants({ size: 'sm', className: 'ml-auto' })}><CalendarPlus />Mở quý ở BSC Khối</Link>}
      </div>
      {!mine.length ? <p className="text-muted">Bạn chưa có KPI năm {year}–{year + 1}.</p> : mine.map((s) => (
        <Card key={s.code}>
          <CardHeader title={s.title} />
          <CardContent>
            <div className="flex flex-col gap-4">
              <KpiTable kpis={data.kpis.filter((k) => k.level === 'POSITION' && k.positionCode === s.code)} readings={[]} metrics={data.metrics} perspective targetsOnly />
              <h3 className="text-base font-semibold text-navy">KPI phòng</h3>
              <KpiTable kpis={data.kpis.filter((k) => k.level === 'DEPARTMENT' && k.departmentCode === s.department)} readings={[]} metrics={data.metrics} perspective targetsOnly empty="Phòng chưa có KPI" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

function Complain({ cycle, rating, onDone }: { cycle: string; rating: Rating; onDone: () => void }) {
  const [text, setText] = useState('');
  return (
    <DialogContent
      title={`Khiếu nại xếp loại ${GRADE[rating.final!].label}`}
      footer={<Button variant="primary" disabled={!text.trim()} onClick={() => api(`/api/ops/cycles/${cycle}/ratings/${rating.positionCode}/complain`, { method: 'POST', body: { text } }).then(() => { toast.success('Đã gửi khiếu nại'); onDone(); }, (e: Error) => toast.error(e.message))}>Gửi Giám đốc Khối</Button>}
    >
      <Field label="Lý do" htmlFor="text"><Textarea id="text" rows={4} autoFocus value={text} onChange={(e) => setText(e.target.value)} /></Field>
    </DialogContent>
  );
}
