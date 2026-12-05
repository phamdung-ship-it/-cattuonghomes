'use client';

import { api, Badge, Button, confirm, DataTable, Dialog, DialogContent, downloadXlsx, Field, formatMoney, Input, PageHeader, RowAction, RowActions, Skeleton, StatCard, Tabs, toast, useData, type Column } from '@home/ui';
import { AlarmClock, FileDown, PackageCheck, Plus, Receipt, Send, ShoppingCart, Truck, XCircle } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PURCHASE_STATE, type PurchaseRow, type PurchaseState } from '@/lib/purchase';
import { vnDate } from '@/lib/schedule';

type Row = PurchaseRow & { createdBy: string; mine: boolean; late: boolean };
interface Supplier { supplier: string; taxCode: string; orders: number; score: number | null; quality: number; delivery: number; price: number; lastOn: string; bannedUntil: string | null }

/** QT-HC-02: admin purchase requests and where each stands; for the office, pooling approved ones into CTG-PROCURE and the supplier scores. */
export function PurchasesScreen() {
  const router = useRouter();
  const params = useSearchParams();
  const { data, reload } = useData<{ canBuy: boolean; canSeeAll: boolean; rows: Row[] }>('/api/purchases');
  const [tab, setTab] = useState<'requests' | 'suppliers'>(params.get('tab') === 'suppliers' ? 'suppliers' : 'requests');
  const [filter, setFilter] = useState<PurchaseState | 'late' | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState(false);
  if (!data) return <><PageHeader title="Mua sắm hành chính" /><Skeleton className="h-96" /></>;
  const rows = data.rows.filter((r) => (!filter ? true : filter === 'late' ? r.late : r.state === filter));
  const count = (f: (r: Row) => boolean) => String(data.rows.filter(f).length);
  const cols: Column<Row>[] = [
    { id: 'code', header: 'Số', kind: 'code', value: (r) => r.code },
    { id: 'reason', header: 'Nội dung', value: (r) => r.reason.split('\n')[0]! },
    { id: 'by', header: 'Người đề nghị', value: (r) => r.createdBy },
    { id: 'amount', header: 'Dự kiến', kind: 'money', value: (r) => r.amount },
    { id: 'need', header: 'Cần trước', kind: 'date', value: (r) => vnDate(r.neededBy) },
    { id: 'ref', header: 'Số đề xuất mua hàng', kind: 'code', value: (r) => r.procureRef },
    { id: 'supplier', header: 'Nhà cung cấp', value: (r) => r.supplier },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (r) => <div className="flex flex-wrap gap-1"><Badge tone={PURCHASE_STATE[r.state].tone}>{PURCHASE_STATE[r.state].label}</Badge>{r.late && <Badge tone="danger">Trễ hạn</Badge>}</div> },
    {
      id: 'act', header: '', kind: 'actions', cell: (r) => {
        // Rows carry no creator id; only a non-buyer's list is certainly their own (the server lists nothing else).
        const { mine } = r;
        const run = async (p: Promise<unknown>, ok: string) => { try { await p; toast.success(ok); reload(); } catch (e) { toast.error((e as Error).message); } };
        const cancel = (mine && ['PENDING', 'APPROVED'].includes(r.state)) || (data.canBuy && ['APPROVED', 'SENT'].includes(r.state));
        return (
          <RowActions
            onDelete={mine && r.state === 'DRAFT' ? () => api(`/api/purchases/${r.id}`, { method: 'DELETE' }) : undefined}
            deleteQuestion="Xoá đề nghị nháp này?"
            onDeleted={reload}
          >
            {mine && r.state === 'DRAFT' && <RowAction label="Trình duyệt" icon={<Send />} onClick={() => run(api(`/api/purchases/${r.id}/submit`, { method: 'POST' }), 'Đã trình trưởng bộ phận duyệt')} />}
            {data.canBuy && r.state === 'APPROVED' && <RowAction label="Chuyển phòng Mua hàng" icon={<Send />} onClick={() => { setPicked(new Set([r.id])); setSending(true); }} />}
            {data.canBuy && r.state === 'RECEIVED' && <RowAction label="Lập đề nghị thanh toán" icon={<Receipt />} onClick={async () => {
              try { const b = await api<{ spendId: string; code: string }>(`/api/purchases/${r.id}/bill`, { method: 'POST' }); toast.success(`Đã lập ${b.code}, đính kèm hoá đơn rồi trình`); router.push(`/de-nghi-chi/${b.spendId}`); } catch (e) { toast.error((e as Error).message); }
            }} />}
            {cancel && <RowAction label="Huỷ đề nghị" icon={<XCircle />} danger onClick={async () => { if (await confirm(`Huỷ đề nghị ${r.code}?`, { danger: true, confirmLabel: 'Huỷ đề nghị' })) await run(api(`/api/purchases/${r.id}/cancel`, { method: 'POST' }), 'Đã huỷ'); }} />}
          </RowActions>
        );
      },
    },
  ];
  const approved = data.rows.filter((r) => r.state === 'APPROVED');
  return (
    <>
      <PageHeader
        title="Mua sắm hành chính"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => downloadXlsx('De-nghi-mua-sam', ['Số', 'Nội dung', 'Người đề nghị', 'Dự kiến', 'Cần trước', 'Số đề xuất mua hàng', 'Đơn hàng', 'Nhà cung cấp', 'Giá trị đơn hàng', 'Trạng thái'], rows.map((r) => [r.code, r.reason, r.createdBy, r.amount, vnDate(r.neededBy), r.procureRef, r.orderNo, r.supplier, r.orderAmount, PURCHASE_STATE[r.state].label]))}><FileDown />Xuất Excel</Button>
            {data.canBuy && picked.size > 0 && <Button size="sm" onClick={() => setSending(true)}><Send />Chuyển phòng Mua hàng ({picked.size})</Button>}
            <Button size="sm" variant="primary" onClick={() => router.push('/mua-sam/moi')}><Plus />Đề nghị mua</Button>
          </div>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label={data.canBuy ? 'Chờ chuyển phòng Mua hàng' : 'Chờ duyệt'} value={count((r) => r.state === (data.canBuy ? 'APPROVED' : 'PENDING'))} icon={ShoppingCart} tone="info" onClick={() => setFilter(data.canBuy ? 'APPROVED' : 'PENDING')} active={filter === 'APPROVED' || filter === 'PENDING'} />
        <StatCard label="Chờ nhận hàng" value={count((r) => r.state === 'ORDERED')} icon={Truck} tone="violet" onClick={() => setFilter('ORDERED')} active={filter === 'ORDERED'} />
        <StatCard label="Chờ lập đề nghị thanh toán" value={count((r) => r.state === 'RECEIVED')} icon={PackageCheck} tone="warning" onClick={() => setFilter('RECEIVED')} active={filter === 'RECEIVED'} />
        <StatCard label="Trễ hạn" value={count((r) => r.late)} icon={AlarmClock} tone={data.rows.some((r) => r.late) ? 'danger' : 'success'} onClick={() => setFilter('late')} active={filter === 'late'} />
      </div>
      {data.canSeeAll && <div className="mb-3"><Tabs tabs={[{ value: 'requests', label: 'Đề nghị mua' }, { value: 'suppliers', label: 'Đánh giá nhà cung cấp' }]} value={tab} onChange={setTab} /></div>}
      {tab === 'requests'
        ? <DataTable
          // no export: the screen has its own Excel button
          noExport
          columns={cols} rows={rows} paging="local" rowKey={(r) => r.id} onRowClick={(r) => router.push(r.state === 'DRAFT' ? `/mua-sam/moi?id=${r.id}` : `/mua-sam/${r.id}`)} emptyText="Chưa có đề nghị mua" {...(data.canBuy && filter === 'APPROVED' && { selection: { selected: picked, onChange: setPicked } })} />
        : <Suppliers />}
      <Dialog open={sending} onOpenChange={setSending}>{sending && <SendTo rows={approved.filter((r) => picked.has(r.id))} onDone={() => { setSending(false); setPicked(new Set()); reload(); }} />}</Dialog>
    </>
  );
}

/** Step 2: approved requests sent together under one CTG-PROCURE reference are pooled into one order there. */
export function SendTo({ rows, onDone }: { rows: PurchaseRow[]; onDone: () => void }) {
  const [ref, setRef] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await api('/api/purchases/send', { method: 'POST', body: { ids: rows.map((r) => r.id), procureRef: ref } }); toast.success(`Đã chuyển ${rows.length} đề nghị`); onDone(); } catch (e) { toast.error((e as Error).message); }
    setBusy(false);
  };
  return (
    <DialogContent title="Chuyển phòng Mua hàng" description={`${rows.map((r) => r.code).join(', ')} · ${formatMoney(rows.reduce((s, r) => s + r.amount, 0))}`} footer={<Button variant="primary" disabled={busy || ref.trim().length < 2} onClick={save}><Send />Chuyển</Button>}>
      <Field label="Số đề xuất mua hàng" htmlFor="ref"><Input id="ref" value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
    </DialogContent>
  );
}

function Suppliers() {
  const { data } = useData<Supplier[]>('/api/purchases/suppliers');
  if (!data) return <Skeleton className="h-64" />;
  const one = (n: number) => n.toFixed(1).replace('.', ',');
  const cols: Column<Supplier>[] = [
    { id: 'name', header: 'Nhà cung cấp', cell: (s) => <div><div className="font-medium text-navy">{s.supplier}</div>{s.taxCode && <div className="text-xs text-muted">MST {s.taxCode}</div>}</div> },
    { id: 'orders', header: 'Đơn hàng', kind: 'number', value: (s) => String(s.orders) },
    { id: 'q', header: 'Chất lượng', kind: 'number', value: (s) => one(s.quality) },
    { id: 'd', header: 'Tiến độ giao', kind: 'number', value: (s) => one(s.delivery) },
    { id: 'p', header: 'Giá', kind: 'number', value: (s) => one(s.price) },
    { id: 'score', header: 'Điểm 12 tháng', kind: 'number', value: (s) => (s.score === null ? '' : one(s.score)) },
    { id: 'state', header: 'Trạng thái', kind: 'status', cell: (s) => (s.bannedUntil ? <Badge tone="danger">Dưới chuẩn, loại đến {vnDate(s.bannedUntil)}</Badge> : <Badge tone="success">Được chọn</Badge>) },
  ];
  return <DataTable
    // no export: the screen has its own Excel button
    noExport
    columns={cols} rows={data} paging="local" rowKey={(s) => `${s.taxCode}|${s.supplier}`} emptyText="Chưa đánh giá nhà cung cấp nào" />;
}
