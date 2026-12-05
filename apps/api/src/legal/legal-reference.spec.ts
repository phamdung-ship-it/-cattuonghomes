import { dueDates, parseDay, parseRecurrence } from '../../scripts/load-legal-reference';

describe('legal reference loader parsing', () => {
  it('reads dates day first and refuses a year alone', () => {
    expect(parseDay('12/3/2024')).toBe('2024-03-12');
    expect(parseDay('02/10/2026')).toBe('2026-10-02');
    expect(parseDay(new Date(Date.UTC(2025, 10, 28)))).toBe('2025-11-28');
    expect(parseDay('2016')).toBeNull();
    expect(parseDay('31/02/2024')).toBeNull();
    expect(parseDay(2020)).toBeNull();
  });

  it('reads how often a duty recurs', () => {
    expect(parseRecurrence('hàng tháng')).toBe('MONTHLY');
    expect(parseRecurrence('Tháng')).toBe('MONTHLY');
    expect(parseRecurrence('quý')).toBe('QUARTERLY');
    expect(parseRecurrence('Qúy')).toBe('QUARTERLY');
    expect(parseRecurrence('03 tháng/lần')).toBe('QUARTERLY');
    expect(parseRecurrence('năm')).toBe('YEARLY');
    expect(parseRecurrence('ít nhất 01 lần/năm')).toBe('YEARLY');
    expect(parseRecurrence('6 tháng')).toBe('HALF_YEARLY');
    expect(parseRecurrence('Tháng 12')).toBeNull();
    expect(parseRecurrence('Khác')).toBeNull();
  });

  it('finds the next due date from the deadline text', () => {
    const from = '2026-11-27';
    expect(dueDates('ngày 20 của tháng tiếp theo', 'MONTHLY', from)).toEqual(['2026-12-20']);
    expect(dueDates('Trước ngày 30 hàng tháng', 'MONTHLY', from)).toEqual(['2026-11-30']);
    expect(dueDates('ngày cuối cùng của tháng đầu tiên trong quý', 'QUARTERLY', from)).toEqual(['2027-01-31']);
    expect(dueDates('Trước ngày 25 tháng cuối quý', 'QUARTERLY', from)).toEqual(['2026-12-25']);
    expect(dueDates('05/1; 05/7', 'YEARLY', from)).toEqual(['2027-01-05', '2027-07-05']);
    expect(dueDates('15/12', 'HALF_YEARLY', from)).toEqual(['2026-12-15']);
    expect(dueDates('90 ngày kể từ ngày kết thúc kỳ kế toán năm', 'YEARLY', from)).toEqual(['2027-03-31']);
    expect(dueDates('Tháng 6 hàng năm', 'YEARLY', from)).toEqual(['2027-06-30']);
    expect(dueDates('Nên trước 15/12/2026', 'YEARLY', from)).toEqual(['2026-12-15']);
    expect(dueDates('Theo hạn cũ', 'YEARLY', from)).toEqual([]);
  });
});
