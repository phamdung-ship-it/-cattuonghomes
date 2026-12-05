import { describe, expect, it } from 'vitest';
import { ceilingState, milli, paymentFigures, percentOf, requestBlockers } from './rules';

describe('site rules', () => {
  it('reads Decimal quantities exactly', () => {
    expect(milli('420.5')).toBe(420500n);
    expect(milli('0.001')).toBe(1n);
    expect(milli(null)).toBe(0n);
  });

  it('applies two-decimal percents half up', () => {
    expect(percentOf(14_800_000_000n, 20)).toBe(2_960_000_000n);
    expect(percentOf(1_001n, '2.5')).toBe(25n);
  });

  it('works out a payment as spec 7.3, recovery capped by the advance left', () => {
    const f = paymentFigures({
      lines: [{ accepted: milli(1000), unitPrice: 24_600_000n }],
      previous: 9_800_000_000n, value: 180_000_000_000n, advanceRate: 15, recoveryRate: 20, retentionRate: 5, recovered: 0n, penalty: 0n,
    });
    expect(f).toMatchObject({ completed: 24_600_000_000n, current: 14_800_000_000n, recovery: 2_960_000_000n, retention: 740_000_000n, requested: 11_100_000_000n });
    const capped = paymentFigures({ lines: [{ accepted: milli(1), unitPrice: 1_000n }], previous: 0n, value: 1_000n, advanceRate: 10, recoveryRate: 50, retentionRate: 0, recovered: 0n, penalty: 0n });
    expect(capped.recovery).toBe(100n);
  });

  it('warns at 90% of the ceiling and blocks at 100%', () => {
    expect(ceilingState(milli(44160), milli(48000), 0n).state).toBe('warn');
    expect(ceilingState(milli(1850), milli(1850), 0n).state).toBe('full');
    expect(ceilingState(milli(1850), milli(1850), milli(100)).state).toBe('warn');
  });

  it('blocks a request while the place has unsigned work or an open nonconformity', () => {
    expect(requestBlockers([{ number: 3, activity: 'Bê tông sàn', status: 'PASSED', signedAt: null, ncrNumber: null, ncrClosedAt: null }])).toHaveLength(1);
    expect(requestBlockers([{ number: 4, activity: 'Cốp pha', status: 'FAILED', signedAt: null, ncrNumber: 'KPH-012', ncrClosedAt: null }])[0]).toContain('KPH-012');
    expect(requestBlockers([{ number: 5, activity: 'Cốt thép', status: 'PASSED', signedAt: new Date(), ncrNumber: null, ncrClosedAt: null }])).toEqual([]);
  });
});
