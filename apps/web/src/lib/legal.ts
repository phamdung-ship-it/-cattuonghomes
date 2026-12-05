import type { Tone } from '@home/ui';

export interface Procedure {
  code: string;
  name: string;
  authority: string;
  statutoryDays: number | null;
  calendarDays: boolean;
  basis: string;
  documents: string[];
}

export type StepStatus = 'notFiled' | 'waiting' | 'overdue' | 'returned' | 'resubmit' | 'done';

export interface Filing {
  id: string;
  round: number;
  filedOn: string;
  receiptNo: string | null;
  dueOn: string | null;
  status: 'WAITING' | 'RETURNED' | 'DONE';
  answeredOn: string | null;
  answer: string | null;
  createdBy: string | null;
}

export interface LegalLine {
  taskId: string;
  wbs: string;
  name: string;
  milestone: boolean;
  ownerTitle: string | null;
  startsOn: string | null;
  endsOn: string | null;
  promised: string | null;
  progress: number;
  actualFinish: string | null;
  procedure: Procedure | null;
  ready: string[];
  checked: { by: string | null; at: string } | null;
  filings: Filing[];
  status: StepStatus;
  onTime: boolean | null;
}

export interface Roadmap {
  today: string;
  lines: LegalLine[];
  summary: { steps: number; done: number; onTimeRate: number | null; waiting: number; overdue: number; returned: number };
}

export const STEP_STATUS: Record<StepStatus, { label: string; tone: Tone }> = {
  notFiled: { label: 'Chưa nộp', tone: 'neutral' },
  waiting: { label: 'Chờ cơ quan', tone: 'info' },
  overdue: { label: 'Quá hạn luật định', tone: 'danger' },
  returned: { label: 'Phải bổ sung', tone: 'warning' },
  resubmit: { label: 'Chậm bổ sung', tone: 'danger' },
  done: { label: 'Có kết quả', tone: 'success' },
};

export const daysLabel = (p: Pick<Procedure, 'statutoryDays' | 'calendarDays'> | null) =>
  p?.statutoryDays ? `${p.statutoryDays} ${p.calendarDays ? 'ngày' : 'ngày làm việc'}` : 'Không quy định';

/** Papers ticked ready that the procedure still asks for. */
export const readyCount = (l: Pick<LegalLine, 'procedure' | 'ready'>) => (l.procedure?.documents ?? []).filter((d) => l.ready.includes(d)).length;
