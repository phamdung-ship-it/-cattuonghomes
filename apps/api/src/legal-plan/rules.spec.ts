import { WorkCalendar } from '../schedule/calendar';
import { addDays, itemFacts, makesCycle, schedule, stepFacts, type PlanStep } from './rules';

const cal = new WorkCalendar([1, 2, 3, 4, 5], new Set(['2026-12-25']));
const step = (id: string, over: Partial<PlanStep> = {}): PlanStep => ({
  id, status: 'TODO', sortOrder: 0, fixed: false, prepDays: 0, procDays: 0, workdays: false,
  planStart: null, planSubmit: null, planEnd: null, actualStart: null, actualSubmit: null, actualEnd: null, deps: [], ...over,
});

describe('legal plan rules', () => {
  it('counts working days after the start, skipping weekends and holidays', () => {
    expect(addDays('2026-12-24', 2, true, cal)).toBe('2026-12-29');
    expect(addDays('2026-12-24', 2, false, cal)).toBe('2026-12-26');
  });

  it('plans a chain from the start date along dependencies, preparation and the authority time', () => {
    const out = schedule([step('a', { prepDays: 5, procDays: 10 }), step('b', { sortOrder: 1, procDays: 3, deps: ['a'] })], 'PLAN', '2026-01-01', '2026-01-01', cal);
    const by = Object.fromEntries(out.map((s) => [s.id, s]));
    expect(by.a).toMatchObject({ planStart: '2026-01-01', planSubmit: '2026-01-06', planEnd: '2026-01-16' });
    expect(by.b).toMatchObject({ planStart: '2026-01-17', planSubmit: '2026-01-17', planEnd: '2026-01-20' });
  });

  it('leaves done, skipped and fixed steps alone', () => {
    const out = schedule([step('a', { status: 'DONE' }), step('b', { fixed: true }), step('c', { status: 'SKIPPED' })], 'PLAN', '2026-01-01', '2026-01-01', cal);
    expect(out).toEqual([]);
  });

  it('pushes later steps but never pulls them earlier', () => {
    const later = schedule([step('a', { planStart: '2026-01-01', planSubmit: '2026-01-01', planEnd: '2026-02-01' }), step('b', { sortOrder: 1, deps: ['a'], planStart: '2026-01-10', planSubmit: '2026-01-10', planEnd: '2026-01-15' })], 'PUSH', null, '2026-01-01', cal);
    expect(later.find((s) => s.id === 'b')).toMatchObject({ planStart: '2026-02-02', planEnd: '2026-02-02' });
    const earlier = schedule([step('a', { planStart: '2026-01-01', planSubmit: '2026-01-01', planEnd: '2026-01-02' }), step('b', { sortOrder: 1, deps: ['a'], planStart: '2026-01-10', planSubmit: '2026-01-10', planEnd: '2026-01-15' })], 'PUSH', null, '2026-01-01', cal);
    expect(earlier.find((s) => s.id === 'b')).toBeUndefined();
  });

  it('updates from today: steps not started move to today, a started step keeps its start', () => {
    const out = schedule([step('a', { planStart: '2025-01-01', planEnd: '2025-01-05' }), step('b', { status: 'PREPARING', actualStart: '2025-06-01', planStart: '2025-05-01', prepDays: 1 })], 'ACTUAL', null, '2026-03-02', cal);
    expect(out.find((s) => s.id === 'a')!.planStart).toBe('2026-03-02');
    expect(out.find((s) => s.id === 'b')).toMatchObject({ planStart: '2025-06-01', planSubmit: '2026-03-02' });
  });

  it('refuses a dependency that closes a loop', () => {
    const deps = new Map([['b', ['a']], ['c', ['b']]]);
    expect(makesCycle(deps, 'a', ['c'])).toBe(true);
    expect(makesCycle(deps, 'c', ['a'])).toBe(false);
  });

  it('dates papers from the step and marks the required missing ones overdue', () => {
    const s = { status: 'PREPARING' as const, planEnd: '2026-01-10' };
    const base = { required: true, done: false, files: 0, refText: '', dueOn: null, notApplicable: false };
    expect(itemFacts(base, s, '2026-01-12')).toMatchObject({ state: 'OVERDUE', late: 2, due: '2026-01-10' });
    expect(itemFacts({ ...base, required: false }, s, '2026-01-12').state).toBe('MISSING');
    expect(itemFacts({ ...base, files: 1 }, s, '2026-01-12').state).toBe('HAVE');
    expect(itemFacts(base, s, '2026-01-05').state).toBe('SOON');
    expect(itemFacts(base, { status: 'DONE', planEnd: '2026-01-10' }, '2026-01-12')).toMatchObject({ state: 'MISSING', due: null });
  });

  it('tells overdue from slipped against the baseline', () => {
    expect(stepFacts({ status: 'TODO', planEnd: '2026-01-10', baselineEnd: '2026-01-05' }, [], '2026-01-12')).toMatchObject({ lateKind: 'OVERDUE', late: 2, slip: 5 });
    expect(stepFacts({ status: 'TODO', planEnd: '2026-01-20', baselineEnd: '2026-01-05' }, [], '2026-01-12')).toMatchObject({ lateKind: 'SLIPPED', late: 15 });
    expect(stepFacts({ status: 'DONE', planEnd: '2026-01-10', baselineEnd: '2026-01-05' }, [], '2026-01-12')).toMatchObject({ lateKind: null, late: 0 });
  });
});
