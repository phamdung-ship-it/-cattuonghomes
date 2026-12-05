import { describe, expect, it } from 'vitest';
import { cellOf } from './export.controller';

describe('Excel cells', () => {
  it('turns amounts into numbers and leaves codes as text', () => {
    expect(cellOf('263625000')).toBe(263625000);
    expect(cellOf('44.5')).toBe(44.5);
    expect(cellOf('0')).toBe(0);
    expect(cellOf('08')).toBe('08');
    expect(cellOf('0451 0006 7788')).toBe('0451 0006 7788');
    expect(cellOf('1234567890123456789')).toBe('1234567890123456789');
    expect(cellOf(null)).toBeNull();
  });
});
