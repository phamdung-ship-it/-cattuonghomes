'use client';

import { Badge, Button, DataTable, downloadXlsx, formatMoney, formatMoneyShort, PageHeader, RowAction, StatCard, useList, type Column } from '@home/ui';
import { Download, ExternalLink, Minus, Plus, Scale, Sigma } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { pct } from '@/lib/procurement';
import { useProject, vnDate } from '@/lib/schedule';

interface Row { id: string; contract: { id: string; number: string | null; name: string }; packageCode: string | null; number: string; content: string; reason: string | null; direction: 'up' | 'down'; value: string; beforeTax: string | null; tax: string | null; withinContingency: boolean | null; priceEffective: boolean; document: { id: string; name: string } | null; status: string; signedOn: string | null }
interface Page { items: Row[]; total: number; contracts: { id: string; number: string | null; name: string }[]; cards: { up: string; down: string; net: string; netPct: number | null } }
const STATUS: Record<string, string> = { DRAFT: 'Nháp', PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', REJECTED: 'Trả lại', SIGNED: 'Đã ký' };

/** MN-53 «Phát sinh tăng/giảm» (SCR-T3-14): appendices that change contract values; only signed ones count in the net. */
export function ChangesScreen() {
  const project = useProject();
  const router = useRouter();
  const list = useList<Row, Page>('/api/cost/changes', { id: 'signedOn', dir: 'desc' }, { project: project.code ?? undefined });
  const c = list.data?.cards;
  const columns: Column<Row>[] = [
    { id: 'contract', header: 'Hợp đồng', cell: (r) => <span className="flex flex-col"><b className="text-navy">{r.contract.number ?? 'Chưa có số'}</b><span className="text-xs text-muted">{r.contract.name}</span></span> },
    { id: 'package', header: 'Gói thầu', kind: 'code', value: (r) => r.packageCode },
    { id: 'number', header: 'Phụ lục', kind: 'code', value: (r) => r.number },
    { id: 'reason', header: 'Lý do', value: (r) => r.reason ?? '—' },
    { id: 'content', header: 'Nội dung', value: (r) => r.content },
    { id: 'direction', header: 'Chiều', kind: 'status', cell: (r) => <Badge tone={r.direction === 'up' ? 'warning' : 'success'}>{r.direction === 'up' ? 'Tăng' : 'Giảm'}</Badge> },
    { id: 'beforeTax', header: 'Trước thuế', kind: 'money', cell: (r) => (r.beforeTax === null ? <span className="text-xs text-muted">Chưa tách thuế</span> : formatMoney(Number(r.beforeTax))) },
    { id: 'tax', header: 'Thuế', kind: 'money', cell: (r) => (r.tax === null ? <span className="text-xs text-muted">Chưa tách thuế</span> : formatMoney(Number(r.tax))) },
    { id: 'value', header: 'Sau thuế', kind: 'money', sortable: true, value: (r) => Number(r.value) },
    { id: 'contingency', header: 'Trong dự phòng gói', kind: 'status', cell: (r) => (r.withinContingency === null ? '—' : r.withinContingency ? <Badge tone="success">Trong dự phòng</Badge> : <Badge tone="warning">Vượt dự phòng</Badge>) },
    { id: 'signedOn', header: 'Ngày ký', kind: 'date', sortable: true, value: (r) => vnDate(r.signedOn) },
    { id: 'effective', header: 'Hiệu lực giá', kind: 'status', cell: (r) => <Badge tone={r.priceEffective ? 'success' : 'neutral'}>{r.priceEffective ? 'Đã có' : 'Chưa'}</Badge> },
    { id: 'document', header: 'Văn bản', cell: (r) => (r.document ? <a className="text-primary hover:underline" href={`/api/files/${r.document.id}/download`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{r.document.name}</a> : '—') },
    { id: 'status', header: 'Tình trạng ký', kind: 'status', cell: (r) => <span className="flex flex-col gap-1"><Badge tone={r.status === 'SIGNED' ? 'success' : 'neutral'}>{STATUS[r.status] ?? r.status}</Badge>{r.status !== 'SIGNED' && <span className="text-xs text-muted">Chưa ký — không cộng vào ròng</span>}</span> },
    { id: 'actions', header: '', kind: 'actions', cell: (r) => <RowAction label="Mở hợp đồng" icon={<ExternalLink />} onClick={() => router.push(`/so-hop-dong/${r.contract.id}?tab=phu-luc`)} /> },
  ];
  return (
    <>
      <PageHeader title="Phát sinh tăng/giảm" description="Phụ lục hợp đồng đã duyệt có thay đổi giá trị. Ròng chỉ cộng phụ lục đã ký; phụ lục chưa ký có nhãn và không cộng." actions={<Button disabled={!list.rows?.length} onClick={async () => downloadXlsx('phat-sinh', ['Hợp đồng', 'Gói thầu', 'Phụ lục', 'Lý do', 'Nội dung', 'Chiều', 'Trước thuế', 'Thuế', 'Sau thuế', 'Trong dự phòng gói', 'Ngày ký', 'Hiệu lực giá', 'Văn bản', 'Tình trạng ký'], (await list.all()).map((r) => [r.contract.number, r.packageCode, r.number, r.reason, r.content, r.direction === 'up' ? 'Tăng' : 'Giảm', r.beforeTax === null ? null : Number(r.beforeTax), r.tax === null ? null : Number(r.tax), Number(r.value), r.withinContingency === null ? null : r.withinContingency ? 'Trong dự phòng' : 'Vượt dự phòng', r.signedOn, r.priceEffective ? 'Đã có' : 'Chưa', r.document?.name, STATUS[r.status] ?? r.status]))}><Download />Xuất Excel</Button>} />
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <StatCard label="Tổng tăng" value={c ? formatMoneyShort(Number(c.up)) : '—'} icon={Plus} tone="warning" />
        <StatCard label="Tổng giảm" value={c ? formatMoneyShort(Number(c.down)) : '—'} icon={Minus} tone="success" />
        <StatCard label="Ròng" value={c ? formatMoneyShort(Number(c.net)) : '—'} icon={Sigma} tone="info" />
        <StatCard label="Ròng / giá HĐ gốc" value={pct(c?.netPct)} hint="So với giá trị hợp đồng đã ký" icon={Scale} tone="info" />
      </div>
      <DataTable
        // no export: the screen has its own Excel button
        noExport
        columns={columns} rows={list.rows} rowKey={(r) => r.id} loading={list.loading} onRowClick={(r) => router.push(`/so-hop-dong/${r.contract.id}?tab=phu-luc`)}
        search={{ ...list.search, placeholder: 'Tìm phụ lục, nội dung…' }}
        filters={[{ id: 'contract', label: 'Hợp đồng', options: (list.data?.contracts ?? []).map((x) => ({ value: x.id, label: `${x.number ?? 'Chưa có số'} · ${x.name}` })), ...list.filter('contract') }, { id: 'direction', label: 'Chiều thay đổi', options: [{ value: 'up', label: 'Tăng' }, { value: 'down', label: 'Giảm' }], ...list.filter('direction') }, { id: 'signed', label: 'Tình trạng ký', options: [{ value: 'true', label: 'Chỉ phụ lục đã ký' }], ...list.filter('signed') }]}
        sort={list.sort} onSortChange={list.onSortChange} paging={list.paging} emptyText="Chưa có phụ lục làm thay đổi giá trị hợp đồng" />
    </>
  );
}
