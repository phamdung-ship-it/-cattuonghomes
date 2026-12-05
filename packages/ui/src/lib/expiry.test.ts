import { describe, expect, it } from 'vitest';
import { dayOf, isExpired } from './expiry';

describe('expiry', () => {
  it('reads the end date in its usual shapes', () => {
    expect(dayOf('2026-12-01')).toBe('2026-12-01');
    expect(dayOf('01/12/2026')).toBe('2026-12-01');
    expect(dayOf('01/12/2026 17:30')).toBe('2026-12-01');
    expect(dayOf('2026-11-30T17:00:00.000Z')).toBe('2026-12-01');
    expect(dayOf(new Date('2026-11-30T17:00:00Z'))).toBe('2026-12-01');
  });

  it('treats no end date as valid', () => {
    for (const v of [null, undefined, '', 'Không thời hạn', 'Đến khi có quyết định mới']) expect(isExpired(v, '2026-12-02')).toBe(false);
  });

  it('keeps the end day itself valid', () => {
    expect(isExpired('2026-12-02', '2026-12-02')).toBe(false);
    expect(isExpired('2026-12-01', '2026-12-02')).toBe(true);
  });
});
