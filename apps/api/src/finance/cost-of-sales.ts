/**
 * Monthly IRR of net cash flows one month apart (index 0 = first month), by bisection on NPV.
 * Null when the flows never change sign, or the rate lies outside −99.99% … +1000% a month.
 */
export function irr(flows: number[]): number | null {
  if (!flows.some((f) => f > 0) || !flows.some((f) => f < 0)) return null;
  const npv = (r: number) => flows.reduce((s, f, i) => s + f / (1 + r) ** i, 0);
  let lo = -0.9999, hi = 10;
  let fLo = npv(lo);
  if (Math.sign(fLo) === Math.sign(npv(hi))) return null;
  for (let i = 0; i < 200 && hi - lo > 1e-10; i++) {
    const mid = (lo + hi) / 2;
    const fMid = npv(mid);
    if (Math.sign(fMid) === Math.sign(fLo)) { lo = mid; fLo = fMid; } else hi = mid;
  }
  return (lo + hi) / 2;
}

/** A monthly rate as a yearly one, compounded. */
export const yearly = (monthly: number) => (1 + monthly) ** 12 - 1;

export interface WorkCost { code: string; name: string; area: number | null; revenue: bigint | null; direct: bigint }
export interface WorkShare extends WorkCost { shared: bigint; total: bigint; perM2: number | null; margin: bigint | null }

/**
 * FI-06 allocation rule: a saleable work keeps its own cost; costs of works with no saleable area (technical works
 * DA.TV, DA.QL…) and costs tied to no work go to a pool spread by saleable area. The last saleable work takes the
 * rounding so the parts add up. With no saleable area anywhere the pool stays unallocated.
 */
export function allocate(works: WorkCost[], loose: bigint): { rows: WorkShare[]; unallocated: bigint } {
  const saleable = works.filter((w) => (w.area ?? 0) > 0);
  const pool = loose + works.filter((w) => !((w.area ?? 0) > 0)).reduce((s, w) => s + w.direct, 0n);
  const area = saleable.reduce((s, w) => s + w.area!, 0);
  let left = saleable.length ? pool : 0n;
  const last = saleable.at(-1);
  const rows = works.map((w) => {
    const sells = (w.area ?? 0) > 0;
    const shared = !sells ? 0n : w === last ? left : (pool * BigInt(Math.round(w.area! * 100))) / BigInt(Math.round(area * 100));
    if (sells) left -= shared;
    const total = sells ? w.direct + shared : 0n;
    return { ...w, shared, total, perM2: sells ? Number(total) / w.area! : null, margin: sells && w.revenue !== null ? w.revenue - total : null };
  });
  return { rows, unallocated: saleable.length ? 0n : pool };
}
