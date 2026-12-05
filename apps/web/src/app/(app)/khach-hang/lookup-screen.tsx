'use client';

import { DataTable, PageHeader, RowAction, useList, type Column } from '@home/ui';
import { UserRound } from 'lucide-react';
import { useRouter } from 'next/navigation';

interface Row { id: string; code: string; name: string; phone: string; idNo: string; bookings: number; contracts: number }

/** «Tra cứu hồ sơ 360°» of the Khối's sales app: one box finds the customer by unit, name, phone, code or contract number. */
export function LookupScreen() {
  const router = useRouter();
  const list = useList<Row>('/api/sale/customers', { id: 'name', dir: 'asc' });
  const typed = !!list.search.value.trim();
  const open = (c: Row) => router.push(`/khach-hang/${c.id}`);
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã khách hàng', kind: 'code', value: (c) => c.code },
    { id: 'name', header: 'Họ tên', value: (c) => c.name },
    { id: 'phone', header: 'Điện thoại', value: (c) => c.phone },
    { id: 'idNo', header: 'Số CCCD / hộ chiếu', kind: 'code', value: (c) => c.idNo },
    { id: 'bookings', header: 'Giữ chỗ', kind: 'number', value: (c) => c.bookings },
    { id: 'contracts', header: 'Hợp đồng', kind: 'number', value: (c) => c.contracts },
    { id: 'act', header: '', kind: 'actions', cell: (c) => <RowAction label="Mở hồ sơ 360°" icon={<UserRound />} onClick={() => open(c)} /> },
  ];
  return (
    <>
      <PageHeader title="Tra cứu hồ sơ 360°" description="Nhập mã căn, họ tên, số điện thoại, mã khách hàng hoặc số hợp đồng — mở toàn bộ giao dịch, hợp đồng, thanh toán, bàn giao, cấp sổ, CSKH." />
      <DataTable columns={cols} rows={typed ? list.rows : []} rowKey={(c) => c.id} loading={typed && list.loading} paging={{ ...list.paging, total: typed ? list.paging.total : 0 }} onRowClick={open}
        search={{ ...list.search, placeholder: 'Mã căn, họ tên, số điện thoại, mã khách hàng, số hợp đồng…' }}
        emptyText={typed ? 'Không tìm thấy khách hàng' : 'Gõ vào ô tìm để tra cứu'} />
    </>
  );
}
