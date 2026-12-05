'use client';

import { api, Badge, Button, DataTable, DatePicker, Dialog, DialogContent, Field, Input, PageHeader, Skeleton, toast, useData, type Column } from '@home/ui';
import { ScreenTabs } from '@/components/screen-tabs';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { REVIEW_STATE, ROUND_STATE, type ReviewState } from '@/lib/competency';
import { vnDate } from '@/lib/schedule';

interface ReviewRow { id: string; year: number; name: string; seat: string; state: ReviewState; score: number | null }
interface RoundRow { year: number; state: keyof typeof ROUND_STATE; selfDue: string; managerDue: string; counts: { total: number; self: number; manager: number; done: number } }
interface Data { canRun: boolean; mine: ReviewRow[]; team: ReviewRow[]; rounds: RoundRow[] }

/** Phụ lục A §7.2: my reviews, the ones I score as head, and for HR the yearly rounds. */
export function ReviewsScreen() {
  const router = useRouter();
  const { data, reload } = useData<Data>('/api/competency/reviews');
  const [opening, setOpening] = useState(false);
  if (!data) return <><PageHeader title="Đánh giá năng lực" /><Skeleton className="h-96" /></>;
  const cols = (who: boolean): Column<ReviewRow>[] => [
    { id: 'year', header: 'Năm', kind: 'code', value: (r) => String(r.year) },
    ...(who ? [{ id: 'name', header: 'Người được đánh giá', cell: (r: ReviewRow) => <div><div className="font-medium text-navy">{r.name}</div><div className="text-xs text-muted">{r.seat}</div></div> }] : [{ id: 'seat', header: 'Vị trí', value: (r: ReviewRow) => r.seat }]),
    { id: 'score', header: 'Điểm năng lực', kind: 'number', value: (r) => (r.score === null ? '' : `${r.score.toLocaleString('vi-VN')}%`) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={REVIEW_STATE[r.state].tone}>{REVIEW_STATE[r.state].label}</Badge> },
  ];
  const roundCols: Column<RoundRow>[] = [
    { id: 'year', header: 'Năm', kind: 'code', value: (r) => String(r.year) },
    { id: 'due', header: 'Hạn tự đánh giá / trưởng bộ phận', value: (r) => `${vnDate(r.selfDue)} / ${vnDate(r.managerDue)}` },
    { id: 'progress', header: 'Tiến độ', value: (r) => `${r.counts.done}/${r.counts.total} đã đánh giá` },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={ROUND_STATE[r.state].tone}>{ROUND_STATE[r.state].label}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Đánh giá năng lực" actions={data.canRun && <Button size="sm" variant="primary" onClick={() => setOpening(true)}><Plus />Mở đợt đánh giá</Button>} />
      <ScreenTabs />
      {/* read only: a review is acted on by filling its scoring form, and a round by following its reviews; neither has a one-click step */}
      <div className="flex flex-col gap-5">
        {data.team.length > 0 && <Section title="Chờ tôi đánh giá"><DataTable columns={cols(true)} rows={data.team} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(`/danh-gia-nang-luc/${r.id}`)} /></Section>}
        <Section title="Phiếu của tôi"><DataTable columns={cols(false)} rows={data.mine} rowKey={(r) => r.id} onRowClick={(r) => router.push(`/danh-gia-nang-luc/${r.id}`)} emptyText="Chưa có đợt đánh giá nào" /></Section>
        {data.canRun && <Section title="Đợt đánh giá"><DataTable columns={roundCols} rows={data.rounds} rowKey={(r) => String(r.year)} onRowClick={(r) => router.push(`/danh-gia-nang-luc/dot/${r.year}`)} emptyText="Chưa mở đợt nào" /></Section>}
      </div>
      <Dialog open={opening} onOpenChange={setOpening}>{opening && <OpenRound onDone={() => { setOpening(false); reload(); }} />}</Dialog>
    </>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section><h3 className="mb-2 text-sm font-semibold text-navy">{title}</h3>{children}</section>;
}

/** The fiscal year runs 1/4 to 31/3: the review happens in February, calibration in March. */
function OpenRound({ onDone }: { onDone: () => void }) {
  const now = new Date();
  const year = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
  const [f, setF] = useState({ year: String(year), selfDue: `${year + 1}-02-15`, managerDue: `${year + 1}-02-28` });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ reviews: number }>('/api/competency/rounds', { method: 'POST', body: { ...f, year: Number(f.year) } });
      toast.success(`Đã mở đợt, gửi phiếu cho ${r.reviews} người`);
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
    setBusy(false);
  };
  return (
    <DialogContent title="Mở đợt đánh giá năng lực" footer={<Button variant="primary" disabled={busy || !f.selfDue || !f.managerDue} onClick={save}>Mở đợt</Button>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Năm" htmlFor="y"><Input id="y" type="number" value={f.year} onChange={(e) => setF((x) => ({ ...x, year: e.target.value }))} /></Field>
        <Field label="Hạn tự đánh giá" htmlFor="s"><DatePicker id="s" value={f.selfDue} onChange={(v) => setF((x) => ({ ...x, selfDue: v }))} /></Field>
        <Field label="Hạn trưởng bộ phận" htmlFor="m"><DatePicker id="m" value={f.managerDue} onChange={(v) => setF((x) => ({ ...x, managerDue: v }))} /></Field>
      </div>
    </DialogContent>
  );
}
