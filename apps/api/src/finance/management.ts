export type TransferStatus = 'PLANNED' | 'IN_PROGRESS' | 'DONE';

/** The Khối's effectiveIcStatus: what moved decides, so a transfer paid in full is done whatever was ticked. */
export function transferStatus(status: TransferStatus, amount: bigint, actual: bigint): TransferStatus {
  if (status === 'DONE') return 'DONE';
  if (actual > 0n) return amount > 0n && actual >= amount ? 'DONE' : 'IN_PROGRESS';
  return status;
}

const pct = (a: bigint, b: bigint) => (b > 0n ? Number((a * 1000n) / b) / 10 : null);
const ratio = (a: bigint, b: bigint) => (b > 0n ? Number((a * 100n) / b) / 100 : null);

export interface SuiteInput { planIn: bigint; planOut: bigint; actualIn: bigint; actualOut: bigint; commitments: bigint; cash: bigint }

/** BC4, BC8 and BC10 of the Khối's management suite, as their mgmtRender computes them. */
export function suite(x: SuiteInput) {
  const receivable = x.planIn > x.actualIn ? x.planIn - x.actualIn : 0n;
  return {
    // BC4 «Chỉ số tài chính»
    kpi: { cash: x.cash, coverage: ratio(x.cash, x.commitments), collectRate: pct(x.actualIn, x.planIn), spendRate: pct(x.actualOut, x.planOut), net: x.actualIn - x.actualOut },
    // BC8 «Biến động»: actual minus plan, each direction
    variance: { planIn: x.planIn, actualIn: x.actualIn, diffIn: x.actualIn - x.planIn, rateIn: pct(x.actualIn, x.planIn), planOut: x.planOut, actualOut: x.actualOut, diffOut: x.actualOut - x.planOut, rateOut: pct(x.actualOut, x.planOut) },
    // BC10 «Vốn lưu động»: receivable is planned receipts not yet in, payable the approved requests not yet paid
    workingCapital: { receivable, payable: x.commitments, net: receivable - x.commitments, cash: x.cash },
  };
}

export interface BankRow { bank: string; cash: bigint; limit: bigint; drawn: bigint; expiresOn: string | null }

/** BC5 «Rủi ro ngân hàng»: cash and credit lines by bank, with each bank's share of the cash. */
export function byBank(accounts: { bank: string | null; closing: bigint }[], limits: { bank: string; total: bigint; drawn: bigint; expiresOn: string | null }[]) {
  const map = new Map<string, BankRow>();
  const row = (bank: string | null) => { const k = bank?.trim() || 'Chưa xác định'; if (!map.has(k)) map.set(k, { bank: k, cash: 0n, limit: 0n, drawn: 0n, expiresOn: null }); return map.get(k)!; };
  for (const a of accounts) row(a.bank).cash += a.closing;
  for (const l of limits) { const r = row(l.bank); r.limit += l.total; r.drawn += l.drawn; if (l.expiresOn && (!r.expiresOn || l.expiresOn < r.expiresOn)) r.expiresOn = l.expiresOn; }
  const rows = [...map.values()].filter((r) => r.cash || r.limit || r.drawn).sort((a, b) => (b.cash > a.cash ? 1 : b.cash < a.cash ? -1 : a.bank.localeCompare(b.bank)));
  const cash = rows.reduce((s, r) => s + r.cash, 0n);
  return rows.map((r) => ({ ...r, share: pct(r.cash, cash) }));
}
