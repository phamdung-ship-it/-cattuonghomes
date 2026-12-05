import { describe, expect, it } from 'vitest';
import { pageItems } from '../src/lib/pages';

describe('pageItems', () => {
  it('lists every page when there are few', () => {
    expect(pageItems(0, 1)).toEqual([0]);
    expect(pageItems(3, 7)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('keeps seven slots and the current page in view everywhere', () => {
    for (let current = 0; current < 20; current++) {
      const items = pageItems(current, 20);
      expect(items).toHaveLength(7);
      expect(items).toContain(current);
      expect(items[0]).toBe(0);
      expect(items[6]).toBe(19);
    }
  });

  it('puts gaps on the right side of the current page', () => {
    expect(pageItems(0, 20)).toEqual([0, 1, 2, 3, 4, 'gap', 19]);
    expect(pageItems(10, 20)).toEqual([0, 'gap', 9, 10, 11, 'gap', 19]);
    expect(pageItems(19, 20)).toEqual([0, 'gap', 15, 16, 17, 18, 19]);
  });
});
