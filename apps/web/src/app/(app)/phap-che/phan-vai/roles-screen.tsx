'use client';

import { Badge, Card, CardContent, DataTable, PageHeader, useData, type Column } from '@home/ui';
import Link from 'next/link';
import { CsvButton, numbered, useQuickFind } from '@/lib/legal-table';

interface Account { id: string; name: string; username: string; employeeCode: string | null; unit: string; roles: string[]; status: 'ACTIVE' | 'DISABLED' }

export const LEGAL_ROLE_NAMES: Record<string, string> = {
  LD: 'Ban lãnh đạo', NDV: 'Người dùng tại đơn vị', NKY: 'Người có thẩm quyền ký', PCCV: 'Chuyên viên Pháp chế', PCTP: 'Trưởng phòng Pháp chế', QTHT: 'Quản trị hệ thống',
};

/** SCR-CM-13 «Tài khoản & phân vai», read only like the Khối's: the role follows the seat, granted on «Vị trí & người giữ». */
export function LegalRolesScreen() {
  const { data } = useData<Account[]>('/api/legal/roles');
  const find = useQuickFind(data);
  const rows = find.rows ?? [];
  const columns = numbered<Account>(rows, [
    { id: 'name', header: 'Họ tên', value: (r) => r.name },
    { id: 'username', header: 'Tên đăng nhập', kind: 'code', value: (r) => r.username },
    { id: 'code', header: 'Mã nhân sự', kind: 'code', value: (r) => r.employeeCode },
    { id: 'unit', header: 'Đơn vị', value: (r) => r.unit },
    { id: 'roles', header: 'Vai trò pháp chế', value: (r) => r.roles.map((v) => LEGAL_ROLE_NAMES[v] ?? v).join(', '), cell: (r) => <span className="flex flex-wrap gap-1">{r.roles.map((v) => <Badge key={v} tone={v === 'NDV' ? 'neutral' : 'info'}>{LEGAL_ROLE_NAMES[v] ?? v}</Badge>)}</span>, filter: false },
    { id: 'status', header: 'Trạng thái', kind: 'status', value: (r) => (r.status === 'ACTIVE' ? 'Hoạt động' : 'Đã khoá') },
  ]);
  return (
    <>
      <PageHeader title="Tài khoản & phân vai" />
      <Card>
        <CardContent>
          <p className="mb-3 text-sm text-muted">Tài khoản dùng chung với hệ thống. Vai trò đi theo vị trí người đó giữ, cấp ở <Link href="/vi-tri" className="text-primary hover:underline">Vị trí & người giữ</Link>. Mọi nhân viên là Người dùng tại đơn vị.</p>
          <DataTable rows={find.rows} loading={!data} rowKey={(r) => r.id} columns={columns} paging="local" search={find.search} actions={<CsvButton name="phan-vai-phap-che" columns={columns} rows={rows} />} emptyText="Không có dữ liệu." />
        </CardContent>
      </Card>
    </>
  );
}
