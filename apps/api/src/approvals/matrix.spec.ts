import { fits, pickTier, planSteps, type Seat } from './matrix';

const seats = new Map<string, Seat>([
  ['HOME-BOD-01', { code: 'HOME-BOD-01', title: 'Giám đốc Khối', reportsTo: null }],
  ['HOME-PMO-01', { code: 'HOME-PMO-01', title: 'Trưởng phòng QLDA', reportsTo: 'HOME-BOD-01' }],
  ['HOME-PMO-04', { code: 'HOME-PMO-04', title: 'QS', reportsTo: 'HOME-PMO-01' }],
  ['HOME-FIN-02', { code: 'HOME-FIN-02', title: 'Kế toán tổng hợp', reportsTo: 'HOME-FIN-01' }],
]);

describe('tiers', () => {
  const tiers = [
    { maxAmount: 300e6, maxPercent: 5, eitherLimit: false, steps: ['A'] },
    { maxAmount: 2e9, maxPercent: 10, eitherLimit: true, steps: ['B'] },
    { maxAmount: null, maxPercent: null, eitherLimit: false, steps: ['C'] },
  ];

  it('needs both limits for «và» and either for «hoặc»', () => {
    expect(pickTier(tiers, 200e6, 4)?.steps).toEqual(['A']);
    expect(pickTier(tiers, 200e6, 6)?.steps).toEqual(['B']);
    expect(pickTier(tiers, 5e9, 8)?.steps).toEqual(['B']);
    expect(pickTier(tiers, 5e9, 12)?.steps).toEqual(['C']);
  });

  it('treats a missing percentage as not within a percentage limit', () => {
    expect(fits(tiers[0]!, 1, null)).toBe(false);
    expect(fits({ maxAmount: 50e6, maxPercent: null, eitherLimit: false, steps: [] }, 50e6, null)).toBe(true);
  });
});

describe('planSteps', () => {
  it('resolves the manager and keeps the CEO step apart from the director', () => {
    expect(planSteps(['CHECK:HOME-FIN-02', 'MANAGER', 'HOME-BOD-01', 'GROUP_CEO'], ['HOME-PMO-04'], seats)).toEqual([
      { token: 'HOME-FIN-02', positionCode: 'HOME-FIN-02', label: 'Kiểm soát: Kế toán tổng hợp', check: true },
      { token: 'MANAGER', positionCode: 'HOME-PMO-01', label: 'Trưởng phòng QLDA', check: false },
      { token: 'HOME-BOD-01', positionCode: 'HOME-BOD-01', label: 'Giám đốc Khối', check: false },
      { token: 'GROUP_CEO', positionCode: 'HOME-BOD-01', label: 'Tổng Giám đốc (thẩm quyền Tập đoàn)', check: false },
    ]);
  });

  it('lets one seat that would check then sign take a single signing step', () => {
    expect(planSteps(['CHECK:MANAGER', 'HOME-BOD-01'], ['HOME-PMO-01'], seats)).toEqual([{ token: 'HOME-BOD-01', positionCode: 'HOME-BOD-01', label: 'Giám đốc Khối', check: false }]);
  });

  it('sends the preparer’s own seat up one level and signs once', () => {
    const steps = planSteps(['HOME-PMO-01', 'HOME-BOD-01'], ['HOME-PMO-01'], seats);
    expect(steps).toEqual([{ token: 'HOME-PMO-01', positionCode: 'HOME-BOD-01', label: 'Giám đốc Khối', check: false }]);
    expect(planSteps(['HOME-BOD-01'], ['HOME-BOD-01'], seats)).toMatch(/không tự duyệt/);
  });

  it('drops a control step on the preparer’s own seat, and sends a tier left empty to the superior', () => {
    expect(planSteps(['CHECK:HOME-FIN-02', 'HOME-BOD-01'], ['HOME-FIN-02'], seats)).toEqual([
      { token: 'HOME-BOD-01', positionCode: 'HOME-BOD-01', label: 'Giám đốc Khối', check: false },
    ]);
    expect(planSteps(['CHECK:HOME-PMO-04'], ['HOME-PMO-04'], seats)).toEqual([
      { token: 'MANAGER', positionCode: 'HOME-PMO-01', label: 'Trưởng phòng QLDA', check: false },
    ]);
    expect(planSteps(['CHECK:HOME-BOD-01'], ['HOME-BOD-01'], seats)).toMatch(/không có cấp trên/);
  });
});
