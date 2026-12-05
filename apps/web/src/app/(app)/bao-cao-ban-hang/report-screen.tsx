'use client';

import { api, Badge, BarsChart, Button, Card, CardContent, CardHeader, DataTable, Delta, formatMoneyShort, PageHeader, RowAction, Skeleton, StatCard, Tabs, Textarea, toast, useData } from '@home/ui';
import { ChevronLeft, ChevronRight, Eye, Lock, Printer, RefreshCw, Save, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { SalesFigures } from '../ban-hang/figures';
import { dong, LEAD_SOURCE, useSaleProject } from '@/lib/sales';
import { vnDate } from '@/lib/schedule';

interface Data { kind: 'WEEK' | 'MONTH'; from: string; to: string; now: SalesFigures; before: SalesFigures; commission: { status: string; total: string } | null }
const shift = (kind: 'WEEK' | 'MONTH', from: string, n: number) => {
  const d = new Date(`${from}T00:00:00Z`);
  if (kind === 'WEEK') d.setUTCDate(d.getUTCDate() + 7 * n); else d.setUTCMonth(d.getUTCMonth() + n);
  return kind === 'WEEK' ? d.toISOString().slice(0, 10) : d.toISOString().slice(0, 7);
};

/** BC-W-03 «Báo cáo bán hàng – marketing tuần» and BC-M-02 «Báo cáo bán hàng – thu tiền – CSKH tháng», beside the period before. */
export function SalesReportScreen({ month = false, title }: { month?: boolean; title?: string }) {
  const { project, picker, current } = useSaleProject();
  const [kind, setKind] = useState<'WEEK' | 'MONTH'>(month ? 'MONTH' : 'WEEK');
  const [period, setPeriod] = useState('');
  const live = useData<Data>(project ? `/api/sale/reports?kind=${kind}&project=${project}${period ? `&period=${period}` : ''}` : null).data;
  const ym = live?.from.slice(0, 7);
  const record = useData<MonthRecord | null>(month && kind === 'MONTH' && ym ? `/api/sale/month-report?month=${ym}&project=${project}` : null);
  // A closed month shows the figures as they were frozen, not as they are now.
  const data = (record.data?.status !== 'DRAFT' && record.data?.figures) || live;
  type Line = { label: string; now: string; before: string; d?: { now: number; before: number; upIsGood: boolean; points?: boolean } };
  /** `d` turns on the «Thay đổi» cell: the raw numbers behind `now` and `before`, and which way is good. */
  const row = (label: string, now: string | number, before?: string | number, d?: [number | string | null, number | string | null, boolean?, boolean?]): Line => ({
    label, now: String(now), before: before === undefined ? '' : String(before),
    d: d && d[0] !== null && d[1] !== null ? { now: Number(d[0]), before: Number(d[1]), upIsGood: d[2] ?? true, points: d[3] } : undefined,
  });
  const vs = kind === 'WEEK' ? 'so với tuần trước' : 'so với tháng trước';
  const table = (title: string, rows: Line[]) => (
    <Card>
      <CardHeader title={title} />
      <CardContent>
        {/* short list: one period's sales figures, by indicator, source, channel and agent. */}
        <DataTable columns={[{ id: 'l', header: 'Chỉ tiêu', value: (r) => r.label }, { id: 'n', header: kind === 'WEEK' ? 'Tuần này' : 'Tháng này', value: (r) => r.now }, { id: 'b', header: 'Kỳ trước', value: (r) => r.before }, { id: 'd', header: 'Thay đổi', cell: (r) => (r.d ? <Delta {...r.d} /> : null) }]} rows={rows} rowKey={(r) => r.label} />
      </CardContent>
    </Card>
  );
  const pct = (v: number | null) => (v === null ? '—' : `${v.toLocaleString('vi-VN')}%`);
  return (
    <>
      <PageHeader title={title ?? (month ? 'Báo cáo điều hành tháng' : 'Báo cáo quản trị')} description={current?.label} actions={<div className="flex flex-wrap gap-2">{picker}<Button size="sm" onClick={() => window.print()}><Printer />In</Button></div>} />
      {month && kind === 'MONTH' && ym && <MonthClose month={ym} project={project} record={record.data ?? null} reload={record.reload} />}
      {month && kind === 'MONTH' && <MonthList onPick={setPeriod} stamp={record.data?.status} />}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs tabs={[{ value: 'WEEK', label: 'Tuần' }, { value: 'MONTH', label: 'Tháng' }]} value={kind} onChange={(k) => { setKind(k); setPeriod(''); }} />
        {data && (
          <div className="flex items-center gap-2">
            <Button size="sm" aria-label="Kỳ trước" onClick={() => setPeriod(shift(kind, data.from, -1))}><ChevronLeft /></Button>
            <span className="text-sm font-medium">{vnDate(data.from)} – {vnDate(data.to)}</span>
            <Button size="sm" aria-label="Kỳ sau" onClick={() => setPeriod(shift(kind, data.from, 1))}><ChevronRight /></Button>
          </div>
        )}
      </div>
      {!data ? <Skeleton className="h-96" /> : (<>
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Khách tiềm năng mới" value={String(data.now.leads.total)} change={{ now: data.now.leads.total, before: data.before.leads.total, vs }} />
          <StatCard label="Đặt cọc" value={String(data.now.deals.deposits)} change={{ now: data.now.deals.deposits, before: data.before.deals.deposits, vs }} />
          <StatCard label="Doanh số ký" value={formatMoneyShort(Number(data.now.deals.contractValue))} hint={`${data.now.deals.contracts} hợp đồng (kỳ trước ${data.before.deals.contracts})`} change={{ now: Number(data.now.deals.contractValue), before: Number(data.before.deals.contractValue), vs }} />
          <StatCard label="Thu thực tế" value={formatMoneyShort(Number(data.now.receipts.actual))} change={{ now: Number(data.now.receipts.actual), before: Number(data.before.receipts.actual), vs }} />
        </div>
        <div className="mb-4 grid gap-4 xl:grid-cols-2">
          <Card>
            <CardHeader title="Phễu bán hàng" description="Kỳ này so với kỳ trước" />
            <CardContent>
              <BarsChart data={[
                { s: 'Lead', now: data.now.leads.total, before: data.before.leads.total },
                { s: 'Đủ điều kiện', now: data.now.leads.qualified, before: data.before.leads.qualified },
                { s: 'Giữ chỗ', now: data.now.deals.holds, before: data.before.deals.holds },
                { s: 'Đặt cọc', now: data.now.deals.deposits, before: data.before.deals.deposits },
                { s: 'Hợp đồng', now: data.now.deals.contracts, before: data.before.deals.contracts },
              ]} x="s" series={[{ key: 'now', label: 'Kỳ này' }, { key: 'before', label: 'Kỳ trước', color: 'var(--border-strong)' }]} height={240} />
            </CardContent>
          </Card>
          <Card>
            <CardHeader title="Công nợ quá hạn theo tuổi nợ" description={`Còn phải thu ${dong(data.now.debt.owed) || '0 đ'}`} />
            <CardContent>
              <BarsChart data={['1-10', '11-30', '31-90', '>90'].map((b) => ({ b: `${b} ngày`, v: Number(data.now.debt.bands[b]?.amount ?? 0) }))} x="b" series={[{ key: 'v', label: 'Quá hạn', color: 'var(--chart-2)' }]} format={dong} height={240} />
            </CardContent>
          </Card>
        </div>
        <div className="grid gap-4 xl:grid-cols-2">
          {table('Giao dịch', [
            row('Khách tiềm năng mới', data.now.leads.total, data.before.leads.total, [data.now.leads.total, data.before.leads.total]),
            row('Khách tiềm năng đủ điều kiện', data.now.leads.qualified, data.before.leads.qualified, [data.now.leads.qualified, data.before.leads.qualified]),
            row('Giữ chỗ', data.now.deals.holds, data.before.deals.holds, [data.now.deals.holds, data.before.deals.holds]),
            row('Đặt cọc', data.now.deals.deposits, data.before.deals.deposits, [data.now.deals.deposits, data.before.deals.deposits]),
            row('Hủy cọc', data.now.deals.cancelledDeposits, data.before.deals.cancelledDeposits, [data.now.deals.cancelledDeposits, data.before.deals.cancelledDeposits, false]),
            row('Hợp đồng mua bán ký', data.now.deals.contracts, data.before.deals.contracts, [data.now.deals.contracts, data.before.deals.contracts]),
            row('Doanh số ký', dong(data.now.deals.contractValue), dong(data.before.deals.contractValue), [data.now.deals.contractValue, data.before.deals.contractValue]),
            row('Tỷ lệ khách tiềm năng ký hợp đồng mua bán', pct(data.now.marketing.conversion), pct(data.before.marketing.conversion), [data.now.marketing.conversion, data.before.marketing.conversion, true, true]),
          ])}
          {table('Thu tiền và công nợ', [
            row('Thu theo kế hoạch (đến hạn trong kỳ)', dong(data.now.receipts.planned), dong(data.before.receipts.planned), [data.now.receipts.planned, data.before.receipts.planned]),
            row('Thu thực tế', dong(data.now.receipts.actual), dong(data.before.receipts.actual), [data.now.receipts.actual, data.before.receipts.actual]),
            row('Tỷ lệ thu / kế hoạch', pct(data.now.receipts.rate), pct(data.before.receipts.rate), [data.now.receipts.rate, data.before.receipts.rate, true, true]),
            row('Còn phải thu', dong(data.now.debt.owed)),
            ...['1-10', '11-30', '31-90', '>90'].map((b) => row(`Quá hạn ${b} ngày`, `${dong(data.now.debt.bands[b]?.amount ?? 0)} · ${data.now.debt.bands[b]?.customers ?? 0} khách`)),
            row('Dự báo phải thu tháng tới', dong(data.now.nextDue)),
          ])}
          <Card>
            <CardHeader title="Khách tiềm năng theo kênh" />
            <CardContent>
              <DataTable columns={[
                { id: 's', header: 'Kênh', value: (r) => LEAD_SOURCE[r.source] ?? r.source },
                { id: 'l', header: 'Khách tiềm năng', kind: 'number', value: (r) => r.leads },
                { id: 'q', header: 'Đủ điều kiện', kind: 'number', value: (r) => r.qualified },
                { id: 'c', header: 'Chốt', kind: 'number', value: (r) => r.converted },
              ]} rows={data.now.leads.bySource} rowKey={(r) => r.source} emptyText="Không có khách tiềm năng trong kỳ" />
              {data.now.marketing.byChannel.length > 0 && (
                <DataTable columns={[
                  { id: 'c', header: 'Kênh quảng cáo', value: (r) => r.channel },
                  { id: 's', header: 'Chi phí', kind: 'money', value: (r) => Number(r.spent) },
                  { id: 'l', header: 'Khách tiềm năng', kind: 'number', value: (r) => r.leads },
                  { id: 'p', header: 'Chi phí / khách tiềm năng', kind: 'money', value: (r) => (r.perLead ? Number(r.perLead) : null) },
                ]} rows={data.now.marketing.byChannel} rowKey={(r) => r.channel} />
              )}
            </CardContent>
          </Card>
          {table('Tồn kho, hoa hồng, marketing', [
            row('Sản phẩm còn', `${data.now.stock.available} · ${dong(data.now.stock.availableValue)}`),
            row('Đang giữ chỗ, cọc', data.now.stock.reserved),
            row('Đã bán', data.now.stock.sold),
            row('Số tháng tồn kho', data.now.stock.months === null ? '—' : data.now.stock.months.toLocaleString('vi-VN')),
            row('Chi phí marketing', dong(data.now.marketing.spent), dong(data.before.marketing.spent), [data.now.marketing.spent, data.before.marketing.spent, false]),
            row('Chi phí / khách tiềm năng đủ điều kiện', data.now.marketing.perQualified ? dong(data.now.marketing.perQualified) : '—', data.before.marketing.perQualified ? dong(data.before.marketing.perQualified) : '—'),
            ...(kind === 'MONTH' ? [row('Bảng hoa hồng tháng', data.commission ? `${dong(data.commission.total)} · ${data.commission.status === 'APPROVED' || data.commission.status === 'PAID' ? 'đã duyệt' : 'chưa duyệt'}` : 'Chưa lập')] : []),
          ])}
          {table('Chăm sóc khách hàng', [
            row('Phiếu yêu cầu mới', data.now.care.opened, data.before.care.opened, [data.now.care.opened, data.before.care.opened, false]),
            row('Phiếu đã đóng', data.now.care.closed, data.before.care.closed, [data.now.care.closed, data.before.care.closed]),
            row('Khiếu nại tồn quá 7 ngày', data.now.care.complaintsOver7),
            row('Điểm hài lòng', data.now.care.rating === null ? '—' : `${data.now.care.rating}/5`, data.before.care.rating === null ? '—' : `${data.before.care.rating}/5`),
          ])}
          <Card>
            <CardHeader title="Đại lý có nhiều hợp đồng nhất" />
            <CardContent>
              <DataTable columns={[{ id: 'n', header: 'Đại lý', value: (r) => r.name }, { id: 'c', header: 'Hợp đồng ký', kind: 'number', value: (r) => r.contracts }]} rows={data.now.agents} rowKey={(r) => r.name} emptyText="Không có hợp đồng qua đại lý trong kỳ" />
            </CardContent>
          </Card>
        </div>
      </>)}
    </>
  );
}

interface MonthRecord { id: string; month: string; status: 'DRAFT' | 'CLOSED' | 'SUBMITTED'; note: string; closedAt: string | null; submittedAt: string | null; figures: Data | null }
const MONTH_STATUS = { DRAFT: 'Đang tổng hợp', CLOSED: 'Đã chốt số liệu', SUBMITTED: 'Đã trình lãnh đạo' } as const;

/** Their BC-01 record: remarks («Lưu nhận định»), «Chốt số liệu kỳ này», then «Trình lãnh đạo». */
function MonthClose({ month, project, record, reload }: { month: string; project: string; record: MonthRecord | null; reload: () => void }) {
  const [note, setNote] = useState(record?.note ?? '');
  useEffect(() => { setNote(record?.note ?? ''); }, [record?.id, record?.note]);
  const open = !record || record.status === 'DRAFT';
  const call = (path: string, method: 'POST' | 'PUT', ok: string) => api(`/api/sale/month-report${path}`, { method, body: { month, project, note } }).then(() => { toast.success(ok); reload(); }, (e: Error) => toast.error(e.message));
  return (
    <Card className="mb-4">
      <CardHeader title={`Báo cáo tháng ${month.slice(5)}/${month.slice(0, 4)}`} description={record?.status === 'DRAFT' || !record ? 'Kỳ này chưa chốt — số liệu đang tính trực tiếp' : `${MONTH_STATUS[record.status]} ${record.closedAt ? new Date(record.closedAt).toLocaleString('vi-VN') : ''}`}
        actions={<div className="flex flex-wrap gap-2">
          {open && <Button size="sm" onClick={() => call('/compute', 'POST', 'Đã tổng hợp số liệu')}><RefreshCw />Tổng hợp số liệu</Button>}
          {open && <Button size="sm" onClick={() => call('', 'PUT', 'Đã lưu nhận định')}><Save />Lưu nhận định</Button>}
          {open && <Button size="sm" variant="primary" onClick={() => call('/close', 'POST', 'Đã chốt số liệu')}><Lock />Chốt báo cáo</Button>}
          {record?.status === 'CLOSED' && <Button size="sm" variant="primary" onClick={() => call('/submit', 'POST', 'Đã trình lãnh đạo')}><Send />Trình lãnh đạo</Button>}
          {record && record.status !== 'DRAFT' && <Badge tone={record.status === 'SUBMITTED' ? 'success' : 'info'}>{MONTH_STATUS[record.status]}</Badge>}
        </div>} />
      <CardContent><Textarea aria-label="Tồn đọng trọng yếu / ghi chú" rows={3} disabled={!open} placeholder="Tồn đọng trọng yếu / ghi chú của tháng" value={note} onChange={(e) => setNote(e.target.value)} /></CardContent>
    </Card>
  );
}

interface MonthRow { id: string; month: string; projectCode: string; status: MonthRecord['status']; closedAt: string | null; createdBy: string | null }

/** Their list of the reports drawn: period, project, closing date, author, status. */
function MonthList({ onPick, stamp }: { onPick: (month: string) => void; stamp?: string }) {
  // The stamp is the open report's status, so the list is read again after closing or submitting.
  const { data } = useData<MonthRow[]>(`/api/sale/month-reports?s=${stamp ?? ''}`);
  if (!data?.length) return null;
  return (
    <Card className="mb-4">
      <CardHeader title="Các báo cáo đã lập" />
      <CardContent>
        {/* short list: one row per month and project, most recent first */}
        <DataTable
          // no export: a short list of the reports drawn, each one prints from its own page
          noExport
          rows={data} rowKey={(r) => r.id} onRowClick={(r) => onPick(r.month)} columns={[
            { id: 'm', header: 'Kỳ báo cáo', value: (r) => `${r.month.slice(5)}/${r.month.slice(0, 4)}` },
            { id: 'p', header: 'Dự án', value: (r) => r.projectCode || 'Tất cả' },
            { id: 'c', header: 'Ngày chốt', kind: 'date', value: (r) => (r.closedAt ? vnDate(r.closedAt.slice(0, 10)) : null) },
            { id: 'u', header: 'Người lập', value: (r) => r.createdBy },
            { id: 's', header: 'Trạng thái', kind: 'status', cell: (r) => <Badge tone={r.status === 'SUBMITTED' ? 'success' : r.status === 'CLOSED' ? 'info' : 'neutral'}>{MONTH_STATUS[r.status]}</Badge> },
            { id: 'act', header: '', kind: 'actions', cell: (r) => <span className="flex justify-end"><RowAction label="Mở báo cáo tháng này" icon={<Eye />} onClick={() => onPick(r.month)} /></span> },
          ]} emptyText="Chưa có báo cáo" />
      </CardContent>
    </Card>
  );
}
