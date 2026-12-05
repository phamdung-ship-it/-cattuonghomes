'use client';

import { Badge, Button, DataTable, downloadXlsx, PageHeader, useData, type Column } from '@home/ui';
import { Download } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { vnDate } from '@/lib/schedule';

interface Row {
  userId: string; code: string; name: string; gender: string; birthDate: string | null; idNumber: string; address: string; education: string; joinedOn: string | null;
  position: string; department: string; contractKind: string; contractNo: string; contractFrom: string | null; contractTo: string | null; insuranceNo: string; leftOn: string | null; leaveReason: string; state: string;
}
const d = (v: string | null) => (v ? vnDate(v) : null);
const COLS: [string, string, (r: Row) => string | null][] = [
  ['code', 'Mã NV', (r) => r.code], ['name', 'Họ và tên', (r) => r.name], ['gender', 'Giới tính', (r) => r.gender], ['birth', 'Ngày sinh', (r) => d(r.birthDate)],
  ['id', 'Số CCCD', (r) => r.idNumber], ['address', 'Nơi cư trú', (r) => r.address], ['edu', 'Trình độ', (r) => r.education], ['joined', 'Ngày vào làm', (r) => d(r.joinedOn)],
  ['position', 'Vị trí việc làm', (r) => r.position], ['dept', 'Bộ phận', (r) => r.department], ['kind', 'Loại hợp đồng', (r) => r.contractKind], ['no', 'Số HĐ', (r) => r.contractNo],
  ['from', 'HĐ từ ngày', (r) => d(r.contractFrom)], ['to', 'HĐ đến ngày', (r) => d(r.contractTo)], ['ins', 'Số sổ BHXH', (r) => r.insuranceNo], ['left', 'Ngày nghỉ việc', (r) => d(r.leftOn)], ['reason', 'Lý do nghỉ', (r) => r.leaveReason],
];

/** HS02 «Sổ quản lý lao động» of the Khối's HCNS app, the labour book the law asks for: one line per person. */
export function LabourBook() {
  const router = useRouter();
  const { data, loading } = useData<Row[]>('/api/ops-reports/labour-book');
  const cols: Column<Row>[] = [
    ...COLS.map(([id, header, value]): Column<Row> => ({ id, header, value, kind: id === 'code' ? 'code' : ['birth', 'joined', 'from', 'to', 'left'].includes(id) ? 'date' : 'text', optional: ['edu', 'reason', 'left'].includes(id) })),
    { id: 'state', header: 'Tình trạng', kind: 'status', value: (r) => r.state, cell: (r) => <Badge tone={r.state === 'Đã nghỉ' ? 'neutral' : 'success'}>{r.state}</Badge> },
  ];
  const exportXlsx = () => data && downloadXlsx('so-quan-ly-lao-dong', [...COLS.map((c) => c[1]), 'Tình trạng'], data.map((r) => [...COLS.map((c) => c[2](r)), r.state]));
  return (
    <>
      <PageHeader title="Sổ quản lý lao động" description={data && `${data.filter((r) => r.state !== 'Đã nghỉ').length} người đang làm · ${data.length} người trong sổ`} actions={<Button size="sm" onClick={exportXlsx}><Download />Xuất Excel</Button>} />
      {/* read only: a row opens the person's staff file, where the details are corrected. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={cols} rows={data} loading={loading} paging="local" rowKey={(r) => r.userId} onRowClick={(r) => router.push(`/ho-so-nhan-su/${r.userId}`)} emptyText="Chưa có ai trong sổ" />
    </>
  );
}
