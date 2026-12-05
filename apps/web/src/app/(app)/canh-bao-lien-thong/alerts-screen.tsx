'use client';

import { Badge, DataTable, RowAction, Skeleton, StatCard, useData, type Tone } from '@home/ui';
import { ExternalLink, Info, ShieldAlert, Siren, TriangleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';
import { vnDate } from '@/lib/schedule';

type Level = 'RED' | 'YELLOW' | 'INFO';
interface Alert { key: string; rule: string; ruleLabel: string; source: string; level: Level; title: string; detail: string; dueOn: string | null; link: string; refKind: string | null; refId: string }
interface Data { levels: Record<Level, string>; items: Alert[] }

const TONE: Record<Level, Tone> = { RED: 'danger', YELLOW: 'warning', INFO: 'info' };

/** «Cảnh báo từ các sổ»: one list of what is late or running out across every legal register (Home's addition to SCR-P06-02). */
export function AlertsScreen({ canCard }: { canCard: boolean }) {
  const router = useRouter();
  const { data } = useData<Data>('/api/legal/alerts');
  const [level, setLevel] = useState<Level | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const find = useQuickFind(data?.items.filter((a) => (!level || a.level === level) && (!sources.length || sources.includes(a.source))));
  if (!data) return <Skeleton className="h-96" />;
  const n = (l: Level) => data.items.filter((a) => a.level === l).length;
  const pick = (l: Level) => () => setLevel((cur) => (cur === l ? null : l));
  const rows = find.rows ?? [];
  const card = (a: Alert) => router.push(`/the-rui-ro?new=${a.refKind}:${a.refId}&title=${encodeURIComponent(`${a.ruleLabel}: ${a.title}`.slice(0, 300))}`);
  const columns = numbered<Alert>(rows, [
    { id: 'level', header: 'Mức', kind: 'status', cell: (a) => <Badge tone={TONE[a.level]}>{data.levels[a.level]}</Badge>, value: (a) => data.levels[a.level] },
    { id: 'rule', header: 'Cảnh báo', cell: (a) => <div><div className="font-medium text-navy">{a.ruleLabel}</div><div className="text-xs text-muted">{a.source}</div></div>, value: (a) => a.ruleLabel },
    { id: 'title', header: 'Hồ sơ', cell: (a) => <div className="min-w-0"><div className="truncate">{a.title}</div><div className="text-xs text-muted">{a.detail}</div></div>, value: (a) => a.title },
    { id: 'due', header: 'Hạn', cell: (a) => (a.dueOn ? vnDate(a.dueOn) : '—'), value: (a) => a.dueOn ?? '' },
    { id: 'act', header: '', kind: 'actions', cell: (a) => (
      <span className="flex justify-end" onClick={(e) => e.stopPropagation()}>
        <RowAction label="Mở hồ sơ" icon={<ExternalLink />} onClick={() => router.push(a.link)} />
        {canCard && a.refKind && <RowAction label="Lập thẻ rủi ro" icon={<ShieldAlert />} onClick={() => card(a)} />}
      </span>
    ) },
  ]);
  return (
    <>
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tất cả cảnh báo" value={String(data.items.length)} icon={ShieldAlert} tone="neutral" onClick={() => setLevel(null)} active={!level} />
        <StatCard label="Mức đỏ" value={String(n('RED'))} icon={Siren} tone="danger" onClick={pick('RED')} active={level === 'RED'} />
        <StatCard label="Mức vàng" value={String(n('YELLOW'))} icon={TriangleAlert} tone="warning" onClick={pick('YELLOW')} active={level === 'YELLOW'} />
        <StatCard label="Thông tin" value={String(n('INFO'))} icon={Info} tone="info" onClick={pick('INFO')} active={level === 'INFO'} />
      </div>
      <DataTable
        filters={[{ id: 'source', label: 'Nguồn', options: [...new Set(data.items.map((a) => a.source))].map((s) => ({ value: s, label: s })), value: sources, onChange: setSources }]}
        search={find.search}
        actions={<CsvButton name="canh-bao" columns={columns} rows={rows} />}
        columns={columns}
        rows={rows} paging="local" rowKey={(a) => a.key} onRowClick={(a) => router.push(a.link)}
        emptyText="Không có cảnh báo nào" />
    </>
  );
}
