import { describe, expect, it } from 'vitest';
import { excellentCap, gradeOf, p3RateOf, scoreOf, seatScore, weightedScore } from './scoring';

describe('KPI scoring (QC-06, Phụ lục B 5)', () => {
  it('scores higher-is-better and lower-is-better readings', () => {
    expect(scoreOf('UP', 80, 92)).toBe(115);
    expect(scoreOf('UP', 80, 200)).toBe(150);
    expect(scoreOf('DOWN', 7, 5)).toBe(140);
    expect(scoreOf('DOWN', 7, 14)).toBe(50);
    expect(scoreOf('DOWN', 0, 0)).toBe(100);
    expect(scoreOf('DOWN', 0, 1)).toBe(0);
    expect(scoreOf('UP', 90, null)).toBeNull();
  });

  it('leaves unmeasured KPIs out of the mean and mixes seat and department', () => {
    expect(weightedScore([{ weight: 30, score: 100 }, { weight: 70, score: 80 }, { weight: 20, score: null }])).toBe(86);
    expect(weightedScore([{ weight: 30, score: null }])).toBeNull();
    expect(seatScore(true, 100, 80)).toBe(86);
    expect(seatScore(false, 100, 80)).toBe(96);
    expect(seatScore(false, null, 80)).toBe(80);
  });

  it('grades by band and pays P3 inside the band', () => {
    expect(gradeOf(120)).toBe('EXCELLENT');
    expect(gradeOf(119.99)).toBe('GOOD');
    expect(gradeOf(85)).toBe('MEETS');
    expect(gradeOf(69.9)).toBe('FAIL');
    expect(p3RateOf('GOOD', 110)).toBe(107.5);
    expect(p3RateOf('MEETS', 85)).toBe(70);
    expect(p3RateOf('EXCELLENT', 140)).toBe(120);
    expect(p3RateOf('FAIL', 50)).toBe(0);
    // Calibrated down from a Đạt tốt score: the floor of Đạt.
    expect(p3RateOf('MEETS', 110)).toBe(70);
    expect(excellentCap(16)).toBe(3);
    expect(excellentCap(4)).toBe(0);
  });
});
