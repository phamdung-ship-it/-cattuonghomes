/** The ledger kinds, in the order lines of one day are listed. */
export const LEDGER_KINDS = ['OPENING', 'APPENDIX', 'ADVANCE', 'ACCEPTANCE', 'PAYMENT', 'ADVANCE_RECOVERY', 'RETENTION', 'RETENTION_RELEASE', 'SETTLEMENT'] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LEDGER_LABEL: Record<LedgerKind, string> = {
  OPENING: 'Số dư đầu kỳ', APPENDIX: 'Phụ lục', ADVANCE: 'Tạm ứng', ACCEPTANCE: 'Nghiệm thu', PAYMENT: 'Thanh toán', ADVANCE_RECOVERY: 'Thu hồi tạm ứng',
  RETENTION: 'Giữ lại', RETENTION_RELEASE: 'Hoàn trả giữ lại', SETTLEMENT: 'Quyết toán',
};

export interface LedgerLine {
  on: string | null;
  kind: LedgerKind;
  refCode: string | null;
  description: string;
  /** Raises what party A owes: an acceptance. */
  debit: bigint;
  /** Lowers it: an advance or the net of a payment. */
  credit: bigint;
  /** Shown, never added: an appendix changes the price, recovery and retention are already inside the payment's net. */
  info: bigint | null;
  id?: string;
  canCancel?: boolean;
}

/**
 * The customer's `dungSo`: lines by date, then kind, undated last, with the running balance party A still owes.
 * A negative balance means more was paid than was accepted.
 */
export function buildLedger(lines: LedgerLine[]) {
  const sorted = [...lines].sort((a, b) => (a.on ?? '9999').localeCompare(b.on ?? '9999') || LEDGER_KINDS.indexOf(a.kind) - LEDGER_KINDS.indexOf(b.kind));
  let balance = 0n, debit = 0n, credit = 0n;
  const entries = sorted.map((l) => {
    balance += l.debit - l.credit; debit += l.debit; credit += l.credit;
    return {
      id: l.id ?? null, on: l.on, kind: l.kind, kindLabel: LEDGER_LABEL[l.kind], refCode: l.refCode, description: l.description,
      debit: l.debit.toString(), credit: l.credit.toString(), info: l.info?.toString() ?? null, balance: balance.toString(), canCancel: !!l.canCancel,
    };
  });
  return { entries, debit: debit.toString(), credit: credit.toString(), balance: balance.toString(), payable: (balance > 0n ? balance : 0n).toString(), overpaid: (balance < 0n ? -balance : 0n).toString() };
}

/** Advances are recovered oldest first, so each advance shows what of it is back and what is still out; one not yet approved was never paid. */
export function allocateRecovery<T extends { amount: bigint; counts?: boolean }>(advances: T[], recovered: bigint) {
  let left = recovered;
  return advances.map((a) => {
    if (a.counts === false) return { ...a, recovered: 0n, outstanding: 0n };
    const back = left < a.amount ? left : a.amount;
    left -= back;
    return { ...a, recovered: back, outstanding: a.amount - back };
  });
}
