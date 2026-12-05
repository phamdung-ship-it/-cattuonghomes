'use client';

import { Badge, DataTable, PageHeader, RowAction, useData, type Column } from '@home/ui';
import { ExternalLink, ListTree } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { MasterTabs } from './master-data-screen';
import { ScreenTabs } from '@/components/screen-tabs';

interface Catalog { code: string; name: string; owner: string; mainTables: string; expectedMain: number | null; expectedSub: number | null; section: string; lists: number; items: number; empty: number; href: string | null; ours: number | null }

/** SCR-CM-09: the Khối's 14 shared catalogues, who owns each, how many values they count and how many we hold. */
export function CatalogsScreen() {
  const router = useRouter();
  const { data } = useData<Catalog[]>('/api/md-catalogs');
  const columns: Column<Catalog>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (c) => c.code },
    { id: 'name', header: 'Bảng mã', cell: (c) => <span className="flex flex-col"><b className="text-navy">{c.name}</b><span className="text-xs text-muted">{c.section}</span></span> },
    { id: 'owner', header: 'Chủ quản', value: (c) => c.owner || null },
    { id: 'count', header: 'Số giá trị (chính + phụ)', kind: 'number', value: (c) => `${c.expectedMain ?? 0} + ${c.expectedSub ?? 0}` },
    { id: 'lists', header: 'Bảng mã con', kind: 'number', value: (c) => (c.lists ? `${c.lists} bảng · ${c.items} giá trị` : null) },
    { id: 'ours', header: 'Đang có trên ERP Home', cell: (c) => (c.href ? <Link href={c.href} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{c.ours !== null ? `${c.ours.toLocaleString('vi-VN')} dòng` : 'Mở danh mục'}</Link> : <span className="text-xs text-muted">Chỉ bảng mã con</span>) },
    { id: 'state', header: 'Cần xác nhận', kind: 'status', cell: (c) => (c.empty ? <Badge tone="warning">{c.empty} bảng mã chưa có giá trị</Badge> : <Badge tone="success">Đủ</Badge>) },
    { id: 'act', header: '', kind: 'actions', cell: (c) => (
      <span className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <RowAction label="Xem giá trị" icon={<ListTree />} onClick={() => router.push(`/master-data/${c.code}`)} />
        {c.href && <RowAction label="Mở màn quản lý" icon={<ExternalLink />} onClick={() => router.push(c.href!)} />}
      </span>
    ) },
  ];
  return (
    <>
      <PageHeader title="Danh mục dùng chung" description="Phiên bản danh mục v1" />
      <ScreenTabs />
      <MasterTabs value="catalogs" />
      {/* short list: the fixed fourteen MD-01…MD-14 catalogues */}
      <DataTable columns={columns} rows={data} rowKey={(c) => c.code} loading={!data} onRowClick={(c) => router.push(`/master-data/${c.code}`)} emptyText="Chưa nạp danh mục dùng chung" />
    </>
  );
}
