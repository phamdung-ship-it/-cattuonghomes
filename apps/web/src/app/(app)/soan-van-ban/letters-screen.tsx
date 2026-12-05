'use client';

import { Badge, Button, Card, CardContent, DataTable, PageHeader, Tabs, useData, type Tone } from '@home/ui';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { numbered, useQuickFind } from '@/lib/legal-table';
import { vnDate } from '@/lib/schedule';

type State = 'DRAFT' | 'IN_REVIEW' | 'RETURNED' | 'TO_SIGN' | 'SIGNED' | 'ISSUED' | 'CANCELLED';
interface Letter { id: string; number: string; subject: string; kindLabel: string; state: State; due: string | null; createdBy: string; unit: string; updatedAt: string; entity: string | null }
interface Data { states: Record<State, string>; items: Letter[] }

const TONE: Record<State, Tone> = { DRAFT: 'neutral', IN_REVIEW: 'violet', RETURNED: 'danger', TO_SIGN: 'info', SIGNED: 'warning', ISSUED: 'success', CANCELLED: 'neutral' };
const ORDER: State[] = ['DRAFT', 'IN_REVIEW', 'RETURNED', 'TO_SIGN', 'SIGNED', 'ISSUED', 'CANCELLED'];
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });

/** SCR-P02-10 «Soạn văn bản» as the Khối's legal app has it: my letters by state, and «Soạn văn bản mới». */
export function LettersScreen() {
  const router = useRouter();
  const { data } = useData<Data>('/api/legal/my-letters');
  const [tab, setTab] = useState<State | 'all'>('all');
  const inTab = data?.items.filter((l) => tab === 'all' || l.state === tab);
  const find = useQuickFind(inTab);
  const rows = find.rows ?? [];
  const count = (s: State) => data?.items.filter((l) => l.state === s).length ?? 0;
  return (
    <>
      <PageHeader title="Soạn văn bản" actions={<Button size="sm" variant="primary" onClick={() => router.push('/van-thu/soan')}><Plus />Soạn văn bản mới</Button>} />
      <Card>
        <CardContent>
          <Tabs className="mb-3" value={tab} onChange={setTab} tabs={[{ value: 'all', label: 'Tất cả', count: data?.items.length ?? 0 }, ...ORDER.map((s) => ({ value: s, label: data?.states[s] ?? s, count: count(s) }))]} />
          {/* read only: a row opens the letter, which is handled on its own page. */}
          <DataTable rows={find.rows} loading={!data} rowKey={(l) => l.id} paging="local" search={find.search} emptyText="Không có dữ liệu." onRowClick={(l) => router.push(`/van-thu/${l.id}`)}
            columns={numbered<Letter>(rows, [
              { id: 'number', header: 'Số / mã', kind: 'code', value: (l) => l.number || null },
              { id: 'state', header: 'Trạng thái', kind: 'status', value: (l) => data?.states[l.state], cell: (l) => <Badge tone={TONE[l.state]}>{data?.states[l.state]}</Badge> },
              { id: 'due', header: 'Hạn duyệt', kind: 'date', value: (l) => l.due, cell: (l) => l.due && <span className={l.due < today() ? 'font-medium text-danger' : ''}>{vnDate(l.due)}{l.due < today() ? ' · quá hạn' : ''}</span> },
              { id: 'subject', header: 'Trích yếu', value: (l) => l.subject, cell: (l) => <Link href={`/van-thu/${l.id}`} className="text-primary hover:underline" onClick={(e) => e.stopPropagation()}>{l.subject}</Link> },
              { id: 'kind', header: 'Loại', value: (l) => l.kindLabel },
              { id: 'entity', header: 'Pháp nhân', value: (l) => l.entity },
              { id: 'by', header: 'Người lập', value: (l) => l.createdBy, cell: (l) => <span>{l.createdBy}{l.unit && <span className="block text-xs text-muted">{l.unit}</span>}</span> },
              { id: 'updated', header: 'Cập nhật', kind: 'date', value: (l) => l.updatedAt.slice(0, 10) },
            ])}
          />
        </CardContent>
      </Card>
    </>
  );
}
