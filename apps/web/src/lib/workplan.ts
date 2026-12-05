import type { Option, Tone } from '@home/ui';

export type PlanState = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REVIEW' | 'CLOSED';
export type ItemState = 'TODO' | 'DOING' | 'REVIEW' | 'DONE' | 'CANCELLED' | 'MOVED';

export const PLAN_STATE: Record<PlanState, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Đang lập', tone: 'neutral' },
  PENDING: { label: 'Chờ trưởng bộ phận duyệt', tone: 'warning' },
  APPROVED: { label: 'Đang thực hiện', tone: 'info' },
  REVIEW: { label: 'Chờ xác nhận đánh giá', tone: 'violet' },
  CLOSED: { label: 'Đã chốt đánh giá', tone: 'success' },
};

export const ITEM_STATE: Record<ItemState, { label: string; tone: Tone }> = {
  TODO: { label: 'Chưa làm', tone: 'neutral' },
  DOING: { label: 'Đang làm', tone: 'info' },
  REVIEW: { label: 'Chờ nghiệm thu', tone: 'violet' },
  DONE: { label: 'Đã xong', tone: 'success' },
  CANCELLED: { label: 'Đã huỷ', tone: 'neutral' },
  MOVED: { label: 'Chuyển tháng sau', tone: 'neutral' },
};

export interface ItemCan { edit: boolean; remove: boolean; start: boolean; report: boolean; files: boolean; accept: boolean; reopen: boolean; cancel: boolean; comment: boolean }

export interface WorkItem {
  id: string; title: string; result: string; dueOn: string; week: number; state: ItemState; goal: number | null;
  collaboratorIds: string[]; collaborators: string[]; assignedBy: string; fromMeeting: boolean; carried: boolean; source: string; actionId: string | null; projectCode: string | null;
  doneNote: string; doneAt: string | null; acceptedBy: string | null; overdue: boolean;
}

export interface Plan {
  id: string; month: string; state: PlanState; owner: string; ownerId: string; seat: string; head: string | null;
  goals: { text: string; kpiId: string | null; objectiveId?: string | null }[]; aiUses: { text: string; hours: number }[]; risks: { text: string; help: string }[];
  requestId: string | null; selfScore: number | null; selfNote: string; score: number | null; headNote: string; confirmedBy: string | null;
  onTime: number | null; kpis: Option[]; objectives: Option[];
  items: (WorkItem & { comments: number; can: ItemCan })[];
  role: 'owner' | 'head' | 'viewer';
  can: { edit: boolean; goals: boolean; add: boolean; submit: boolean; review: boolean; confirm: boolean; approve: boolean };
}

export interface Mine {
  month: string; today: string; seat: string | null; canCreate: boolean; isHead: boolean; plan: Plan | null;
  helping: (WorkItem & { planId: string; owner: string })[];
}

export interface ItemDetail extends WorkItem {
  plan: { id: string; month: string; state: PlanState; owner: string; goals: string[] };
  action: { id: string; title: string; quarter: number | null } | null;
  comments: { id: string; body: string; by: string; mine: boolean; at: string }[];
  can: ItemCan;
}

export const vnMonth = (m: string) => `${Number(m.slice(5))}/${m.slice(0, 4)}`;
export const shiftMonth = (m: string, n: number) => {
  const d = new Date(`${m}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 7);
};
export const daysIn = (m: string) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)), 0)).getUTCDate();
export const weeksOf = (m: string) => Array.from({ length: Math.ceil(daysIn(m) / 7) }, (_, i) => i + 1);
export const weekRange = (m: string, w: number) => `${(w - 1) * 7 + 1}–${Math.min(w * 7, daysIn(m))}/${Number(m.slice(5))}`;

export interface DeptAction {
  id: string; title: string; quarter: number | null; kpiId: string | null; done: boolean; items: number; itemsDone: number; people: string[];
  work: { id: string; title: string; state: ItemState; month: string; owner: string }[];
}
export interface DeptPlan {
  department: { code: string; name: string }; year: number; exists: boolean;
  mission: string; resources: string; coordination: string; risks: string; outputs: string; targets: string[];
  kpis: { id: string; name: string; target: string; perspective: string; actions: number; done: number }[];
  actions: DeptAction[];
  canEdit: boolean;
}
export interface DeptRow { code: string; name: string; head: string | null; mine: boolean; own: boolean; plan: { actions: number; done: number; linked: number; items: number; itemsDone: number } | null }

/** The year plans and KPI quarters run on the fiscal year, 1 April to 31 March, named by the year it starts. */
export const fiscalYearOf = (d: string) => (Number(d.slice(5, 7)) >= 4 ? Number(d.slice(0, 4)) : Number(d.slice(0, 4)) - 1);
export const fiscalQuarterOf = (d: string) => Math.floor(((Number(d.slice(5, 7)) + 8) % 12) / 3) + 1;
/** «tháng 4–6» for quarter 1; with the fiscal year, «tháng 1–3/2027» for its quarter 4. */
export const quarterMonths = (q: number, fiscalYear?: number) => {
  const from = ((3 * q) % 12) + 1;
  return `tháng ${from}–${from + 2}${fiscalYear === undefined ? '' : `/${q === 4 ? fiscalYear + 1 : fiscalYear}`}`;
};
