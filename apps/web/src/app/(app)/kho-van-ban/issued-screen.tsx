'use client';

import { Badge, Card, CardContent, DataTable, PageHeader, RowAction, Sheet, SheetContent, Skeleton, useData } from '@home/ui';
import { BookOpen } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Attachments } from '@/components/attachments';
import { Line } from '@/lib/legal-office';
import { vnDate } from '@/lib/schedule';
import { numbered, useQuickFind } from '@/lib/legal-table';

interface Row {
  id: string; number: string; kind: string; kindLabel: string; subject: string; counterpart: string; projectCode: string | null; issuedOn: string | null; effectiveOn: string | null;
  confidential: boolean; rule: boolean; state: 'IN_FORCE' | 'AMENDED' | 'ENDED'; stateLabel: string; supersededBy: string | null; replaces: string | null;
  entity: string | null; createdBy: string; updatedAt: string;
}
interface Data { items: Row[] }
interface Detail {
  id: string; number: string; kindLabel: string; subject: string; counterpart: string; issuedOn: string | null; effectiveOn: string | null; summary: string; body: string;
  replaces: { id?: string; number?: string; subject?: string; mode: string | null } | null; supersededBy: { id?: string; number?: string; subject?: string; mode: string | null; on: string | null } | null;
}
const TONE = { IN_FORCE: 'success', AMENDED: 'warning', ENDED: 'neutral' } as const;

/** Legal spec v3 §2 «Kho văn bản đã phát hành»: what the Khối issued, internal rules first, each with the rule in force today. */
export function IssuedScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data } = useData<Data>('/api/legal/issued');
  const openId = params.get('id');
  const find = useQuickFind(data?.items);
  const rows = find.rows ?? [];
  if (!data) return <><PageHeader title="Kho văn bản đã phát hành" /><Skeleton className="h-96" /></>;
  const open = (id: string | null) => router.replace(id ? `/kho-van-ban?id=${id}` : '/kho-van-ban');
  return (
    <>
      <PageHeader title="Kho văn bản đã phát hành" />
      <Card>
        <CardContent>
          <DataTable search={find.search} rows={find.rows} rowKey={(r) => r.id} paging="local" onRowClick={(r) => open(r.id)} emptyText="Không có dữ liệu."
            columns={numbered<Row>(rows, [
              { id: 'number', header: 'Số / mã', kind: 'code', value: (r) => r.number },
              { id: 'subject', header: 'Trích yếu', value: (r) => r.subject, cell: (r) => <div><div className="font-medium text-navy">{r.subject}</div>{(r.replaces || r.supersededBy) && <div className="text-xs text-muted">{[r.replaces && `thay cho ${r.replaces}`, r.supersededBy && `bị thay bởi ${r.supersededBy}`].filter(Boolean).join(' · ')}</div>}</div> },
              { id: 'state', header: 'Hiệu lực', kind: 'status', value: (r) => r.stateLabel, cell: (r) => <span><Badge tone={TONE[r.state]}>{r.stateLabel}</Badge>{r.effectiveOn && <span className="block text-xs text-muted">từ {vnDate(r.effectiveOn)}</span>}</span> },
              { id: 'kind', header: 'Loại', kind: 'status', value: (r) => r.kindLabel },
              { id: 'entity', header: 'Pháp nhân', value: (r) => r.entity },
              { id: 'by', header: 'Người lập', value: (r) => r.createdBy },
              { id: 'updated', header: 'Cập nhật', kind: 'date', value: (r) => r.updatedAt.slice(0, 10) },
              { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction icon={<BookOpen />} label="Đọc" onClick={() => open(r.id)} /> },
            ])}
          />
        </CardContent>
      </Card>
      {openId && <IssuedSheet id={openId} onClose={() => open(null)} onOpen={open} />}
    </>
  );
}

function IssuedSheet({ id, onClose, onOpen }: { id: string; onClose: () => void; onOpen: (id: string) => void }) {
  const { data: d } = useData<Detail>(`/api/legal/issued/${id}`);
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent title={d ? `${d.kindLabel} ${d.number}` : 'Văn bản'} description={d?.subject} size="xl">
        {!d ? <Skeleton className="h-64" /> : (
          <div className="flex flex-col gap-4">
            <div>
              <Line label="Ngày ban hành">{d.issuedOn ? vnDate(d.issuedOn) : '—'}</Line>
              {d.effectiveOn && <Line label="Hiệu lực từ">{vnDate(d.effectiveOn)}</Line>}
              {d.counterpart && <Line label="Nơi nhận">{d.counterpart}</Line>}
              {d.replaces?.id && <Line label={d.replaces.mode ?? 'Thay cho'}><button type="button" className="text-primary hover:underline" onClick={() => onOpen(d.replaces!.id!)}>{d.replaces.number}</button></Line>}
              {d.supersededBy?.id && <Line label={`Bị ${(d.supersededBy.mode ?? 'thay thế').toLowerCase()} bởi`}><button type="button" className="text-primary hover:underline" onClick={() => onOpen(d.supersededBy!.id!)}>{d.supersededBy.number}</button>{d.supersededBy.on ? ` từ ${vnDate(d.supersededBy.on)}` : ''}</Line>}
            </div>
            {d.summary && <p className="whitespace-pre-wrap text-sm text-muted">{d.summary}</p>}
            {d.body && <div className="whitespace-pre-wrap rounded-md border border-border p-4 text-sm leading-6">{d.body}</div>}
            <Attachments ownerType="letter" ownerId={d.id} canEdit={false} />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
