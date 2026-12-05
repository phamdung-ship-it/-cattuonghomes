export interface Balance { on: string; account: string; amount: bigint }
export interface Flow { on: string; account: string; amount: bigint }
export interface AccountRow { account: string; opening: bigint; inflow: bigint; outflow: bigint; closing: bigint; balanceOn: string | null }

/**
 * Each account over [from, to]: the opening is its last typed balance before `from` moved by the flows after that day,
 * then the flows inside the range. A balance typed inside the range resets the account to it, as the bank's own figure wins.
 * Flows on the day of a balance are already in it.
 */
export function bankBalances(balances: Balance[], flows: Flow[], from: string, to: string): AccountRow[] {
  const accounts = [...new Set([...balances.map((b) => b.account), ...flows.map((f) => f.account)])].sort();
  return accounts.map((account) => {
    const marks = balances.filter((b) => b.account === account && b.on <= to).sort((a, b) => a.on.localeCompare(b.on));
    const moves = flows.filter((f) => f.account === account && f.on <= to);
    const before = marks.filter((b) => b.on < from).at(-1);
    let cash = before?.amount ?? 0n;
    for (const f of moves) if (f.on < from && (!before || f.on > before.on)) cash += f.amount;
    const opening = cash;
    let inflow = 0n;
    let outflow = 0n;
    let mark = before?.on ?? null;
    const days = [...new Set([...marks.filter((b) => b.on >= from).map((b) => b.on), ...moves.filter((f) => f.on >= from).map((f) => f.on)])].sort();
    for (const d of days) {
      for (const f of moves.filter((x) => x.on === d)) f.amount >= 0n ? (inflow += f.amount) : (outflow -= f.amount);
      const typed = marks.find((b) => b.on === d);
      cash = typed ? typed.amount : cash + moves.filter((x) => x.on === d).reduce((s, x) => s + x.amount, 0n);
      if (typed) mark = d;
    }
    return { account, opening, inflow, outflow, closing: cash, balanceOn: mark };
  });
}

export interface BankAccount { id: string; bank: string; number: string }
const digits = (s: string) => s.replace(/\D/g, '');

/** The registered account a typed name points at: its number (6 digits or more) inside the text; the longest wins. */
export function matchAccount<T extends BankAccount>(text: string, accounts: T[]): T | null {
  const d = digits(text);
  if (!d) return null;
  // «8600032310_PBT_M» (maintenance fund) shares its digits with «8600032310»: the number written out in full decides.
  const full = (a: T) => (text.includes(a.number) ? a.number.length : 0);
  return accounts.filter((a) => digits(a.number).length >= 6 && d.includes(digits(a.number))).sort((a, b) => full(b) - full(a) || digits(b.number).length - digits(a.number).length || a.number.length - b.number.length)[0] ?? null;
}
