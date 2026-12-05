/** The pure part of the approval engine: which tier applies and who signs, in what order. */

export const GROUP_CEO = 'GROUP_CEO';
export const GROUP_BOARD = 'GROUP_BOARD';
export const MANAGER = 'MANAGER';
const CHECK = 'CHECK:';

/** Điều 5.1: the Khối director is also the group CEO; acting as CEO stays a separate step. */
export const ACTS_FOR = 'HOME-BOD-01';

export interface Tier {
  maxAmount: number | null;
  maxPercent: number | null;
  eitherLimit: boolean;
  steps: string[];
}

export interface Seat {
  code: string;
  title: string;
  reportsTo: string | null;
}

export interface PlannedStep {
  token: string;
  positionCode: string;
  label: string;
  check: boolean;
}

export function fits(t: Tier, amount: number, percent: number | null): boolean {
  const byAmount = t.maxAmount === null || amount <= t.maxAmount;
  if (t.maxPercent === null) return byAmount;
  const byPercent = percent !== null && percent <= t.maxPercent;
  if (t.eitherLimit) return (t.maxAmount !== null && amount <= t.maxAmount) || byPercent;
  return byAmount && byPercent;
}

export const pickTier = <T extends Tier>(tiers: T[], amount: number, percent: number | null) => tiers.find((t) => fits(t, amount, percent));

export const isGroupStep = (token: string) => token === GROUP_CEO || token === GROUP_BOARD;

export function validToken(raw: string, seats: ReadonlyMap<string, Seat>): boolean {
  const token = raw.startsWith(CHECK) ? raw.slice(CHECK.length) : raw;
  return token === MANAGER || isGroupStep(token) || seats.has(token);
}

/**
 * Turns a tier's tokens into seats for one preparer. A step the preparer's own seat would sign
 * goes to that seat's superior (Điều 5.6), and a seat signing twice in a row (or checking then signing) signs once. A control
 * step on the preparer's own seat is dropped: with one person per seat nobody else could sign it.
 */
export function planSteps(tokens: string[], preparerSeats: string[], seats: ReadonlyMap<string, Seat>): PlannedStep[] | string {
  const own = preparerSeats[0] ? seats.get(preparerSeats[0]) : undefined;
  const out: PlannedStep[] = [];
  let selfCheck = false;
  for (const raw of tokens) {
    const check = raw.startsWith(CHECK);
    const token = check ? raw.slice(CHECK.length) : raw;
    let code: string;
    let label: string;
    if (token === GROUP_CEO) { code = ACTS_FOR; label = 'Tổng Giám đốc (thẩm quyền Tập đoàn)'; }
    else if (token === GROUP_BOARD) { code = ACTS_FOR; label = 'Hội đồng quản trị (ghi nhận nghị quyết)'; }
    else {
      code = token === MANAGER ? own?.reportsTo ?? '' : token;
      if (!code) return 'Vị trí của người lập không có cấp trên trực tiếp để duyệt.';
      if (check && preparerSeats.includes(code)) { selfCheck = true; continue; }
      if (!check && preparerSeats.includes(code)) {
        const up = seats.get(code)?.reportsTo;
        if (!up) return `Người lập đang giữ ${code} nên không tự duyệt được, và vị trí này không có cấp trên trong Khối.`;
        code = up;
      }
      label = seats.get(code)?.title ?? code;
    }
    const prev = out.at(-1);
    if (prev && prev.positionCode === code && !isGroupStep(token) && !isGroupStep(prev.token)) {
      if (prev.check === check || prev.check === false) continue;
      // The same seat checks then signs: one person cannot take two steps, and the signature covers the check.
      out.pop();
    }
    out.push({ token, positionCode: code, label: check ? `Kiểm soát: ${label}` : label, check });
  }
  if (!out.length && selfCheck) {
    const up = own?.reportsTo ? seats.get(own.reportsTo) : undefined;
    if (!up) return 'Bậc duyệt chỉ có bước kiểm soát của chính người lập, và vị trí này không có cấp trên trong Khối.';
    return [{ token: MANAGER, positionCode: up.code, label: up.title, check: false }];
  }
  return out.length ? out : 'Bậc duyệt chưa có bước nào.';
}
