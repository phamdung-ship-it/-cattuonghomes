import { describe, expect, it } from 'vitest';
import { suggestCode } from './letterheads.controller';

describe('suggestCode', () => {
  it('takes the initials after the legal form', () => {
    expect(suggestCode('CT', 'Công ty CP Cát Tường')).toBe('CT');
    expect(suggestCode('X', 'Công ty TNHH MTV Đầu tư Hưng Phát')).toBe('DTHP');
    expect(suggestCode('ab', 'Khối')).toBe('AB');
  });
});
