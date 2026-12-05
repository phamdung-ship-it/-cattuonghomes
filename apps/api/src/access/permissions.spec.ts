import { can, type AccessClaims } from '@home/auth';
import { SEED_PERMISSIONS } from '../positions/catalog';
import { permissionsOf } from './permissions';

describe('permissionsOf', () => {
  it('merges the rights of every seat held and drops keys the code no longer knows', () => {
    expect(permissionsOf(['system.audit', 'approval.viewAll', 'system.audit', 'finance.gone'])).toEqual(['approval.viewAll', 'system.audit']);
    expect(permissionsOf([])).toEqual([]);
  });

  it('adds a feature\'s «Xem» to whoever holds another right of that feature', () => {
    expect(permissionsOf(['pm.estimate.approve'])).toEqual(['pm.estimate.approve', 'pm.estimate.view']);
    expect(permissionsOf(['ops.rating', 'system.audit'])).toEqual(['ops.bsc.view', 'ops.rating', 'system.audit']);
    // A contractor's own log right is not a window on the whole site module.
    expect(permissionsOf(['pm.site.contractor'])).toEqual(['pm.site.contractor']);
  });

  it('lets an admin through a right added after their token was issued', () => {
    const claims = { admin: true, perms: [] } as unknown as AccessClaims;
    expect(can(claims, 'pm.legal')).toBe(true);
    expect(can({ ...claims, admin: false }, 'pm.legal')).toBe(false);
  });

  it('starts the system owner without any finance right', () => {
    expect(SEED_PERMISSIONS['HOME-ADM-04']!.some((p) => p.startsWith('finance.'))).toBe(false);
  });
});
