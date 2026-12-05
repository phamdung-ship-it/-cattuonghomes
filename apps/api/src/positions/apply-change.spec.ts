import { describe, expect, it } from 'vitest';
import { applyChange } from './positions.controller';

describe('an approved rights change applies what was added and removed', () => {
  it('keeps rights granted after the request was sent', () => {
    const before = { permissions: ['a', 'b', 'c'], approvalRole: 'APPROVE' as const };
    const after = { permissions: ['a', 'c', 'd'], approvalRole: 'APPROVE' as const };
    // Since the request: «e» granted directly, «f» seeded by a new feature.
    const now = { permissions: ['a', 'b', 'c', 'e', 'f'], approvalRole: 'APPROVE' as const };
    expect(applyChange(now, before, after).permissions?.sort()).toEqual(['a', 'c', 'd', 'e', 'f']);
    expect(applyChange(now, before, after)).not.toHaveProperty('approvalRole');
  });
});
