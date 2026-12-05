'use client';

import { Badge, DataTable, PageHeader, useData, type Column } from '@home/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ScreenTabs } from '@/components/screen-tabs';

interface Library { key: string; name: string; content: string; projects: string[]; href: string | null; warn?: boolean }

const COLUMNS: Column<Library>[] = [
  { id: 'name', header: 'Thư viện', cell: (l) => (l.href ? <Link href={l.href} className="font-medium text-primary hover:underline">{l.name}</Link> : l.name) },
  { id: 'content', header: 'Nội dung', cell: (l) => (l.warn && l.href ? (
    <span className="flex flex-wrap items-center gap-2 text-danger">{l.content}<Link href={l.href} onClick={(e) => e.stopPropagation()} className="font-medium text-primary hover:underline">Khai báo ngày nghỉ năm nay</Link></span>
  ) : l.content) },
  { id: 'projects', header: 'Dự án đang dùng', cell: (l) => (l.projects.length ? <span className="flex flex-wrap gap-1">{l.projects.map((p) => <Badge key={p} tone="info">{p}</Badge>)}</span> : null) },
];

/** Spec 15.2 / mock-up «Thư viện cấp khối»: what every project inherits, one row per library, each opening where it is kept. */
export function LibraryScreen() {
  const router = useRouter();
  const { data, loading } = useData<Library[]>('/api/khoi/library');
  return (
    <>
      <PageHeader title="Thư viện cấp khối" />
      <ScreenTabs />
      {/* short list: seven shared libraries */}
      {/* read only: each row is a link to the screen where that library is kept and edited */}
      <DataTable columns={COLUMNS} rows={data ?? []} loading={loading} rowKey={(l) => l.key} onRowClick={(l) => l.href && router.push(l.href)} />
    </>
  );
}
