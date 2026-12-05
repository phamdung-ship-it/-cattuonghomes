import { describe, expect, it } from 'vitest';
import { levelsOf } from './deadlines';

describe('deadline levels (spec 5.4)', () => {
  it('reminds on the day, then late, then up to PMO-01 at three days and BOD-01 at seven for a milestone', () => {
    expect(levelsOf({ due: '2026-11-20' }, '2026-11-19')).toEqual([]);
    expect(levelsOf({ due: '2026-11-20' }, '2026-11-20')).toEqual(['remind']);
    expect(levelsOf({ due: '2026-11-20' }, '2026-11-21')).toEqual(['remind', 'late']);
    expect(levelsOf({ due: '2026-11-20' }, '2026-11-23')).toEqual(['remind', 'late', 'escalate']);
    expect(levelsOf({ due: '2026-11-20' }, '2026-11-27')).toEqual(['remind', 'late', 'escalate']);
    expect(levelsOf({ due: '2026-11-20', milestone: true }, '2026-11-27')).toEqual(['remind', 'late', 'escalate', 'critical']);
  });

  it('leaves deadlines older than a month alone', () => {
    expect(levelsOf({ due: '2022-10-31' }, '2026-11-20')).toEqual([]);
  });
});
