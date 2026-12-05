import { describe, expect, it } from 'vitest';
import { isPermission } from '../access/permissions';
import { menuRight, menuRightsOf, QLDA_MENU } from './qlda-roles';

describe('pm menu by QLDA role', () => {
  it('declares a right for every item of their menu', () => {
    expect(QLDA_MENU).toHaveLength(55);
    for (const [code] of QLDA_MENU) expect(isPermission(menuRight(code))).toBe(true);
  });

  it('gives each seat the items their app shows its role', () => {
    // Counts read from their running app per role, 30/11/2026, plus the 7 items their local copy switches off.
    const count = (seat: string) => menuRightsOf(seat).length;
    expect(count('HOME-BOD-01')).toBe(50);
    expect(count('HOME-PMO-01')).toBe(49);
    expect(count('HOME-ADM-04')).toBe(22);
    expect(count('HOME-PMO-05')).toBe(count('HOME-PMO-03'));
    expect(menuRightsOf('HOME-SAL-01')).toEqual([]);
    expect(menuRightsOf('HOME-PMO-02')).not.toContain('pm.menu.mn24');
  });
});
