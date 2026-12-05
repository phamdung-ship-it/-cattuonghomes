'use client';

import { Card, CardContent, DataTable, PageHeader, Skeleton, useData, type Column } from '@home/ui';

interface Matrix { roles: { code: string; name: string }[]; groups: { code: string; name: string; subsystem: string }[]; rights: { role: string; group: string; letters: string }[] }

const LETTER: Record<string, string> = { X: 'Xem', N: 'Nhập', K: 'Kiểm', D: 'Duyệt' };
const SUBSYSTEM: Record<string, string> = { CM: 'Dùng chung', HT: 'Hệ thống' };

/** SCR-CM-14 «Ma trận quyền»: legal role × function group, read from the rights each screen's API asks for. */
export function LegalMatrixScreen() {
  const { data } = useData<Matrix>('/api/legal/rights-matrix');
  if (!data) return <><PageHeader title="Ma trận quyền" /><Skeleton className="h-96" /></>;
  const cell = new Map(data.rights.map((r) => [`${r.role}|${r.group}`, r.letters]));
  const columns: Column<Matrix['groups'][number]>[] = [
    { id: 'subsystem', header: 'Phân hệ', value: (g) => SUBSYSTEM[g.subsystem] ?? g.subsystem },
    { id: 'name', header: 'Nhóm chức năng', value: (g) => g.name },
    ...data.roles.map((r): Column<Matrix['groups'][number]> => ({ id: r.code, header: r.code, kind: 'status', filter: false, cell: (g) => { const v = cell.get(`${r.code}|${g.code}`) ?? ''; return v ? <span className="font-semibold text-primary" title={[...v].map((c) => LETTER[c]).join(', ')}>{v}</span> : <span className="text-faint">·</span>; } })),
  ];
  return (
    <>
      <PageHeader title="Ma trận quyền" />
      <Card>
        <CardContent>
          <p className="mb-3 text-sm text-muted">X = Xem · N = Nhập/lập · K = Kiểm tra · D = Duyệt. Quyền theo hồ sơ (Mật, Hạn chế) cấp riêng từng hồ sơ.</p>
          {/* short list: a dozen function groups. no search: the groups are the whole matrix. */}
          <DataTable columns={columns} rows={data.groups} rowKey={(g) => g.code} emptyText="Chưa có nhóm chức năng" />
        </CardContent>
      </Card>
    </>
  );
}
