import { loanPlan } from './loan-plan';

describe('loanPlan', () => {
  it('draws rent-based interest per quarter with principal at maturity', () => {
    const p = loanPlan({ effOn: '2026-01-15', termMonths: 6, intPeriod: 3, intMode: 'RENT', rent: 1_000_000, principal: 'AT_MATURITY', value: 500_000_000 });
    expect(p.map((x) => [x.kind, x.seq, x.periodFrom, x.dueOn, x.amount])).toEqual([
      ['INTEREST', 1, '2026-01-15', '2026-04-14', 3_000_000],
      ['INTEREST', 2, '2026-04-15', '2026-07-14', 3_000_000],
      ['PRINCIPAL', 2, '2026-01-15', '2026-07-14', 500_000_000],
    ]);
  });
  it('charges rate interest on the principal still owed when principal falls due per period', () => {
    const p = loanPlan({ effOn: '2026-01-01', termMonths: 2, intPeriod: 1, intMode: 'RATE', rate: 12, principal: 'PER_PERIOD', value: 10_000_000 });
    expect(p.filter((x) => x.kind === 'INTEREST').map((x) => x.amount)).toEqual([100_000, 50_000]);
    expect(p.filter((x) => x.kind === 'PRINCIPAL').map((x) => x.amount)).toEqual([5_000_000, 5_000_000]);
  });
});
