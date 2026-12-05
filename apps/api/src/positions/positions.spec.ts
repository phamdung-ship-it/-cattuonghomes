import { positionsOf } from './positions';

const d = (s: string) => new Date(s);

describe('positionsOf', () => {
  it('counts a seat through its last day in Vietnam time, not UTC', () => {
    const holdings = [{ positionCode: 'HOME-FIN-01', startsOn: d('2027-01-01'), endsOn: d('2027-01-31') }];
    expect(positionsOf(holdings, [], d('2027-01-31T16:30:00Z'))).toEqual(['HOME-FIN-01']);
    expect(positionsOf(holdings, [], d('2027-01-31T17:30:00Z'))).toEqual([]);
    expect(positionsOf(holdings, [], d('2026-12-31T16:00:00Z'))).toEqual([]);
  });

  it('adds a delegation only while it runs and is not revoked', () => {
    const delegation = { positionCode: 'HOME-BOD-01', startsAt: d('2027-02-01T01:00:00Z'), endsAt: d('2027-02-03T01:00:00Z'), revokedAt: null };
    expect(positionsOf([], [delegation], d('2027-02-02T00:00:00Z'))).toEqual(['HOME-BOD-01']);
    expect(positionsOf([], [delegation], d('2027-02-03T01:00:00Z'))).toEqual([]);
    expect(positionsOf([], [{ ...delegation, revokedAt: d('2027-02-01T05:00:00Z') }], d('2027-02-02T00:00:00Z'))).toEqual([]);
  });

  it('lists a position once when held and delegated at the same time', () => {
    const holdings = [{ positionCode: 'HOME-PMO-01', startsOn: d('2027-01-01'), endsOn: null }];
    const delegation = { positionCode: 'HOME-PMO-01', startsAt: d('2027-01-01'), endsAt: d('2028-01-01'), revokedAt: null };
    expect(positionsOf(holdings, [delegation], d('2027-06-01'))).toEqual(['HOME-PMO-01']);
  });
});
