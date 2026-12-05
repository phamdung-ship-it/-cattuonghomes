import type { LabourContractKind, SeparationKind } from '../generated/prisma/client';
import { daysBetween } from '../schedule/plan';

/**
 * Labour Code 2019 art. 35–36: notice for ending a contract, by either side: 45 days on an open-ended contract,
 * 30 on a fixed one of 12–36 months, 3 working days (taken as 3) on a shorter one; none in probation, at the end
 * of a contract or on a transfer.
 */
export function noticeDays(kind: SeparationKind, contract: { kind: LabourContractKind; startsOn: string; endsOn: string | null } | null): number {
  if (kind === 'END_CONTRACT' || kind === 'TRANSFER' || !contract || contract.kind === 'PROBATION' || contract.kind === 'SERVICE') return 0;
  if (contract.kind === 'INDEFINITE' || !contract.endsOn) return 45;
  return daysBetween(contract.startsOn, contract.endsOn) + 1 >= 365 ? 30 : 3;
}

/**
 * QT-NS-04 step 3: a course of 10 million or more binds the person until `committedUntil`; leaving earlier on
 * their own pays back the share of the cost for the time not served.
 */
export function trainingRefund(t: { cost: number; toDay: string; committedUntil: string | null }, leftOn: string): number {
  if (!t.committedUntil || leftOn >= t.committedUntil || !t.cost) return 0;
  const bound = daysBetween(t.toDay, t.committedUntil);
  if (bound <= 0) return 0;
  return Math.round((t.cost * Math.min(bound, daysBetween(leftOn, t.committedUntil))) / bound);
}

export interface Settlement { salaryDays: number; salary: number; leaveDays: number; leave: number; advance: number; trainingRefund: number; other: number; note: string; insuranceClosed: boolean }

/** QT-NS-05 step 4: what is owed for the days worked and the leave not taken, less the open advance, refunds and other deductions. */
export const settlementTotal = (s: Settlement) => s.salary + s.leave - s.advance - s.trainingRefund - s.other;
