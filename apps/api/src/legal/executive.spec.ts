import { describe, expect, it } from 'vitest';
import { complianceRate } from './executive';

describe('complianceRate', () => {
  it('counts only periods concluded either way', () => {
    expect(complianceRate(3, 1)).toBe(75);
    expect(complianceRate(0, 0)).toBeNull();
  });
});
