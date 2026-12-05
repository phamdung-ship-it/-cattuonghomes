'use client';

import { Badge, Button, DataTable, Dialog, DialogContent, Field, RowAction, Skeleton, Textarea, api, useData } from '@home/ui';
import { ArrowRight, Ban, CheckCircle2, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { run } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';

interface Update { id: string; refId: string; label: string; reason: string; priority: string; action: string; status: string; impact: { id: string; code: string; title: string; source: string; effectiveOn: string | null; status: string } }

/** One step of how a change in the law reaches a duty; the first two open their own screens. */
function Step({ n, title, hint, value, href, current }: { n: number; title: string; hint: string; value: number; href?: string; current?: boolean }) {
  const body = (
    <div className={`flex h-full items-start gap-3 rounded-lg border p-4 transition ${current ? 'border-primary bg-primary-soft' : 'border-border hover:border-border-strong'}`}>
      <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${current ? 'bg-primary text-on-primary' : 'bg-muted/20 text-text-2'}`}>{n}</span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2"><span className="font-semibold text-navy">{title}</span><span className="text-xl font-semibold tabular-nums">{value}</span></div>
        <div className="text-sm text-muted">{hint}</div>
      </div>
      {href && <ArrowRight className="mt-1 size-4 shrink-0 text-muted" />}
    </div>
  );
  return href ? <Link href={href} className="block">{body}</Link> : body;
}

/**
 * «Cập nhật theo pháp luật» (customer log 04/12: «làm rõ tác dụng»): a new law found → its impact assessed → the duties it
 * touches changed here. Each row is one duty an assessment says must change; «Áp dụng» opens it to edit, «Bỏ» drops it with a reason.
 */
export function DutyUpdates({ onOpen }: { onOpen: (d: { id: string }) => void }) {
  const { data, reload } = useData<{ steps: { newLaws: number; impactsOpen: number }; items: Update[] }>('/api/legal/duty-updates');
  const [skip, setSkip] = useState<Update | null>(null);
  const [note, setNote] = useState('');
  if (!data) return <Skeleton className="h-64" />;
  const apply = async (u: Update) => { if (await run(() => api(`/api/legal/duty-updates/${u.id}`, { method: 'POST', body: { action: 'APPLY' } }), 'Đã nhận đề xuất — sửa nghĩa vụ theo văn bản mới')) { reload(); onOpen({ id: u.refId }); } };
  return (
    <>
      <div className="mb-4 grid gap-3 md:grid-cols-3">
        <Step n={1} title="Văn bản mới phát hiện" hint="Luật, nghị định mới chưa đánh giá" value={data.steps.newLaws} href="/phap-luat-moi" />
        <Step n={2} title="Đánh giá tác động" hint="Văn bản mới đụng tới nghĩa vụ nào" value={data.steps.impactsOpen} href="/canh-bao-lien-thong" />
        <Step n={3} title="Sửa nghĩa vụ theo luật mới" hint="Áp dụng hoặc bỏ từng dòng dưới đây" value={data.items.length} current />
      </div>
      <DataTable
        columns={[
          { id: 'law', header: 'Văn bản thay đổi', cell: (u) => <div><div className="font-medium text-navy">{u.impact.source}</div><div className="text-xs text-muted">{u.impact.code}{u.impact.effectiveOn ? ` · hiệu lực ${vnDate(u.impact.effectiveOn)}` : ''}</div></div>, value: (u) => u.impact.source },
          { id: 'duty', header: 'Nghĩa vụ phải sửa', cell: (u) => <span className="font-medium">{u.label}</span>, value: (u) => u.label },
          { id: 'reason', header: 'Luật mới đổi gì', value: (u) => u.reason },
          { id: 'action', header: 'Cách sửa đề xuất', value: (u) => u.action },
          { id: 'st', header: 'Đánh giá', kind: 'status', cell: (u) => <Badge tone={u.impact.status === 'CONFIRMED' ? 'success' : 'warning'}>{u.impact.status === 'CONFIRMED' ? 'Đã xác nhận' : 'Chờ xác nhận'}</Badge>, value: (u) => (u.impact.status === 'CONFIRMED' ? 'Đã xác nhận' : 'Chờ xác nhận') },
          { id: 'act', header: '', kind: 'actions', cell: (u) => (
            <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
              <RowAction label="Mở nghĩa vụ" icon={<ExternalLink />} onClick={() => onOpen({ id: u.refId })} />
              <RowAction label="Áp dụng" icon={<CheckCircle2 />} blocked={u.impact.status !== 'CONFIRMED' ? 'Đánh giá tác động chưa được xác nhận' : undefined} onClick={() => apply(u)} />
              <RowAction label="Bỏ" icon={<Ban />} danger onClick={() => setSkip(u)} />
            </span>
          ) },
        ]}
        rows={data.items} paging="local" rowKey={(u) => u.id} onRowClick={(u) => onOpen({ id: u.refId })} emptyText="Chưa có nghĩa vụ nào phải sửa theo luật mới" />
      <Dialog open={!!skip} onOpenChange={(v) => !v && setSkip(null)}>
        {skip && (
          <DialogContent title="Bỏ đề xuất sửa nghĩa vụ" description={skip.label} footer={<Button variant="danger" disabled={!note.trim()} onClick={async () => { if (await run(() => api(`/api/legal/duty-updates/${skip.id}`, { method: 'POST', body: { action: 'SKIP', note } }), 'Đã bỏ đề xuất')) { setSkip(null); setNote(''); reload(); } }}>Bỏ</Button>}>
            <Field label="Lý do" htmlFor="sn"><Textarea id="sn" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
