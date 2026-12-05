'use client';

import { api, Badge, Button, DataTable, downloadXlsx, Dialog, DialogContent, Field, PageHeader, RowAction, SearchSelect, Tabs, useList, type Column, type Option, type Tone } from '@home/ui';
import { Download, ExternalLink, Plus } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useProject, vnDate } from '@/lib/schedule';

type Type = 'ADVANCE' | 'CLAIM' | 'INVOICE' | 'ACCEPTANCE';
interface Row {
  type: Type; id: string; code: string; contract: { id: string; number: string | null; contractor: string; kind: string }; amount: string; status: string; statusLabel: string;
  step: string | null; requestId: string | null; due: string | null; overdue: boolean; warning: string | null; link: string;
}
interface Page { items: Row[]; total: number; queues: { value: string; label: string; count: number }[]; types: { value: Type; label: string; count: number }[] }
const TYPE_LABEL: Record<Type, string> = { ADVANCE: 'Tạm ứng', CLAIM: 'Thanh toán', INVOICE: 'Hóa đơn', ACCEPTANCE: 'Nghiệm thu' };
const DUE: Option[] = [{ value: 'OVERDUE', label: 'Quá hạn' }, { value: 'SOON', label: 'Đến hạn trong 7 ngày' }, { value: 'LATER', label: 'Còn hạn trên 7 ngày' }, { value: 'NONE', label: 'Chưa có hạn' }];
const STATUS_TONE: Record<string, Tone> = { DRAFT: 'neutral', PENDING: 'warning', SUBMITTED: 'warning', CONFIRMED: 'info', APPROVED: 'success', REJECTED: 'danger' };

/** MN-11 «Đề nghị thanh toán» and MN-60 «Tạm ứng và thu hồi» (`?loai=tam-ung`): one queue for every payment record of the project. */
export function PaymentQueueScreen({ canPay }: { canPay: boolean }) {
  const project = useProject();
  const router = useRouter();
  const params = useSearchParams();
  const advances = params.get('loai') === 'tam-ung';
  const [queue, setQueue] = useState<string>('');
  // «Tạm ứng và thu hồi» is this queue opened with the type filter on advances; the table's «Xoá lọc» clears it like any other.
  const list = useList<Row, Page>('/api/payment-queue', { id: 'code', dir: 'asc' }, { project: project.code ?? undefined, queue: queue || undefined }, advances ? { type: ['ADVANCE'] } : {});
  const typeFilter = list.filter('type'), dueFilter = list.filter('due');
  // The menu moves between the two entries without remounting the page.
  useEffect(() => { if (typeFilter.value.join() !== (advances ? 'ADVANCE' : '')) typeFilter.onChange(advances ? ['ADVANCE'] : []); }, [advances]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pick, setPick] = useState<'ADVANCE' | 'CLAIM' | null>(null);
  const open = (r: Row) => router.push(r.requestId ? `/phe-duyet/${r.requestId}` : r.link);
  const columns: Column<Row>[] = [
    { id: 'code', header: 'Mã hồ sơ', kind: 'code', value: (r) => r.code },
    { id: 'contract', header: 'HĐ · nhà thầu', cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.contract.number ?? 'Chưa có số'}</b><span className="text-xs text-muted">{r.contract.contractor}</span></span> },
    { id: 'type', header: 'Loại', value: (r: Row) => TYPE_LABEL[r.type], filter: false },
    { id: 'amount', header: 'Số tiền', kind: 'money', value: (r) => Number(r.amount) },
    { id: 'status', header: 'Trạng thái · bước', kind: 'status', cell: (r) => <span className="flex flex-col gap-1"><Badge tone={STATUS_TONE[r.status] ?? 'neutral'}>{r.statusLabel}</Badge>{r.step && <span className="text-xs text-muted">{r.step}</span>}</span> },
    { id: 'due', header: 'Hạn thanh toán', kind: 'date', cell: (r) => (r.due ? <span className={r.overdue ? 'text-danger' : ''}>{vnDate(r.due)}</span> : null) },
    { id: 'warning', header: 'Cảnh báo', kind: 'status', cell: (r) => (r.warning ? <Badge tone="warning">{r.warning}</Badge> : null), filter: false },
    { id: 'actions', header: '', kind: 'actions', cell: (r) => <RowAction label={r.requestId ? 'Mở hồ sơ duyệt' : 'Mở hợp đồng'} icon={<ExternalLink />} onClick={() => open(r)} /> },
  ];
  return (
    <>
      <PageHeader
        title="Hàng đề nghị thanh toán"
        actions={(
          <>
            <Button size="sm" disabled={!list.rows?.length} onClick={async () => downloadXlsx(advances ? 'tam-ung' : 'de-nghi-thanh-toan', ['Mã hồ sơ', 'Số HĐ', 'Nhà thầu', 'Loại', 'Số tiền', 'Trạng thái', 'Bước', 'Hạn thanh toán', 'Cảnh báo'], (await list.all()).map((r) => [r.code, r.contract.number, r.contract.contractor, TYPE_LABEL[r.type], Number(r.amount), r.statusLabel, r.step, vnDate(r.due), r.warning]))}><Download />Xuất Excel</Button>
            {canPay && <>
            {!advances && <Button size="sm" variant="primary" onClick={() => setPick('CLAIM')}><Plus />Thêm đề nghị thanh toán</Button>}
            <Button size="sm" variant={advances ? 'primary' : 'secondary'} onClick={() => setPick('ADVANCE')}><Plus />Thêm tạm ứng</Button>
            </>}
          </>
        )}
      />
      <Tabs className="mb-4" value={queue} onChange={setQueue} tabs={[{ value: '', label: 'Mọi hồ sơ' }, ...(list.data?.queues ?? []).map((q) => ({ value: q.value, label: q.label, count: q.count }))]} />
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => `${r.type}-${r.id}`} loading={list.loading} onRowClick={open}
        search={{ ...list.search, placeholder: 'Tìm mã hồ sơ, số HĐ, nhà thầu…' }}
        filters={[
          { id: 'type', label: 'Loại hồ sơ', options: (list.data?.types ?? []).map((t) => ({ value: t.value, label: `${t.label} (${t.count})` })), ...typeFilter },
          { id: 'due', label: 'Hạn thanh toán', options: DUE, ...dueFilter },
        ]}
        paging={list.paging} emptyText="Không có hồ sơ nào ở đây" />
      <Dialog open={!!pick} onOpenChange={(v) => !v && setPick(null)}>
        {pick && project.code && <PickContract project={project.code} kind={pick} onPicked={(to) => { setPick(null); router.push(to); }} />}
      </Dialog>
    </>
  );
}

interface Pickable { id: string; number: string | null; name: string; contractor: string; kind: string; status: string }

/** «Chọn hợp đồng»: what can be raised on the contract, and why not when it cannot. */
function PickContract({ project, kind, onPicked }: { project: string; kind: 'ADVANCE' | 'CLAIM'; onPicked: (to: string) => void }) {
  const [picked, setPicked] = useState<Pickable | null>(null);
  const [rows, setRows] = useState<Map<string, Pickable>>(new Map());
  const load = async (q: string): Promise<Option[]> => {
    const page = await api<{ items: Pickable[] }>(`/api/contracts?project=${project}&size=30${q ? `&q=${encodeURIComponent(q)}` : ''}`);
    setRows((m) => new Map([...m, ...page.items.map((c) => [c.id, c] as const)]));
    return page.items.map((c) => ({ value: c.id, label: `${c.number ?? 'Chưa có số'} · ${c.name} · ${c.contractor}` }));
  };
  const why = !picked ? null : picked.status !== 'ACTIVE' ? 'Hợp đồng chưa ký hoặc đã dừng, thanh lý.' : kind === 'CLAIM' && picked.kind !== 'CONSTRUCTION' ? 'Đợt thanh toán lập theo bảng khối lượng của hợp đồng thi công; hợp đồng này ghi nghiệm thu, tạm ứng trên trang hợp đồng.' : null;
  const go = () => picked && onPicked(kind === 'ADVANCE' ? `/so-hop-dong/${picked.id}?tab=tam-ung&them=1` : `/thanh-toan?project=${project}&contract=${picked.id}`);
  return (
    <DialogContent title="Chọn hợp đồng" footer={<Button variant="primary" disabled={!picked || !!why} onClick={go}>Tiếp tục</Button>}>
      <Field label="Hợp đồng" htmlFor="pick"><SearchSelect id="pick" value={picked?.id ?? null} load={load} onChange={(v) => setPicked(v ? rows.get(v) ?? null : null)} placeholder="Tìm số HĐ, tên, nhà thầu" /></Field>
      {why && <p className="text-sm text-warning">{why}</p>}
    </DialogContent>
  );
}
