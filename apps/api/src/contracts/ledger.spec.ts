import { allocateRecovery, buildLedger, type LedgerLine } from './ledger';

const line = (p: Partial<LedgerLine>): LedgerLine => ({ on: null, kind: 'ACCEPTANCE', refCode: null, description: '', debit: 0n, credit: 0n, info: null, ...p });

describe('contract ledger', () => {
  it('sorts by date then kind, keeps undated lines last and runs the balance', () => {
    const l = buildLedger([
      line({ on: '2026-03-01', kind: 'PAYMENT', credit: 80n }),
      line({ on: null, kind: 'SETTLEMENT', info: 500n }),
      line({ on: '2026-03-01', kind: 'ACCEPTANCE', debit: 100n }),
      line({ on: '2026-01-01', kind: 'ADVANCE', credit: 30n }),
    ]);
    expect(l.entries.map((e) => e.kind)).toEqual(['ADVANCE', 'ACCEPTANCE', 'PAYMENT', 'SETTLEMENT']);
    expect(l.entries.map((e) => e.balance)).toEqual(['-30', '70', '-10', '-10']);
    expect(l).toMatchObject({ debit: '100', credit: '110', payable: '0', overpaid: '10' });
  });

  it('does not add information lines to the balance', () => {
    expect(buildLedger([line({ kind: 'APPENDIX', info: 1000n }), line({ kind: 'ACCEPTANCE', debit: 5n })]).balance).toBe('5');
  });

  it('recovers advances oldest first', () => {
    expect(allocateRecovery([{ amount: 50n }, { amount: 40n }], 70n).map((a) => [a.recovered, a.outstanding])).toEqual([[50n, 0n], [20n, 20n]]);
  });
});
