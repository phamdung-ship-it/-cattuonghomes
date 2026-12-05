import { listPriceBonus, targetReachedOn } from './ban-commission';
import { attribute } from './ban-data';
import { checkItems, completion, kpiScore, lowRun, payRate, type KpiItem } from './ban-kpi';

const rules = { kpiFloor: 70, kpiCap: 120, kpiLowMonths: 3, kpiMaxItems: 5 };
const item = (o: Partial<KpiItem>): KpiItem => ({ metric: 'SIGNED_VALUE', name: 'x', unit: 'đ', weight: 50, target: 100, actual: 0, down: false, ...o });

describe('Ban KPI (QT-18, Quy chế Điều 16.3)', () => {
  it('scores items up to the cap, a lower-is-better item by target over actual', () => {
    expect(completion(80, 100, false, 120)).toBe(80);
    expect(completion(200, 100, false, 120)).toBe(120);
    expect(completion(50, 100, true, 120)).toBe(120);
    expect(completion(200, 100, true, 120)).toBe(50);
    expect(completion(0, 0, true, 120)).toBe(100);
    expect(completion(null, 100, false, 120)).toBe(0);
    expect(kpiScore([item({ actual: 80 }), item({ actual: 120, metric: 'COLLECTED' })], 120)).toBe(100);
  });

  it('pays nothing below 70 %, pro rata to 100 %, at most 120 %', () => {
    expect(payRate(69.99, rules)).toBe(0);
    expect(payRate(70, rules)).toBe(70);
    expect(payRate(95.5, rules)).toBe(95.5);
    expect(payRate(130, rules)).toBe(120);
  });

  it('takes at most five weighted items adding to 100 with a target each', () => {
    expect(checkItems([item({}), item({})], rules)).toBeNull();
    expect(checkItems([item({ weight: 60 }), item({})], rules)).toMatch(/100 %/);
    expect(checkItems(Array.from({ length: 6 }, () => item({ weight: 100 / 6 })), rules)).toMatch(/5 chỉ tiêu/);
    expect(checkItems([item({ weight: 100, target: 0 })], rules)).toMatch(/kế hoạch/);
    expect(checkItems([item({ weight: 100, metric: 'NOPE' })], rules)).toMatch(/không đo được/);
  });

  it('flags three closed months running below the floor', () => {
    expect(lowRun([60, 65, 69], rules)).toBe(true);
    expect(lowRun([60, 75, 69], rules)).toBe(false);
    expect(lowRun([60, 65], rules)).toBe(false);
  });
});

describe('Chương IV leftovers', () => {
  it('gives 10 % of the band not used, never more than the direct commission (Điều 17.4)', () => {
    expect(listPriceBonus(2_000_000_000n, 2, 16_000_000n, 10)).toBe(4_000_000n);
    expect(listPriceBonus(2_000_000_000n, 10, 16_000_000n, 10)).toBe(16_000_000n);
  });
  it('finds the day the year reached its books target (Điều 19.3)', () => {
    expect(targetReachedOn(['2027-03-01', '2027-01-05', '2027-02-10'], 2)).toBe('2027-02-10');
    expect(targetReachedOn(['2027-03-01'], 2)).toBeNull();
  });
});

describe('before/after log attribution (QT-20 step 7)', () => {
  it('names the last write started shortly before each change, else nobody', () => {
    const at = (s: number) => new Date(Date.UTC(2027, 0, 1, 8, 0, s));
    const changes = [{ id: 1n, at: at(30), tableName: 'sale_unit', field: 'status', before: 'AVAILABLE', after: 'RESERVED' }, { id: 2n, at: new Date(Date.UTC(2027, 0, 1, 9)), tableName: 'sale_unit', field: 'status', before: 'RESERVED', after: 'AVAILABLE' }];
    expect(attribute(changes, [{ at: at(10), userId: 'a' }, { at: at(29), userId: 'b' }, { at: at(40), userId: 'c' }])).toEqual(['b', null]);
  });
});
