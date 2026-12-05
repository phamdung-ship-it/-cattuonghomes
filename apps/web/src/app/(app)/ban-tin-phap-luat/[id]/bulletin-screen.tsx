'use client';

import { api, Badge, Button, Card, CardContent, CardHeader, formatDate, PageHeader, prompt, Skeleton, Tabs, toast, useData } from '@home/ui';
import { ArrowLeft, FileDown, FilePen, Mail, PenLine, Send } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { BULLETIN_TONE, BulletinBody, type BulletinDraft, type BulletinItem } from '@/lib/bulletins';
import { Line, run } from '@/lib/legal-office';

export interface Bulletin {
  id: string; code: string; title: string; intro: string; items: BulletinItem[]; drafts: BulletinDraft[]; status: string; statusLabel: string; version: number;
  correctsId: string | null; correction: string; returnNote: string; publishedAt: string | null; createdAt: string; createdBy: string;
  newer: { id: string; title: string } | null; steps: { label: string; status: string; decidedAt: string | null; note: string | null }[];
  stats: { recipients: number; seen: { id: string; name: string; firstAt: string; count: number }[]; unseen: { id: string; name: string }[] } | null;
  can: { edit: boolean; submit: boolean; remove: boolean; correct: boolean; publish: boolean };
}

export const STEP_LABEL: Record<string, string> = { APPROVED: 'Đã duyệt', REJECTED: 'Trả lại', PENDING: 'Đang chờ', WAITING: 'Chưa đến' };

/** One issue as published; Pháp chế also sees who has read it and corrects it from here. */
export function BulletinScreen({ id }: { id: string }) {
  const router = useRouter();
  const { data: b, reload } = useData<Bulletin>(`/api/legal/bulletins/${id}`);
  const [who, setWho] = useState<'seen' | 'unseen'>('unseen');
  if (!b) return <><PageHeader title="Bản tin pháp luật" /><Skeleton className="h-96" /></>;
  const correct = async () => {
    const note = await prompt('Lý do đính chính', { title: 'Đính chính bản tin', confirmLabel: 'Tạo bản đính chính' });
    if (!note) return;
    let next = '';
    if (await run(async () => { next = (await api<{ id: string }>(`/api/legal/bulletins/${id}/correct`, { method: 'POST', body: { note } })).id; }, 'Đã tạo bản đính chính. Sửa rồi gửi duyệt.')) router.push(`/ban-tin-phap-luat/quan-ly/${next}`);
  };
  const publish = async () => {
    if (await run(async () => { const x = await api<{ recipients: number }>(`/api/legal/bulletins/${id}/publish`, { method: 'POST' }); toast.success(`Đã phát hành tới ${x.recipients} tài khoản.`); })) reload();
  };
  const editor = b.can.edit || b.can.correct || b.can.publish || !!b.stats;
  return (
    <>
      <PageHeader title={b.title} description={b.publishedAt ? `Phát hành ${formatDate(b.publishedAt)}` : b.statusLabel}
        actions={<div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => router.push('/ban-tin-phap-luat')}><ArrowLeft />Bản tin pháp luật</Button>
          {b.can.edit && <Button size="sm" variant="primary" onClick={() => router.push(`/ban-tin-phap-luat/quan-ly/${id}`)}><PenLine />Biên tập</Button>}
          {b.can.publish && <Button size="sm" variant="primary" onClick={publish}><Send />Phát hành</Button>}
          <Button size="sm" onClick={() => window.open(`/api/legal/bulletins/${id}/docx`, '_blank')}><FileDown />Xuất Word</Button>
          {b.can.correct && <Button size="sm" onClick={async () => { await run(async () => { const x = await api<{ sent: number }>(`/api/legal/bulletins/${id}/email`, { method: 'POST' }); toast.success(`Đã gửi email tới ${x.sent} tài khoản có địa chỉ email.`); }); }}><Mail />Gửi email</Button>}
          {b.can.correct && <Button size="sm" onClick={correct}><FilePen />Đính chính</Button>}
        </div>} />
      {b.newer && <p className="mb-3 rounded-md bg-info-soft px-3 py-2 text-sm text-info">Bản tin này đã được đính chính. <Link className="font-medium underline" href={`/ban-tin-phap-luat/${b.newer.id}`}>Xem bản mới</Link></p>}
      <div className={editor ? 'grid gap-4 xl:grid-cols-[1fr_340px]' : 'max-w-4xl'}>
        <BulletinBody intro={b.intro} items={b.items} drafts={b.drafts} correction={b.correction} />
        {editor && (
          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader title="Bản tin" />
              <CardContent>
                <Line label="Mã">{b.code}</Line>
                <Line label="Trạng thái"><Badge tone={BULLETIN_TONE[b.status]}>{b.statusLabel}</Badge></Line>
                <Line label="Người lập">{b.createdBy}</Line>
                {b.steps.map((s, i) => <Line key={i} label={s.label}>{STEP_LABEL[s.status] ?? s.status}{s.decidedAt ? ` · ${formatDate(s.decidedAt)}` : ''}</Line>)}
              </CardContent>
            </Card>
            {b.stats && (
              <Card>
                <CardHeader title={`Đã xem ${b.stats.seen.length}/${b.stats.recipients}`} />
                <CardContent>
                  <Tabs className="mb-2" value={who} onChange={setWho} tabs={[{ value: 'unseen', label: 'Chưa xem', count: b.stats.unseen.length }, { value: 'seen', label: 'Đã xem', count: b.stats.seen.length }]} />
                  <div className="max-h-80 overflow-y-auto">
                    {who === 'seen'
                      ? b.stats.seen.map((p) => <Line key={p.id} label={p.name}>{formatDate(p.firstAt)}{p.count > 1 ? ` · ${p.count} lần` : ''}</Line>)
                      : b.stats.unseen.map((p) => <div key={p.id} className="border-b border-border py-1.5 text-sm last:border-0">{p.name}</div>)}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
    </>
  );
}
