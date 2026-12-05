import { describe, expect, it } from 'vitest';
import { byBank, suite, transferStatus } from './management';

describe('management suite (BC4, BC5, BC8, BC10)', () => {
  it('computes ratios, variance and working capital as the Khối does', () => {
    const s = suite({ planIn: 1000n, planOut: 800n, actualIn: 600n, actualOut: 900n, commitments: 400n, cash: 1000n });
    expect(s.kpi).toMatchObject({ coverage: 2.5, collectRate: 60, spendRate: 112.5, net: -300n });
    expect(s.variance).toMatchObject({ diffIn: -400n, diffOut: 100n });
    expect(s.workingCapital).toMatchObject({ receivable: 400n, payable: 400n, net: 0n });
    expect(suite({ planIn: 0n, planOut: 0n, actualIn: 5n, actualOut: 0n, commitments: 0n, cash: 0n }).kpi.coverage).toBeNull();
  });

  it('groups cash and credit lines by bank with each share of the cash', () => {
    const rows = byBank([{ bank: 'BIDV', closing: 300n }, { bank: 'VCB', closing: 100n }, { bank: null, closing: 0n }], [{ bank: 'BIDV', total: 1000n, drawn: 200n, expiresOn: '2027-06-30' }]);
    expect(rows).toEqual([
      { bank: 'BIDV', cash: 300n, limit: 1000n, drawn: 200n, expiresOn: '2027-06-30', share: 75 },
      { bank: 'VCB', cash: 100n, limit: 0n, drawn: 0n, expiresOn: null, share: 25 },
    ]);
  });

  it('lets what moved decide the status of an internal transfer', () => {
    expect(transferStatus('PLANNED', 100n, 0n)).toBe('PLANNED');
    expect(transferStatus('PLANNED', 100n, 40n)).toBe('IN_PROGRESS');
    expect(transferStatus('IN_PROGRESS', 100n, 100n)).toBe('DONE');
    expect(transferStatus('DONE', 100n, 0n)).toBe('DONE');
  });
});
