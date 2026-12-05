import { describe, expect, it } from 'vitest';
import { maxLevel, staffLabel, startLevel } from './state';

describe('digital staff levels', () => {
  it('starts at L0 or L1 and never above the maximum', () => {
    expect(['L0', 'L1', 'L0/L1', 'L1/L2', 'L2 (theo kịch bản)', 'L2'].map((a) => [startLevel(a), maxLevel(a)])).toEqual([
      ['L0', 'L0'], ['L1', 'L1'], ['L0', 'L1'], ['L1', 'L2'], ['L1', 'L2'], ['L1', 'L2'],
    ]);
  });

  it('maps old NSS codes to the Phụ lục I staff', () => {
    expect(staffLabel('NSS-03 Thầu – hợp đồng')).toBe('HOME-AI-04 Chuyên viên pháp chế số');
    expect(staffLabel('HOME-AI-07')).toBe('HOME-AI-07 Chuyên viên pháp lý dự án số');
    expect(staffLabel('khác')).toBe('khác');
    expect(staffLabel('')).toBeNull();
  });
});
