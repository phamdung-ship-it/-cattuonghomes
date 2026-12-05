'use client';

import { Badge, Button, DataTable, DatePicker, ExcelImportSheet, PageHeader, Sheet, useList, type Column, type Page } from '@home/ui';
import { ArrowLeft, Download, ExternalLink, FileUp } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { vnDate } from '@/lib/schedule';

interface Item { id: string; listCode: string; code: string; name: string; shortName: string; description: string; validFrom: string | null; validTo: string | null; source: string; reliability: string; needsConfirmation: boolean }
interface Catalog extends Page<Item> {
  catalog: { code: string; name: string; owner: string; mainTables: string; subTables: string; href: string | null; ours: number | null };
  lists: { code: string; name: string; description: string; items: number }[];
}
const RELIABILITY: Record<string, string> = { VB_GOC: 'Văn bản gốc', DA_DOI_CHIEU: 'Đã đối chiếu', CAN_CU: 'Có căn cứ', NHAP_TRUC_TIEP: 'Nhập trực tiếp', QUY_UOC_NB: 'Quy ước nội bộ', SUY_LUAN: 'Suy luận' };

/** SCR-CM-09 values page: one catalogue's code lists, values valid on the reference day. */
export function CatalogScreen({ code, canImport }: { code: string; canImport: boolean }) {
  const [on, setOn] = useState('');
  const [importing, setImporting] = useState(false);
  const list = useList<Item, Catalog>(`/api/md-catalogs/${code}`, { id: 'listCode', dir: 'asc' }, { on: on || undefined });
  const c = list.data?.catalog;
  const name = new Map((list.data?.lists ?? []).map((l) => [l.code, l.name]));
  // read only: values change in bulk through «Nhập từ Excel», keyed by list and code.
  const columns: Column<Item>[] = [
    { id: 'code', header: 'Mã', kind: 'code', sortable: true, value: (i) => i.code },
    { id: 'name', header: 'Tên', cell: (i) => <span className="flex flex-col"><span>{i.name}</span>{i.description && <span className="text-xs text-muted">{i.description}</span>}</span> },
    { id: 'shortName', header: 'Tên ngắn', value: (i) => i.shortName || null },
    { id: 'listCode', header: 'Mã danh mục phụ', sortable: true, value: (i) => `${i.listCode} · ${name.get(i.listCode) ?? ''}` },
    { id: 'valid', header: 'Hiệu lực từ – đến', value: (i) => (i.validFrom || i.validTo ? `${vnDate(i.validFrom)} – ${i.validTo ? vnDate(i.validTo) : 'nay'}` : null) },
    { id: 'source', header: 'Nguồn', optional: true, value: (i) => i.source || null },
    { id: 'reliability', header: 'Độ tin cậy', kind: 'status', cell: (i) => (i.needsConfirmation ? <Badge tone="warning">Cần xác nhận</Badge> : <Badge tone="neutral">{RELIABILITY[i.reliability] ?? i.reliability}</Badge>) },
  ];
  return (
    <>
      <PageHeader title={c ? `${c.code} · ${c.name}` : code} description={c?.owner ? `Chủ quản: ${c.owner}` : undefined} actions={<>
        <Button size="sm" variant="ghost" asChild><Link href="/master-data"><ArrowLeft />Danh mục dùng chung</Link></Button>
        {list.data && list.data.lists.length > 0 && <Button size="sm" asChild><a href={`/api/md-catalogs/${code}/import/template`} download><Download />Xuất Excel</a></Button>}
        {canImport && list.data && list.data.lists.length > 0 && <Button size="sm" onClick={() => setImporting(true)}><FileUp />Nhập từ Excel</Button>}
        {c?.href && <Button size="sm" asChild><Link href={c.href}><ExternalLink />{c.ours !== null ? `${c.ours.toLocaleString('vi-VN')} dòng trên ERP Home` : 'Mở danh mục'}</Link></Button>}
      </>} />
      <DataTable columns={columns} rows={list.rows} rowKey={(i) => i.id} loading={list.loading}
        search={{ ...list.search, placeholder: 'Tìm mã, tên (có dấu hoặc không dấu)…' }}
        filters={[{ id: 'list', label: 'Bảng', options: (list.data?.lists ?? []).map((l) => ({ value: l.code, label: `${l.name} (${l.items})`, hint: l.code })), ...list.filter('list') }]}
        actions={<span className="w-44"><DatePicker value={on} onChange={setOn} placeholder="Ngày tham chiếu" clearable /></span>}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText={list.data?.lists.length ? 'Không có giá trị hợp lệ' : 'Danh mục này chỉ có bảng chính, mở màn quản lý ở trên'} />
      <Sheet open={importing} onOpenChange={setImporting}>
        {importing && <ExcelImportSheet title={`Nhập giá trị ${code} từ Excel`} description="File mẫu là các giá trị đang có. Dòng trùng Mã bảng và Mã thì cập nhật, dòng khác thành giá trị mới." base={`/api/md-catalogs/${code}/import`} onDone={() => { setImporting(false); list.reload(); }} />}
      </Sheet>
    </>
  );
}
