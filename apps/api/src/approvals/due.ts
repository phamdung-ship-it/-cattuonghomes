import { vnDay } from '../positions/positions';

/** Spec 8.1: a step of an exception to a gate gets one day, other approvals two. */
export const APPROVAL_DAYS: Record<string, number> = { START_OVERRIDE: 1, INSPECTION_OVERRIDE: 1 };
export const DEFAULT_APPROVAL_DAYS = 2;

/** The moment the subsystem fixed when it asked (QT-02: the Giám đốc Ban's working hours), or none. */
export const dueAtOf = (payload: unknown) => ((payload as { dueAt?: string } | null)?.dueAt ?? null);

/** The day an approval is due, counted from when it was asked unless the subsystem fixed the moment. */
export const approvalDue = (rule: string, asked: Date, payload?: unknown) => {
  const at = dueAtOf(payload);
  return vnDay(at ? new Date(at) : new Date(asked.getTime() + (APPROVAL_DAYS[rule] ?? DEFAULT_APPROVAL_DAYS) * 86_400_000));
};
