import { afterFailure, isLocked } from './lockout';

const policy = { maxFailed: 3, lockMinutes: 15 };
const now = new Date('2026-11-04T08:00:00Z');

describe('lockout', () => {
  it('counts wrong passwords below the threshold without locking', () => {
    expect(afterFailure(1, policy, now)).toEqual({ failedAttempts: 2, lockedUntil: null });
  });

  it('locks on the threshold and resets the count', () => {
    expect(afterFailure(2, policy, now)).toEqual({ failedAttempts: 0, lockedUntil: new Date('2026-11-04T08:15:00Z') });
  });

  it('treats a passed deadline as unlocked', () => {
    expect(isLocked(new Date('2026-11-04T07:59:00Z'), now)).toBe(false);
    expect(isLocked(new Date('2026-11-04T08:01:00Z'), now)).toBe(true);
    expect(isLocked(null, now)).toBe(false);
  });
});
