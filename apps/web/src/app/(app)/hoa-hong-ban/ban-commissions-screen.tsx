'use client';

import { api, Badge, Button, DataTable, Dialog, DialogContent, Field, formatMoney, PageHeader, Select, toast, useList, type Column, type Page, type Tone } from '@home/ui';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

interface Sheet { id: string; month: string; status: string; total: string; lines: number; publishedAt: string | null; paidOn: string | null }
export interface Cost { revenue: string; cost: string; cap: string; used: number; warn: boolean; costCap: number; costWarn: number }
export const SHEET_STATUS: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Đang lập', tone: 'neutral' }, PUBLISHED: { label: 'Đã công bố, nhận khiếu nại', tone: 'info' }, IN_APPROVAL: { label: 'Chờ duyệt', tone: 'warning' },
  APPROVED: { label: 'Đã duyệt, chờ Tài chính kiểm tra', tone: 'warning' }, CHECKED: { label: 'Tài chính đã kiểm tra, chờ chi', tone: 'info' }, PAID: { label: 'Đã chi', tone: 'success' },
};
export const monthLabel = (m: string) => `Tháng ${m.slice(5)}/${m.slice(0, 4)}`;

/** Điều 20.6 on every commission screen of the Ban: the year's selling cost against its cap. */
export function CostLine({ cost }: { cost?: Cost }) {
  if (!cost) return null;
  return (
    <div className={`mb-4 rounded-lg border p-3 text-sm shadow-card ${cost.warn ? 'border-danger bg-danger-soft text-danger' : 'border-border bg-card text-text-2'}`}>
      Chi phí bán hàng năm nay {formatMoney(cost.cost)} trên trần {formatMoney(cost.cap)} ({cost.costCap} % doanh thu ký {formatMoney(cost.revenue)}): đã dùng {cost.used.toLocaleString('vi-VN')} %{cost.warn ? `, vượt mức cảnh báo ${cost.costWarn} %` : ''}.
    </div>
  );
}

/** QT-12 for Ban projects: the monthly sheets under Chương IV. */
export function BanCommissionsScreen({ canPrepare }: { canPrepare: boolean }) {
  const router = useRouter();
  const list = useList<Sheet, Page<Sheet> & { cost: Cost }>('/api/sale/ban-commissions', { id: 'month', dir: 'desc' });
  const [adding, setAdding] = useState(false);
  const cols: Column<Sheet>[] = [
    { id: 'month', header: 'Tháng', sortable: true, value: (s) => monthLabel(s.month) },
    { id: 'lines', header: 'Số dòng', kind: 'number', value: (s) => s.lines },
    { id: 'total', header: 'Tổng chi', kind: 'money', value: (s) => s.total },
    { id: 'paidOn', header: 'Ngày chi', kind: 'date', value: (s) => s.paidOn },
    { id: 'status', header: 'Trạng thái', kind: 'status', cell: (s) => <Badge tone={SHEET_STATUS[s.status]?.tone}>{SHEET_STATUS[s.status]?.label}</Badge> },
  ];
  return (
    <>
      <PageHeader title="Hoa hồng của Ban" />
      <CostLine cost={list.data?.cost} />
      {/* read only: a row opens its month's sheet, where every step of QT-12 is */}
      <DataTable columns={cols} rows={list.rows} rowKey={(s) => s.id} loading={list.loading} paging={list.paging} search={{ ...list.search, placeholder: 'Tìm tháng, VD 2026-10' }} sort={list.sort} onSortChange={list.onSortChange}
        actions={canPrepare && <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus />Lập bảng tháng</Button>}
        onRowClick={(s) => router.push(`/hoa-hong-ban/${s.id}`)} emptyText="Chưa có bảng hoa hồng nào" />
      <Dialog open={adding} onOpenChange={setAdding}>{adding && <NewSheet onDone={(id) => router.push(`/hoa-hong-ban/${id}`)} />}</Dialog>
    </>
  );
}

function NewSheet({ onDone }: { onDone: (id: string) => void }) {
  const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i - 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const [month, setMonth] = useState(months[0]!);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const s = await api<{ id: string }>('/api/sale/ban-commissions', { method: 'POST', body: { month } }); toast.success('Đã lập bảng từ giao dịch đạt mốc'); onDone(s.id); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent title="Lập bảng hoa hồng tháng" footer={<Button variant="primary" loading={busy} onClick={save}>Lập bảng</Button>}>
      <Field label="Tháng" htmlFor="nm"><Select id="nm" value={month} options={months.map((m) => ({ value: m, label: monthLabel(m) }))} onChange={setMonth} /></Field>
    </DialogContent>
  );
}
