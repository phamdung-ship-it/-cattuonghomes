import type { BudgetLine, Contract, PrismaClient, SpendStatus } from '../generated/prisma/client';
import { budgetState, fiscalMonths } from './rules';

/** Requests that hold money: on their way, approved or paid. */
export const LIVE_SPEND: SpendStatus[] = ['IN_APPROVAL', 'APPROVED', 'EXPORTED', 'PAID_PART', 'PAID'];
/** Điều 7: what the Khối's running budget is made of. */
export const OPERATING_CATEGORIES = ['Nhân sự', 'Hành chính – văn phòng', 'Marketing và bán hàng', 'Công nghệ – ERP – AI', 'Pháp lý', 'Dự phòng'];
/** QT-13 step 1: the Ban's cost items. Salaries are HR's and stay out. */
export const BAN_CATEGORIES = ['Marketing', 'Hoa hồng', 'Phí đại lý', 'Bảo trì, sửa chữa', 'Dịch vụ làm sổ đỏ', 'Vận hành Ban'];

const big = (v: { toFixed(n: number): string } | null | undefined) => BigInt(v?.toFixed(0) ?? '0');
type Db = Pick<PrismaClient, 'contract' | 'spendRequest' | 'ledgerActual' | 'budgetLine'>;

/** The line a contract commits: the one it names, else the project line of its lot. */
export function lineOfContract(c: Pick<Contract, 'budgetLineId' | 'projectCode' | 'lotCode'>, lines: Pick<BudgetLine, 'id' | 'scope' | 'projectCode' | 'lotCode' | 'costGroupCode'>[]): string | null {
  if (c.budgetLineId) return c.budgetLineId;
  if (!c.lotCode) return null;
  const same = lines.filter((l) => l.scope === 'PROJECT' && l.projectCode === c.projectCode && l.lotCode === c.lotCode);
  return (same.find((l) => !l.costGroupCode) ?? same[0])?.id ?? null;
}

export interface Usage { committed: bigint; spent: bigint; actual: bigint; used: number; state: ReturnType<typeof budgetState>['state'] }

/**
 * FI-01: per line, what is committed (contracts at their ceiling, other requests on their way), what was
 * paid, and what MISA booked. A contract payment counts through its contract, never twice.
 */
export async function usageOf(db: Db, lines: BudgetLine[], except?: string): Promise<Map<string, Usage>> {
  const projects = [...new Set(lines.map((l) => l.projectCode).filter((p): p is string => !!p))];
  const allLines = projects.length ? await db.budgetLine.findMany({ where: { scope: 'PROJECT', projectCode: { in: projects } } }) : [];
  const [contracts, spends, actuals] = await Promise.all([
    projects.length ? db.contract.findMany({ where: { projectCode: { in: projects } } }) : Promise.resolve([]),
    db.spendRequest.findMany({ where: { budgetLineId: { in: lines.map((l) => l.id) }, kind: { not: 'CONTRACT_PAYMENT' }, status: { in: LIVE_SPEND }, ...(except && { id: { not: except } }) }, select: { budgetLineId: true, amount: true, paidAmount: true } }),
    db.ledgerActual.findMany({ where: { OR: [{ projectCode: { in: projects } }, { departmentCode: { not: null } }] } }),
  ]);
  // Grouped once: matching every contract and actual against every line was cubic for a few hundred lines.
  const group = <T,>(xs: T[], key: (x: T) => string | null) => { const m = new Map<string, T[]>(); for (const x of xs) { const k = key(x); if (k !== null) (m.get(k) ?? m.set(k, []).get(k)!).push(x); } return m; };
  const byLine = group(contracts, (c) => lineOfContract(c, allLines));
  const spendsOf = group(spends, (s) => s.budgetLineId);
  const projectActuals = group(actuals, (a) => JSON.stringify([a.projectCode, a.costGroupCode]));
  const unitActuals = group(actuals, (a) => JSON.stringify([a.departmentCode, a.category]));
  const out = new Map<string, Usage>();
  for (const l of lines) {
    const mine = byLine.get(l.id) ?? [];
    const reqs = spendsOf.get(l.id) ?? [];
    const committed = mine.reduce((s, c) => s + (c.settledValue ? big(c.settledValue) : big(c.value) + big(c.appendixValue)), 0n) + reqs.reduce((s, r) => s + big(r.amount), 0n);
    const spent = mine.reduce((s, c) => s + big(c.paid), 0n) + reqs.reduce((s, r) => s + big(r.paidAmount), 0n);
    const months = l.fiscalYear ? new Set(fiscalMonths(l.fiscalYear)) : null;
    const actual = (l.scope === 'PROJECT'
      ? (l.costGroupCode ? projectActuals.get(JSON.stringify([l.projectCode, l.costGroupCode])) ?? [] : [])
      : (unitActuals.get(JSON.stringify([l.departmentCode, l.category])) ?? []).filter((a) => months!.has(a.month)))
      .reduce((s, a) => s + big(a.amount), 0n);
    out.set(l.id, { committed, spent, actual, ...budgetState(big(l.amount), committed) });
  }
  return out;
}

/**
 * TT-05: what a project line will cost when done. A line with a contract costs its contract plus the changes
 * approved or on their way but not yet signed as appendices; a line nobody has contracted yet still costs its budget.
 */
export function forecastLine(amount: bigint, committed: bigint, contracted: boolean, pendingChanges: bigint): bigint {
  return contracted ? committed + pendingChanges : (committed > amount ? committed : amount) + pendingChanges;
}

type ForecastDb = Pick<PrismaClient, 'contract' | 'budgetLine' | 'designChange' | 'contractAppendix'>;

export async function forecastOf(db: ForecastDb, lines: BudgetLine[], usage: Map<string, Usage>): Promise<Map<string, bigint>> {
  const projects = [...new Set(lines.filter((l) => l.scope === 'PROJECT').map((l) => l.projectCode).filter((p): p is string => !!p))];
  const out = new Map<string, bigint>();
  if (!projects.length) return out;
  const [allLines, contracts, changes, loose] = await Promise.all([
    db.budgetLine.findMany({ where: { scope: 'PROJECT', projectCode: { in: projects } } }),
    db.contract.findMany({ where: { projectCode: { in: projects } }, select: { id: true, budgetLineId: true, projectCode: true, lotCode: true } }),
    db.designChange.findMany({ where: { projectCode: { in: projects }, status: { in: ['PENDING', 'APPROVED'] } }, include: { appendices: { where: { status: 'SIGNED' }, select: { value: true } } } }),
    db.contractAppendix.findMany({ where: { designChangeId: null, status: { in: ['PENDING', 'APPROVED'] }, contract: { projectCode: { in: projects } } }, select: { value: true, contractId: true } }),
  ]);
  const lineOfLot = (project: string, lot: string | null) => lineOfContract({ budgetLineId: null, projectCode: project, lotCode: lot }, allLines);
  const pending = new Map<string, bigint>();
  const add = (line: string | null, v: bigint) => line && pending.set(line, (pending.get(line) ?? 0n) + v);
  for (const c of changes) {
    const left = big(c.costImpact) - c.appendices.reduce((s, a) => s + big(a.value), 0n);
    if (left !== 0n) add(lineOfLot(c.projectCode, c.lotCode), left);
  }
  const byId = new Map(contracts.map((c) => [c.id, c]));
  for (const a of loose) add(lineOfContract(byId.get(a.contractId)!, allLines), big(a.value));
  for (const l of lines) {
    if (l.scope !== 'PROJECT') continue;
    const contracted = contracts.some((c) => lineOfContract(c, allLines) === l.id);
    out.set(l.id, forecastLine(big(l.amount), usage.get(l.id)!.committed, contracted, pending.get(l.id) ?? 0n));
  }
  return out;
}

export interface BanLine { id: string; name: string; category: string; months: number[] }
/** A live spend on a Ban line, by the month of its due date: 0 before the year, 13 after it. */
export interface BanSpend { lineId: string; amount: number; paid: number; month: number }

/**
 * QT-13 step 7: per item, the month's budget against what was committed and paid in it, the year to date, what is left of
 * the year, and the forecast to the quarter's end (committed so far, then each remaining month at its budget or at what is
 * already committed for it, whichever is more).
 */
export function banReport(lines: BanLine[], spends: BanSpend[], month: number) {
  const quarterEnd = Math.ceil(month / 3) * 3;
  const rows = lines.map((l) => {
    const mine = spends.filter((x) => x.lineId === l.id);
    const committedIn = (m: number) => mine.filter((x) => x.month === m).reduce((a, x) => a + x.amount, 0);
    const budgetTo = (m: number) => l.months.slice(0, m).reduce((a, b) => a + b, 0);
    const ytdCommitted = mine.filter((x) => x.month >= 1 && x.month <= month).reduce((a, x) => a + x.amount, 0);
    let forecast = ytdCommitted;
    for (let m = month + 1; m <= quarterEnd; m++) forecast += Math.max(l.months[m - 1] ?? 0, committedIn(m));
    const year = budgetTo(12);
    const committed = mine.filter((x) => x.month >= 1 && x.month <= 12).reduce((a, x) => a + x.amount, 0);
    return {
      id: l.id, name: l.name, category: l.category,
      monthBudget: l.months[month - 1] ?? 0, monthCommitted: committedIn(month), monthPaid: mine.filter((x) => x.month === month).reduce((a, x) => a + x.paid, 0),
      ytdBudget: budgetTo(month), ytdCommitted, ytdPaid: mine.filter((x) => x.month >= 1 && x.month <= month).reduce((a, x) => a + x.paid, 0),
      quarterBudget: budgetTo(quarterEnd), forecast, year, committed, left: year - committed,
      state: forecast > budgetTo(quarterEnd) ? 'over' : committedIn(month) > (l.months[month - 1] ?? 0) ? 'warn' : 'ok',
    };
  });
  const keys = ['monthBudget', 'monthCommitted', 'monthPaid', 'ytdBudget', 'ytdCommitted', 'ytdPaid', 'quarterBudget', 'forecast', 'year', 'committed', 'left'] as const;
  const totals = Object.fromEntries(keys.map((k) => [k, rows.reduce((a, r) => a + r[k], 0)])) as Record<(typeof keys)[number], number>;
  return { rows, totals, quarterEnd };
}
