import { byPoints, milestones, pct, settle, split } from './ban-commission';
import { costlyChannels } from './ban-rules';

describe('Chương IV arithmetic', () => {
  it('takes percentages with decimals in whole đồng and splits with the rounding on the last share', () => {
    expect(pct(2_000_000_000n, 0.4)).toBe(8_000_000n);
    expect(split(1_000n, [{ userId: 'a', percent: 33.33 }, { userId: 'b', percent: 66.67 }])).toEqual([{ userId: 'a', amount: 333n }, { userId: 'b', amount: 667n }]);
  });

  it('shares the support fund by points, the largest holder taking the rounding', () => {
    expect(byPoints(100n, { a: 1, b: 2 })).toEqual([{ userId: 'b', amount: 67n }, { userId: 'a', amount: 33n }]);
    expect(byPoints(100n, {})).toEqual([]);
  });

  it('reaches the first milestone at 30 % collected and the second at 95 % or on handover', () => {
    const r = { firstAt: 30, secondAt: 95 };
    expect(milestones(29n, 100n, false, r)).toEqual({ first: false, second: false });
    expect(milestones(30n, 100n, false, r)).toEqual({ first: true, second: false });
    expect(milestones(30n, 100n, true, r)).toEqual({ first: true, second: true });
  });

  it('carries a clawback larger than the month to the next sheets', () => {
    const { zeroing, carry } = settle([{ kind: 'DIRECT', userId: 'a', ref: '', base: 0n, rate: 0, amount: 100n }, { kind: 'CLAWBACK', userId: 'a', ref: '', base: 0n, rate: 0, amount: -250n }]);
    expect(carry).toEqual({ 'u:a': '150' });
    expect(zeroing.map((z) => z.amount)).toEqual([150n]);
  });

  it('flags a channel over twice the average cost per qualified lead in each of the last two weeks only', () => {
    const rows = [
      { week: 'w1', source: 'ADS', spend: 100n, qualified: 1 }, { week: 'w1', source: 'ZALO', spend: 10n, qualified: 9 },
      { week: 'w2', source: 'ADS', spend: 100n, qualified: 1 }, { week: 'w2', source: 'ZALO', spend: 10n, qualified: 9 },
    ];
    expect(costlyChannels(rows, ['w1', 'w2'], 2, 2)).toEqual(['ADS']);
    expect(costlyChannels(rows.slice(0, 2).concat([{ week: 'w2', source: 'ADS', spend: 10n, qualified: 9 }]), ['w1', 'w2'], 2, 2)).toEqual([]);
  });
});
