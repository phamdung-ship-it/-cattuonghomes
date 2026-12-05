import type { ContractStatus, Prisma } from '../generated/prisma/client';

/** The money of one contract in whole đồng; null where the record has no figure yet. */
export interface ContractMoney {
  number: string | null;
  status: ContractStatus;
  value: bigint;
  appendixValue: bigint | null;
  settledValue: bigint | null;
  paid: bigint;
}

const ceiling = (c: ContractMoney) => c.value + (c.appendixValue ?? 0n);

/**
 * TT-10: what is still owed, always worked out here and never typed. A suspended contract owes what its
 * liquidation record settles, so it stays unknown (null) until that figure is in.
 */
export function remaining(c: ContractMoney): bigint | null {
  if (c.status === 'SUSPENDED') return c.settledValue === null ? null : c.settledValue - c.paid;
  return (c.settledValue ?? ceiling(c)) - c.paid;
}

/** TT-11 and HD-10: what a save may not leave behind. */
export function blockers(c: ContractMoney): string[] {
  const out: string[] = [];
  if (c.settledValue !== null && c.settledValue > ceiling(c)) out.push('Giá trị quyết toán lớn hơn giá trị hợp đồng cộng phụ lục.');
  if (c.settledValue !== null && c.paid > c.settledValue) out.push('Số đã trả lớn hơn giá trị quyết toán.');
  if (c.status === 'DRAFT' && c.paid > 0n) out.push('Hợp đồng dự kiến ký chưa được thanh toán.');
  if (c.status !== 'DRAFT' && !c.number) out.push('Ghi số hợp đồng trước khi chuyển hợp đồng sang hiệu lực.');
  return out;
}

/** What the book shows against a row: the blockers above, which old records loaded as they were may carry, and the warnings. */
export function issues(c: ContractMoney): string[] {
  const out = blockers(c);
  // A tenfold slip of one zero is the usual cause (256/2026/HĐXD-TT: 2.160.000 against 21.600.000).
  if (c.settledValue !== null && c.value > 0n && (c.settledValue >= c.value * 5n || c.settledValue * 5n <= c.value)) out.push('Quyết toán lệch giá trị hợp đồng từ 5 lần trở lên: kiểm tra lại số.');
  if (!c.number) out.push('Chưa có số hợp đồng: tính vào ngân sách cam kết, chưa được thanh toán.');
  return out;
}

export const moneyOf = (c: { number: string | null; status: ContractStatus; value: Prisma.Decimal; appendixValue: Prisma.Decimal | null; settledValue: Prisma.Decimal | null; paid: Prisma.Decimal }): ContractMoney => ({
  number: c.number, status: c.status, value: BigInt(c.value.toFixed(0)), appendixValue: c.appendixValue === null ? null : BigInt(c.appendixValue.toFixed(0)),
  settledValue: c.settledValue === null ? null : BigInt(c.settledValue.toFixed(0)), paid: BigInt(c.paid.toFixed(0)),
});

/** The customer's contract-number normaliser (BR-316): case, spaces, accents and punctuation do not count. */
export const normNumber = (s: string | null | undefined): string =>
  (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase().replace(/[^A-Z0-9]/g, '');
