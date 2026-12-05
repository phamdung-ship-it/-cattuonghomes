'use client';

import { Badge, Button, DataTable, downloadXlsx, PageHeader, Tabs, useData, type Column } from '@home/ui';
import { FileSpreadsheet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { ASBUILT } from '@/lib/design-track';
import { useProject } from '@/lib/schedule';
import type { CatalogueRow } from '../ban-ve/catalogue-screen';
import { ScreenTabs } from '@/components/screen-tabs';

type Tab = 'MISSING' | 'WAITING' | 'DONE';

/** SCR-T2-11 «Hồ sơ hoàn công»: for each sheet, which approved changes a Rev already shows and which are still missing. */
export function AsBuiltScreen() {
  const project = useProject();
  const { data } = useData<CatalogueRow[]>(project.code ? `/api/projects/${project.code}/drawing-catalogue` : null);
  const [tab, setTab] = useState<Tab>('MISSING');
  const rows = (data ?? []).filter((r) => r.asBuiltState === tab);
  const count = (t: Tab) => (data ?? []).filter((r) => r.asBuiltState === t).length;
  const columns: Column<CatalogueRow>[] = [
    { id: 'code', header: 'Số hiệu', kind: 'code', value: (r) => r.code },
    { id: 'name', header: 'Tên bản vẽ', value: (r) => r.name },
    { id: 'discipline', header: 'Bộ môn', filter: true, value: (r) => r.discipline },
    { id: 'rev', header: 'Rev mới nhất', kind: 'code', value: (r) => r.revision },
    { id: 'asBuilt', header: 'Rev hoàn công', kind: 'code', value: (r) => r.asBuilt },
    { id: 'state', header: 'Tình trạng hoàn công', kind: 'status', cell: (r) => <Badge tone={ASBUILT[r.asBuiltState]!.tone}>{ASBUILT[r.asBuiltState]!.label}</Badge> },
    { id: 'counts', header: 'Thay đổi: tổng / đã thể hiện / còn thiếu', kind: 'number', value: (r) => `${r.changes.total} / ${r.changes.shown} / ${r.changes.missing}` },
    { id: 'list', header: 'Từng thay đổi', cell: (r) => <div className="flex flex-wrap gap-1">{r.changes.list.map((c) => <Link key={c.id} href={`/thay-doi-thiet-ke?project=${project.code}&change=${c.id}`} onClick={(e) => e.stopPropagation()}><Badge tone={c.shown ? 'success' : 'danger'}>Số {c.number}</Badge></Link>)}</div> },
  ];
  const exportXlsx = () => downloadXlsx('ho-so-hoan-cong', ['Số hiệu', 'Tên bản vẽ', 'Bộ môn', 'Rev mới nhất', 'Rev hoàn công', 'Tình trạng', 'Tổng thay đổi', 'Đã thể hiện', 'Còn thiếu'],
    (data ?? []).filter((r) => r.asBuiltState !== 'NONE').map((r) => [r.code, r.name, r.discipline, r.revision, r.asBuilt ?? '', ASBUILT[r.asBuiltState]!.label, r.changes.total, r.changes.shown, r.changes.missing]));
  return (
    <>
      <PageHeader title="Hồ sơ hoàn công" description={project.current ? project.current.displayName ?? project.current.name : undefined} actions={<Button onClick={exportXlsx}><FileSpreadsheet />Xuất Excel</Button>} />
      <ScreenTabs />
      <Tabs className="mb-4" tabs={(['MISSING', 'WAITING', 'DONE'] as Tab[]).map((t) => ({ value: t, label: ASBUILT[t]!.label, count: count(t) }))} value={tab} onChange={setTab} />
      {/* read only: as-built Revs are added on the drawing catalogue */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={data ? rows : undefined} rowKey={(r) => r.code} loading={!data} paging="local" emptyText={tab === 'MISSING' ? 'Không còn thay đổi nào chưa thể hiện' : 'Không có bản vẽ'} />
    </>
  );
}
