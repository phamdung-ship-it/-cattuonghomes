'use client';

import { Badge, Button, DataTable, DatePicker, downloadXlsx, RowAction, useList, type Tone } from '@home/ui';
import { Download, FileText, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { EntrySheet, journalColumns, SOURCE, statementLink, TotalsStrip, vnDate, type JournalRow, type JournalTotals } from './journal';

interface JournalPage { items: JournalRow[]; total: number; totals: JournalTotals; entities: { code: string; name: string }[]; can: { write: boolean }; openNotes: number }

/** «Nhật ký chung»: every movement of buyer debt, newest first; a hand line opens for editing, any other line opens its unit. */
export function JournalTab({ project }: { project: string }) {
  const router = useRouter();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const list = useList<JournalRow, JournalPage>('/api/sale/journal', { id: 'on', dir: 'desc' }, { project: project || undefined, from: from || undefined, to: to || undefined });
  const [open, setOpen] = useState<JournalRow | 'new' | null>(null);
  const data = list.data;
  const exportRows = () => downloadXlsx('Nhat-ky-chung-cong-no', ['Ngày', 'Mã căn', 'Khách hàng', 'Pháp nhân', 'Diễn giải', 'TK Nợ', 'TK Có', 'Tiền nhà phải thu', 'Tiền nhà đã thu', 'Nội thất phải thu', 'Nội thất đã thu', 'Số dư', 'Lãi quá hạn', 'Nguồn'],
    (data?.items ?? []).map((r) => [vnDate(r.on), r.unitCode, r.customer, r.entity, r.text, r.debitAccount, r.creditAccount, r.part === 'HOUSE' ? r.due : 0, r.part === 'HOUSE' ? r.paid : 0, r.part === 'FURNITURE' ? r.due : 0, r.part === 'FURNITURE' ? r.paid : 0, r.balance, r.interest, SOURCE[r.source].label]));

  return (
    <>
      {data && <TotalsStrip t={data.totals} />}
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={journalColumns(true)}
        rows={list.rows}
        loading={list.loading}
        rowKey={(r) => r.id}
        onRowClick={(r) => (r.source === 'MANUAL' && data?.can.write ? setOpen(r) : router.push(statementLink(r.project, r.unitCode)))}
        search={{ ...list.search, placeholder: 'Tìm mã căn, khách hàng, diễn giải…' }}
        filters={data?.entities.length ? [{ id: 'entity', label: 'Pháp nhân', options: data.entities.map((e) => ({ value: e.code, label: e.name, hint: e.code })), ...list.filter('entity') }] : []}
        sort={list.sort}
        onSortChange={list.onSortChange}
        paging={list.paging}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-36"><DatePicker value={from} onChange={setFrom} placeholder="Từ ngày" clearable /></div>
            <div className="w-36"><DatePicker value={to} onChange={setTo} placeholder="Đến ngày" clearable /></div>
            <Button size="sm" disabled={!data?.items.length} onClick={exportRows}><Download />Xuất Excel</Button>
            {data?.can.write && <Button size="sm" variant="primary" onClick={() => setOpen('new')}><Plus />Ghi nhật ký</Button>}
          </div>
        }
        emptyText="Chưa có dòng công nợ nào trong khoảng này"
      />
      <EntrySheet open={open} onClose={(changed) => { setOpen(null); if (changed) list.reload(); }} />
    </>
  );
}

interface Note { id: string; projectCode: string; unitCode: string; sideLabel: string; body: string; status: string; statusLabel: string; replies: number; by: string; at: string }
const TONE: Record<string, Tone> = { NEW: 'danger', IN_PROGRESS: 'warning', ANSWERED: 'success', CLOSED: 'neutral' };

/** «Trao đổi»: questions the other side sent and the ones this side asked, each opening the unit's statement. */
export function NotesTab() {
  const router = useRouter();
  const [side, setSide] = useState<'inbox' | 'mine'>('inbox');
  const list = useList<Note>('/api/sale/debt-notes', { id: 'at', dir: 'desc' }, { side: side === 'mine' ? 'mine' : undefined });
  return (
    <DataTable
      // no export: the screen has its own Excel button
      noExport
      columns={[
        { id: 'at', header: 'Lúc', kind: 'datetime', value: (n) => new Date(n.at) },
        { id: 'u', header: 'Mã căn', kind: 'code', value: (n) => n.unitCode },
        { id: 'from', header: 'Bên hỏi', value: (n) => `${n.sideLabel} · ${n.by}` },
        { id: 'b', header: 'Nội dung', value: (n) => n.body },
        { id: 'r', header: 'Trả lời', kind: 'number', value: (n) => n.replies },
        { id: 's', header: 'Tình trạng', kind: 'status', cell: (n) => <Badge tone={TONE[n.status]}>{n.statusLabel}</Badge> },
        { id: 'act', header: '', kind: 'actions', cell: (n) => <RowAction label="Mở sổ chi tiết" icon={<FileText />} onClick={() => router.push(statementLink(n.projectCode, n.unitCode))} /> },
      ]}
      rows={list.rows}
      loading={list.loading}
      rowKey={(n) => n.id}
      onRowClick={(n) => router.push(statementLink(n.projectCode, n.unitCode))}
      search={{ ...list.search, placeholder: 'Tìm mã căn…' }}
      filters={[
        { id: 'side', label: 'Xem', options: [{ value: 'inbox', label: 'Bên kia hỏi mình' }, { value: 'mine', label: 'Mình đã hỏi' }], value: [side], onChange: (v) => setSide((v[v.length - 1] as 'inbox' | 'mine') ?? 'inbox') },
        { id: 'status', label: 'Tình trạng', options: [{ value: 'NEW', label: 'Mới' }, { value: 'IN_PROGRESS', label: 'Đang xử lý' }, { value: 'ANSWERED', label: 'Đã trả lời' }, { value: 'CLOSED', label: 'Đã đóng' }], ...list.filter('status') },
      ]}
      paging={list.paging}
      emptyText="Không có trao đổi nào"
    />
  );
}
