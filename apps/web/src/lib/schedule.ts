'use client';

import { api, type Option, type Tone } from '@home/ui';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { codedOption } from './catalog';

export type Track = 'MANAGEMENT' | 'LEGAL' | 'DESIGN' | 'TENDER' | 'CONSTRUCTION' | 'SALES' | 'HANDOVER';
export type TaskState = 'undated' | 'notStarted' | 'onTrack' | 'late' | 'done';

export type LinkType = 'FS' | 'SS' | 'FF' | 'SF';
export interface PlanLink { id: string; type: LinkType; lag: number; wbs: string }

/** MS Project's four link types, named the way a site team says them. */
export const LINK_LABEL: Record<LinkType, string> = {
  FS: 'Việc trước xong thì bắt đầu',
  SS: 'Bắt đầu cùng việc trước',
  FF: 'Xong cùng việc trước',
  SF: 'Việc trước bắt đầu thì xong',
};
export const LINK_OPTIONS: Option[] = Object.entries(LINK_LABEL).map(([value, label]) => ({ value, label }));
/** «1.2», «1.3SS+2», as MS Project writes the Predecessors column. */
export const linkText = (k: PlanLink) => `${k.wbs}${k.type === 'FS' && !k.lag ? '' : k.type}${k.lag ? (k.lag > 0 ? `+${k.lag}` : k.lag) : ''}`;

export interface PlanRow {
  id: string;
  wbs: string;
  rowNo: number;
  summary: boolean;
  name: string;
  track: Track;
  parentId: string | null;
  depth: number;
  workCode: string | null;
  workName: string | null;
  packageCode: string | null;
  itemCode: string | null;
  ownerPosition: string | null;
  ownerTitle: string | null;
  duration: number | null;
  constraintOn: string | null;
  startsOn: string | null;
  endsOn: string | null;
  actualStart: string | null;
  actualFinish: string | null;
  milestone: boolean;
  weight: number | null;
  links: PlanLink[];
  progress: number;
  plannedNow: number;
  state: TaskState;
  timing: { float: number; critical: boolean } | null;
  /** Dates as planned (newest baseline, else the working plan); only on the overview. */
  planStart?: string | null;
  planEnd?: string | null;
}

export interface Overview {
  tasks: PlanRow[];
  forecast: { planned: number; actual: number; spi: number | null; finish: string; forecastFinish: string | null } | null;
  counts: Record<TaskState, number>;
  baseline: { version: number; createdAt: string; reason: string } | null;
  today: string;
}

export const TRACK_LABEL: Record<Track, string> = {
  MANAGEMENT: 'Quản lý dự án',
  LEGAL: 'Pháp lý',
  DESIGN: 'Thiết kế',
  TENDER: 'Đấu thầu',
  CONSTRUCTION: 'Thi công',
  SALES: 'Bán hàng',
  HANDOVER: 'Bàn giao',
};
export const TRACK_OPTIONS: Option[] = Object.entries(TRACK_LABEL).map(([value, label]) => ({ value, label }));

export const STATE_LABEL: Record<TaskState, string> = { undated: 'Chưa có ngày', notStarted: 'Chưa tới hạn', onTrack: 'Đúng tiến độ', late: 'Chậm', done: 'Xong' };
export const STATE_TONE: Record<TaskState, Tone> = { undated: 'neutral', notStarted: 'info', onTrack: 'success', late: 'danger', done: 'success' };
export const STATE_OPTIONS: Option[] = Object.entries(STATE_LABEL).map(([value, label]) => ({ value, label }));

// A date column comes back as «2026-11-04T00:00:00.000Z» from some endpoints; only the day part is shown.
export const vnDate = (d: string | null | undefined) => (d ? d.slice(0, 10).split('-').reverse().join('/') : '—');
/** Month n of a project (1 = the month of its T1 date) as «mm/yyyy»; «Tn» only while the project has no T1 date. */
export function projectMonth(t1: string | null | undefined, n: number): string {
  if (!t1) return `T${n}`;
  const d = new Date(Date.UTC(Number(t1.slice(0, 4)), Number(t1.slice(5, 7)) + n - 2, 1));
  return `${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}
export const projectMonths = (t1: string | null | undefined, from: number, to: number) => `${projectMonth(t1, from)} – ${projectMonth(t1, to)}`;
export const percent = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(n)}%`);

/** Monday of this week, Vietnam time: weeks are keyed by it. */
export function currentMonday(): string {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
  const t = Date.parse(`${today}T00:00:00Z`);
  return new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * 86_400_000).toISOString().slice(0, 10);
}

export interface PlanProject {
  code: string;
  name: string;
  workWeek: number[];
  displayName: string | null;
  tasks: number;
  t1On: string | null;
  months: number | null;
}

/** The project every plan screen is about, kept in «?project=» so a link or reload lands on the same one. */
const LAST_PROJECT = 'home.project';
const PICKED = 'home.project.picked';

// One remembered project for the header and the page alike: each used to keep its own copy, and the
// header's stale copy overwrote the page's pick on every menu click, so the project flipped back and forth.
export const readLast = () => { try { return localStorage.getItem(LAST_PROJECT); } catch { return null; } };
export const remember = (code: string) => {
  if (readLast() === code) return;
  try { localStorage.setItem(LAST_PROJECT, code); } catch { /* storage blocked: the URL still carries it */ }
  window.dispatchEvent(new Event(PICKED));
};
export const onPicked = (fn: () => void) => { window.addEventListener(PICKED, fn); window.addEventListener('storage', fn); return () => { window.removeEventListener(PICKED, fn); window.removeEventListener('storage', fn); }; };

let planProjects: Promise<PlanProject[]> | undefined;

export function useProject() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [projects, setProjects] = useState<PlanProject[]>();
  const last = useSyncExternalStore(onPicked, readLast, () => null);
  useEffect(() => {
    planProjects ??= api<PlanProject[]>('/api/schedule/projects').finally(() => setTimeout(() => { planProjects = undefined; }, 30_000));
    void planProjects.then(setProjects, () => setProjects([]));
  }, []);
  // The project picked on one screen follows the user to the next, as in Procore; else one that already has a plan.
  const code = params.get('project') ?? projects?.find((p) => p.code === last)?.code ?? (projects?.find((p) => p.tasks) ?? projects?.[0])?.code ?? null;
  // Only a project the user chose (in the address) is remembered; a fallback must not overwrite a choice made on a screen
  // with other projects, such as a Ban's sale project, which the plan list never holds.
  const chosen = params.get('project');
  useEffect(() => { if (chosen) remember(chosen); else if (code && !last) remember(code); }, [chosen, code, last]);
  const select = (c: string) => {
    remember(c);
    const next = new URLSearchParams(params);
    next.set('project', c);
    router.replace(`${pathname}?${next}`);
  };
  const options: Option[] = (projects ?? []).map(codedOption);
  return { code, projects, options, select, current: projects?.find((p) => p.code === code) ?? null };
}
