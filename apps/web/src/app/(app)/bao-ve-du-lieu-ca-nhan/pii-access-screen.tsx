'use client';

import { Badge, Button, Card, CardContent, CardHeader, DataTable, DatePicker, downloadXlsx, Field, formatDateTime, PageHeader, Tabs, toast, useList, type Column } from '@home/ui';
import { FileDown } from 'lucide-react';
import { useState } from 'react';

interface Row { id: string; at: string; user: string | null; username: string | null; positions: string[]; recordId: string | null; action: string; what: string; entity: string | null; project: string | null; ok: boolean; status: number; ip: string | null }
interface Page { items: Row[]; total: number; entities: { value: string; label: string; count: number }[]; users: { value: string; label: string }[] }

const COLUMNS: Column<Row>[] = [
  { id: 'at', header: 'Thời điểm', kind: 'datetime', sortable: true, value: (r) => r.at },
  { id: 'user', header: 'Người dùng', cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.user ?? 'Chưa đăng nhập'}</b><span className="text-xs text-muted">{r.positions.join(', ')}</span></span>, value: (r) => r.user },
  { id: 'record', header: 'Mã ẩn danh', kind: 'code', value: (r) => r.recordId?.slice(0, 8) ?? null },
  { id: 'action', header: 'Thao tác', value: (r) => r.action },
  { id: 'what', header: 'Trường', value: (r) => r.what },
  { id: 'project', header: 'Dự án', kind: 'code', optional: true, value: (r) => r.project },
  { id: 'result', header: 'Kết quả', kind: 'status', value: (r) => (r.ok ? 'Cho phép' : 'Bị chặn'), cell: (r) => <Badge tone={r.ok ? 'success' : 'danger'}>{r.ok ? 'Cho phép' : `Bị chặn · ${r.status}`}</Badge> },
  { id: 'ip', header: 'Địa chỉ máy', kind: 'code', value: (r) => r.ip },
];

/** As their «Bảo vệ dữ liệu cá nhân»: where personal data is kept and who read it, refused reads included. Read only. */
export function PiiAccessScreen() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const list = useList<Row, Page>('/api/pii-access', { id: 'at', dir: 'desc' }, { from: from || undefined, to: to || undefined });
  const stores = list.data?.entities ?? [];
  return (
    <>
      <PageHeader title="Bảo vệ dữ liệu cá nhân" description="Mọi lần xem, xuất dữ liệu cá nhân và mọi lần bị chặn đều được ghi lại." />
      <Card className="mb-5">
        <CardHeader title="Kho dữ liệu cá nhân" />
        <CardContent className="flex flex-wrap gap-2 text-sm">
          {stores.length ? stores.map((s) => <Badge key={s.value} tone="info">{s.label} · {s.count} lượt</Badge>) : <span className="text-muted">Chưa có lượt truy cập nào.</span>}
        </CardContent>
      </Card>
      <Tabs className="mb-4" tabs={[{ value: 'log', label: 'Nhật ký truy cập DLCN' }]} value="log" onChange={() => undefined} />
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Từ ngày" htmlFor="pii-from"><DatePicker id="pii-from" value={from} onChange={setFrom} clearable /></Field>
        <Field label="Đến ngày" htmlFor="pii-to"><DatePicker id="pii-to" value={to} onChange={setTo} clearable /></Field>
      </div>
      {/* read only: an access log is never edited. no search: people, action, result and dates are the filters. */}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={COLUMNS}
        rows={list.rows}
        rowKey={(r) => r.id}
        loading={list.loading}
        filters={[
          { id: 'user', label: 'Người', options: list.data?.users ?? [], ...list.filter('user') },
          { id: 'entity', label: 'Thao tác', options: stores.map((s) => ({ value: s.value, label: s.label })), ...list.filter('entity') },
          { id: 'result', label: 'Kết quả', options: [{ value: 'ok', label: 'Cho phép' }, { value: 'denied', label: 'Bị chặn' }], ...list.filter('result') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        actions={<Button size="sm" disabled={!list.data?.total} onClick={async () => { try { const rows = await list.all(); downloadXlsx('Nhat-ky-truy-cap-DLCN', ['Thời điểm', 'Người dùng', 'Vị trí', 'Mã ẩn danh', 'Thao tác', 'Trường', 'Dự án', 'Kết quả', 'Địa chỉ máy'], rows.map((r) => [formatDateTime(r.at), r.user, r.positions.join(', '), r.recordId?.slice(0, 8) ?? null, r.action, r.what, r.project, r.ok ? 'Cho phép' : `Bị chặn · ${r.status}`, r.ip])); } catch (e) { toast.error((e as Error).message); } }}><FileDown />Xuất Excel</Button>}
        emptyText="Chưa có lượt truy cập dữ liệu cá nhân nào trong khoảng này."
      />
    </>
  );
}
