'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, confirm, DataTable, formatDate, PageHeader, prompt, RowAction, Sheet, SheetContent, Skeleton, Tabs, useData, type Tone } from '@home/ui';
import { CheckCircle2, Undo2 } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Attachments } from '@/components/attachments';
import { Line, run } from '@/lib/legal-office';
import { REPLACE_MODE, type ReplaceMode } from '@/lib/office';
import { vnDate } from '@/lib/schedule';
import { numbered, useQuickFind } from '@/lib/legal-table';

type State = 'UPCOMING' | 'WAITING' | 'CHECKED' | 'RETURNED' | 'WITHDRAWN';
interface Row {
  id: string; kind: string; kindLabel: string; number: string; subject: string; counterpart: string; status: string; urgent: boolean; confidential: boolean;
  state: State; stateLabel: string; due: string | null; late: boolean; createdBy: string; unit: string; updatedAt: string; decidedAt: string | null; decidedBy: string | null; note: string;
  stage: Stage; entity: string | null;
}
type Stage = 'DRAFT' | 'IN_REVIEW' | 'RETURNED' | 'TO_SIGN' | 'SIGNED' | 'ISSUED' | 'CANCELLED';
// The Khối's tabs, in their order.
const STAGES: Stage[] = ['IN_REVIEW', 'SIGNED', 'RETURNED', 'TO_SIGN', 'ISSUED', 'CANCELLED'];
const STAGE_TONE: Record<Stage, Tone> = { DRAFT: 'neutral', IN_REVIEW: 'violet', RETURNED: 'danger', TO_SIGN: 'info', SIGNED: 'warning', ISSUED: 'success', CANCELLED: 'neutral' };
interface Data { canDecide: boolean; counts: Record<State, number>; stages: Record<Stage, string>; items: Row[] }
interface Detail extends Row {
  body: string; summary: string; effectiveOn: string | null; replaceMode: ReplaceMode | null; replaces: { id: string; number: string; subject: string } | null;
  steps: { label: string; status: string; decidedAt: string | null; by: string | null; note: string; legal: boolean }[]; canDecide: boolean;
}
const TONE: Record<State, Tone> = { UPCOMING: 'neutral', WAITING: 'violet', CHECKED: 'success', RETURNED: 'danger', WITHDRAWN: 'neutral' };
const STEP: Record<string, string> = { APPROVED: 'Đã duyệt', REJECTED: 'Trả lại', PENDING: 'Đang chờ', WAITING: 'Chưa đến' };

async function approve(id: string) {
  if (!(await confirm('Pháp chế ký nháy; văn bản chuyển tiếp lên lãnh đạo ký.', { title: 'Duyệt văn bản?', confirmLabel: 'Duyệt' }))) return false;
  return run(() => api(`/api/legal/letter-reviews/${id}/approve`, { method: 'POST', body: {} }), 'Đã duyệt. Văn bản chuyển lãnh đạo ký.');
}
async function giveBack(id: string) {
  const note = await prompt('Lý do trả lại', { title: 'Trả lại người soạn', confirmLabel: 'Trả lại', danger: true });
  return !!note && run(() => api(`/api/legal/letter-reviews/${id}/return`, { method: 'POST', body: { note } }), 'Đã trả lại người soạn.');
}

/** Legal spec v3 §2 «Kiểm duyệt văn bản»: the letters out waiting for Pháp chế's check before the leader signs. */
export function ReviewsScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<Data>('/api/legal/letter-reviews');
  const [stage, setStage] = useState<Stage | 'all'>('IN_REVIEW');
  const find = useQuickFind(data?.items.filter((r) => stage === 'all' || r.stage === stage));
  const rows = find.rows ?? [];
  if (!data) return <><PageHeader title="Kiểm duyệt văn bản" /><Skeleton className="h-96" /></>;
  const openId = params.get('id');
  const done = () => { reload(); router.push('/kiem-duyet-van-ban'); };
  return (
    <>
      <PageHeader title="Kiểm duyệt văn bản" />
      <Card>
        <CardContent>
          <Tabs className="mb-3" value={stage} onChange={setStage} tabs={[{ value: 'all', label: 'Tất cả', count: data.items.length }, ...STAGES.map((x) => ({ value: x, label: data.stages[x], count: data.items.filter((r) => r.stage === x).length }))]} />
          <DataTable
            rows={find.rows}
            search={find.search}
            rowKey={(r) => r.id}
            paging="local"
            onRowClick={(r) => router.push(`/kiem-duyet-van-ban?id=${r.id}`)}
            emptyText="Không có dữ liệu."
            columns={numbered<Row>(rows, [
              { id: 'number', header: 'Số / mã', kind: 'code', value: (r) => r.number || r.kindLabel },
              { id: 'state', header: 'Trạng thái', kind: 'status', value: (r) => data.stages[r.stage], cell: (r) => <Badge tone={STAGE_TONE[r.stage]}>{data.stages[r.stage]}</Badge> },
              { id: 'due', header: 'Hạn duyệt', kind: 'date', value: (r) => r.due, cell: (r) => (r.due ? <span className={r.late ? 'font-medium text-danger' : ''}>{vnDate(r.due)}{r.late ? ' · quá hạn' : ''}</span> : <span className="text-faint">—</span>) },
              { id: 'subject', header: 'Trích yếu', cell: (r) => <div className="min-w-0"><div className="font-medium text-navy">{r.subject}</div><div className="text-xs text-muted">Gửi {r.counterpart}{r.urgent ? ' · Khẩn' : ''}{r.confidential ? ' · Mật' : ''}</div></div>, value: (r) => r.subject },
              { id: 'kind', header: 'Loại', value: (r) => r.kindLabel, filter: true },
              { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity },
              { id: 'by', header: 'Người lập', cell: (r) => <div><div>{r.createdBy}</div>{r.unit && <div className="text-xs text-muted">{r.unit}</div>}</div>, value: (r) => r.createdBy },
              { id: 'updated', header: 'Cập nhật', kind: 'date', value: (r) => r.updatedAt.slice(0, 10) },
              {
                id: 'act', header: '', kind: 'actions', cell: (r) => (data.canDecide && r.state === 'WAITING' ? (
                  <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
                    <RowAction label="Duyệt" icon={<CheckCircle2 />} onClick={async () => (await approve(r.id)) && reload()} />
                    <RowAction label="Trả lại" icon={<Undo2 />} danger onClick={async () => (await giveBack(r.id)) && reload()} />
                  </span>
                ) : null),
              },
            ])}
          />
        </CardContent>
      </Card>
      <Sheet open={!!openId} onOpenChange={(v) => !v && router.push('/kiem-duyet-van-ban')}>{openId && <ReviewSheet id={openId} onDone={done} />}</Sheet>
    </>
  );
}

function ReviewSheet({ id, onDone }: { id: string; onDone: () => void }) {
  const { data: d } = useData<Detail>(`/api/legal/letter-reviews/${id}`);
  if (!d) return <SheetContent title="Kiểm duyệt văn bản"><Skeleton className="h-64" /></SheetContent>;
  return (
    <SheetContent title={d.subject} description={`${d.kindLabel}${d.number ? ` · ${d.number}` : ''}`} size="xl"
      footer={d.canDecide ? <div className="flex gap-2">
        <Button variant="primary" onClick={async () => (await approve(id)) && onDone()}><CheckCircle2 />Duyệt</Button>
        <Button variant="danger" onClick={async () => (await giveBack(id)) && onDone()}><Undo2 />Trả lại</Button>
      </div> : undefined}>
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <Card>
          <CardHeader title="Nội dung" />
          <CardContent>{d.body ? <p className="whitespace-pre-wrap text-base">{d.body}</p> : <p className="text-sm text-muted">Nội dung nằm trong tệp đính kèm.</p>}</CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Card>
            <CardContent>
              <Line label="Trạng thái"><Badge tone={TONE[d.state]}>{d.stateLabel}</Badge></Line>
              {d.due && <Line label="Hạn duyệt">{vnDate(d.due)}</Line>}
              <Line label="Gửi">{d.counterpart}</Line>
              <Line label="Người lập">{d.createdBy}{d.unit ? ` · ${d.unit}` : ''}</Line>
              {d.replaces && d.replaceMode && <Line label={REPLACE_MODE[d.replaceMode]}>{d.replaces.number || d.replaces.subject}</Line>}
              {d.effectiveOn && <Line label="Hiệu lực từ">{vnDate(d.effectiveOn)}</Line>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Trình ký" />
            <CardContent>
              {d.steps.map((s, i) => (
                <div key={i} className="border-b border-border py-1.5 text-sm last:border-0">
                  <div className="flex justify-between gap-2"><span className={s.legal ? 'font-medium text-navy' : 'text-muted'}>{s.label}</span><span>{STEP[s.status] ?? s.status}</span></div>
                  {(s.by || s.note) && <div className="text-xs text-muted">{[s.by, s.decidedAt && formatDate(s.decidedAt), s.note].filter(Boolean).join(' · ')}</div>}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
      <div className="mt-4">
        <h3 className="mb-2 text-lg font-semibold text-navy">Tệp đính kèm</h3>
        <Attachments ownerType="letter" ownerId={id} canEdit={false} />
      </div>
    </SheetContent>
  );
}
