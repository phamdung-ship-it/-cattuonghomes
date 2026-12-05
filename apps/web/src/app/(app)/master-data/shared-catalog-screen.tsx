'use client';

import { api, Badge, Button, DataTable, downloadXlsx, PageHeader, Tabs, type Column } from '@home/ui';
import { Download } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ScreenTabs } from '@/components/screen-tabs';
import { MasterTabs } from './master-data-screen';

type Tab = 'entities' | 'partners' | 'in' | 'out' | 'banks';
const TABS: { value: Tab; label: string }[] = [
  { value: 'partners', label: 'Đối tượng' }, { value: 'banks', label: 'Tài khoản ngân hàng' }, { value: 'in', label: 'Nhóm thu' }, { value: 'out', label: 'Nhóm chi' }, { value: 'entities', label: 'Pháp nhân' },
];
type Row = Record<string, unknown>;

/** Every page of a paged list: the catalogue is read whole so its codes can be copied into an import file. */
async function all(url: string) {
  const rows: Row[] = [];
  for (let page = 0; ; page++) {
    const r = await api<{ items: Row[]; total: number }>(`${url}${url.includes('?') ? '&' : '?'}page=${page}&size=100`);
    rows.push(...r.items);
    if (!r.items.length || rows.length >= r.total) return rows;
  }
}

const LOAD: Record<Tab, () => Promise<Row[]>> = {
  entities: () => all('/api/legal-entities'),
  partners: () => api<Row[]>('/api/partners'),
  in: () => all('/api/finance/cash-groups?direction=IN'),
  out: () => all('/api/finance/cash-groups?direction=OUT'),
  banks: () => api<Row[]>('/api/finance/cash/accounts'),
};
const text = (k: string) => (r: Row) => (r[k] as string | null) ?? '';
const COLUMNS: Record<Tab, Column<Row>[]> = {
  entities: [
    { id: 'code', header: 'Mã', kind: 'code', value: text('code') },
    { id: 'name', header: 'Tên pháp nhân', value: text('name') },
    { id: 'tax', header: 'Mã số thuế', value: text('taxCode') },
    { id: 'active', header: 'Đang hoạt động', kind: 'status', value: (r) => (r.active ? 'Đang dùng' : 'Ngừng'), cell: (r) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Đang dùng' : 'Ngừng'}</Badge> },
  ],
  partners: [
    { id: 'name', header: 'Tên đối tượng', value: text('name') },
    { id: 'short', header: 'Tên viết tắt', value: text('shortName') },
    { id: 'tax', header: 'Mã số thuế', value: text('taxCode') },
    { id: 'role', header: 'Vai trò', value: text('role') },
    { id: 'bank', header: 'Ngân hàng', value: (r) => [r.bank, r.branch].filter(Boolean).join(' – ') },
    { id: 'acc', header: 'Số tài khoản', value: text('accountNo') },
  ],
  in: [
    { id: 'code', header: 'Mã', kind: 'code', value: text('code') },
    { id: 'name', header: 'Tên nhóm dòng tiền', value: text('name') },
    { id: 'dir', header: 'Loại', value: (r) => (r.direction === 'IN' ? 'Thu' : 'Chi') },
    { id: 'parent', header: 'Nhóm cha', value: text('parentCode') },
    { id: 'active', header: 'Đang dùng', kind: 'status', value: (r) => (r.active ? 'Đang dùng' : 'Ngừng'), cell: (r) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Đang dùng' : 'Ngừng'}</Badge> },
  ],
  out: [
    { id: 'code', header: 'Mã', kind: 'code', value: text('code') },
    { id: 'name', header: 'Tên nhóm dòng tiền', value: text('name') },
    { id: 'dir', header: 'Loại', value: (r) => (r.direction === 'IN' ? 'Thu' : 'Chi') },
    { id: 'parent', header: 'Nhóm cha', value: text('parentCode') },
    { id: 'active', header: 'Đang dùng', kind: 'status', value: (r) => (r.active ? 'Đang dùng' : 'Ngừng'), cell: (r) => <Badge tone={r.active ? 'success' : 'neutral'}>{r.active ? 'Đang dùng' : 'Ngừng'}</Badge> },
  ],
  banks: [
    { id: 'bank', header: 'Ngân hàng', value: text('bank') },
    { id: 'number', header: 'Số tài khoản', kind: 'code', value: text('number') },
    { id: 'entity', header: 'Pháp nhân', value: (r) => { const e = r.entity as { code: string; name: string } | null; return e ? `${e.code} – ${e.name}` : ''; } },
    { id: 'project', header: 'Dự án', value: text('projectCode') },
  ],
};

/** L27 02/12: the lists every module picks from (đối tượng, tài khoản ngân hàng, nhóm thu, nhóm chi, pháp nhân), read by all, each exportable. */
export function SharedCatalogScreen() {
  const router = useRouter();
  const asked = useSearchParams().get('list') as Tab | null;
  const tab: Tab = asked && asked in LOAD ? asked : 'partners';
  const [rows, setRows] = useState<Row[]>();
  useEffect(() => {
    setRows(undefined);
    LOAD[tab]().then(setRows, () => setRows([]));
  }, [tab]);
  const cols = COLUMNS[tab];
  const label = TABS.find((t) => t.value === tab)!.label;
  const exportXlsx = () => rows && downloadXlsx(`Danh-muc-${tab}`, cols.map((c) => c.header), rows.map((r) => cols.map((c) => c.value!(r) as string | number)));
  return (
    <>
      <PageHeader title="Danh mục dùng chung" description={label} actions={<Button size="sm" disabled={!rows?.length} onClick={exportXlsx}><Download />Xuất Excel</Button>} />
      <ScreenTabs />
      <MasterTabs value="shared" />
      <Tabs className="mb-4" value={tab} onChange={(v) => router.replace(`/master-data?tab=tai-chinh&list=${v}`)} tabs={TABS} />
      {/* read only: each list is kept on its own screen (Pháp nhân, Nhóm dòng tiền, tài khoản ngân hàng); this page is for looking codes up. */}
      <DataTable columns={cols} rows={rows} loading={!rows} paging="local" rowKey={(r) => String(r.code ?? r.id ?? `${r.name}|${r.taxCode ?? ""}`)} emptyText="Chưa có dữ liệu" />
    </>
  );
}
