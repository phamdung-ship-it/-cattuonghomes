'use client';

import { api, Badge, confirm, Select, toast, type Option, type Tone } from '@home/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

export type Level = 'BLOCK' | 'DEPARTMENT' | 'POSITION';
export type Perspective = 'FINANCE' | 'CUSTOMER' | 'PROCESS' | 'LEARNING';
export type Direction = 'UP' | 'DOWN';
export type Grade = 'EXCELLENT' | 'GOOD' | 'MEETS' | 'IMPROVE' | 'FAIL';
export type CycleStatus = 'OPEN' | 'SCORING' | 'CALIBRATING' | 'SUBMITTED' | 'PUBLISHED';

export interface Kpi {
  id: string; year: number; level: Level; perspective: Perspective; departmentCode: string | null; positionCode: string | null;
  name: string; unit: string; direction: Direction; target: string; weight: string; metric: string | null; qualitative: boolean; note: string;
}
export interface Seat { code: string; title: string; department: string; level: string; reportsTo: string | null }
export interface Cycle { code: string; year: number; quarter: number; status: CycleStatus; startsOn: string; endsOn: string; publishedAt: string | null; causes: string; lessons: string }
export interface Reading { id: string; kpiId: string; actual: string | null; score: string | null; evidence: string; auto: boolean; files: { id: string; name: string }[] }
export interface Rating {
  id: string; positionCode: string; userId: string | null; score: string | null; proposed: Grade | null; proposalNote: string; calibrated: Grade | null; final: Grade | null;
  p3Rate: string | null; complaint: string | null; complainedAt: string | null; answer: string | null;
}
export interface SeatScore { code: string; own: number | null; department: number | null; score: number | null }
export interface Objective { id: string; year: number; perspective: Perspective; departmentCode: string | null; parentId: string | null; title: string; months: number[] }
export interface CycleView {
  cycle: Cycle; rejectedNote: string | null; kpis: Kpi[]; objectives: Objective[]; readings: Reading[];
  seats: (Seat & { holder: { id: string; fullName: string } | null; rated: boolean })[];
  scores: { block: number | null; departments: Record<string, number | null>; seats: SeatScore[] };
  ratings: Rating[]; excellentCap: number; mySeats: string[]; aiReady: boolean;
  history: { code: string; year: number; quarter: number; block: number | null; departments: Record<string, number | null> }[];
}
export interface Metric { label: string; unit: string; direction: Direction }

export const PERSPECTIVE: Record<Perspective, string> = { FINANCE: 'Tài chính', CUSTOMER: 'Khách hàng – thị trường', PROCESS: 'Quy trình nội bộ', LEARNING: 'Học hỏi – phát triển' };
export const PERSPECTIVES = Object.keys(PERSPECTIVE) as Perspective[];
export const GRADE: Record<Grade, { label: string; tone: Tone }> = {
  EXCELLENT: { label: 'Xuất sắc', tone: 'success' }, GOOD: { label: 'Đạt tốt', tone: 'success' }, MEETS: { label: 'Đạt', tone: 'info' }, IMPROVE: { label: 'Cần cải thiện', tone: 'warning' }, FAIL: { label: 'Không đạt', tone: 'danger' },
};
export const GRADE_OPTIONS: Option[] = (Object.keys(GRADE) as Grade[]).map((g) => ({ value: g, label: GRADE[g].label }));
export const STATUS: Record<CycleStatus, { label: string; tone: Tone }> = {
  OPEN: { label: 'Đang theo dõi', tone: 'info' }, SCORING: { label: 'Đã chốt số, chờ đề xuất xếp loại', tone: 'warning' }, CALIBRATING: { label: 'Đang hiệu chuẩn', tone: 'warning' },
  SUBMITTED: { label: 'Chờ Giám đốc Khối duyệt', tone: 'violet' }, PUBLISHED: { label: 'Đã công bố', tone: 'success' },
};

/** Phụ lục B 5.2, as the API grades. */
export function gradeOf(score: number | null): Grade | null {
  if (score === null) return null;
  return score >= 120 ? 'EXCELLENT' : score >= 100 ? 'GOOD' : score >= 85 ? 'MEETS' : score >= 70 ? 'IMPROVE' : 'FAIL';
}

export const num = (v: string | number | null | undefined, digits = 2) => (v === null || v === undefined || v === '' ? null : Number(v).toLocaleString('vi-VN', { maximumFractionDigits: digits }));
export const target = (k: Pick<Kpi, 'direction' | 'target' | 'unit'>) => `${k.direction === 'DOWN' ? '≤' : '≥'} ${num(k.target)} ${k.unit}`;
export const seatName = (code: string) => code.replace('HOME-', '');

/** Green from 100 %, amber from 80 %, red below (EMP's traffic light the Khối already reads). */
export function ScoreBadge({ score }: { score: string | number | null }) {
  if (score === null || score === undefined) return <span className="text-muted">Chưa có số</span>;
  const s = Number(score);
  return <Badge tone={s >= 100 ? 'success' : s >= 80 ? 'warning' : 'danger'}>{num(s, 1)} %</Badge>;
}

export function GradeBadge({ grade }: { grade: Grade | null }) {
  return grade ? <Badge tone={GRADE[grade].tone}>{GRADE[grade].label}</Badge> : <span className="text-muted">—</span>;
}

/** The quarter picked on any KPI screen, kept in `?cycle=` so a notification link opens the right one. */
export function useCycle() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [cycles, setCycles] = useState<Cycle[]>();
  const load = useCallback(() => api<Cycle[]>('/api/ops/cycles').then(setCycles, (e: Error) => toast.error(e.message)), []);
  useEffect(() => { void load(); }, [load]);
  // The quarter running today, not the newest one opened ahead of time.
  const day = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const code = params.get('cycle') ?? (cycles?.find((c) => c.startsOn.slice(0, 10) <= day && day <= c.endsOn.slice(0, 10)) ?? cycles?.[0])?.code ?? null;
  const pick = (c: string) => {
    const next = new URLSearchParams(params);
    next.set('cycle', c);
    router.replace(`${pathname}?${next}`);
  };
  const picker = cycles?.length ? <Select value={code ?? undefined} options={cycles.map((c) => ({ value: c.code, label: `Quý ${c.quarter}/${c.year}` }))} onChange={pick} className="w-36" /> : null;
  return { cycles, code, pick, picker, reloadCycles: load };
}

/** Ask, run, tell; returned so the button keeps spinning until it is done. */
export async function confirmThen(question: string, run: () => Promise<unknown>, saved: string, after: () => void) {
  if (!(await confirm(question))) return;
  try {
    await run();
    toast.success(saved);
    after();
  } catch (e) {
    toast.error((e as Error).message);
  }
}
