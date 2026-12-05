import type { Tone } from '@home/ui';

export type PurchaseState = 'DRAFT' | 'PENDING' | 'APPROVED' | 'SENT' | 'ORDERED' | 'RECEIVED' | 'BILLED' | 'CANCELLED';
export const PURCHASE_STATE: Record<PurchaseState, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Nháp', tone: 'neutral' }, PENDING: { label: 'Chờ trưởng bộ phận duyệt', tone: 'warning' }, APPROVED: { label: 'Chờ chuyển phòng Mua hàng', tone: 'info' },
  SENT: { label: 'Đang mua', tone: 'info' }, ORDERED: { label: 'Chờ nhận hàng', tone: 'violet' }, RECEIVED: { label: 'Chờ lập đề nghị thanh toán', tone: 'warning' },
  BILLED: { label: 'Đã lập đề nghị thanh toán', tone: 'success' }, CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
};

export interface PurchaseRow {
  id: string; code: string; departmentCode: string | null; budgetLineId: string | null; reason: string; neededBy: string; amount: number; state: PurchaseState;
  requestId: string | null; procureRef: string; orderNo: string; supplier: string; supplierTaxCode: string; orderAmount: number | null; quotes: number | null;
  orderedOn: string | null; receivedOn: string | null; receiptOk: boolean | null; receiptNote: string; spendId: string | null; createdAt: string;
}
