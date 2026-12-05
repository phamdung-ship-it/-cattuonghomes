import { asOf, authorityState, badProfileValue, profileState } from './record';

const v = (key: string, validFrom: string, data: object, extra: { ended?: boolean; at?: number } = {}) => ({ kind: 'OFFICER', key, data, ended: !!extra.ended, validFrom, createdAt: new Date(extra.at ?? 0) });

describe('asOf', () => {
  const versions = [v('a', '2024-01-01', { n: 1 }), v('a', '2025-06-01', { n: 2 }), v('b', '2024-01-01', { n: 3 }), v('b', '2025-01-01', { n: 3 }, { ended: true })];

  it('reads the version in force on the day and drops what ended', () => {
    expect(asOf(versions, '2023-12-31')).toEqual([]);
    expect(asOf(versions, '2024-12-31').map((x) => x.data)).toEqual([{ n: 1 }, { n: 3 }]);
    expect(asOf(versions, '2025-06-01').map((x) => x.data)).toEqual([{ n: 2 }]);
  });

  it('lets the later record win when two versions start the same day', () => {
    expect(asOf([v('a', '2025-01-01', { n: 2 }, { at: 2 }), v('a', '2025-01-01', { n: 1 }, { at: 1 })], '2025-01-01')[0]!.data).toEqual({ n: 2 });
  });
});

describe('authorityState', () => {
  const a = { validFrom: '2026-01-01', validTo: '2026-06-30', revokedOn: null };
  it('follows the dates, revoked first', () => {
    expect(authorityState(a, '2025-12-31')).toBe('pending');
    expect(authorityState(a, '2026-03-01')).toBe('active');
    expect(authorityState(a, '2026-06-10')).toBe('soon');
    expect(authorityState(a, '2026-06-30')).toBe('soon');
    expect(authorityState(a, '2026-07-01')).toBe('expired');
    expect(authorityState({ ...a, revokedOn: '2026-04-01' }, '2026-04-01')).toBe('revoked');
    expect(authorityState({ ...a, revokedOn: '2026-04-01' }, '2026-03-31')).toBe('active');
  });
});

describe('badProfileValue', () => {
  it('checks each field by its type', () => {
    expect(badProfileValue('charterCapital', '10000000000')).toBeNull();
    expect(badProfileValue('charterCapital', '10 tỷ')).toMatch(/số/);
    expect(badProfileValue('form', 'JSC')).toBeNull();
    expect(badProfileValue('form', 'XYZ')).toMatch(/không hợp lệ/);
    expect(badProfileValue('regChangeOn', '01/02/2025')).toMatch(/ngày/);
    expect(badProfileValue('nope', 'x')).toMatch(/Chọn/);
  });
});

describe('profileState', () => {
  const at = (d: string) => new Date(`${d}T00:00:00Z`);
  it('is unset without company facts, pending until checked, and pending again after a later version', () => {
    expect(profileState([{ kind: 'OFFICER', createdAt: at('2026-01-01') }], at('2026-02-01'))).toBe('NONE');
    expect(profileState([{ kind: 'PROFILE', createdAt: at('2026-01-01') }], null)).toBe('PENDING');
    expect(profileState([{ kind: 'PROFILE', createdAt: at('2026-01-01') }], at('2026-02-01'))).toBe('VERIFIED');
    expect(profileState([{ kind: 'PROFILE', createdAt: at('2026-01-01') }, { kind: 'OFFICER', createdAt: at('2026-03-01') }], at('2026-02-01'))).toBe('PENDING');
  });
});
