import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatAgo, formatDue } from '../src/lib/format';

describe('formatDate', () => {
  it('reads ISO dates in Vietnam time and never re-reads a formatted one month-first', () => {
    expect(formatDate('2026-11-10')).toBe('10/11/2026');
    expect(formatDate('2026-11-10T17:30:00Z')).toBe('11/11/2026');
    expect(formatDate('10/11/2026')).toBe('10/11/2026');
    expect(formatDateTime('2026-11-10T02:05:00Z')).toBe('10/11/2026 09:05');
    expect(formatDate(null)).toBe('—');
  });
});

describe('relative times', () => {
  const now = new Date('2026-11-19T09:00:00+07:00');
  it('reads a past moment the short way', () => {
    expect(formatAgo('2026-11-19T08:59:40+07:00', now)).toBe('vừa xong');
    expect(formatAgo('2026-11-19T08:35:00+07:00', now)).toBe('25 phút trước');
    expect(formatAgo('2026-11-19T01:00:00+07:00', now)).toBe('8 giờ trước');
    expect(formatAgo('2026-11-18T14:05:00+07:00', now)).toBe('hôm qua 14:05');
    expect(formatAgo('2026-11-15T10:00:00+07:00', now)).toBe('4 ngày trước');
    expect(formatAgo('2026-10-01T10:00:00+07:00', now)).toBe('01/10/2026');
  });
  it('reads a due day against today', () => {
    expect(formatDue('2026-11-19', now)).toBe('hôm nay');
    expect(formatDue('2026-11-20', now)).toBe('ngày mai');
    expect(formatDue('2026-11-24', now)).toBe('còn 5 ngày');
    expect(formatDue('2026-11-17', now)).toBe('quá 2 ngày');
  });
});
