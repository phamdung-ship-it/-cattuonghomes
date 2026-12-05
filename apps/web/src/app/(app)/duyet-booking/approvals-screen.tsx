'use client';

import { api, Badge, Button, DataTable, Dialog, DialogContent, Field, PageHeader, StatCard, Textarea, toast, useList, type Column } from '@home/ui';
import { BadgeCheck, Percent, Wallet } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { dong, left, money, useSaleProject } from '@/lib/sales';

interface Row {
  id: string; code: string; basePrice: string; extraDiscount: string; extraReason: string; total: string; expiresAt: string; approvalRequestId: string | null;
  unit: { code: string; block: string }; customer: { name: string }; agent: string | null; salesUser: string;
}

/** SL-04 «Duyệt booking»: holds waiting on an extra discount; the decision is the approval engine's, taken from here. */
export function DiscountApprovalsScreen() {
  const { project, picker } = useSaleProject(true, 'BAN');
  const list = useList<Row>('/api/sale/bookings', { id: 'createdAt', dir: 'asc' }, { project, status: 'PENDING_APPROVAL' });
  const [rejecting, setRejecting] = useState<Row | null>(null);
  const rows = list.rows ?? [];
  const pct = (r: Row) => (Number(r.basePrice) ? (Number(r.extraDiscount) * 100) / Number(r.basePrice) : 0);
  const approve = async (r: Row) => {
    try { await api(`/api/approvals/${r.approvalRequestId}/approve`, { method: 'POST', body: {} }); toast.success(`Đã duyệt bước của ${r.code}`); list.reload(); } catch (e) { toast.error((e as Error).message); }
  };
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Mã', kind: 'code', value: (r) => r.code },
    { id: 'unit', header: 'Căn', value: (r) => r.unit.code },
    { id: 'customer', header: 'Khách hàng', value: (r) => r.customer.name },
    { id: 'base', header: 'Giá trước thuế', kind: 'money', value: (r) => Number(r.basePrice) },
    { id: 'extra', header: 'Chiết khấu bổ sung', cell: (r) => <div><div className="font-medium">{dong(r.extraDiscount)} <Badge tone={pct(r) > 7 ? 'danger' : pct(r) > 3 ? 'warning' : 'neutral'}>{pct(r).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%</Badge></div><div className="text-xs text-muted">{r.extraReason}</div></div> },
    { id: 'who', header: 'Người bán', value: (r) => r.agent ?? r.salesUser },
    { id: 'left', header: 'Hạn giữ', value: (r) => left(r.expiresAt) },
    { id: 'a', header: '', kind: 'actions', cell: (r) => r.approvalRequestId && (
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="primary" onClick={() => approve(r)}>Duyệt</Button>
        <Button size="sm" onClick={() => setRejecting(r)}>Từ chối</Button>
        <Link className="self-center text-xs text-link underline" href={`/phe-duyet/${r.approvalRequestId}`}>Hồ sơ</Link>
      </div>
    ) },
  ];
  return (
    <>
      <PageHeader title="Duyệt giữ chỗ" actions={picker} />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-3">
        <StatCard label="Chờ duyệt" value={String(list.data?.total ?? 0)} icon={BadgeCheck} tone="warning" />
        <StatCard label="Giá trị chờ duyệt" value={money(rows.reduce((s, r) => s + Number(r.total), 0))} icon={Wallet} tone="info" />
        <StatCard label="Chiết khấu cao nhất" value={rows.length ? `${Math.max(...rows.map(pct)).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%` : '—'} icon={Percent} tone="violet" />
      </div>
      <DataTable columns={cols} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm mã giữ chỗ, căn, khách hàng…' }} emptyText="Không có giữ chỗ nào chờ duyệt" />
      <Dialog open={!!rejecting} onOpenChange={(v) => !v && setRejecting(null)}>{rejecting && <Reject row={rejecting} onDone={() => { setRejecting(null); list.reload(); }} />}</Dialog>
    </>
  );
}

function Reject({ row, onDone }: { row: Row; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api(`/api/approvals/${row.approvalRequestId}/reject`, { method: 'POST', body: { note } }); toast.success('Đã từ chối; giữ chỗ tiếp tục theo giá chính sách'); onDone(); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title={`Từ chối chiết khấu ${row.code}`} footer={<Button variant="danger" disabled={busy || !note.trim()} onClick={save}>Từ chối</Button>}>
      <Field label="Lý do" htmlFor="n"><Textarea id="n" rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </DialogContent>
  );
}
