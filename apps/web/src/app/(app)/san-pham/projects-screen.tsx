'use client';

import { Button, DataTable, downloadXlsx, PageHeader, RowAction, Sheet, SheetContent, useList, type Column } from '@home/ui';
import { FileDown, FileUp, Grid3x3, Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { remember } from '@/lib/schedule';

interface Row { code: string; name: string; location: string; investor: string; kind: string; scale: string; units: number; available: number; sold: number }
/** The platform's project kinds (du-an/project-form KINDS) in their «Loại hình» words. */
const KIND: Record<string, string> = { XH: 'Nhà ở xã hội', TM: 'Nhà ở thương mại', HH: 'Hỗn hợp' };

/** «Danh mục dự án» as the Khối's sales app lists it; a row opens the project in a side panel, «Xem căn» its units. */
export function ProjectsScreen({ canCreate }: { canCreate: boolean }) {
  const list = useList<Row>('/api/sale/projects/catalog', { id: 'code', dir: 'asc' });
  const router = useRouter();
  const [shown, setShown] = useState<Row | null>(null);
  const open = (r: Row) => { remember(r.code); router.push('/san-pham'); };
  const first = list.paging.page * list.paging.pageSize;
  const cols: Column<Row>[] = [
    { id: 'stt', header: 'STT', kind: 'number', cell: (r) => first + (list.rows ?? []).indexOf(r) + 1 },
    { id: 'code', header: 'Mã dự án', kind: 'code', value: (r) => r.code, sortable: true },
    { id: 'name', header: 'Tên dự án', value: (r) => r.name, sortable: true },
    { id: 'investor', header: 'Chủ đầu tư', value: (r) => r.investor },
    { id: 'kind', header: 'Loại hình', value: (r) => KIND[r.kind] ?? r.kind },
    { id: 'units', header: 'Tổng số sản phẩm', kind: 'number', value: (r) => r.units },
    { id: 'location', header: 'Địa điểm', value: (r) => r.location },
    { id: 'available', header: 'Đang mở bán', kind: 'number', value: (r) => r.available },
    { id: 'sold', header: 'Đã bán', kind: 'number', value: (r) => r.sold },
    { id: 'act', header: '', kind: 'actions', cell: (r) => <RowAction label="Xem căn" icon={<Grid3x3 />} onClick={() => open(r)} /> },
  ];
  return (
    <>
      <PageHeader title="Danh mục dự án" description={list.data ? `${list.data.total} dự án` : undefined} actions={<>
        <Button size="sm" asChild><Link href="/nap-du-lieu"><FileUp />Nhập file</Link></Button>
        <Button size="sm" disabled={!list.rows?.length} onClick={() => downloadXlsx('Danh-muc-du-an', ['STT', 'Mã dự án', 'Tên dự án', 'Chủ đầu tư', 'Loại hình', 'Tổng số sản phẩm', 'Địa điểm', 'Đang mở bán', 'Đã bán'], (list.rows ?? []).map((r, i) => [first + i + 1, r.code, r.name, r.investor, KIND[r.kind] ?? r.kind, r.units, r.location, r.available, r.sold]))}><FileDown />Xuất file</Button>
        {canCreate && <Button size="sm" variant="primary" asChild><Link href="/tao-du-an"><Plus />Tạo dự án</Link></Button>}
      </>} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={list.rows} rowKey={(r) => r.code} loading={list.loading} paging={list.paging} sort={list.sort} onSortChange={list.onSortChange}
        search={{ ...list.search, placeholder: 'Tìm mã, tên, địa chỉ dự án…' }} onRowClick={setShown} emptyText="Chưa có dự án" />
      <Sheet open={!!shown} onOpenChange={(v) => !v && setShown(null)}>
        {shown && (
          <SheetContent title={`${shown.code} · ${shown.name}`} footer={<Button variant="primary" onClick={() => open(shown)}><Grid3x3 />Xem căn</Button>}>
            {/* Projects are kept in the platform catalogue; the sales app reads them. */}
            {([['Mã dự án', shown.code], ['Tên dự án', shown.name], ['Chủ đầu tư', shown.investor], ['Loại hình', KIND[shown.kind] ?? shown.kind], ['Địa điểm', shown.location], ['Tổng số sản phẩm', shown.units], ['Đang mở bán', shown.available], ['Đã bán', shown.sold], ['Thông tin quản lý khác', shown.scale]] as const).map(([k, v]) => (
              <div key={k} className="grid grid-cols-[11rem_1fr] gap-2 py-1 text-sm"><span className="text-muted">{k}</span><span>{v === '' ? '—' : v}</span></div>
            ))}
          </SheetContent>
        )}
      </Sheet>
    </>
  );
}
