import { WorkCalendar } from './calendar';
import { forecast, measured, monthEnd, monthOf, monthSlice, monthStart, PlanLoopError, plannedPercent, schedule, sCurve, shiftDate, stateOf, weekOf, type Link, type PlanTask, type SchedLine } from './plan';

const task = (id: string, startsOn: string | null, endsOn: string | null, extra: Partial<PlanTask> = {}): PlanTask =>
  ({ id, startsOn, endsOn, weight: null, milestone: false, ...extra });

describe('plan months', () => {
  it('counts Tn from T1 in calendar months (spec 7.1)', () => {
    expect(monthStart('2026-12-01', 1)).toBe('2026-12-01');
    expect(monthStart('2026-12-01', 3)).toBe('2027-02-01');
    expect(monthEnd('2026-12-01', 12)).toBe('2027-11-30');
    expect(monthEnd('2026-12-01', 50)).toBe('2031-01-31');
    expect(monthOf('2026-12-01', '2026-11-30')).toBe(0);
    expect(monthOf('2026-12-01', '2027-01-31')).toBe(2);
    expect(monthOf('2026-12-01', '2027-02-01')).toBe(3);
  });

  it('moves plan dates with T1, keeping month ends and leaving dates before T1 alone (spec 3.2)', () => {
    expect(shiftDate('2027-01-01', '2026-12-01', '2027-03-01')).toBe('2027-04-01');
    expect(shiftDate('2027-11-30', '2026-12-01', '2027-03-01')).toBe('2028-02-29');
    expect(shiftDate('2027-01-15', '2026-12-01', '2027-03-01')).toBe('2027-04-15');
    expect(shiftDate('2023-09-26', '2026-12-01', '2027-03-01')).toBe('2023-09-26');
  });
});

describe('plannedPercent', () => {
  it('spreads a task evenly over its days, inclusive of both ends', () => {
    const t = task('a', '2027-01-01', '2027-01-10');
    expect(plannedPercent(t, '2026-12-31')).toBe(0);
    expect(plannedPercent(t, '2027-01-01')).toBe(10);
    expect(plannedPercent(t, '2027-01-05')).toBe(50);
    expect(plannedPercent(t, '2027-01-10')).toBe(100);
    expect(plannedPercent(task('x', null, null), '2027-01-05')).toBe(0);
  });
});

describe('WorkCalendar', () => {
  // Monday to Saturday, as most sites work; 01/01/2027 (a Friday) is a holiday.
  const cal = new WorkCalendar([1, 2, 3, 4, 5, 6], new Set(['2027-01-01']));

  it('skips Sundays and holidays', () => {
    expect(cal.next('2027-01-03')).toBe('2027-01-04');
    expect(cal.next('2027-01-01')).toBe('2027-01-02');
    expect(cal.add('2027-01-02', 1)).toBe('2027-01-04');
    expect(cal.add('2027-01-04', -1)).toBe('2027-01-02');
    expect(cal.diff('2027-01-02', '2027-01-05')).toBe(2);
    expect(cal.diff('2027-01-05', '2027-01-02')).toBe(-2);
  });
});

describe('schedule', () => {
  const cal = new WorkCalendar([1, 2, 3, 4, 5, 6]);
  const line = (id: string, duration: number | null, extra: Partial<SchedLine> = {}): SchedLine =>
    ({ id, duration, milestone: false, constraintOn: null, links: [], actualStart: null, actualFinish: null, ...extra });
  const fs = (id: string, lag = 0): Link => ({ id, type: 'FS', lag });

  it('follows FS, SS, FF links with lags in working days and marks the critical chain', () => {
    const out = schedule([
      line('a', 5, { constraintOn: '2027-01-04' }),
      line('b', 3, { links: [fs('a')] }),
      line('c', 2, { links: [{ id: 'a', type: 'SS', lag: 2 }] }),
      line('d', 4, { links: [{ id: 'b', type: 'FF', lag: 0 }] }),
      line('m', 0, { milestone: true, links: [fs('b')] }),
      line('lead', 1, { links: [fs('a', -2)] }),
    ], cal);
    expect(out.get('a')).toMatchObject({ startsOn: '2027-01-04', endsOn: '2027-01-08', critical: true });
    expect(out.get('b')).toMatchObject({ startsOn: '2027-01-09', endsOn: '2027-01-12', critical: true });
    expect(out.get('c')).toMatchObject({ startsOn: '2027-01-06', endsOn: '2027-01-07', float: 4, critical: false });
    expect(out.get('d')).toMatchObject({ startsOn: '2027-01-08', endsOn: '2027-01-12' });
    expect(out.get('m')).toMatchObject({ startsOn: '2027-01-12', endsOn: '2027-01-12', critical: true });
    expect(out.get('lead')?.startsOn).toBe('2027-01-07');
  });

  it('lets actual dates override the plan and push what follows', () => {
    const out = schedule([
      line('a', 5, { constraintOn: '2027-01-04', actualStart: '2027-01-06' }),
      line('b', 2, { links: [fs('a')] }),
      line('done', 5, { constraintOn: '2027-01-04', actualStart: '2027-01-04', actualFinish: '2027-01-05' }),
    ], cal);
    expect(out.get('a')).toMatchObject({ startsOn: '2027-01-06', endsOn: '2027-01-11' });
    expect(out.get('b')?.startsOn).toBe('2027-01-12');
    expect(out.get('done')).toMatchObject({ endsOn: '2027-01-05', critical: false });
    const late = schedule([line('a', 5, { actualStart: '2027-01-04', remaining: 4, remainingFrom: '2027-01-11' })], cal);
    expect(late.get('a')?.endsOn).toBe('2027-01-14');
  });

  it('leaves unscheduled what has no duration or nothing to start from, and refuses a loop', () => {
    const out = schedule([line('x', null, { constraintOn: '2027-01-04' }), line('y', 3, { links: [fs('x')] }), line('free', 3)], cal);
    expect(out.size).toBe(0);
    expect(() => schedule([line('a', 1, { links: [fs('b')] }), line('b', 1, { links: [fs('a')] })], cal)).toThrow(PlanLoopError);
  });
});

describe('sCurve and forecast', () => {
  const plan = [task('a', '2027-01-04', '2027-01-17'), task('b', '2027-01-18', '2027-01-31'), task('m', '2027-01-31', '2027-01-31', { milestone: true })];

  it('weighs by length, leaves milestones out, and stops the actual line at today', () => {
    const curve = sCurve(plan, plan, [{ taskId: 'a', weekOf: '2027-01-04', percent: 40 }, { taskId: 'a', weekOf: '2027-01-11', percent: 80 }], '2027-01-12');
    expect(curve.map((p) => p.week)).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
    expect(curve.map((p) => p.planned)).toEqual([25, 50, 75, 100]);
    expect(curve.map((p) => p.actual)).toEqual([20, 40, null, null]);
  });

  it('pushes the finish out when the work is behind plan', () => {
    const f = forecast(plan, new Map([['a', 25]]), '2027-01-17');
    expect(f).toMatchObject({ planned: 50, actual: 12.5, spi: 0.25, finish: '2027-01-31' });
    expect(f!.forecastFinish! > '2027-01-31').toBe(true);
    expect(forecast(plan, new Map([['a', 100]]), '2027-01-17')!.forecastFinish).toBe('2027-01-31');
  });
});

describe('stateOf, weekOf and monthSlice', () => {
  it('flags a task more than five points behind', () => {
    const t = task('a', '2027-01-01', '2027-01-10');
    expect(stateOf(t, 44, '2027-01-05')).toBe('late');
    expect(stateOf(t, 45, '2027-01-05')).toBe('onTrack');
    expect(stateOf(t, 100, '2027-01-05')).toBe('done');
    expect(stateOf(t, 0, '2026-12-01')).toBe('notStarted');
    expect(stateOf(task('x', null, null), 0, '2027-01-05')).toBe('undated');
  });

  it('starts weeks on Monday', () => {
    expect(weekOf('2026-11-11')).toBe('2026-11-09');
    expect(weekOf('2026-11-15')).toBe('2026-11-09');
    expect(weekOf('2026-11-16')).toBe('2026-11-16');
  });

  it('gives each task running in a month the share it should reach by month end', () => {
    const slice = monthSlice([task('a', '2027-01-20', '2027-02-08'), task('b', '2027-03-01', '2027-03-05')], '2027-02');
    expect(slice).toEqual([{ task: expect.objectContaining({ id: 'a' }), target: 100, startsBefore: true }]);
    expect(monthSlice([task('a', '2027-01-20', '2027-02-08')], '2027-01')[0]!.target).toBe(60);
  });

  it('measures against the baseline dates when the line has them', () => {
    const base = new Map([['a', task('a', '2027-01-01', '2027-01-10')]]);
    expect(measured(base, task('a', '2027-01-01', '2027-03-01'))).toMatchObject({ startsOn: '2027-01-01', endsOn: '2027-01-10' });
    expect(measured(base, task('b', '2027-02-01', '2027-02-05'))).toMatchObject({ startsOn: '2027-02-01' });
    const slipped = task('a', '2027-01-01', '2027-03-01');
    expect(monthSlice([slipped], '2027-01', (t) => measured(base, t))[0]!.target).toBe(100);
  });
});
