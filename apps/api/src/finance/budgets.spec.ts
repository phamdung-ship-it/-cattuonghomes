import { banReport, forecastLine } from './budgets';

describe('forecastLine (TT-05)', () => {
  it('costs a contracted line its contract plus unsigned changes', () => {
    expect(forecastLine(1000n, 900n, true, 150n)).toBe(1050n);
  });
  it('costs a line nobody has contracted at least its budget', () => {
    expect(forecastLine(1000n, 200n, false, 0n)).toBe(1000n);
    expect(forecastLine(1000n, 1200n, false, 50n)).toBe(1250n);
  });
});

describe('banReport (Ban QT-13 step 7)', () => {
  const months = [10, 10, 10, 20, 20, 20, 0, 0, 0, 0, 0, 0];
  it('compares the month and the year to date, and forecasts to the quarter end', () => {
    const r = banReport([{ id: 'm', name: 'Quảng cáo', category: 'Marketing', months }], [
      { lineId: 'm', amount: 12, paid: 12, month: 4 }, { lineId: 'm', amount: 5, paid: 0, month: 5 }, { lineId: 'm', amount: 30, paid: 0, month: 6 }, { lineId: 'm', amount: 99, paid: 0, month: 0 },
    ], 4);
    expect(r.quarterEnd).toBe(6);
    expect(r.rows[0]).toMatchObject({ monthBudget: 20, monthCommitted: 12, monthPaid: 12, ytdBudget: 50, ytdCommitted: 12, quarterBudget: 90, year: 90, committed: 47, left: 43, state: 'ok' });
    // May at its budget (20 > 5), June at what is committed (30 > 20).
    expect(r.rows[0]!.forecast).toBe(12 + 20 + 30);
  });
  it('warns when the month is overspent and flags a quarter heading past its budget', () => {
    const r = banReport([{ id: 'm', name: 'x', category: 'Marketing', months }], [{ lineId: 'm', amount: 25, paid: 0, month: 4 }, { lineId: 'm', amount: 60, paid: 0, month: 6 }], 4);
    expect(r.rows[0]!.state).toBe('over');
    expect(banReport([{ id: 'm', name: 'x', category: 'Marketing', months }], [{ lineId: 'm', amount: 25, paid: 0, month: 4 }], 4).rows[0]!.state).toBe('warn');
  });
});
