import type { KpiDirection, KpiGrade } from '../generated/prisma/client';

/** Above Xuất sắc's 120 % so the top grade stays reachable; EMP's cap of 100 would have hidden it. */
const SCORE_CAP = 150;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** QC-06 / EMP bsc/scoring.ts: percent of target, «lower is better» inverted; null when nothing was read. */
export function scoreOf(direction: KpiDirection, target: number, actual: number | null): number | null {
  if (actual === null || !Number.isFinite(actual)) return null;
  let s: number;
  if (direction === 'UP') s = target === 0 ? (actual >= 0 ? 100 : 0) : (actual / target) * 100;
  else if (actual <= 0) s = 100;
  else s = target <= 0 ? 0 : (target / actual) * 100;
  return round2(Math.max(0, Math.min(SCORE_CAP, s)));
}

/** Weighted mean over the KPIs that have a score; unmeasured ones are left out, not counted as 0. */
export function weightedScore(rows: { weight: number; score: number | null }[]): number | null {
  const measured = rows.filter((r) => r.score !== null && r.weight > 0);
  const total = measured.reduce((t, r) => t + r.weight, 0);
  if (!total) return null;
  return round2(measured.reduce((t, r) => t + r.weight * (r.score as number), 0) / total);
}

/** Phụ lục B 5.1: heads 70 % department + 30 % own, everyone else 80 % own + 20 % department. */
export function seatScore(isHead: boolean, own: number | null, department: number | null): number | null {
  if (own === null) return department;
  if (department === null) return own;
  const d = isHead ? 0.7 : 0.2;
  return round2(department * d + own * (1 - d));
}

export const GRADES: KpiGrade[] = ['EXCELLENT', 'GOOD', 'MEETS', 'IMPROVE', 'FAIL'];

/** Phụ lục B 5.2: [lowest score, P3 at the band floor, P3 at the band top, next band's floor]. */
const BANDS: Record<KpiGrade, [number, number, number, number]> = {
  EXCELLENT: [120, 120, 120, Infinity],
  GOOD: [100, 100, 115, 120],
  MEETS: [85, 70, 95, 100],
  IMPROVE: [70, 40, 60, 85],
  FAIL: [-Infinity, 0, 0, 70],
};

export function gradeOf(score: number | null): KpiGrade | null {
  if (score === null) return null;
  return GRADES.find((g) => score >= BANDS[g][0]) ?? 'FAIL';
}

/** P3 rate in %: linear inside the score's band; a grade moved by calibration takes its band's floor. */
export function p3RateOf(grade: KpiGrade, score: number | null): number {
  const [low, floor, top, next] = BANDS[grade];
  if (score === null || gradeOf(score) !== grade || !Number.isFinite(low) || !Number.isFinite(next)) return floor;
  return round2(floor + ((score - low) / (next - low)) * (top - floor));
}

/** QC-06 Điều 3: at most 20 % Xuất sắc, rounded down (16 seats → 3). */
export const excellentCap = (rated: number) => Math.floor(rated * 0.2);
