'use client';

import { Badge, Button, DataTable, DatePicker, formatAgo, formatDateTime, PageHeader, RecordSheet, RowAction, SearchSelect, Sheet, Tabs, useList, type Column, type Option, type Page, type Tone } from '@home/ui';
import { Eye, FileSpreadsheet } from 'lucide-react';
import { useState } from 'react';
import { loadPeople, useSeatTitles } from '@/lib/people';

interface Entry {
  id: string;
  at: string;
  userName: string | null;
  positions: string[];
  method: string;
  path: string;
  what: string;
  status: number;
  ip: string | null;
  kind: string;
  entity: string | null;
  recordId: string | null;
  project: string | null;
  fields: string[];
}
interface Log extends Page<Entry> { entities: { value: string; label: string; count: number }[]; projects: Option[] }

const METHOD_OPTIONS = [{ value: 'POST', label: 'Thêm / thao tác' }, { value: 'PATCH', label: 'Sửa' }, { value: 'DELETE', label: 'Xoá' }];
const RESULT_OPTIONS = [{ value: 'ok', label: 'Thành công' }, { value: 'denied', label: 'Bị từ chối' }];
// Their four tabs, read off the one log: changes, sign-ins and sessions, refused calls, the assistant; sensitive reads last.
type Tab = 'WRITE' | 'SYSTEM' | 'BLOCK' | 'AI' | 'READ';
const TABS: { value: Tab; label: string }[] = [
  { value: 'WRITE', label: 'Nhật ký thay đổi' }, { value: 'SYSTEM', label: 'Nhật ký hệ thống' }, { value: 'BLOCK', label: 'Lịch sử chặn' }, { value: 'AI', label: 'Nhật ký AI' }, { value: 'READ', label: 'Truy cập dữ liệu nhạy cảm' },
];
const TAB_QUERY: Record<Tab, Record<string, string>> = {
  WRITE: { kind: 'WRITE' }, SYSTEM: { path: '/auth/', noise: 'yes' }, BLOCK: { result: 'denied', noise: 'yes' }, AI: { path: '/ask', noise: 'yes' }, READ: { kind: 'READ' },
};
const tone = (status: number): Tone => (status < 300 ? 'success' : status < 500 ? 'warning' : 'danger');

const columns = (seats: (codes: string[]) => string, open: (e: Entry) => void): Column<Entry>[] => [
  { id: 'at', header: 'Thời điểm', kind: 'datetime', sortable: true, value: (e) => e.at, cell: (e) => <span className="flex flex-col"><span>{formatDateTime(e.at)}</span><span className="text-xs text-muted">{formatAgo(e.at)}</span></span> },
  { id: 'user', header: 'Người dùng', value: (e) => e.userName ?? 'Chưa đăng nhập' },
  { id: 'positions', header: 'Vai trò', value: (e) => seats(e.positions) },
  { id: 'project', header: 'Dự án', value: (e) => e.project },
  { id: 'what', header: 'Thao tác', value: (e) => e.what },
  { id: 'record', header: 'Mã bản ghi', kind: 'code', value: (e) => (e.entity ? `${e.entity}${e.recordId ? ` · ${e.recordId.slice(0, 8)}` : ''}` : null) },
  { id: 'fields', header: 'Trường thay đổi', value: (e) => e.fields.join(', ') || null },
  { id: 'status', header: 'Kết quả', kind: 'status', cell: (e) => <Badge tone={tone(e.status)}>{e.status < 300 ? 'Thành công' : `Bị từ chối · ${e.status}`}</Badge> },
  { id: 'act', header: '', kind: 'actions', cell: (e) => <RowAction label="Chi tiết" icon={<Eye />} onClick={() => open(e)} /> },
];

/** SCR-CM-13 «Tra cứu nhật ký». Read only: nobody edits or deletes the log, not even an admin. */
export function AuditScreen() {
  const [tab, setKind] = useState<Tab>('WRITE');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [user, setUser] = useState<{ id: string; label: string } | null>(null);
  const fixed = { ...TAB_QUERY[tab], from: from || undefined, to: to || undefined, user: user?.id };
  const list = useList<Entry, Log>('/api/audit-log', { id: 'at', dir: 'desc' }, fixed);
  const seats = useSeatTitles();
  const [open, setOpen] = useState<Entry | null>(null);
  const exportXlsx = () => {
    const p = new URLSearchParams(Object.entries({ ...fixed, q: list.search.value || undefined, entity: list.filter('entity').value.join(','), project: list.filter('project').value.join(','), method: list.filter('method').value.join(','), result: list.filter('result').value.join(',') }).filter(([, v]) => v) as [string, string][]);
    window.location.href = `/api/audit-log/xlsx?${p}`;
  };
  return (
    <>
      <PageHeader title="Tra cứu nhật ký" actions={<Button size="sm" onClick={exportXlsx}><FileSpreadsheet />Xuất Excel</Button>} />
      <Tabs className="mb-4" value={tab} onChange={setKind} tabs={TABS} />
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <span className="w-40"><DatePicker value={from} onChange={setFrom} placeholder="Từ ngày" clearable /></span>
        <span className="w-40"><DatePicker value={to} onChange={setTo} placeholder="Đến ngày" clearable /></span>
        {(from || to) && <Button size="sm" variant="ghost" onClick={() => { setFrom(''); setTo(''); }}>Xóa bộ lọc</Button>}
        <span className="w-64"><SearchSelect value={user?.id ?? null} label={user?.label} load={loadPeople} placeholder="Người dùng" clearable onChange={(v, o) => setUser(v && o ? { id: v, label: o.label } : null)} /></span>
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns(seats, setOpen)}
        rows={list.rows}
        rowKey={(e) => e.id}
        loading={list.loading}
        onRowClick={setOpen}
        search={{ ...list.search, placeholder: 'Tìm người làm, đường dẫn, mã bản ghi…' }}
        filters={[
          { id: 'project', label: 'Dự án', options: list.data?.projects ?? [], ...list.filter('project') },
          { id: 'entity', label: 'Mã loại bản ghi', options: (list.data?.entities ?? []).map((e) => ({ value: e.value, label: `${e.label === 'Hệ thống' ? e.value : e.label} (${e.count})` })), ...list.filter('entity') },
          { id: 'method', label: 'Thao tác', options: METHOD_OPTIONS, ...list.filter('method') },
          { id: 'result', label: 'Kết quả', options: RESULT_OPTIONS, ...list.filter('result') },
          { id: 'noise', label: 'Gồm cả', options: [{ value: 'yes', label: 'Đọc dữ liệu, đăng nhập' }], ...list.filter('noise') },
        ]}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        emptyText="Chưa có thao tác nào"
      />
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        {open && (
          <RecordSheet title={open.what} description={formatDateTime(open.at)} readOnly onDone={() => setOpen(null)}>
            <dl className="grid grid-cols-[9rem_1fr] gap-x-3 gap-y-1.5 text-sm">
              <dt className="text-muted">Người dùng</dt><dd>{open.userName ?? 'Chưa đăng nhập'}</dd>
              <dt className="text-muted">Vị trí đang dùng</dt><dd>{seats(open.positions) || '—'}</dd>
              <dt className="text-muted">Dự án</dt><dd>{open.project ?? '—'}</dd>
              <dt className="text-muted">Đối tượng</dt><dd>{open.entity ?? '—'}</dd>
              <dt className="text-muted">Mã bản ghi</dt><dd className="break-all">{open.recordId ?? '—'}</dd>
              <dt className="text-muted">Trường đã gửi</dt><dd>{open.fields.join(', ') || '—'}</dd>
              <dt className="text-muted">Kết quả</dt><dd><Badge tone={tone(open.status)}>{open.status < 300 ? 'Thành công' : `Bị từ chối · ${open.status}`}</Badge></dd>
              <dt className="text-muted">Chi tiết kỹ thuật</dt><dd className="break-all text-xs text-text-2">{open.method} {open.path}{open.ip ? ` · ${open.ip}` : ''}</dd>
            </dl>
          </RecordSheet>
        )}
      </Sheet>
    </>
  );
}
