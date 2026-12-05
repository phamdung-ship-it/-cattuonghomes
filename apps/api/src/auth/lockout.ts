export interface LockPolicy {
  maxFailed: number;
  lockMinutes: number;
}

export function isLocked(lockedUntil: Date | null, now: Date): boolean {
  return lockedUntil !== null && lockedUntil > now;
}

/**
 * Counter fields to store after one wrong password. On reaching the threshold the count goes back
 * to 0: the deadline is what locks the account, and a count left high would lock it again on the
 * first mistake after the deadline passed.
 */
export function afterFailure(
  failedAttempts: number,
  policy: LockPolicy,
  now: Date,
): { failedAttempts: number; lockedUntil: Date | null } {
  const next = failedAttempts + 1;
  if (next < policy.maxFailed) return { failedAttempts: next, lockedUntil: null };
  return { failedAttempts: 0, lockedUntil: new Date(now.getTime() + policy.lockMinutes * 60_000) };
}
