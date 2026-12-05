import type { Tone } from '@home/ui';

export type TaskStatus = 'done' | 'stuck' | 'overdue' | 'doing' | 'todo' | 'later';

export interface MyTask {
  id: string;
  project: { code: string; name: string };
  wbs: string;
  code: string | null;
  name: string;
  lot: { code: string; name: string } | null;
  owner: { code: string; title: string };
  startsOn: string | null;
  endsOn: string | null;
  aiStaff: string | null;
  early: boolean;
  doer: string | null;
  state: 'DOING' | 'STUCK' | null;
  stateNote: string | null;
  actualFinish: string | null;
  progress: number;
  status: TaskStatus;
  before: { name: string; code: string | null; done: boolean }[];
  /** «Tài liệu cần nộp»: `auto` lines close themselves when the paper is filed where `href` points. */
  paper: { label: string; auto: boolean; recurring: boolean; done: number | null; total: number | null; href: string | null };
  /** A deadline extension waiting for approval. */
  extension: { requestId: string; endsOn: string; reason: string } | null;
}

export interface MyTasks { today: string; seats: { code: string; title: string }[]; canSwitch: boolean; lines: MyTask[] }

export const TASK_STATUS: Record<TaskStatus, { label: string; tone: Tone }> = {
  overdue: { label: 'Quá hạn', tone: 'danger' },
  stuck: { label: 'Vướng mắc', tone: 'danger' },
  doing: { label: 'Đang làm', tone: 'info' },
  todo: { label: 'Cần làm', tone: 'warning' },
  later: { label: 'Chưa đến hạn', tone: 'neutral' },
  done: { label: 'Hoàn thành', tone: 'success' },
};
// Spec NV-04: overdue always on top.
export const STATUS_ORDER: TaskStatus[] = ['overdue', 'stuck', 'doing', 'todo', 'later', 'done'];

export type Frame = 'day' | 'week' | 'month' | 'year' | 'all';

const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The days a frame covers around today; null for the whole project. */
export function windowOf(frame: Frame, today: string): [string, string] | null {
  if (frame === 'all') return null;
  if (frame === 'day') return [today, today];
  if (frame === 'week') {
    const monday = shift(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
    return [monday, shift(monday, 6)];
  }
  if (frame === 'month') {
    const first = `${today.slice(0, 7)}-01`;
    const [y, m] = first.split('-').map(Number) as [number, number];
    return [first, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)];
  }
  return [`${today.slice(0, 4)}-01-01`, `${today.slice(0, 4)}-12-31`];
}

/** A line belongs to a frame when its window overlaps it; overdue and blocked lines show in every frame. */
export function inFrame(t: MyTask, frame: Frame, today: string): boolean {
  const w = windowOf(frame, today);
  if (!w) return true;
  if (t.status === 'overdue' || t.status === 'stuck' || (t.early && t.status === 'todo')) return true;
  if (t.status === 'done') return !!t.actualFinish && t.actualFinish >= w[0] && t.actualFinish <= w[1];
  return !!t.startsOn && !!t.endsOn && t.startsOn <= w[1] && t.endsOn >= w[0];
}
