import { competencyScore, meetsBar, verdictOf, type Rated } from './competency';

const r = (group: Rated['group'], required: number, level: number | null): Rated => ({ group, required, level });

describe('competency score (Phụ lục A §7.2)', () => {
  it('weighs core 30, leadership 20 and specialist 50', () => {
    // core 4/4 = 1, lead 2/4 = 0.5, pro 3/3 = 1 → (30 + 10 + 50) / 100
    expect(competencyScore([r('CORE', 4, 4), r('LEAD', 4, 2), r('PRO', 3, 3)])).toBe(90);
  });

  it('shares the leadership weight out when the seat needs none, and skips level 0', () => {
    // core 3/3, pro 2/4 → (30 + 25) / 80
    expect(competencyScore([r('CORE', 3, 3), r('LEAD', 0, 1), r('PRO', 4, 2)])).toBe(68.8);
    expect(competencyScore([])).toBeNull();
  });

  it('reads the score as Phụ lục A does', () => {
    expect(verdictOf(100)?.label).toContain('nâng bậc');
    expect(verdictOf(85)?.label).toContain('kế hoạch phát triển');
    expect(verdictOf(84.9)?.label).toContain('Cần cải thiện');
  });

  it('hires at every specialist level and at most two others one short (§7.1)', () => {
    expect(meetsBar([r('PRO', 3, 3), r('CORE', 4, 3), r('CORE', 4, 3)])).toBe(true);
    expect(meetsBar([r('PRO', 3, 2), r('CORE', 4, 4)])).toBe(false);
    expect(meetsBar([r('PRO', 3, 3), r('CORE', 4, 3), r('CORE', 4, 3), r('LEAD', 3, 2)])).toBe(false);
    expect(meetsBar([r('PRO', 3, 3), r('CORE', 4, 2)])).toBe(false);
  });
});
