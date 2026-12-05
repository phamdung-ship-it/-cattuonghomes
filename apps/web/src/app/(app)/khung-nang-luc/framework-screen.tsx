'use client';

import { Badge, DataTable, PageHeader, Skeleton, Tabs, useData, type Column } from '@home/ui';
import { ScreenTabs } from '@/components/screen-tabs';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { Framework, Seat, Shared } from '@/lib/competency';

/** Phụ lục A: the level each seat needs in the nine shared competencies, its specialist ones, and the dictionary. */
export function FrameworkScreen() {
  const router = useRouter();
  const { data } = useData<Framework>('/api/competency/framework');
  const [tab, setTab] = useState<'seats' | 'dictionary'>('seats');
  if (!data) return <><PageHeader title="Khung năng lực" /><Skeleton className="h-96" /></>;
  const cols: Column<Seat>[] = [
    { id: 'seat', header: 'Vị trí', cell: (p) => <div><div className="font-medium text-navy">{p.title}{!Object.values(p.levels).some(Boolean) && !p.specialist.some((x) => x.level > 0) && <Badge tone="warning" className="ml-2">Chưa thiết lập</Badge>}</div><div className="text-xs text-muted">{p.code}</div></div> },
    ...data.shared.map((c): Column<Seat> => ({ id: c.code, header: c.name, kind: 'number', value: (p) => (p.levels[c.id] ? String(p.levels[c.id]) : '–') })),
    { id: 'pro', header: 'Chuyên môn', kind: 'number', value: (p) => String(p.specialist.filter((s) => s.level > 0).length) },
  ];
  const dictCols: Column<Shared>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (c) => c.code },
    { id: 'name', header: 'Năng lực', cell: (c) => <div><div className="font-medium text-navy">{c.name}</div><div className="text-xs text-muted">{c.definition}</div></div> },
    ...(['2', '3', '4'] as const).map((l): Column<Shared> => ({ id: `l${l}`, header: `Mức ${l}`, cell: (c) => <span className="text-xs">{c.levels[l]}</span> })),
  ];
  return (
    <>
      <PageHeader title="Khung năng lực" />
      <ScreenTabs />
      <div className="mb-3"><Tabs tabs={[{ value: 'seats', label: 'Theo vị trí' }, { value: 'dictionary', label: 'Từ điển năng lực' }]} value={tab} onChange={setTab} /></div>
      {/* read only: a seat's levels, job description and specialist competencies are edited on its own page */}
      {tab === 'seats'
        ? <DataTable columns={cols} rows={data.positions} paging="local" rowKey={(p) => p.code} onRowClick={(p) => router.push(`/khung-nang-luc/${p.code}`)} />
        : <DataTable columns={dictCols} rows={data.shared} rowKey={(c) => c.id} />}
    </>
  );
}
