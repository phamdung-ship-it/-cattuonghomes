import { bankBalances, matchAccount } from './cash-reports';

describe('bankBalances', () => {
  it('rolls each account from its last balance and lets a balance typed inside the range win', () => {
    const rows = bankBalances(
      [{ on: '2026-10-31', account: 'A', amount: 1000n }, { on: '2026-11-20', account: 'A', amount: 5000n }],
      [
        { on: '2026-10-31', account: 'A', amount: 999n },
        { on: '2026-11-03', account: 'A', amount: 200n },
        { on: '2026-11-10', account: 'A', amount: -300n },
        { on: '2026-11-25', account: 'A', amount: -100n },
        { on: '2026-11-05', account: 'B', amount: 50n },
      ],
      '2026-11-01',
      '2026-11-30',
    );
    expect(rows).toEqual([
      { account: 'A', opening: 1000n, inflow: 200n, outflow: 400n, closing: 4900n, balanceOn: '2026-11-20' },
      { account: 'B', opening: 0n, inflow: 50n, outflow: 0n, closing: 50n, balanceOn: null },
    ]);
  });

  it('moves the opening by the flows between the last balance and the start', () => {
    const [a] = bankBalances([{ on: '2026-10-01', account: 'A', amount: 100n }], [{ on: '2026-10-15', account: 'A', amount: 40n }], '2026-11-01', '2026-11-30');
    expect(a).toMatchObject({ opening: 140n, closing: 140n, inflow: 0n, outflow: 0n });
  });
});

describe('matchAccount', () => {
  const accounts = [{ id: 'a', bank: 'BIDV', number: '1251 0000 8899' }, { id: 'b', bank: 'VCB', number: '0021' }];
  it('finds the account whose number is in the text, ignoring spaces and short numbers', () => {
    expect(matchAccount('BIDV 125100008899 – Chi nhánh Bắc Ninh', accounts)?.id).toBe('a');
    expect(matchAccount('Vietcombank 0021', accounts)).toBeNull();
    expect(matchAccount('Tiền mặt tại quỹ', accounts)).toBeNull();
  });
  it('tells a maintenance-fund account from the account whose digits it shares', () => {
    const pair = [{ id: 'main', bank: 'BIDV', number: '8600032310' }, { id: 'fund', bank: 'BIDV', number: '8600032310_PBT_M' }];
    expect([matchAccount('BIDV 8600032310_PBT_M', pair)?.id, matchAccount('BIDV 8600032310', pair)?.id]).toEqual(['fund', 'main']);
    expect([matchAccount('BIDV 8600032310_PBT_M', [...pair].reverse())?.id, matchAccount('BIDV 8600032310', [...pair].reverse())?.id]).toEqual(['fund', 'main']);
  });
});
