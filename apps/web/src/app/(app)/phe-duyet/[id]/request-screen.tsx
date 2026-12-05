'use client';

import { useRouter } from 'next/navigation';
import { api, Badge, Button, Card, CardContent, CardHeader, confirm, Field, formatMoney, Input, PageHeader, Skeleton, toast } from '@home/ui';
import { Check, Undo2, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { labelOf } from '@/lib/catalog';
import { REQUEST_STATUSES, STATUS_TONE } from '@/lib/approvals';
import { formatDateTime, personLabel } from '@/lib/people';
import { FileLink } from '@/components/file-link';

interface Person { id: string; fullName: string; employeeCode: string | null }

interface Detail {
  id: string;
  title: string;
  docRef: string;
  link: string | null;
  amount: string;
  ruledAmount: string;
  percent: string | null;
  status: keyof typeof STATUS_TONE;
  createdAt: string;
  createdById: string;
  rule: { code: string; name: string; percentBase: string | null };
  createdBy: Person;
  steps: { id: string; label: string; check: boolean; status: string; decidedBy: Person | null; decidedAt: string | null; note: string | null; token: string }[];
  canDecide: boolean;
  mine: boolean;
  content: { facts: [string, string][]; files: { id: string; name: string }[] };
}

const STEP_TONE = { WAITING: 'neutral', PENDING: 'warning', APPROVED: 'success', REJECTED: 'danger' } as const;
const STEP_LABEL = { WAITING: 'Chưa tới', PENDING: 'Đang chờ', APPROVED: 'Đã duyệt', REJECTED: 'Từ chối' } as const;

export function RequestScreen({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<Detail | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => api<Detail>(`/api/approvals/${id}`).then(setData).catch((e) => toast.error(e.message)), [id]);
  useEffect(() => { load(); }, [load]);

  async function act(kind: 'approve' | 'reject' | 'cancel') {
    if (kind === 'cancel' && !(await confirm('Rút hồ sơ này khỏi luồng duyệt?', { confirmLabel: 'Rút lại' }))) return;
    setBusy(kind);
    try {
      await api(`/api/approvals/${id}/${kind}`, { method: 'POST', body: kind === 'cancel' ? undefined : { note } });
      toast.success(kind === 'approve' ? 'Đã duyệt' : kind === 'reject' ? 'Đã từ chối' : 'Đã rút hồ sơ');
      setNote('');
      // A decision done, the approver goes back to what is still waiting; a withdrawal stays to show its state.
      if (kind === 'cancel') await load();
      else router.push('/phe-duyet');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  if (!data) return <Skeleton className="h-64" />;
  const split = Number(data.ruledAmount) > Number(data.amount);
  return (
    <>
      <PageHeader
        title={data.title}
        description={`${data.rule.name} · ${data.docRef}`}
        actions={<Badge tone={STATUS_TONE[data.status]}>{labelOf(REQUEST_STATUSES, data.status)}</Badge>}
      />
      {/* The thing to decide comes first; the trail of who approved sits beside it. */}
      <div className="grid gap-5 2xl:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader title="Nội dung đề nghị" />
            <CardContent className="flex flex-col gap-3">
              <dl className="grid grid-cols-[minmax(8rem,auto)_1fr] gap-x-4 gap-y-2 text-base">
                {data.content.facts.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="whitespace-pre-line">{v}</dd></div>)}
                {Number(data.amount) > 0 && !data.content.facts.some(([k]) => k === 'Số tiền') && <div className="contents"><dt className="text-muted">Giá trị</dt><dd className="tabular-nums">{formatMoney(Number(data.amount))}</dd></div>}
                {data.percent && <div className="contents"><dt className="text-muted">Tỷ lệ so với {data.rule.percentBase ?? 'cơ sở'}</dt><dd>{Number(data.percent)}%</dd></div>}
                <div className="contents"><dt className="text-muted">Người lập</dt><dd>{personLabel(data.createdBy)} · {formatDateTime(data.createdAt)}</dd></div>
              </dl>
              {split && <p className="rounded-md bg-warning-soft px-2 py-1 text-sm text-warning">Cộng dồn 30 ngày cùng đối tác, cùng gói: {formatMoney(Number(data.ruledAmount))}</p>}
              {data.content.files.length > 0 && (
                <div className="flex flex-col gap-1 border-t border-border pt-3 text-sm">
                  <p className="font-semibold text-navy">Chứng từ đính kèm</p>
                  {data.content.files.map((f) => <FileLink key={f.id} id={f.id} name={f.name} />)}
                </div>
              )}
              {data.link && <Link href={data.link} className="text-sm text-primary hover:underline">Mở hồ sơ gốc</Link>}
            </CardContent>
          </Card>
          {data.canDecide && (
            <Card>
              <CardHeader title="Ý kiến của bạn" />
              <CardContent className="flex flex-col gap-3">
                <Field label="Ghi chú hoặc căn cứ" htmlFor="note"><Input id="note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Bắt buộc khi từ chối" /></Field>
                <div className="flex gap-2">
                  <Button variant="danger" loading={busy === 'reject'} disabled={!!busy} onClick={() => act('reject')}><X />Từ chối</Button>
                  <Button variant="primary" className="ml-auto" loading={busy === 'approve'} disabled={!!busy} onClick={() => act('approve')}><Check />Duyệt</Button>
                </div>
              </CardContent>
            </Card>
          )}
          {data.status === 'PENDING' && data.mine && <div><Button loading={busy === 'cancel'} disabled={!!busy} onClick={() => act('cancel')}><Undo2 />Rút hồ sơ</Button></div>}
        </div>
        <Card>
          <CardHeader title="Các bước duyệt" />
          <CardContent>
            <ol className="flex flex-col gap-2">
              {data.steps.map((s, i) => (
                <li key={s.id} className="flex flex-col gap-1 rounded-md border border-border p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-sm font-medium text-navy">{i + 1}. {s.label}</p>
                    <Badge tone={STEP_TONE[s.status as keyof typeof STEP_TONE]}>{STEP_LABEL[s.status as keyof typeof STEP_LABEL]}</Badge>
                  </div>
                  {s.decidedBy && <p className="text-xs text-text-2">{personLabel(s.decidedBy)} · {formatDateTime(s.decidedAt)}</p>}
                  {s.note && <p className="text-xs text-text-2">{s.note}</p>}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
