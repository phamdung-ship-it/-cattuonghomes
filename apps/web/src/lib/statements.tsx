import { DataTable, formatMoney, type Column, type Tone } from '@home/ui';

export type StatementStatus = 'PENDING' | 'CONFIRMED' | 'DISPUTED';
export const STATEMENT_STATUS: Record<StatementStatus, { label: string; tone: Tone }> = {
  PENDING: { label: 'Chờ xác nhận', tone: 'warning' }, CONFIRMED: { label: 'Đã xác nhận', tone: 'success' }, DISPUTED: { label: 'Có ý kiến', tone: 'danger' },
};

export interface StatementLine { contractId: string; projectCode: string; number: string; name: string; value: string; accepted: string; paid: string; retention: string; owed: string | null; misa: string | null }
export interface Statement { id: string; contractor: string; asOf: string; status: StatementStatus; partnerNote: string; answeredAt: string | null; createdAt: string; lines: StatementLine[]; owed: string; misa: string }

const money = (v: string | null) => (v === null ? null : formatMoney(v));

/** The frozen figures of one statement, the same for finance and for the contractor. */
export function StatementLines({ s }: { s: Statement }) {
  const columns: Column<StatementLine>[] = [
    { id: 'number', header: 'Hợp đồng', cell: (l) => <span><b className="text-navy">{l.number}</b><span className="block text-xs text-muted">{l.projectCode} · {l.name}</span></span>, footer: <b>Tổng cộng</b> },
    { id: 'value', header: 'Giá trị hợp đồng', kind: 'number', value: (l) => money(l.value) },
    { id: 'accepted', header: 'Nghiệm thu', kind: 'number', value: (l) => money(l.accepted) },
    { id: 'paid', header: 'Đã thanh toán', kind: 'number', value: (l) => money(l.paid) },
    { id: 'retention', header: 'Giữ lại', kind: 'number', value: (l) => money(l.retention) },
    { id: 'owed', header: 'Còn phải trả', kind: 'number', value: (l) => (l.owed === null ? 'Chờ thanh lý' : formatMoney(l.owed)), footer: <b>{formatMoney(s.owed)}</b> },
    { id: 'misa', header: 'Số kế toán', kind: 'number', value: (l) => money(l.misa), footer: <b>{formatMoney(s.misa)}</b> },
  ];
  // short list: one row per contract with this contractor
  return <DataTable columns={columns} rows={s.lines} rowKey={(l) => l.contractId} emptyText="Không có hợp đồng" />;
}
