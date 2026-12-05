/** Phụ lục A §7.2: core 30 %, leadership 20 % where the seat needs it, specialist 50 %. */
export const WEIGHTS = { CORE: 30, LEAD: 20, PRO: 50 } as const;
export type Group = keyof typeof WEIGHTS;

export interface Rated { group: Group; required: number; level: number | null }

/**
 * The weighted mean of achieved / required level, in %. Competencies the seat does not need (0) and those
 * not rated are left out; a group with nothing rated drops out and the others share its weight.
 */
export function competencyScore(rows: Rated[]): number | null {
  let sum = 0, weight = 0;
  for (const group of Object.keys(WEIGHTS) as Group[]) {
    const mine = rows.filter((r) => r.group === group && r.required > 0 && r.level !== null);
    if (!mine.length) continue;
    sum += WEIGHTS[group] * (mine.reduce((s, r) => s + r.level! / r.required, 0) / mine.length);
    weight += WEIGHTS[group];
  }
  return weight ? Math.round((sum / weight) * 1000) / 10 : null;
}

/** Phụ lục A §7.2: what the score means for pay and development. */
export function verdictOf(score: number | null): { label: string; tone: 'success' | 'info' | 'warning' } | null {
  if (score === null) return null;
  if (score >= 100) return { label: 'Đủ điều kiện xét nâng bậc', tone: 'success' };
  if (score >= 85) return { label: 'Đạt, cần kế hoạch phát triển', tone: 'info' };
  return { label: 'Cần cải thiện, xem lại sau 6 tháng', tone: 'warning' };
}

/**
 * Phụ lục A §7.1, also the bar for appointment: every specialist competency at its level, and at most two
 * others one level short. Below that by two levels, or short in three, fails.
 */
export function meetsBar(rows: Rated[]): boolean {
  const needed = rows.filter((r) => r.required > 0);
  if (needed.some((r) => r.level === null)) return false;
  if (needed.some((r) => r.group === 'PRO' && r.level! < r.required)) return false;
  const short = needed.filter((r) => r.level! < r.required);
  return short.length <= 2 && short.every((r) => r.level! >= r.required - 1);
}
